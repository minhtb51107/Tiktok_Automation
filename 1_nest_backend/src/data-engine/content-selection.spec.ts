import { classifyReplyPromotion, promotionalIntent } from './content-selection';

test.each([
  'TEAM KINH DOANH TUYỂN ĐỒNG ĐỘI!\nVị trí: Nhân viên Kinh doanh.\nLương cứng: 6.500.000đ/tháng + hoa hồng.\nĐịa chỉ làm việc: Khu văn phòng.\nQuan tâm thì inbox hoặc gửi CV cho mình nha!',
  'Tân Bình ơiiiii\nMình cần tìm một số bạn làm nhân viên văn phòng và không yêu cầu kinh nghiệm\nGiờ làm việc: 8g30-17g30\nBạn nào có nhu cầu tìm việc làm hãy đến ngay với công ty em',
  'Văn phòng: 12 Phạm Ngọc Thảo, phường Tây Thạnh\nQuyền lợi hấp dẫn:\nThu nhập 8 – 12 triệu/tháng. Hoa hồng lên đến 35%.\nlh 0900.000.000',
  'làm Nhân viên Kinh doanh & Chăm sóc Khách hàng ib mình 0900000000',
  'bạn làm bảo hiểm hơm ở 12 Phạm Ngọc Thảo, Tân Phú nè, ib mình',
])('filters incident-shaped recruitment solicitation before selection', text=>{
  expect(classifyReplyPromotion(text)).toBe('ADVERTISEMENT');
});
/** SYNTHETIC TEST DATA ONLY. No live Threads, browser, API, inference or render. */
import {describe,test,expect,jest} from '@jest/globals';
import {mkdtemp} from 'fs/promises';
import * as os from 'os';
import * as path from 'path';
import {editorialFixture,TEST_COMMENTARY} from './editorial-test.fixture';
import {diversityAwareOrder,selectConversation,rankConversations} from './content-selection';
import {ContentDiscovery,contentSearchRequest,qualityRequest} from './content-discovery';
import {canonicalPublicFeed,DEEP_CONVERSATION_BUDGET} from './conversation-public';
import {DataEngine} from './engine';
import {DataStore} from './store';
import {ContentQualityController,ContentQualityService} from './content-quality.controller';
import {StudioService} from '../studio/studio.service';
import {ForbiddenException} from '@nestjs/common';
import type {PublicRecord} from '../studio/public-types';
function capture(c:ReturnType<typeof editorialFixture>['collection'],context:PublicRecord[]=[]){const r:PublicRecord={text:c.root.originalText,bodyText:c.root.originalText,author:c.root.author.handle,handle:c.root.author.handle,avatar:null,createdAt:null,type:c.root.itemType??'UNKNOWN',parentReference:null,media:[],likeCount:null,replyCount:null,repostCount:null,provenance:{text:'SYNTHETIC TEST DATA'},url:c.root.url};c.sourceCapture={originalUrl:c.root.url,resolvedUrl:c.root.url,canonicalUrl:c.root.url,status:'SUCCESS',scope:'TARGET_ONLY',matchedTargetId:c.root.id,matchMethod:'DOM_PERMALINK',elapsedMs:1,diagnostics:[],redirects:[],records:[r],contextCandidates:context,retrievedAt:c.root.provenance.observedAt};return c}
const at='2026-11-09T00:00:00Z';
const extra='Tôi từng trao đổi với quản lý về thời gian làm việc và các trách nhiệm cụ thể trong tuần. Ban đầu hai bên hiểu khác nhau về việc phản hồi sau giờ hành chính. Sau cuộc họp, chúng tôi viết lại cách phân công để đồng nghiệp biết ai có thể hỗ trợ khi cần. Tôi không xem kinh nghiệm của bản thân là quy luật chung cho tất cả công ty. Những người có hoàn cảnh gia đình khác nhau có thể ưu tiên sự ổn định thay vì thay đổi môi trường. Nếu chỉ đọc tên vị trí tuyển dụng thì khó biết lịch sinh hoạt thực tế sẽ thay đổi như thế nào. Tôi cho rằng ứng viên nên hỏi rõ điều kiện trước khi nhận việc, còn người quản lý cần trả lời bằng ví dụ thay vì những lời hứa mơ hồ. Không phải cuộc trao đổi nào cũng thành công; đôi khi hai bên cần thừa nhận họ không có cùng kỳ vọng. Câu chuyện này khiến tôi muốn nghe thêm trải nghiệm từ những người đi làm ở các môi trường khác.';
const fixture=(reply=TEST_COMMENTARY+' '+extra)=>{const c=editorialFixture(undefined,reply).collection;c.root.itemType='POST';return c};
describe('DATA-QUALITY-01 source planning (SYNTHETIC)',()=>{
 test('diversity-aware ordering penalizes repetitive viewpoints without lowering eligibility',()=>{const rows=[{id:'a',author:'one',displayText:'Tôi nghỉ việc vì quản lý giao việc sau giờ hành chính',score:90},{id:'b',author:'two',displayText:'Tôi nghỉ việc vì quản lý giao việc ngoài giờ hành chính',score:88},{id:'c',author:'three',displayText:'Tôi ở lại vì công ty cho lịch linh hoạt để chăm con',score:80}];expect(diversityAwareOrder(rows).map(row=>row.id)).toEqual(['a','c','b'])});
 test('long verified source quotes produce editable ESTIMATED proposal, no measured duration or approvals',()=>{const c=fixture(),before=JSON.stringify(c),r=selectConversation(c,'SERIOUS',at);expect(r.status).toBe('READY_FOR_EDITORIAL_REVIEW');expect(r.estimate.minimumSeconds).toBeGreaterThanOrEqual(60);expect(r.estimate.source).toBe('ESTIMATED');expect(r.estimate.authoritative).toBe(false);expect(r.projectProposal?.timeline).toBeUndefined();expect(r.storyboard[0].threadsCard?.counts.likes).toBe(5000);expect(r.candidate.status).toBe('PENDING');expect(r.productionApproved).toBe(false);expect(r.scriptDraft).toContain(c.replies[0].originalText);expect(JSON.stringify(c)).toBe(before)});
 test('viral root plus emoji-only replies is insufficient regardless of likes',()=>{const c=fixture('😂😂');c.root.engagement.likes=999999;expect(selectConversation(c,'FUNNY',at).status).toBe('INSUFFICIENT_CONTENT')});
 test('low engagement substantive conversation stays eligible for review; missing is not zero',()=>{const c=fixture();c.root.engagement={likes:null,replies:null,reposts:null,shares:null};const r=selectConversation(c,'SERIOUS',at);expect(r.status).toBe('READY_FOR_EDITORIAL_REVIEW');expect(r.comments[0].engagement.likes).toBeNull()});
 test('large like count does not rescue emoji; low-like analysis ranks above it',()=>{const c=fixture();c.replies.push({...structuredClone(c.replies[0]),id:'EMOJI',url:'https://www.threads.com/@test/post/EMOJI',originalText:'😂😂',engagement:{likes:99999,replies:null,reposts:null,shares:null},evidence:{...c.replies[0].evidence,subjectUrl:'https://www.threads.com/@test/post/EMOJI'}});c.replies[0].engagement.likes=1;const r=selectConversation(c,'SERIOUS',at);expect(r.comments[1].engagement.likes).toBe(99999);expect(r.comments[0].score).toBeGreaterThan(r.comments[1].score);expect(r.comments[1].selected).toBe(false)});
 test('short image-bearing card requires media review, not automatic low value or imaginary OCR',()=>{const c=capture(fixture());c.replies=[];c.sourceCapture!.contextCandidates=[{...c.sourceCapture!.records[0],text:'Xem ảnh',bodyText:'Xem ảnh',url:'https://www.threads.com/@test/post/IMAGE',type:'UNKNOWN',media:[{kind:'IMAGE',url:'https://example.invalid/SYNTHETIC.png'}]}];const r=selectConversation(c,'SERIOUS',at);expect(r.comments[0].useful).toBe(true);expect(r.comments[0].reasons).toContain('IMAGE_CONTENT_NEEDS_REVIEW');expect(r.estimate.minimumSeconds).toBeLessThan(60);expect(r.comments[0].parentId).toBeNull()});
 test('short question remains a valid root with substantive discussion',()=>{const c=fixture();c.root.originalText='Mọi người có gặp áp lực công việc không?';expect(selectConversation(c,'SERIOUS',at).quotes[0].text).toBe(c.root.originalText)});
 test('reviewed image transcription affects spoken planning only, retaining AGENT_VISUAL provenance',()=>{const c=fixture(),body=c.root.originalText,sha='a'.repeat(64);c.root.attachments=[{id:'TEST_IMAGE',kind:'IMAGE',sourceUrl:'https://example.invalid/SYNTHETIC.png',relationEvidence:'EXACT_ROOT_DOM_MEDIA',status:'DOWNLOADED',mimeType:'image/png',width:100,height:50,bytes:1,sha256:sha,localUri:'/SYNTHETIC',error:null,observedAt:at,ocrStatus:'NOT_RUN',rightsStatus:'UNKNOWN'}];c.root.imageNarration=[{imageHash:sha,sourceUrl:'https://example.invalid/SYNTHETIC.png',mode:'READ_FULL',reviewer:'AGENT_VISUAL',ocrRevision:1,text:'SYNTHETIC IMAGE TRANSCRIPTION: '+TEST_COMMENTARY}];const r=selectConversation(c,'SERIOUS',at);expect(r.scriptDraft).toContain('SYNTHETIC IMAGE TRANSCRIPTION');expect(r.storyboard[0].displayText).toBe(body);expect(r.storyboard[0].imageNarration?.[0].reviewer).toBe('AGENT_VISUAL');expect(r.reasons).toContain('AGENT_VISUAL_IMAGE_TEXT_REQUIRES_HUMAN_REVIEW');c.root.imageNarration[0].imageHash='b'.repeat(64);expect(selectConversation(c,'SERIOUS',at).scriptDraft).not.toContain('SYNTHETIC IMAGE TRANSCRIPTION')});
 test('commercial calls to action and duplicates are retained but not selected',()=>{const c=fixture('Inbox Zalo 0901234567 để nhận giá chỉ hôm nay, sale và miễn ship.');const r=selectConversation(c,'SERIOUS',at);expect(r.comments).toHaveLength(1);expect(r.comments[0].selected).toBe(false);expect(r.comments[0].reasons).toContain('COMMERCIAL_CALL_TO_ACTION')});
 test('wrong parent, including same author, is not promoted to observed or verified',()=>{const c=fixture();c.replies[0].parentId='OTHER';const r=selectConversation(c,'SERIOUS',at);expect(r.verifiedReplies).toBe(0);expect(r.comments[0].relationship).toBe('UNKNOWN');expect(r.comments[0].selected).toBe(false)});
 test('same-author different-root mismatch is rejected',()=>{const c=fixture();c.root.id='OTHER';expect(()=>selectConversation(c,'SERIOUS',at)).toThrow('QUALITY_ROOT_IDENTITY_MISMATCH')});
 test('observed context can form a DRAFT script, but never a verified parent or confirmed source type',()=>{const c=fixture();const reply=c.replies[0];c.replies=[];c.unverified=[{url:reply.url,reason:'NO_PARENT_EVIDENCE',observation:{level:'OBSERVED_ON_TARGET_PAGE',targetUrl:c.root.url,observedAt:at,author:reply.author,originalText:reply.originalText}}];const r=selectConversation(c,'SERIOUS',at,[],{selectedIds:[reply.id]});expect(r.scriptDraft).toContain(reply.originalText);expect(r.comments[0].relationship).toBe('OBSERVED_ON_TARGET_PAGE');expect(r.comments[0].parentId).toBeNull();expect(r.projectProposal).toBeNull();expect(r.verifiedReplies).toBe(0)});
 test('observation for another target is not selected',()=>{const c=fixture();const reply=c.replies[0];c.replies=[];c.unverified=[{url:reply.url,reason:'OTHER',observation:{level:'OBSERVED_ON_TARGET_PAGE',targetUrl:'https://www.threads.com/@test/post/OTHER',observedAt:at,author:reply.author,originalText:reply.originalText}}];const r=selectConversation(c,'SERIOUS',at);expect(r.comments).toHaveLength(1);expect(r.comments[0].selected).toBe(false);expect(r.comments[0].relationship).toBe('UNKNOWN')});
 test('repeating a sentence cannot manufacture the sixty-second gate',()=>{const c=fixture('Tôi có trải nghiệm công việc tương tự nhưng cần hỏi rõ kỳ vọng. '.repeat(40));const r=selectConversation(c,'SERIOUS',at);expect(r.status).toBe('INSUFFICIENT_CONTENT');expect(r.comments[0].reasons).toContain('INTERNAL_REPETITION_NOT_DURATION_MATERIAL')});
 test('short replies are not padded, source UNKNOWN stays unknown',()=>{const c=fixture('Tôi không đồng ý vì công việc khác nhau.');c.root.itemType='UNKNOWN';const r=selectConversation(c,'SERIOUS',at);expect(r.status).not.toBe('READY_FOR_EDITORIAL_REVIEW');expect(r.rootType).toBe('UNKNOWN');expect(r.projectProposal).toBeNull()});
 test('exact/near duplicate roots are retained with explicit duplicate reference',()=>{const c=fixture(),d=structuredClone(c);d.root.id='ROOT2';d.root.url=d.root.url.replace('/ROOT','/ROOT2');d.replies=[];const r=rankConversations([c,d],'SERIOUS',at);expect(r.ranked).toHaveLength(2);expect(r.ranked.find(x=>x.sourceUrl===d.root.url)?.reasons.some(x=>x.startsWith('DUPLICATE_ROOT_OF'))).toBe(true)});
 test('FUNNY/SERIOUS profiles differ without activating legacy workflows',()=>{const c=fixture();expect(selectConversation(c,'FUNNY',at).breakdown).not.toEqual(selectConversation(c,'SERIOUS',at).breakdown)});
 test('separates discovery and enrichment budgets and rejects malformed requests',()=>{expect(()=>qualityRequest({requestId:'x',style:'SERIOUS',topic:'WORK',keywords:['a'],maxPosts:51,maxRunMs:30000})).toThrow('QUALITY_INVALID_REQUEST');expect(()=>qualityRequest({requestId:'x',style:'SERIOUS',topic:'WORK',keywords:['a'],maxPosts:30,maxEnrich:11,maxRunMs:30000})).toThrow('QUALITY_INVALID_REQUEST');expect(qualityRequest({requestId:'x',style:'SERIOUS',topic:'WORK',keywords:['a'],maxPosts:30,maxEnrich:10,priority:'HOT',minInteractions:5,maxRunMs:3600000})).toMatchObject({maxPosts:30,maxEnrich:10,priority:'HOT',minInteractions:5})});
 test('arbitrary search request has no implicit WORK taxonomy',()=>{expect(contentSearchRequest({requestId:'search-1',query:'trường giang',limit:20,priority:'BALANCED',minInteractions:0,maxRunMs:120000})).toEqual({requestId:'search-1',query:'trường giang',limit:20,priority:'BALANCED',minInteractions:0,maxRunMs:120000});expect(contentSearchRequest({requestId:'search-2',query:'concert',limit:10} as any).query).toBe('concert')});
 test('search-only uses the exact user query, filters unrelated cards, and never enriches',async()=>{const data=new DataEngine(new DataStore(await mkdtemp(path.join(os.tmpdir(),'quality-search-')))),related=fixture(),unrelated=structuredClone(related),queries:string[]=[];related.root.originalText='Trường Giang chia sẻ câu chuyện mới cùng khán giả';unrelated.root.id='OTHER';unrelated.root.url='https://www.threads.com/@other/post/OTHER';unrelated.root.author={handle:'other',name:null};unrelated.root.originalText='Đồng nghiệp trong công ty trao đổi về công việc';let enrichCalls=0;const provider={execution:'SYNTHETIC' as const,discover:async(query:string)=>{queries.push(query);return[{url:related.root.url,observedOrder:0,post:related.root},{url:unrelated.root.url,observedOrder:1,post:unrelated.root}]},enrich:async()=>{enrichCalls++;return related}},engine=new ContentDiscovery(data,provider),run=await engine.search({requestId:'truong-giang',query:'trường giang',limit:10,priority:'BALANCED',minInteractions:0,maxRunMs:60000});expect(queries).toEqual(['trường giang']);expect(enrichCalls).toBe(0);expect(run.results.map(x=>x.url)).toEqual([related.root.url]);expect(run.results[0].relevanceMatchedTerms).toEqual(expect.arrayContaining(['trường','giang']));expect((await engine.listSearches())[0]).toMatchObject({results:1,collected:0})});
 test('concert and công việc searches are forwarded unchanged without WORK expansion',async()=>{const data=new DataEngine(new DataStore(await mkdtemp(path.join(os.tmpdir(),'quality-arbitrary-search-')))),queries:string[]=[];const provider={execution:'SYNTHETIC' as const,discover:async(query:string)=>{queries.push(query);return[]},enrich:async()=>{throw Error('SEARCH_ONLY_MUST_NOT_ENRICH')}},engine=new ContentDiscovery(data,provider);await engine.search({requestId:'concert-search',query:'concert',limit:10,priority:'BALANCED',minInteractions:0,maxRunMs:60000});await engine.search({requestId:'work-search-exact',query:'công việc',limit:30,priority:'RECENT',minInteractions:0,maxRunMs:60000});expect(queries).toEqual(['concert','công việc'])});
 test('collect selected search result reuses V3 enrichment and persists idempotently',async()=>{const data=new DataEngine(new DataStore(await mkdtemp(path.join(os.tmpdir(),'quality-search-collect-')))),collection=fixture();collection.root.originalText='Kinh nghiệm công việc và lựa chọn nghề nghiệp';let enrichCalls=0;const provider={execution:'SYNTHETIC' as const,discover:async()=>[{url:collection.root.url,observedOrder:0,post:collection.root}],enrich:async()=>{enrichCalls++;return collection}},engine=new ContentDiscovery(data,provider),search=await engine.search({requestId:'work-search',query:'công việc',limit:10,priority:'BALANCED',minInteractions:0,maxRunMs:60000});expect(search.results).toHaveLength(1);const first=await engine.collectSearch(search.id,collection.root.url),second=await engine.collectSearch(search.id,collection.root.url);expect(first.collection.root.url).toBe(collection.root.url);expect(second.collection.root.url).toBe(collection.root.url);expect(enrichCalls).toBe(1);expect((await engine.getSearch(search.id)).collections).toHaveLength(1)});
 test('persistent idempotency, recovery and parameter conflict do not duplicate enrichment',async()=>{const store=new DataStore(await mkdtemp(path.join(os.tmpdir(),'quality-test-'))),data=new DataEngine(store),c=fixture();let calls=0,fail=true;const provider={execution:'SYNTHETIC' as const,discover:async(_keyword:string,audit?:any)=>{audit?.({url:c.root.url,stage:'DISCOVERY',requests:1,navigations:1,scrolls:0,elapsedMs:1,minimumAvailableMiB:900,outcome:'COMPLETED'});return[{url:c.root.url,observedOrder:0,post:c.root}]},enrich:async()=>{calls++;if(fail)throw Error('TEST_INTERRUPTION');return c}},request={requestId:'test',style:'SERIOUS',topic:'WORK',keywords:['công việc'],maxPosts:30,maxEnrich:10,priority:'HOT' as const,minInteractions:0,maxRunMs:60000};const e=new ContentDiscovery(data,provider),first=await e.start(request);expect(first.status).toBe('PARTIAL');expect(first.accessAudits).toHaveLength(1);fail=false;const resumed=await new ContentDiscovery(data,provider).resume(first.id);expect(resumed.status).toBe('COMPLETED');expect(resumed.collections).toHaveLength(1);await e.start(request);expect(calls).toBe(2);await expect(e.start({...request,style:'FUNNY'})).rejects.toThrow('QUALITY_IDEMPOTENCY_CONFLICT');expect((await e.get(first.id)).result?.topCandidates).toHaveLength(1);expect(await data.store.read('production-jobs/'+first.id+'.json')).toBeNull()});
 test('DATA01/Gold import remains unreviewed and replay-safe',async()=>{const data=new DataEngine(new DataStore(await mkdtemp(path.join(os.tmpdir(),'quality-import-')))),c=capture(fixture()),provider={execution:'SYNTHETIC' as const,discover:async()=>[{url:c.root.url,observedOrder:0,post:c.root}],enrich:async()=>c},e=new ContentDiscovery(data,provider),req={requestId:'import',style:'SERIOUS',topic:'WORK',keywords:['công việc'],maxPosts:1,maxRunMs:60000};const r=await e.start(req);expect(r.status).toBe('COMPLETED');expect(r.imports).toHaveLength(1);const catalog=await data.catalog();expect(catalog.total).toBe(1);expect(catalog.reviewSummary.accepted).toBe(0);await e.start(req);expect((await data.catalog()).total).toBe(1);const changed=await e.get(r.id);changed.collections[0].root.originalText+='tamper';await data.store.write('content-quality-runs/'+r.id+'.json',changed);await expect(e.get(r.id)).rejects.toThrow('QUALITY_CAPTURE_INTEGRITY')});
 test('selects exact-root THREAD_UI_CONFIRMED without fabricating parentId, and rejects wrong-root, recommendation, and UNKNOWN', () => {
   const c = fixture('Tôi chia sẻ kinh nghiệm thực tế về quản lý thời gian làm việc rõ ràng.');
   const confirmedUrl = 'https://www.threads.com/@member/post/CONF1';
   const wrongRootUrl = 'https://www.threads.com/@wrong/post/WRONG1';
   const recUrl = 'https://www.threads.com/@rec/post/REC1';
   const unkUrl = 'https://www.threads.com/@unk/post/UNK1';
   const body = 'Kinh nghiệm làm việc tại công ty cho thấy nếu trao đổi rõ ràng với quản lý về thời gian làm việc thì hiệu quả cao hơn nhiều.';
   c.observedCards = [
     { text: body, bodyText: body, author: 'member', handle: 'member', avatar: null, createdAt: at, type: 'UNKNOWN', parentReference: null, media: [], likeCount: 5, replyCount: null, repostCount: null, shareCount: null, provenance: { text: 'test' }, url: confirmedUrl },
     { text: body + ' khác', bodyText: body + ' khác', author: 'wrong', handle: 'wrong', avatar: null, createdAt: at, type: 'UNKNOWN', parentReference: null, media: [], likeCount: 5, replyCount: null, repostCount: null, shareCount: null, provenance: { text: 'test' }, url: wrongRootUrl },
     { text: body + ' đề xuất', bodyText: body + ' đề xuất', author: 'rec', handle: 'rec', avatar: null, createdAt: at, type: 'UNKNOWN', parentReference: null, media: [], likeCount: 5, replyCount: null, repostCount: null, shareCount: null, provenance: { text: 'test' }, url: recUrl },
     { text: body + ' chưa rõ', bodyText: body + ' chưa rõ', author: 'unk', handle: 'unk', avatar: null, createdAt: at, type: 'UNKNOWN', parentReference: null, media: [], likeCount: 5, replyCount: null, repostCount: null, shareCount: null, provenance: { text: 'test' }, url: unkUrl },
   ];
   c.membershipEvidence = [
     { rootId: c.root.id, subjectId: 'CONF1', status: 'THREAD_UI_CONFIRMED', evidenceType: 'STRUCTURED_TARGET_CONVERSATION_BRANCH', sourceActionId: null, containerReference: '/data/media/text_post_app_info/direct_replies/edges/0/node', observedAt: at },
     { rootId: 'WRONG_ROOT_ID', subjectId: 'WRONG1', status: 'THREAD_UI_CONFIRMED', evidenceType: 'STRUCTURED_TARGET_CONVERSATION_BRANCH', sourceActionId: null, containerReference: '/data/media/text_post_app_info/direct_replies/edges/0/node', observedAt: at },
     { rootId: c.root.id, subjectId: 'REC1', status: 'THREAD_UI_CONFIRMED', evidenceType: 'STRUCTURED_TARGET_CONVERSATION_BRANCH', sourceActionId: null, containerReference: null, observedAt: at },
     { rootId: c.root.id, subjectId: 'REC1', status: 'RECOMMENDED_POST', evidenceType: 'STRUCTURED_RELATED_COLLECTION', sourceActionId: null, containerReference: null, observedAt: at },
     { rootId: c.root.id, subjectId: 'UNK1', status: 'UNKNOWN', evidenceType: 'NO_EXPLICIT_CONVERSATION_SURFACE_EVIDENCE', sourceActionId: null, containerReference: null, observedAt: at },
   ];
   const r = selectConversation(c, 'SERIOUS', at);
   const conf = r.comments.find((x) => x.id === 'CONF1')!;
   const wrong = r.comments.find((x) => x.id === 'WRONG1')!;
   const rec = r.comments.find((x) => x.id === 'REC1')!;
   const unk = r.comments.find((x) => x.id === 'UNK1')!;
   expect(conf.selected).toBe(true);
   expect(conf.parentId).toBeNull();
   expect(conf.relationship).toBe('OBSERVED_ON_TARGET_PAGE');
   expect(conf.context.reasons).toContain('THREAD_UI_CONFIRMED_NOT_DIRECT_REPLY');
   expect(wrong.selected).toBe(false);
   expect(wrong.context.classification).toBe('UNKNOWN');
   expect(rec.selected).toBe(false);
   expect(rec.context.classification).toBe('RELATED_OR_RECOMMENDED');
   expect(unk.selected).toBe(false);
   expect(unk.context.classification).toBe('UNKNOWN');
   expect(r.confirmedConversationMembers).toBe(1);
   expect(r.verifiedDirectReplies).toBe(1);
   expect(r.verifiedNestedReplies).toBe(0);
 });
 test('isolates single-root failures while preserving completed collections and honoring resource stops', async () => {
   const store = new DataStore(await mkdtemp(path.join(os.tmpdir(), 'quality-iso-'))),
     data = new DataEngine(store),
     c1 = fixture(),
     c2 = fixture(),
     c3 = fixture();
   c2.root.id = 'ROOT2';
   c2.root.url = 'https://www.threads.com/@two/post/ROOT2';
   c2.root.author = { handle: 'two', name: null };
   c3.root.id = 'ROOT3';
   c3.root.url = 'https://www.threads.com/@three/post/ROOT3';
   c3.root.author = { handle: 'three', name: null };
   const provider = {
     execution: 'SYNTHETIC' as const,
     discover: async () => [
       { url: c1.root.url, observedOrder: 0, post: c1.root },
       { url: c2.root.url, observedOrder: 1, post: c2.root },
       { url: c3.root.url, observedOrder: 2, post: c3.root },
     ],
     enrich: async (url: string) => {
       if (url === c1.root.url) return c1;
       if (url === c2.root.url) throw Error('CONVERSATION_EXACT_ROOT_BODY_UNVERIFIED');
       throw Error('CONVERSATION_RESOURCE_GUARD_STOP_PHYSICAL');
     },
   };
   const e = new ContentDiscovery(data, provider);
   const run = await e.start({
     requestId: 'iso-1',
     style: 'SERIOUS',
     topic: 'WORK',
     keywords: ['công việc'],
     maxPosts: 5,
     maxEnrich: 3,
     priority: 'BALANCED',
     minInteractions: 0,
     maxRunMs: 60000,
   });
   expect(run.status).toBe('BLOCKED');
   expect(run.collections).toHaveLength(1);
   expect(run.collections[0].root.url).toBe(c1.root.url);
   expect(run.errors).toEqual(
     expect.arrayContaining([
       'ROOT_SKIPPED_CONVERSATION_EXACT_ROOT_BODY_UNVERIFIED',
       'CONVERSATION_RESOURCE_GUARD_STOP_PHYSICAL',
     ]),
   );
   expect(run.result?.ranked).toHaveLength(1);
 });
 test('createConversationDraft is idempotent for same revision/request without duplicating sessions or mutating originalText', async () => {
   const dir = await mkdtemp(path.join(os.tmpdir(), 'quality-draft-idem-'));
   const studio = new StudioService({} as any);
   Object.assign(studio, { root: dir });
   const c = fixture();
   const review = {
     schemaVersion: 'threads-data/1' as const,
     collectionId: 'col-idem-1',
     revision: 0,
     selectedReplyIds: [c.replies[0].id],
     selectedObservedUrls: [] as string[],
     replyLabels: {},
     decision: 'NEEDS_REVIEW' as const,
     reason: 'TEST',
     history: [],
   };
   const first = await studio.createConversationDraft(c, review, 'draft-req-1');
   const second = await studio.createConversationDraft(c, review, 'draft-req-1');
   const third = await studio.createConversationDraft(c, review);
   expect(second.id).toBe(first.id);
   expect(third.id).toBe(first.id);
   expect(await studio.list()).toHaveLength(1);
   expect(first.items[0].originalText).toBe(c.root.originalText);
   expect(first.project.audioAssets).toEqual([]);
   const updated = await studio.createConversationDraft(
     c,
     { ...review, revision: 1, selectedReplyIds: [] },
     'draft-req-2',
   );
   expect(updated.id).not.toBe(first.id);
   expect(await studio.list()).toHaveLength(2);
 });
 test('ContentQualityController preserves 403 Forbidden on unapproved LIVE search/collect', async () => {
   const prev = process.env.STUDIO_DATA_QUALITY_LIVE_ENABLED;
   process.env.STUDIO_DATA_QUALITY_LIVE_ENABLED = '0';
   try {
     const data = new DataEngine(
       new DataStore(await mkdtemp(path.join(os.tmpdir(), 'quality-ctrl-'))),
     );
     const service = new ContentQualityService(
       { engine: data, studio: { withControlledCollection: (fn: any) => fn() } } as any,
       { engine: {} } as any,
     );
     const controller = new ContentQualityController(service);
     await expect(
       controller.startSearch({ requestId: 'r1', query: 'trường giang', liveApproved: true }),
     ).rejects.toBeInstanceOf(ForbiddenException);
     await expect(
       controller.collect('a'.repeat(64), { url: 'https://www.threads.com/@a/post/1', liveApproved: true }),
     ).rejects.toBeInstanceOf(ForbiddenException);
   } finally {
     if (prev === undefined) delete process.env.STUDIO_DATA_QUALITY_LIVE_ENABLED;
     else process.env.STUDIO_DATA_QUALITY_LIVE_ENABLED = prev;
   }
 });
});

