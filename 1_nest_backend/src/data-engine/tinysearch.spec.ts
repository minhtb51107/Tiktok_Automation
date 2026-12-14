import {afterEach, beforeEach, describe, expect, jest, test} from '@jest/globals';
import {mkdtemp, rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createTinySearchDiscover, tinySearchPost} from './tinysearch';
import {ContentDiscovery, type DiscoveryAudit, type QualityProvider} from './content-discovery';
import {ContentQualityService} from './content-quality.controller';
import {DataEngine} from './engine';
import {DataStore} from './store';
import {rankCandidates} from './conversation-popularity';
import {editorialFixture} from './editorial-test.fixture';
import {discoveryFailure} from './discovery-diagnostics';
import {ProductPipelineService} from '../studio/product-pipeline';

const env = {
  TINYFISH_API_KEY:'offline-fixture-key',
  STUDIO_TINYSEARCH_FREE_ONLY_CONFIRMED:'1',
  STUDIO_TINYSEARCH_URL_RETENTION_AUTHORIZATION:'offline-test-use',
  STUDIO_TINYSEARCH_FREE_REQUEST_LIMIT:'30',
};
const link = (id:string, handle='a') => 'https://www.threads.com/@'+handle+'/post/'+id;
const result = (...urls:string[]) => Response.json({results:urls.map(url=>({url,title:'discard this title',description:'discard this snippet'}))});

