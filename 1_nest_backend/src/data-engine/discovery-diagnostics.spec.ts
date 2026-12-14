import {describe,test,expect} from '@jest/globals';
import {discoveryFailure,inspectSearchPage,inspectPublicDiscovery,extractionStop} from './discovery-diagnostics';
import {ThreadsProvider,ThreadsApiError} from '../threads-api/provider';
import {classifyPublicBrowserFailure,discoverConversations,observeSearchMarkers,withTransientPublicRetry} from './conversation-public';
import {PassiveStructuredResponseObserver} from './conversation-structured';
import {ContentDiscovery} from './content-discovery';
import {DataEngine} from './engine';
import {DataStore} from './store';
import {mkdtemp,rm} from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir} from 'node:os';

const emptyEvidence = {
  cards:0, permalinkAnchors:0, candidates:0,
  emptyMarker:null, loginMarker:null, ssrSearchEdges:'UNOBSERVED' as const,
};

describe('Discovery diagnostics — OFFLINE/SYNTHETIC only',()=>{
  test('pilot candidate cap rejects invalid limits before any browser launch',async()=>{
    await expect(discoverConversations('SYNTHETIC',undefined,0)).rejects.toThrow('CONVERSATION_INVALID_LIMIT');
    await expect(discoverConversations('SYNTHETIC',undefined,31)).rejects.toThrow('CONVERSATION_INVALID_LIMIT');
  });
  test.each([
    ['CONVERSATION_RESOURCE_BELOW_384MIB','RESOURCE_GUARD_STOP'],
    ['CONVERSATION_HTTP_429','RATE_LIMIT'],
    ['CONVERSATION_ACCESS_BLOCKED','ACCESS_EMPTY'],
    ['CONVERSATION_ACCESS_EMPTY','ACCESS_EMPTY'],
    ['CONVERSATION_HTTP_403','ACCESS_EMPTY'],
    ['CONVERSATION_PARSER_FAILURE','PARSER_FAILURE'],
    ['CONVERSATION_NO_RESULTS','NO_RESULTS'],
    ['CONVERSATION_NO_PUBLIC_CANDIDATES','UNKNOWN'],
    ['CONVERSATION_NAVIGATION_FAILED','UNKNOWN'],
    ['CONVERSATION_NAVIGATION_TIMEOUT','TIMEOUT'],
    ['CONVERSATION_NAVIGATION_NETWORK_ERROR','NETWORK'],
    ['CONVERSATION_EXACT_ROOT_BODY_UNVERIFIED','UNKNOWN'],
  ])('%s is classified without guessing cause',(code,expected)=>expect(discoveryFailure(Error(code))).toBe(expected));
  test('an API 429 is rate limit, an unrecognized error stays unknown',()=>{
    expect(discoveryFailure(new ThreadsApiError('RATE_LIMITED',429))).toBe('RATE_LIMIT');
    expect(discoveryFailure(null)).toBe('UNKNOWN');
  });
  test('Puppeteer navigation failures retain safe category and retry only transient errors',async()=>{
    const timeout=Object.assign(Error('Navigation timeout of 15000 ms exceeded'),{name:'TimeoutError'});
    expect(classifyPublicBrowserFailure(timeout,'NAVIGATION')).toMatchObject({category:'TIMEOUT',code:'CONVERSATION_NAVIGATION_TIMEOUT',timeoutType:'PUPPETEER_PAGE_GOTO',transient:true});
    expect(classifyPublicBrowserFailure(Error('net::ERR_CONNECTION_RESET at https://example.invalid/?secret=x'),'NAVIGATION')).toMatchObject({category:'NETWORK',causeCode:'ERR_CONNECTION_RESET',transient:true});
    expect(classifyPublicBrowserFailure(Error('CONVERSATION_ACCESS_BLOCKED'),'ACCESS_GATE')).toMatchObject({category:'ACCESS',transient:false});
    let attempts=0;
    await expect(withTransientPublicRetry(async()=>{attempts++;if(attempts===1)throw timeout;return 'ok'},async()=>{})).resolves.toBe('ok');
    expect(attempts).toBe(2);
    attempts=0;
    await expect(withTransientPublicRetry(async()=>{attempts++;throw Error('CONVERSATION_ACCESS_EMPTY')},async()=>{})).rejects.toThrow('CONVERSATION_ACCESS_EMPTY');
    expect(attempts).toBe(1);
  });
  test('empty success is not permission denial or parser failure; no invented paging',()=>{
    expect(inspectSearchPage({data:[]})).toMatchObject({outcome:'ACCESS_EMPTY',count:0,paging:'NOT_PRESENT',publicAccess:'UNKNOWN'});
    expect(inspectSearchPage({data:[],paging:{cursors:{after:'synthetic-cursor'}}}).paging).toBe('CONTINUATION_OBSERVED');
    expect(inspectSearchPage({error:{}}).outcome).toBe('PARSER_FAILURE');
    expect(inspectSearchPage({data:[{id:'SYNTHETIC'}]}).publicAccess).toBe('UNKNOWN');
  });
  test('missing selectors do not prove no results or permission denial',()=>{
    expect(inspectPublicDiscovery(emptyEvidence)).toBe('UNKNOWN');
    expect(inspectPublicDiscovery({...emptyEvidence,ssrSearchEdges:'EMPTY'})).toBe('UNKNOWN');
    expect(inspectPublicDiscovery({...emptyEvidence,emptyMarker:'VI',ssrSearchEdges:'EMPTY'})).toBe('NO_RESULTS');
    expect(inspectPublicDiscovery({...emptyEvidence,cards:1,permalinkAnchors:2})).toBe('PARSER_FAILURE');
    expect(inspectPublicDiscovery({...emptyEvidence,ssrSearchEdges:'NONEMPTY',loginMarker:'PROMPT'})).toBe('PARSER_FAILURE');
    expect(inspectPublicDiscovery({...emptyEvidence,ssrSearchEdges:'EMPTY',loginMarker:'PROMPT',emptyMarker:'EN'})).toBe('ACCESS_EMPTY');
    expect(inspectPublicDiscovery({...emptyEvidence,loginMarker:'REQUIRED'})).toBe('ACCESS_EMPTY');
    expect(inspectPublicDiscovery({...emptyEvidence,loginMarker:'PROMPT'})).toBe('UNKNOWN');
    expect(inspectPublicDiscovery({...emptyEvidence,candidates:2,loginMarker:'REQUIRED'})).toBe('RESULTS');
  });
  test.each([
    ['Không tìm thấy kết quả nào','VI',null],
    ['No results found.','EN',null],
    ['Đăng nhập để xem thêm','VI','REQUIRED'],
    ['Log in or sign up for Threads','VI','PROMPT'],
    ['Log in',null,null],
  ])('observes bounded visible DOM labels (%s)',(text,emptyMarker,loginMarker)=>{
    const originalDocument=globalThis.document, originalStyle=globalThis.getComputedStyle;
    const item=(textContent:string, visible=true, isPost=false)=>({
      textContent,childElementCount:0,oldDisplay:visible,
      getClientRects:()=>visible?[{}]:[],closest:()=>isPost?{}:null,
    });
    globalThis.document={querySelectorAll:(query:string)=>query.startsWith('main div')?[
      item(text),item('No results found.',false),item('Log in to continue',true,true),
      ...(loginMarker?[item('Không có kết quả tìm kiếm')]:[]),
    ]:[]} as unknown as Document;
    globalThis.getComputedStyle=(()=>({visibility:'visible'} as CSSStyleDeclaration));
    try{expect(observeSearchMarkers()).toEqual({emptyMarker,loginMarker,extraPermalinks:0});}
    finally{globalThis.document=originalDocument;globalThis.getComputedStyle=originalStyle;}
  });
  test('keeps only the structural state of observed search edges',()=>{
    const observe=new PassiveStructuredResponseObserver();
    const script=(fields:unknown)=>[{index:0,text:JSON.stringify(fields)}];
    observe.observeSsr('DOM',script({other:{edges:[]}}),'/search');
    expect(observe.searchEdges).toBe('UNOBSERVED');
    observe.observeSsr('DOM',script({xdt_text_app_search_results:{edges:[]}}),'/search');
    expect(observe.searchEdges).toBe('EMPTY');
    observe.observeSsr('DOM',script({xdt_text_app_search_results:{edges:[{node:{}}]}}),'/search');
    expect(observe.searchEdges).toBe('NONEMPTY');
    observe.observeSsr('DOM',script({xdt_text_app_search_results:{edges:[]}}),'/search');
    expect(observe.searchEdges).toBe('NONEMPTY');
  });
  test.each([
    ['CONVERSATION_NO_RESULTS','COMPLETED',null],
    ['CONVERSATION_ACCESS_EMPTY','BLOCKED','REQUIRED'],
    ['CONVERSATION_PARSER_FAILURE','PARTIAL',null],
  ] as const)('persists audit evidence for %s with search status %s',async (code,status,loginMarker)=>{
    const root=await mkdtemp(join(tmpdir(),'public-search-diagnostics-'));
    try{
      const searchEvidence={...emptyEvidence,loginMarker};
      const engine=new ContentDiscovery(new DataEngine(new DataStore(root)),{
        execution:'SYNTHETIC',
        discover:async (_keyword,audit)=>{
          audit?.({url:'https://www.threads.com/search',outcome:code,requests:1,navigations:1,
            scrolls:0,elapsedMs:1,minimumAvailableMiB:null,searchEvidence});
          throw Error(code);
        },
        enrich:async()=>{throw Error('UNEXPECTED_ENRICHMENT');},
      });
      const run=await engine.search({requestId:'diagnostic',query:'công việc'});
      expect(await engine.getSearch(run.id)).toMatchObject({
        status,results:[],accessAudits:[{outcome:code,searchEvidence}],
      });
    }finally{await rm(root,{recursive:true,force:true});}
  });
  test('partial extractor metadata cannot hide a memory/access stop or start another browser',()=>{
    expect(extractionStop([{code:'RESOURCE_BELOW_384MIB',message:'stopped'},{code:'PUBLIC_PARTIAL',message:'metadata retained'}])).toBe('CONVERSATION_RESOURCE_BELOW_384MIB');
    expect(extractionStop([{code:'NAVIGATION_ERROR',message:'Public access requires login; no login attempted'}])).toBe('CONVERSATION_ACCESS_BLOCKED');
    expect(extractionStop([{code:'NAVIGATION_ERROR',message:'Navigation HTTP 429'}])).toBe('CONVERSATION_HTTP_429');
    expect(extractionStop([{code:'DOM_UNAVAILABLE',message:'no containers'}])).toBeNull();
  });
  test('TOP/RECENT and KEYWORD/TAG serialize explicitly; reply type is requested, not guessed',async()=>{
    const urls:URL[]=[];
    const provider=new ThreadsProvider((async(u:string)=>{urls.push(new URL(u));return Response.json({data:[]})}) as typeof fetch);
    await provider.search('SYNTHETIC_TOKEN','công việc','TOP',5,null);
    await provider.search('SYNTHETIC_TOKEN','gia đình','RECENT',5,'SYNTHETIC_CURSOR',{},'TAG');
    expect(urls[0].hostname).toBe('graph.threads.com');
    expect(urls[0].pathname).toBe('/v1.0/keyword_search');
    expect(urls[0].searchParams.get('q')).toBe('công việc');
    expect(urls[0].searchParams.get('search_mode')).toBe('KEYWORD');
    expect(urls[0].searchParams.get('fields')?.split(',')).toContain('is_reply');
    expect(urls[0].searchParams.has('access_token')).toBe(false);
    expect(urls[0].searchParams.has('after')).toBe(false);
    expect(urls[1].searchParams.get('search_type')).toBe('RECENT');
    expect(urls[1].searchParams.get('search_mode')).toBe('TAG');
    expect(urls[1].searchParams.get('after')).toBe('SYNTHETIC_CURSOR');
  });
});