test('a later batch skips known root IDs before enrichment and counts new attempts durably',async()=>{
  const dir=await mkdtemp(path.join(os.tmpdir(),'quality-pilot-roots-'));
  const old=fixture(), fresh=structuredClone(old);
  fresh.root.id='FRESH'; fresh.root.url='https://www.threads.com/@fresh/post/FRESH';
  fresh.root.author={handle:'fresh',name:null};
  const calls:string[]=[];
  const e=new ContentDiscovery(new DataEngine(new DataStore(dir)),{
    execution:'SYNTHETIC',
    discover:async()=>[old,fresh].map((c,observedOrder)=>({url:c.root.url,observedOrder,post:c.root})),
    enrich:async url=>{calls.push(url);return fresh;},
  });
  const request={requestId:'later-batch',style:'SERIOUS',topic:'công việc',keywords:['công việc'],maxPosts:10,maxEnrich:1,
    maxRunMs:60000,excludeRootIds:[old.root.id]};
  const run=await e.start(request);
  expect(run.candidates.map(row=>row.url)).toEqual([fresh.root.url]);
  expect(calls).toEqual([fresh.root.url]);
  expect((await e.get(run.id)).attemptedRootIds).toEqual([fresh.root.id]);
  await e.start(request);
  expect(calls).toHaveLength(1);
});