describe('TinySearch offline adapter',()=>{
  let store:DataStore, root:string;
  beforeEach(async()=>{root=await mkdtemp(join(tmpdir(),'tinysearch-test-'));store=new DataStore(root);});
  afterEach(async()=>{await rm(root,{recursive:true,force:true});jest.restoreAllMocks();});

  test.each([
    ['https://threads.com/@abc/post/AB_1','AB_1'],
    ['https://www.threads.net/@abc/post/AB-2/chia-s%E1%BA%BB?foo=x','AB-2'],
    ['https://www.threads.com/@a/post/X/title-slug/','X'],
    ['http://threads.com/@abc/post/AB',null],
    ['https://threads.com.evil.test/@abc/post/AB',null],
    ['https://user@threads.com/@abc/post/AB',null],
    ['https://threads.com:444/@abc/post/AB',null],
    ['https://www.threads.com/@a',null],
    ['https://www.threads.com/@a/repost/AB',null],
    ['https://www.threads.com/topic/content',null],
    ['https://www.threads.com/login',null],
    ['https://www.threads.com/@a/post/AB/media',null],
    ['https://www.threads.com/@a/post/AB?media_id=b',null],
    ['https://www.threads.com/@a/post/AB/%2Fmedia',null],
    ['https://www.threads.com/@a/post/AB/foo/..',null],
    ['https://scontent.cdninstagram.com/media.mp4',null],
  ])('validates only canonical Threads post links (%s)',(url,id)=>{
    expect(tinySearchPost(url)?.id??null).toBe(id);
  });

  test('skips historical IDs, duplicates and non-posts before applying capacity',async()=>{
    const requests:number[]=[], audits:DiscoveryAudit[]=[];
    const pages=[result(link('old'),link('new1')+'/slug',link('new1'),link('photo')+'/media'),result(link('new2','b'))];
    const discover=createTinySearchDiscover(store,env,async (input,init)=>{
      const url=new URL(String(input));requests.push(Number(url.searchParams.get('page')));
      expect(url.origin).toBe('https://api.search.tinyfish.ai');
      expect(Object.fromEntries(url.searchParams)).toMatchObject({query:'công việc',include_domains:'threads.com',location:'VN',language:'vi'});
      expect(init).toMatchObject({method:'GET',headers:{'X-API-Key':env.TINYFISH_API_KEY},redirect:'error'});
      return pages.shift()!;
    });
    expect(await discover('công việc',e=>audits.push(e),2,{excludeRootIds:new Set(['old'])})).toEqual([
      {url:link('new1'),observedOrder:0,post:null},{url:link('new2','b'),observedOrder:1,post:null},
    ]);
    expect(requests).toEqual([0,1]);
    expect(audits).toEqual([expect.objectContaining({provider:'TINYSEARCH',outcome:'RESULTS',discarded:3,candidates:2})]);
    expect(audits[0]).not.toHaveProperty('resources');
    expect(JSON.stringify(audits)).not.toContain(env.TINYFISH_API_KEY);
  });

  test('paginates only three pages and classifies filtered results separately from an empty search',async()=>{
    const fetchPage=jest.fn<typeof fetch>().mockImplementation(async()=>result(link('old')));
    const discover=createTinySearchDiscover(store,env,fetchPage);
    await expect(discover('query',undefined,1,{excludeRootIds:new Set(['old'])})).rejects.toThrow('TINYSEARCH_NO_NEW_CANDIDATES');
    expect(fetchPage).toHaveBeenCalledTimes(3);
    fetchPage.mockImplementation(async()=>result());
    await expect(discover('query')).rejects.toThrow('TINYSEARCH_NO_RESULTS');
    expect(fetchPage).toHaveBeenCalledTimes(4);
  });

  test('requires an API key and spending/retention controls before accessing the provider',async()=>{
    const fetchPage=jest.fn<typeof fetch>();
    await expect(createTinySearchDiscover(store,{},fetchPage)('query')).rejects.toThrow('TINYSEARCH_ACCESS_BLOCKED_MISSING_KEY');
    await expect(createTinySearchDiscover(store,{...env,STUDIO_TINYSEARCH_FREE_ONLY_CONFIRMED:'0'},fetchPage)('query'))
      .rejects.toThrow('TINYSEARCH_ACCESS_BLOCKED_CONFIGURATION');
    await expect(createTinySearchDiscover(store,env,fetchPage)('query',undefined,2,{forCollection:true}))
      .rejects.toThrow('TINYSEARCH_ACCESS_BLOCKED_COLLECTION_APPROVAL');
    expect(fetchPage).not.toHaveBeenCalled();
  });

  test('only authorized roots consume automatic collection capacity',async()=>{
    const approved={...env,STUDIO_THREADS_COLLECTION_AUTHORIZATION:'fixture-platform-grant',
      STUDIO_THREADS_CONTENT_USE_AUTHORIZATION:'fixture-use-grant',STUDIO_TINYSEARCH_AUTHORIZED_ROOT_IDS:'Allowed'};
    const discover=createTinySearchDiscover(store,approved,async()=>result(link('Unapproved'),link('Allowed')));
    expect(await discover('query',undefined,1,{forCollection:true})).toEqual([
      {url:link('Allowed'),observedOrder:0,post:null},
    ]);
  });

  test.each([
    [401,{},'TINYSEARCH_HTTP_401','AUTHENTICATION_FAILURE'],
    [403,{},'TINYSEARCH_HTTP_403','ACCESS_EMPTY'],
    [429,{},'TINYSEARCH_HTTP_429','RATE_LIMIT'],
    [402,{},'TINYSEARCH_QUOTA_EXHAUSTED','QUOTA_EXHAUSTED'],
    [429,{details:{reason:'free_allowance_exhausted'}},'TINYSEARCH_QUOTA_EXHAUSTED','QUOTA_EXHAUSTED'],
    [200,{results:[{title:'missing URL'}]},'TINYSEARCH_MALFORMED_RESPONSE','PARSER_FAILURE'],
  ] as const)('stops on %s with %s and reports the correct diagnosis',async (status,body,code,diagnosis)=>{
    const fetchPage=jest.fn<typeof fetch>().mockImplementation(async()=>Response.json(body,{status}));
    const audits:DiscoveryAudit[]=[];
    await expect(createTinySearchDiscover(store,env,fetchPage)('query',event=>audits.push(event))).rejects.toThrow(code);
    expect(discoveryFailure(Error(code))).toBe(diagnosis);
    expect(fetchPage).toHaveBeenCalledTimes(1);
    expect(audits).toEqual([expect.objectContaining({outcome:code,httpStatus:status,requests:1})]);
    if(diagnosis==='QUOTA_EXHAUSTED'){
      await expect(createTinySearchDiscover(store,env,fetchPage)('query')).rejects.toThrow(code);
      expect(fetchPage).toHaveBeenCalledTimes(1);
    }
  });

  test('charges submitted pages before I/O and preserves the cap across adapter restarts after timeout',async()=>{
    const one={...env,STUDIO_TINYSEARCH_FREE_REQUEST_LIMIT:'1'};
    const fetchPage=jest.fn<typeof fetch>().mockImplementation(async(_url,init)=>
      new Promise<Response>((_resolve,reject)=>{
        const timer=setTimeout(()=>reject(Error('unbounded')),100);
        init?.signal?.addEventListener('abort',()=>{clearTimeout(timer);reject(init.signal?.reason);},{once:true});
      }));
    await expect(createTinySearchDiscover(store,one,fetchPage,5)('query')).rejects.toThrow('TINYSEARCH_TIMEOUT');
    await expect(createTinySearchDiscover(new DataStore(root),one,fetchPage)('query')).rejects.toThrow('TINYSEARCH_QUOTA_EXHAUSTED');
    expect(fetchPage).toHaveBeenCalledTimes(1);
  });

  test('uses permalink handles for diversity with unknown relevance and popularity',()=>{
    const ranking=rankCandidates([link('A','a'),link('B','A'),link('C','b')].map((url,observedOrder)=>({url,observedOrder,post:null})),2,new Date().toISOString());
    expect(ranking.selected).toEqual([link('A','a'),link('C','b')]);
    expect(ranking.ranked.every(row=>row.relevanceScore===null&&row.score===null)).toBe(true);
  });

  test('preserves the existing manual results contract and only enriches an explicitly chosen URL',async()=>{
    const collection=editorialFixture().collection;
    const supplied=jest.fn<QualityProvider['enrich']>().mockResolvedValue(collection);
    const data=new DataEngine(store);
    const engine=new ContentDiscovery(data,{
      id:'TINYSEARCH',execution:'SYNTHETIC',
      discover:createTinySearchDiscover(store,env,async()=>result(collection.root.url)),
      enrich:supplied,
    });
    const run=await engine.search({requestId:'manual',query:'công việc'});
    expect(run.results).toEqual([]);
    expect(run.urlCandidates).toEqual([{url:collection.root.url,handle:collection.root.author.handle}]);
    expect(run.candidates[0].post).toBeNull();
    expect(await engine.listSearches()).toMatchObject([{results:0,urlCandidates:1}]);
    expect(supplied).not.toHaveBeenCalled();
    await expect(engine.collectSearch(run.id,link('Other'))).rejects.toThrow('QUALITY_SEARCH_RESULT_REQUIRED');
    await engine.collectSearch(run.id,collection.root.url);
    expect(supplied).toHaveBeenCalledTimes(1);
    const changed = new ContentDiscovery(data,{id:'THREADS_PUBLIC_BROWSER',execution:'SYNTHETIC',discover:async()=>[],enrich:supplied});
    await expect(changed.collectSearch(run.id,collection.root.url)).rejects.toThrow('QUALITY_DISCOVERY_PROVIDER_CONFLICT');
  });

  test('pins interrupted runs including legacy records and does not change the discovery strategy on resume',async()=>{
    const data=new DataEngine(store);
    const discover=jest.fn<QualityProvider['discover']>().mockRejectedValue(Error('TINYSEARCH_TIMEOUT'));
    const enrich=jest.fn<QualityProvider['enrich']>();
    const tiny=new ContentDiscovery(data,{id:'TINYSEARCH',execution:'LIVE',discover,enrich});
    const body={requestId:'durable',style:'SERIOUS',topic:'công việc',keywords:['công việc'],maxPosts:2,maxEnrich:1,maxRunMs:60000};
    const first=await tiny.start(body);
    expect(first.discoveryProvider).toBe('TINYSEARCH');
    const browser=new ContentDiscovery(data,{id:'THREADS_PUBLIC_BROWSER',execution:'LIVE',discover,enrich});
    await expect(browser.resume(first.id)).rejects.toThrow('QUALITY_DISCOVERY_PROVIDER_CONFLICT');
    await expect(browser.start(body)).rejects.toThrow('QUALITY_DISCOVERY_PROVIDER_CONFLICT');
    expect(discover).toHaveBeenCalledTimes(1);
    await tiny.resume(first.id);
    expect(discover).toHaveBeenCalledTimes(2);
    delete first.discoveryProvider;
    await store.write('content-quality-runs/'+first.id+'.json',first);
    await expect(tiny.resume(first.id)).rejects.toThrow('QUALITY_DISCOVERY_PROVIDER_CONFLICT');
  });

  test('assembly keeps Threads collection and production closed when only LIVE switches are set',async()=>{
    jest.replaceProperty(process,'env',{STUDIO_DISCOVERY_PROVIDER:'TINYSEARCH',
      STUDIO_PRODUCT_AUTOMATION_LIVE_ENABLED:'1',STUDIO_DATA_QUALITY_LIVE_ENABLED:'1',STUDIO_DATA04_LIVE_ENABLED:'1'});
    const service=new ContentQualityService({engine:new DataEngine(store)} as any,null as any);
    expect(service.collectionEnabled()).toBe(false);
    await expect(async()=>service.engine.provider.enrich(link('Unapproved')))
      .rejects.toThrow('QUALITY_TINYSEARCH_COLLECTION_AUTHORIZATION_REQUIRED');
    const pipeline=new ProductPipelineService(null as any,null as any,null as any,null as any,service);
    expect(pipeline.productionLiveAuthorized()).toBe(false);
  });
});