test('promotional evidence distinguishes advertiser intent from describing a recruitment experience',()=>{
  expect(promotionalIntent('CÔNG TY ĐANG TUYỂN\nVị trí: trực quầy\nYêu cầu: tiếng Anh\nLương: 10 triệu\nCa sáng 8h–12h.'))
    .toBe('RECRUITMENT_SOLICITATION');
  expect(promotionalIntent('Sau buổi phỏng vấn chị kể công ty tuyển người thế nào, mức lương và ca sáng có phù hợp không.'))
    .toBeNull();
  expect(promotionalIntent('Tuyển nhân viên ca làm tối, lương từ mười triệu. Gửi CV cho mình để ứng tuyển.'))
    .toBe('RECRUITMENT_SOLICITATION');
  expect(promotionalIntent('Ai cần link khóa học thì inbox cho mình để nhận tài liệu.'))
    .toBe('CONTACT_SOLICITATION');
  expect(promotionalIntent('Tôi đã từng đi tuyển dụng và hỏi mức lương. Họ bảo mình gửi CV cho họ.'))
    .toBeNull();
});

test('substantive promotion remains useful but ranks below independent advice',()=>{
  const advice='Bạn nên xin mô tả công việc bằng văn bản vì khi thử việc rất dễ bị đổi nhiệm vụ.';
  const mixed=advice+' Mình có khóa học phỏng vấn, ai quan tâm thì nhắn tin cho mình nhé.';
  expect(classifyReplyPromotion(advice)).toBe('NONE');
  expect(classifyReplyPromotion(mixed)).toBe('MIXED');
  expect(classifyReplyPromotion('Mình có khóa học phỏng vấn, ai quan tâm thì nhắn tin cho mình nhé.')).toBe('ADVERTISEMENT');
  expect(diversityAwareOrder([
    {id:'mixed',displayText:mixed,author:'a',score:100,mixedPromotion:true},
    {id:'advice',displayText:advice,author:'b',score:20},
  ]).map(row=>row.id)).toEqual(['advice','mixed']);
});

test.each([
  ['ĐÀO TẠO CHẾ TÁC dành cho người mới\n◆ Kỹ thuật: chọn vật liệu và đúc khuôn\n◆ Thực hành: đánh bóng bề mặt\n📍 Phố X | 📞 0900.111.222','ADVERTISEMENT'],
  ['DỊCH VỤ TƯ VẤN dành cho khách hàng mới\nGói cơ bản: xem hồ sơ\nGói nâng cao: hướng dẫn thực hành\nĐặt lịch qua Zalo.','ADVERTISEMENT'],
  ['Khóa học bên mình cam kết đầu ra nhé, quan tâm ib.','ADVERTISEMENT'],
  ['Mình từng học ở phố X, mất ba tháng mới biết chọn dụng cụ. Đừng chỉ nhìn học phí vì các lớp ngắn thường không có thời gian thực hành.','NONE'],
  ['Bạn nên thử trang điểm trên vài tông da khác nhau vì kỹ thuật lên màu không giống lúc tập ở nhà. Em có thể tham khảo cô này nhé. Cô dạy một kèm một.','MIXED'],
])('classifies commercial intent independently of contact and course vocabulary (%s)',(body,classification)=>{
  expect(classifyReplyPromotion(body)).toBe(classification);
});


test('browser discovery configures global search or optional feed URLs without internal grant references',()=>{
  const env=jest.replaceProperty(process,'env',{STUDIO_DISCOVERY_PROVIDER:'THREADS_PUBLIC_BROWSER'});
  try {
    const {engine}=new ContentQualityService({engine:{}} as any,undefined);
    expect(engine.authorizedSearch).toBe(false);
    process.env.STUDIO_CONTENT_FIRST_BROWSER_SEARCH='1';
    expect(engine.authorizedSearch).toBe(true);
    expect(engine.authorizedFeeds).toEqual([]);

    process.env.STUDIO_CONTENT_FIRST_AUTHORIZED_SEARCH='1';
    process.env.STUDIO_CONTENT_FIRST_BROWSER_SEARCH='0';
    expect(engine.authorizedSearch).toBe(false);
    delete process.env.STUDIO_CONTENT_FIRST_BROWSER_SEARCH;
    expect(engine.authorizedSearch).toBe(true);

    process.env.STUDIO_CONTENT_FIRST_AUTHORIZED_FEEDS='https://www.threads.com/@example';
    expect(engine.authorizedFeeds).toEqual(['https://www.threads.com/@example']);
    process.env.STUDIO_CONTENT_FIRST_AUTHORIZED_FEEDS='https://www.threads.com/login';
    expect(engine.authorizedFeeds).toEqual([]);
  } finally {
    env.restore();
  }
});

test('authorized feed discovery uses exact enrollment, durable identity and historical exclusions without topic search',async()=>{
  const data=new DataEngine(new DataStore(await mkdtemp(path.join(os.tmpdir(),'quality-authorized-feed-'))));
  const c=fixture(), feedUrl='https://www.threads.com/@test', other='https://www.threads.com/@another';
  let allowed:string[]=[];
  const provider={
    execution:'SYNTHETIC' as const,
    authorizedFeeds:()=>allowed,
    discover:jest.fn(async()=>{throw Error('UNEXPECTED_TOPIC_SEARCH')}),
    discoverFeed:jest.fn(async()=>[
      {url:'https://www.threads.com/@test/post/OLD',observedOrder:0,post:null},
      {url:c.root.url,observedOrder:1,post:c.root},
    ]),
    enrich:jest.fn(async()=>c),
  };
  const req={requestId:'feed-run',style:'SERIOUS',topic:'Khám phá Threads',feedUrl,keywords:[],
    excludeRootIds:['OLD'],maxPosts:2,maxEnrich:1,maxRunMs:60_000};
  const engine=new ContentDiscovery(data,provider);
  await expect(engine.start(req)).rejects.toThrow('CONTENT_FIRST_AUTHORIZED_SOURCE_REQUIRED');
  expect(provider.discoverFeed).not.toHaveBeenCalled();
  allowed=[feedUrl,other];
  const run=await engine.start(req);
  expect(run.status).toBe('COMPLETED');
  expect(run.request).toMatchObject({feedUrl,keywords:[]});
  expect(run.attemptedRootIds).toEqual([c.root.id]);
  expect(run.result?.ranked[0].sourceUrl).toBe(c.root.url);
  expect(provider.discover).not.toHaveBeenCalled();
  expect(provider.enrich).toHaveBeenCalledTimes(1);
  await expect(engine.start({...req,feedUrl:other})).rejects.toThrow('QUALITY_IDEMPOTENCY_CONFLICT');
  const stored=await new ContentDiscovery(data,provider).get(run.id);
  expect(stored.request.feedUrl).toBe(feedUrl);
});


test('public feed identity is confined to exact home or profile addresses',()=>{
  expect(canonicalPublicFeed('https://threads.com')).toBe('https://www.threads.com/');
  expect(canonicalPublicFeed('https://threads.com/@Allowed.Profile/')).toBe('https://www.threads.com/@allowed.profile');
  for(const url of ['http://threads.com/','https://threads.com.evil/','https://user@threads.com/',
    'https://threads.com/search?q=test','https://threads.com/@allowed/post/ROOT',
    'https://threads.com/@allowed?token=private','https://threads.com/login','https://threads.com/@allowed/media']){
    expect(canonicalPublicFeed(url)).toBeNull();
  }
});

test('a feed checkpoint cannot resume collection after authorization is removed',async()=>{
  const data=new DataEngine(new DataStore(await mkdtemp(path.join(os.tmpdir(),'quality-feed-resume-'))));
  const c=fixture(), feedUrl='https://www.threads.com/@test';
  let allowed=[feedUrl];
  const enrich=jest.fn<()=>Promise<typeof c>>().mockRejectedValueOnce(Error('INTERRUPTED')).mockResolvedValue(c);
  const provider={execution:'SYNTHETIC' as const,authorizedFeeds:()=>allowed,
    discover:jest.fn(async()=>[]),discoverFeed:jest.fn(async()=>[{url:c.root.url,observedOrder:0,post:c.root}]),enrich};
  const first=await new ContentDiscovery(data,provider).start({requestId:'feed-resumable',style:'SERIOUS',
    topic:'Khám phá Threads',feedUrl,keywords:[],maxPosts:1,maxRunMs:60_000});
  expect(first.status).toBe('PARTIAL');
  allowed=[];
  const restarted=new ContentDiscovery(data,provider);
  await expect(restarted.resume(first.id)).rejects.toThrow('CONTENT_FIRST_AUTHORIZED_SOURCE_REQUIRED');
  expect(enrich).toHaveBeenCalledTimes(1);
  allowed=[feedUrl];
  expect((await restarted.resume(first.id)).status).toBe('COMPLETED');
  expect(provider.discoverFeed).toHaveBeenCalledTimes(1);
});


test('filters a known advertisement before enrichment and exposes each saved collection before moving on',async()=>{
  const data=new DataEngine(new DataStore(await mkdtemp(path.join(os.tmpdir(),'quality-streamed-capture-'))));
  const fixtureRoot=fixture();
  fixtureRoot.root.engagement.replies=27;
  const ad={...fixtureRoot.root,id:'OFFER',url:'https://www.threads.com/@shop/post/OFFER',
    originalText:'Inbox Zalo 0901234567 để nhận giá chỉ hôm nay, sale và miễn ship.'};
  const feedUrl='https://www.threads.com/@test';
  const enrich=jest.fn(async (url:string,_audit?:unknown,_budget?:unknown)=>{
    if(url!==fixtureRoot.root.url)throw Error('ADVERTISEMENT_SHOULD_NOT_ENRICH');
    return fixtureRoot;
  });
  const engine=new ContentDiscovery(data,{execution:'SYNTHETIC',authorizedFeeds:()=>[feedUrl],discover:async()=>[],
    discoverFeed:async()=>[ad,fixtureRoot.root].map((post,observedOrder)=>({url:post.url,post,observedOrder})),enrich});
  const committed:string[]=[];
  const run=await engine.start({requestId:'durable-capture',style:'SERIOUS',topic:'Khám phá Threads',feedUrl,keywords:[],
    maxPosts:2,maxEnrich:2,maxRunMs:60000,collectionBudget:DEEP_CONVERSATION_BUDGET}, {
      collectionSaved:async (run,collection)=>{
        expect((await engine.get(run.id)).collections[0].root.id).toBe(collection.root.id);
        committed.push(collection.root.id);
      },
    });
  expect(committed).toEqual([fixtureRoot.root.id]);
  expect(enrich).toHaveBeenCalledWith(fixtureRoot.root.url,expect.any(Function),
    {...DEEP_CONVERSATION_BUDGET,expandReplySupply:true});
  expect(run.attemptedRootIds).toEqual([fixtureRoot.root.id]);
  expect(enrich).toHaveBeenCalledTimes(1);
});
