import { hash, normalize, similarity, tokens } from './rules';
import { canonicalPost } from './conversation-evidence';
import { selectedReplies, estimatedDuration } from './editorial-feasibility';
import { evaluateConversation } from './conversation-quality';
import { analyzeSourceCardsV2, cleanSourceProjection } from '../studio/source-quality';
import type { PublicRecord } from '../studio/public-types';
import type { ThreadCollection } from './conversation-contracts';
import type { ContentStyle, ContentCandidate, StoryboardScene, VideoProject, MediaAsset } from '../video-pipeline/contracts';
import {classifyContext,type ContextAssessment} from '../studio/context-classification';
export interface EditorialSelection {mode?:'THREAD_DISCUSSION'|'TOPIC_COMPILATION';selectedIds?:string[]}

export const CONTENT_SELECTION = {
  version:'content-selection/5',targetSeconds:[65,90] as [number,number],minimumSeconds:60,
  maxSelectedComments:8,nearDuplicate:0.85,readingSpeed:1.3,
  profiles:{SERIOUS:{root:15,discussion:35,coherence:25,hook:10,popularity:5,topic:10},FUNNY:{root:10,discussion:35,coherence:20,hook:20,popularity:5,topic:10}},
};
const spam=(s:string)=>/(inbox|zalo|liên hệ|đặt hàng)/iu.test(s)&&/(giá chỉ|sale|ship|đơn hàng|https?:\/\/|\b0(?:[ .-]?\d){8,10}\b)/iu.test(s);
export function promotionalIntent(source:string) {
  const body=source.normalize('NFC').toLocaleLowerCase('vi');
  const hiring=/(?:tuyển dụng|tuyển (?:gấp|nhân viên|cộng tác viên|thực tập sinh|đồng đội)|cần tìm .{0,50}(?:làm|nhân viên)|\bhiring\b)/u.test(body);
  const headline=body.split(/\r?\n/u,1)[0].slice(0,140);
  const announcement=/(?:đang tuyển|cần tuyển|tuyển dụng|tuyển gấp|tuyển nhân viên|tuyển đồng đội|\bhiring)(?=[\s:!\p{S}]|$)/u.test(headline)&&
    !/(?:đã từng|tôi từng|mình từng|họ bảo|đi phỏng vấn|cho .*hỏi|kể .*chuyện)/u.test(headline);
  const jobDescription = [
    /(?:^|\n)\s*[\p{S}\p{P}\s]*(?:vị trí|chức danh|mô tả công việc|số lượng)\s*[:：]/u,
    /(?:^|\n)\s*[\p{S}\p{P}\s]*(?:yêu cầu|tiêu chí|điều kiện)\s*[:：]/u,
    /(?:lương(?: cứng| cơ bản| tháng)?\s*[:：]|\b\d+(?:[,.]\d+)?\s*(?:triệu|tr\/tháng)|hoa hồng|phúc lợi|hỗ trợ nhà ở)/u,
    /(?:ca sáng|ca tối|ca chiều|giờ làm|địa điểm làm việc|nơi làm việc|địa chỉ làm việc)/u,
    /(?:ứng tuyển|nộp hồ sơ|gửi cv|hãy nhắn|nhắn (?:e|em|mình|tôi)\b)/u,
  ].filter(signal=>signal.test(body)).length;
  const offer=/(?:mức lương|lương từ|lương cứng|thu nhập|quyền lợi|phúc lợi|ca làm|địa chỉ làm việc|ứng tuyển)/u.test(body);
  const sales=/(?:giá chỉ|giảm giá|ưu đãi|đặt hàng|mở bán|nhận đơn|đăng ký ngay)/u.test(body);
  const contact=/(?<![\p{L}\p{N}_])(?:lh|ib|inb|inbox|dm|nhắn|liên hệ|gửi cv)(?![\p{L}\p{N}_])\s*(?:cho\s+)?(?:mình|tôi|tui|em|zalo|0\d)/u.test(body);
  const roleOrAddress=/(?:làm\s+(?:nhân viên|thực tập sinh|cộng tác viên)|(?:văn phòng|địa chỉ)\s*[:：]|\b\d{1,5}\s+\p{L}+(?:\s+\p{L}+){1,4},\s*(?:phường|quận|q\.|\p{L}+\s+\p{L}+))/u.test(body);
  const indirectApply=/(?:có nhu cầu tìm việc|ai (?:muốn|cần) (?:tìm việc|đi làm)).{0,75}(?:hãy đến|về đội|ghé|hãy nhắn)/su.test(body);
  const solicitation=body.split(/[.!?;\n]+/u).some(clause=>{
    // A quoted instruction or warning is not a solicitation by the author.
    if(/(?:đừng|không nên|cảnh báo|lừa đảo|bảo mình|họ yêu cầu|họ bảo|đã từng)/u.test(clause))return false;
    return /(?:^|[\s,:])(?:inbox|ib|dm|nhắn tin|liên hệ|gửi cv|nộp hồ sơ|comment số|để lại số|ứng tuyển ngay)(?![\p{L}\p{N}_])/u.test(clause)&&
      /(?:ngay|cho mình|cho em|cho tôi|mình nhé|tư vấn|để nhận|để biết|qua zalo|ứng tuyển|tuyển|số điện thoại|\b0(?:[ .-]?\d){8,10}\b)/u.test(clause);
  });
  return (hiring&&(offer&&solicitation||indirectApply)||announcement&&jobDescription>=3||
    contact&&roleOrAddress&&!/(?:đừng|không nên|cảnh báo|họ bảo|họ yêu cầu)[^.!?;\n]{0,90}(?:ib|inbox|nhắn|liên hệ|gửi cv)/u.test(body))?'RECRUITMENT_SOLICITATION':
    sales&&solicitation?'PROMOTIONAL_SOLICITATION':
    solicitation&&/(?:ai (?:cần|muốn|quan tâm)|anh chị (?:cần|quan tâm)|để nhận (?:link|tài liệu|báo giá))/u.test(body)
      ?'CONTACT_SOLICITATION':null;
}
export function classifyReplyPromotion(text:string) {
  const body=text.normalize('NFC').toLocaleLowerCase('vi');
  const [heading,...details]=body.split(/\r?\n/u).filter(line=>line.trim());
  const catalogue=details.filter(line=>
    /^\s*(?:[\p{S}\p{P}]+\s*|\d+[.)]\s+)?[^:：\n]{3,75}[:：]\s*\S/u.test(line)).length>=2;
  const advertisedOffer=/^\s*[\p{S}\p{P}\s]*(?:đào tạo|khóa học|lớp học|chương trình|dịch vụ|gói dịch vụ|tuyển sinh)(?![\p{L}\p{N}_])/u.test(heading??'')&&
    /(?:dành cho|khai giảng|tuyển sinh|chiêu sinh|học viên|khách hàng|học phí)/u.test(body);
  const commercialContact=/(?:\b0(?:[ .-]?\d){8,10}\b|(?:hotline|zalo|đăng ký|ghi danh|đặt lịch|nhận tư vấn))/u.test(body);
  const offerCatalogue=advertisedOffer&&catalogue&&commercialContact;
  const ownedOffer=/(?:khóa học|lớp học|dịch vụ)\s+(?:bên mình|bên em|của mình|của em)\b/u.test(body)&&
    /(?:cam kết|đăng ký|ưu đãi|(?<![\p{L}\p{N}_])(?:ib|inbox)(?![\p{L}\p{N}_]))/u.test(body);
  const referral=/(?<![\p{L}\p{N}_])(?:c[oó] thể|nên|hãy)\s+tham khảo\s+(?:bạn này|người này|thầy này|cô này|chỗ này|bên này)/u.test(body)&&
    /(?:dạy|nhận học viên|mở lớp|cung cấp dịch vụ)/u.test(body);
  const clauses=body.split(
    /[.!?;\n]+|,(?=\s*(?:ai (?:cần|muốn|quan tâm)|(?:bạn|mọi người) có thể liên hệ|hãy (?:nhắn|liên hệ)))/u,
  );
  const selfPromotion=/(?:^|[\s,])(?:mình|bên mình|tôi|bên tôi|shop mình)\s+(?:đang\s+)?(?:bán|nhận tư vấn|mở lớp|có (?:khóa học|dịch vụ|lớp học)|cung cấp dịch vụ)|(?:xem|ghé|theo dõi)\s+(?:link bio|trang của mình|kênh của mình)/u;
  const directPitch=/(?:\b(?:ib|inb|inbox|dm)\s+(?:mình|tui|tôi|em)\b|(?:ủng hộ|theo dõi)\s+(?:kênh|trang|mình))/u.test(body)&&
    /(?:mô hình kinh doanh|cơ hội này|muốn thuê|dịch vụ|đang xây kênh|đăng ký)/u.test(body);
  const directHiring=/(?:bên mình|bên tôi|công ty mình)\s+(?:đang|có|cần)\s+tuyển/u.test(body)&&
    /(?:liên hệ zalo|gửi cv|gửi jd|nộp hồ sơ)/u.test(body);
  if(!offerCatalogue&&!ownedOffer&&!referral&&!spam(text)&&!promotionalIntent(text)&&!directPitch&&!directHiring&&
    !clauses.some(line=>selfPromotion.test(line)))return 'NONE' as const;
  const substantive=clauses.some(line=>{
    if(tokens(line).length<12||selfPromotion.test(line)||promotionalIntent(line)||
      /(?:^|\s)(?:ứng tuyển|tuyển dụng|inbox|inb|ib|dm|đăng ký|đặt hàng|nhắn (?:cho|tin|e|em|mình|tôi)|gửi cv|liên hệ)(?=\s|[,.:]|$)/u.test(line)||
      /^\s*(?:vị trí|lương|ca làm|yêu cầu|địa điểm|quyền lợi)\s*[:：]/u.test(line))return false;
    const viewpoint=/(?:mình|tôi|em) (?:từng|đã|gặp|thử|có thử|có nhờ|học được)|(?:nên|hãy|tốt hơn|có thể|đừng)\s+\p{L}+/u.test(line);
    // Recommendations count when their rationale can stand without the referral.
    const explanation=/(?:^|\s)(?:vì|bởi vì|để tránh|để biết|kết quả|bài học|sau khi|nhờ vậy|từ đó|nếu .+ thì|(?:cho )?nên)(?=\s|$)/u.test(line);
    return viewpoint&&explanation;
  });
  return substantive?'MIXED' as const:'ADVERTISEMENT' as const;
}
const repetitive=(s:string)=>{const clauses=s.split(/[.!?;\n]+/u).map(normalize).filter(x=>tokens(x).length>=4);return clauses.length>=4&&new Set(clauses).size/clauses.length<0.7};
export function diversityAwareOrder<T extends {id:string;displayText:string;author:string;score:number;mixedPromotion?:boolean}>(rows:T[]) {
  const remaining=[...rows],ordered:T[]=[];
  while(remaining.length){
    let best=0,bestUtility=-Infinity;
    remaining.forEach((row,index)=>{
      const overlap=ordered.length?Math.max(...ordered.map(selected=>similarity(row.displayText,selected.displayText))):0,
        authorPenalty=ordered.some(selected=>selected.author===row.author)?8:0,
        utility=row.score-overlap*45-authorPenalty;
      const preference=Number(!!remaining[best].mixedPromotion)-Number(!!row.mixedPromotion);
      if(preference>0||preference===0&&utility>bestUtility){best=index;bestUtility=utility}
    });
    ordered.push(...remaining.splice(best,1));
  }
  return ordered;
}
function record(text:string,author:string,url:string|null):PublicRecord {
  return {text,bodyText:text,author,handle:author,avatar:null,createdAt:null,type:'UNKNOWN',parentReference:null,media:[],likeCount:null,replyCount:null,repostCount:null,shareCount:null,provenance:{text:'persisted conversation observation'},...(url?{url}:{})};
}
const CONFIRMED_MEMBERSHIP_EVIDENCE_TYPES = new Set([
  'STRUCTURED_TARGET_DIRECT_REPLIES_CONTAINER',
  'STRUCTURED_TARGET_CONVERSATION_BRANCH',
  'STRUCTURED_EXPLICIT_ROOT_FIELD',
  'STRUCTURED_EXPLICIT_PARENT_FIELD',
  'STRUCTURED_SINGLETON_DIRECT_REPLY_CONTAINER',
  'EXPLICIT_DISCUSSION_REGION',
  'EXPLICIT_PUBLIC_REPLY_RELATIONSHIP',
  'EXPANDED_FROM_CONFIRMED_CONVERSATION_CONTAINER',
]);
const membershipPriority: Record<'UNKNOWN' | 'THREAD_UI_CONFIRMED' | 'RECOMMENDED_POST', number> = {
  UNKNOWN: 0,
  THREAD_UI_CONFIRMED: 1,
  RECOMMENDED_POST: 2,
};
/** Source quotes only. This planner cannot approve, persist a project, synthesize or render. */
export function selectConversation(c:ThreadCollection,style:ContentStyle,asOf:string,topicTerms:string[]=[],editorial:EditorialSelection={}){
  const mode=editorial.mode??'THREAD_DISCUSSION';
  if(!['THREAD_DISCUSSION','TOPIC_COMPILATION'].includes(mode)||editorial.selectedIds&&(!Array.isArray(editorial.selectedIds)||new Set(editorial.selectedIds).size!==editorial.selectedIds.length||editorial.selectedIds.length>CONTENT_SELECTION.maxSelectedComments))throw Error('QUALITY_INVALID_EDITORIAL_SELECTION');
  const identity=canonicalPost(c.root.url);
  if(!identity||identity.id!==c.root.id||identity.handle!==c.root.author.handle)throw Error('QUALITY_ROOT_IDENTITY_MISMATCH');
  const capture=c.sourceCapture;
  if(capture&&(canonicalPost(capture.canonicalUrl)?.url!==identity.url||capture.matchedTargetId!==identity.id||!['DOM_PERMALINK','PUBLIC_CANONICAL_METADATA'].includes(capture.matchMethod??'')))throw Error('QUALITY_CAPTURE_IDENTITY_MISMATCH');
  const rootRecord=capture?.records[0]??{...record(c.root.originalText,c.root.author.handle,c.root.url),type:c.root.itemType??'UNKNOWN',createdAt:c.root.publishedAt,topic:c.root.topic,likeCount:c.root.engagement.likes,replyCount:c.root.engagement.replies,repostCount:c.root.engagement.reposts,shareCount:c.root.engagement.shares,media:(c.root.attachments??[]).map(a=>({url:a.sourceUrl,kind:'IMAGE' as const}))};
  if(rootRecord.handle&&rootRecord.handle.replace(/^@/,'')!==identity.handle)throw Error('QUALITY_CAPTURE_AUTHOR_MISMATCH');
  const rootText=cleanSourceProjection(rootRecord).text;
  const imageNarration=(c.root.imageNarration??[]).filter(x=>['USER','AGENT_VISUAL'].includes(x.reviewer??'')&&x.text.trim()&&c.root.attachments?.some(a=>a.sha256===x.imageHash&&a.status==='DOWNLOADED'));
  const rootNarration=[rootText,...imageNarration.map(x=>x.text)].filter(Boolean).join('\n\n');
  // Strict exact-root membership index: wrong-root evidence is ignored; RECOMMENDED_POST wins conflicts.
  const membershipBySubject=new Map<string,NonNullable<ThreadCollection['membershipEvidence']>[number]>();
  for(const row of c.membershipEvidence??[]){
    if(row.rootId!==identity.id)continue;
    const prev=membershipBySubject.get(row.subjectId);
    if(!prev||membershipPriority[row.status]>membershipPriority[prev.status])membershipBySubject.set(row.subjectId,row);
  }
  const observed=(capture?.contextCandidates??[]).filter(r=>canonicalPost(r.url)?.url!==identity.url);
  const observedUrls=new Set(observed.map(r=>canonicalPost(r.url)?.url).filter(Boolean));
  for(const u of c.unverified)if(u.observation?.level==='OBSERVED_ON_TARGET_PAGE'&&canonicalPost(u.observation.targetUrl)?.url===identity.url){const url=canonicalPost(u.url)?.url;if(url)observedUrls.add(url)}
  for(const card of c.observedCards??[]){
    const own=canonicalPost(card.url);
    if(own&&own.url!==identity.url)observedUrls.add(own.url);
  }
  const records=[...observed];
  for(const r of c.replies)if(!records.some(x=>canonicalPost(x.url)?.id===r.id))records.push({...record(r.originalText,r.author.handle,r.url),type:'COMMENT',likeCount:r.engagement.likes,replyCount:r.engagement.replies,repostCount:r.engagement.reposts,shareCount:r.engagement.shares,fields:Object.fromEntries(Object.entries(r.engagement).map(([key,value])=>[({likes:'likeCount',replies:'replyCount',reposts:'repostCount',shares:'shareCount'} as Record<string,string>)[key],{value,status:value===null?'UNAVAILABLE' as const:'AVAILABLE' as const,raw:null,source:'Persisted verified reply engagement observation'}]))});
  for(const card of c.observedCards??[]){const own=canonicalPost(card.url);if(own&&own.url!==identity.url&&!records.some(x=>canonicalPost(x.url)?.url===own.url))records.push(card);}
  for(const u of c.unverified){const own=canonicalPost(u.url);if(own&&own.url!==identity.url&&!records.some(x=>canonicalPost(x.url)?.url===own.url))records.push({...record(u.observation?.originalText??'',u.observation?.author.handle??own.handle,u.url),contextEvidence:u.observation?.contextEvidence});}
  const q=analyzeSourceCardsV2(records,rootNarration,style),seen=new Set<string>();
  const comments=records.map((raw,n)=>{
    const own=canonicalPost(raw.url),text=cleanSourceProjection(raw).text,key=normalize(text),reasons=[...q[n].reasons];
    let verified=false,parentId:string|null=null;
    if(own&&c.replies.some(r=>r.id===own.id)){try{const r=selectedReplies(c,[own.id])[0];verified=true;parentId=r.parentId}catch{reasons.push('INVALID_PARENT_EVIDENCE')}}
    const duplicate=!!key&&(seen.has(key)||key===normalize(rootText))||q[n].duplicateOf!==null||q[n].nearDuplicateOf!==null;seen.add(key);
    const hasMedia=!!raw.media?.length,words=tokens(text),shortArgument=words.length>=4&&q[n].lexicalOverlap>0&&/(không|nhưng|vì|nên)/iu.test(text);
    const promotion=style==='SERIOUS'?classifyReplyPromotion(text):spam(text)?'ADVERTISEMENT':'NONE';
    const low=(!words.length||words.length<5)&&!hasMedia&&!shortArgument,advertisement=promotion==='ADVERTISEMENT';
    const membership=own?membershipBySubject.get(own.id):undefined;
    const domContext=verified?null:classifyContext(raw,identity.url);
    const recommendedContamination=membership?.status==='RECOMMENDED_POST'||domContext?.classification==='RELATED_OR_RECOMMENDED';
    const exactRootConfirmed=!verified&&!recommendedContamination&&membership?.status==='THREAD_UI_CONFIRMED'&&membership.rootId===identity.id&&CONFIRMED_MEMBERSHIP_EVIDENCE_TYPES.has(membership.evidenceType);
    const relationship=verified?'PARENT_VERIFIED' as const:observedUrls.has(own?.url)?'OBSERVED_ON_TARGET_PAGE' as const:'UNKNOWN' as const;
    const context:ContextAssessment=verified
      ?{version:'context-classification/1',classification:'PARENT_VERIFIED',basis:'VALIDATED_PARENT_CHAIN',reasons:['VALIDATED_EXACT_ROOT_PARENT_CHAIN'],parentId,manualDraftAllowed:true}
      :recommendedContamination
        ?{version:'context-classification/1',classification:'RELATED_OR_RECOMMENDED',basis:membership?.status==='RECOMMENDED_POST'?'EXACT_ROOT_CONVERSATION_MEMBERSHIP':domContext!.basis,reasons:[...new Set([...(domContext?.reasons??[]),...(membership?.status==='RECOMMENDED_POST'?['STRUCTURED_RECOMMENDED_POST_EXCLUDED',membership.evidenceType]:[])])],parentId:null,manualDraftAllowed:true}
        :exactRootConfirmed
          ?{version:'context-classification/1',classification:'OBSERVED_RELATIONSHIP_UNVERIFIED',basis:'EXACT_ROOT_CONVERSATION_MEMBERSHIP',reasons:['THREAD_UI_CONFIRMED_EXACT_ROOT','THREAD_UI_CONFIRMED_NOT_DIRECT_REPLY','DIRECT_PARENT_NOT_PROVEN',membership!.evidenceType],parentId:null,manualDraftAllowed:true}
          :domContext!;
    const membershipStatus=verified?'THREAD_UI_CONFIRMED' as const:recommendedContamination?'RECOMMENDED_POST' as const:exactRootConfirmed?'THREAD_UI_CONFIRMED' as const:(membership?.status??'UNKNOWN' as const);
    reasons.push(...context.reasons);
    const authorMatches=!raw.handle||raw.handle.replace(/^@/,'')===own?.handle;
    const useful=!duplicate&&!low&&!advertisement&&!repetitive(text)&&!!own&&authorMatches&&relationship!=='UNKNOWN';
    if(!authorMatches)reasons.push('SOURCE_AUTHOR_IDENTITY_MISMATCH');
    if(repetitive(text))reasons.push('INTERNAL_REPETITION_NOT_DURATION_MATERIAL');
    if(duplicate)reasons.push('DUPLICATE');if(advertisement)reasons.push('COMMERCIAL_CALL_TO_ACTION');if(low)reasons.push('LOW_INFORMATION');
    if(promotion==='MIXED')reasons.push('MIXED_PROMOTION_LOWER_PRIORITY');
    if(hasMedia)reasons.push('MEDIA_CONTENT_NOT_TRANSCRIBED_NOT_COUNTED_IN_DURATION');
    if(!verified)reasons.push('OBSERVED_CONTEXT_NOT_A_VERIFIED_REPLY');
    return {id:own?.id??hash({url:raw.url,text,author:raw.author}),url:own?.url??null,author:raw.author,originalText:raw.text,displayText:text,raw,
      parentId,relationship,membershipStatus,membershipEvidenceType:membership?.evidenceType??null,context,
      score:useful?q[n].score+(shortArgument?10:0):0,useful,relevance:q[n].lexicalOverlap,reasons,mixedPromotion:promotion==='MIXED',
      engagement:q[n].engagement,selected:false};
  });
  const suggestions=comments.filter(x=>x.useful&&(x.relevance>0||x.raw.media.length>0||(x.relationship==='PARENT_VERIFIED'&&tokens(x.displayText).length>=12&&(x.reasons.includes('MULTI_CLAUSE_REASONING_SIGNAL')||x.score>=15)))).sort((a,b)=>b.score-a.score||a.id.localeCompare(b.id));
  let eligible=suggestions.filter(x=>mode==='TOPIC_COMPILATION'||['PARENT_VERIFIED','OBSERVED_RELATIONSHIP_UNVERIFIED'].includes(x.context.classification));
  if(editorial.selectedIds)eligible=editorial.selectedIds.map(id=>{const item=comments.find(x=>x.id===id);if(!item?.useful)throw Error('QUALITY_UNUSABLE_EXPLICIT_SELECTION');return item});
  else eligible=[...diversityAwareOrder(eligible.filter(x=>x.relationship==='PARENT_VERIFIED')),...diversityAwareOrder(eligible.filter(x=>x.relationship!=='PARENT_VERIFIED'))];
  let narration=rootNarration;
  for(const r of eligible){if(comments.filter(x=>x.selected).length>=CONTENT_SELECTION.maxSelectedComments)break;
    const next=[narration,r.displayText].filter(Boolean).join('\n\n'),estimate=estimatedDuration(next,CONTENT_SELECTION.readingSpeed);
    const current=estimatedDuration(narration,CONTENT_SELECTION.readingSpeed);
    if(!editorial.selectedIds&&current.minimumSeconds>=65&&estimate.minimumSeconds>90)continue;
    r.selected=true;narration=next;if(!editorial.selectedIds&&estimate.minimumSeconds>=65)break;
  }
  const selected=comments.filter(x=>x.selected).sort((a,b)=>eligible.indexOf(a)-eligible.indexOf(b));
  const pairwise=selected.flatMap((row,index)=>selected.slice(index+1).map(other=>1-similarity(row.displayText,other.displayText))),
    selectionDiversity={method:'PAIRWISE_LEXICAL_NOVELTY' as const,score:pairwise.length?Number((pairwise.reduce((sum,value)=>sum+value,0)/pairwise.length).toFixed(3)):null,selectedCount:selected.length};
  const estimate={...estimatedDuration(narration,CONTENT_SELECTION.readingSpeed),targetSeconds:CONTENT_SELECTION.targetSeconds};
  const weights=CONTENT_SELECTION.profiles[style],quality=evaluateConversation(c,asOf);
  const topicCorpus=normalize([rootNarration,c.root.topic??'',...selected.map(x=>x.displayText)].join(' ')),matchedTopicTerms=[...new Set(topicTerms.map(normalize).filter(t=>t&&topicCorpus.includes(t)))];
  const reasoning=selected.filter(x=>x.reasons.includes('MULTI_CLAUSE_REASONING_SIGNAL')).length;
  const breakdown={root:Math.min(1,tokens(rootNarration).length/60)*weights.root,discussion:Math.min(1,selected.length/3)*weights.discussion,
    coherence:Math.min(1,(reasoning+selected.filter(x=>x.relevance>=2).length)/4)*weights.coherence,
    hook:/[?？]|tại sao|có ai|mâu thuẫn|không đồng ý/iu.test(rootText)?weights.hook:weights.hook/2,
    popularity:quality.popularity.score===null?null:quality.popularity.score/100*weights.popularity,topic:topicTerms.length?Math.min(1,matchedTopicTerms.length/3)*weights.topic:null};
  const reasons=['HEURISTIC_NOT_SEMANTIC_PROOF','ESTIMATED_NOT_MEASURED','ORIGINAL_COMMENTARY_REQUIRES_EDITOR','RIGHTS_UNKNOWN','DIVERSITY_AWARE_SELECTION'];
  if(mode==='TOPIC_COMPILATION')reasons.push('TOPIC_COMPILATION_NOT_A_SINGLE_VERIFIED_THREAD');
  if(suggestions.some(x=>x.context.classification==='UNKNOWN'))reasons.push('EDITORIAL_SELECTION_REQUIRED_FOR_UNSCOPED_CONTEXT');
  if(selected.some(x=>x.context.classification==='RELATED_OR_RECOMMENDED'))reasons.push('EXPLICIT_CONTEXT_CHOICE_NOT_CONFIRMED_DISCUSSION');
  if(topicTerms.length)reasons.push(matchedTopicTerms.length?'TOPIC_LEXICAL_MATCH_NOT_SEMANTIC_PROOF':'TOPIC_RELEVANCE_UNCERTAIN');
  if(imageNarration.some(x=>x.reviewer==='AGENT_VISUAL'))reasons.push('AGENT_VISUAL_IMAGE_TEXT_REQUIRES_HUMAN_REVIEW');
  if(imageNarration.length!==(c.root.imageNarration?.length??0))reasons.push('IMAGE_TRANSCRIPTION_HASH_OR_REVIEW_MISMATCH');
  if(!selected.length)reasons.push('NO_USEFUL_DISCUSSION');if(estimate.minimumSeconds<60)reasons.push('INSUFFICIENT_NARRATION_FOR_60_SECONDS');
  if(estimate.maximumSeconds>90)reasons.push('OVER_TARGET_REQUIRES_CONCISE_EDIT');
  const commercialRoot=spam(rootText)||(style==='SERIOUS'&&!!promotionalIntent(rootText));
  if(commercialRoot)reasons.push('ROOT_COMMERCIAL_SIGNAL_REQUIRES_REVIEW');
  if(repetitive(rootText))reasons.push('ROOT_REPETITION_REQUIRES_EDIT');
  if(selected.some(x=>x.relationship!=='PARENT_VERIFIED'))reasons.push('HUMAN_REVIEW_OBSERVED_CONTEXT_REQUIRED');
  const rootType=rootRecord.type,typed=rootType==='POST'&&selected.every(x=>x.relationship==='PARENT_VERIFIED'||x.raw.type==='COMMENT');
  if(!typed)reasons.push('SOURCE_TYPE_CONFIRMATION_REQUIRED_FOR_PROJECT_CONTRACT');
  const status=!rootText||!selected.length&&!suggestions.length?'INSUFFICIENT_CONTENT':!selected.length||estimate.minimumSeconds<60||commercialRoot||repetitive(rootText)?'NEEDS_EDITORIAL_ENRICHMENT':'READY_FOR_EDITORIAL_REVIEW';
  const candidate:ContentCandidate={id:hash({source:identity.url,selected:selected.map(x=>x.id),style,mode}),style,status:'PENDING',selectedBy:'RULE',selectionReason:reasons.join('; '),sourceReferences:typed?[{entityType:'POST',entityId:identity.id},...selected.map(x=>({entityType:'COMMENT' as const,entityId:x.id}))]:[]};
  const quotes=[{id:identity.id,url:identity.url,text:rootText,narrationText:rootNarration,originalText:rootRecord.text,kind:'POST' as const},...selected.map(x=>({id:x.id,url:x.url!,text:x.displayText,narrationText:x.displayText,originalText:x.originalText,kind:'COMMENT' as const}))];
  const storyboard:StoryboardScene[]=quotes.map((q,order)=>({id:q.id,order,sourceReferences:typed?[{entityType:q.kind,entityId:q.id}]:[],displayText:q.text,narrationText:q.narrationText,...(order===0&&imageNarration.length?{imageNarration:structuredClone(imageNarration)}:{}),voice:{provider:'KOKORO',voiceId:'my_yen',language:'vi-VN'},mediaAssetIds:[],sfxAssetIds:[],subtitles:[],timing:{paddingBeforeMs:200,paddingAfterMs:300},styleProperties:style==='SERIOUS'?{style:'SERIOUS',template:'STORY_CARD',cardMode:order?'COMMENT':'POST',tone:'ANALYTICAL'}:{style:'FUNNY',template:'THREADS_CARD',emphasis:order?'COMMENT':'POST'},manualOverride:{lockedFields:[],revision:0}}));
  const mediaAssets:MediaAsset[]=[];
  quotes.forEach((quote,index)=>{const raw=index===0?rootRecord:selected[index-1].raw;
    const valid=(n:unknown)=>typeof n==='number'&&Number.isFinite(n)&&n>=0?n:null;
    storyboard[index].threadsCard={author:raw.author,handle:raw.handle,avatarUrl:raw.avatar,createdAt:raw.createdAt,dateLabel:null,sourceUrl:quote.url,topic:raw.topic??null,counts:{likes:valid(raw.likeCount),replies:valid(raw.replyCount),reposts:valid(raw.repostCount),shares:valid(raw.shareCount)},fieldStates:Object.fromEntries(Object.entries(raw.fields??{}).map(([key,value])=>[key,value.status]))};
    for(const media of raw.media){const id='quality-media-'+hash({sourceId:quote.id,url:media.url});mediaAssets.push({id,kind:media.kind,uri:media.url,availability:'MISSING',...(typed?{sourceReference:{entityType:quote.kind,entityId:quote.id}}:{})});storyboard[index].mediaAssetIds.push(id)}
  });
  const projectProposal:VideoProject|null=typed?{contractVersion:'1.0',id:candidate.id,style,title:rootText.slice(0,100),sources:[{id:identity.id,platform:'THREADS',canonicalUrl:identity.url,retrievedAt:c.root.provenance.observedAt,synthetic:c.root.provenance.synthetic}],posts:[{id:identity.id,sourceId:identity.id,author:{displayName:c.root.author.name??identity.handle,handle:identity.handle},text:rootRecord.text,mediaAssetIds:[],commentIds:selected.map(x=>x.id)}],comments:selected.map(x=>({id:x.id,sourceId:identity.id,postId:identity.id,...(x.parentId&&x.parentId!==identity.id?{parentCommentId:x.parentId}:{}),author:{displayName:x.author},text:x.originalText,relationshipStatus:x.relationship,observedTargetUrl:identity.url,mediaAssetIds:[]})),candidates:[candidate],storyboard,audioAssets:[],mediaAssets:[],publishing:{title:'',caption:'',hashtags:[],language:'vi',manualApprovalRequired:true}}:null;
  if(projectProposal){projectProposal.mediaAssets=mediaAssets;projectProposal.posts[0].mediaAssetIds=storyboard[0].mediaAssetIds;for(const comment of projectProposal.comments)comment.mediaAssetIds=storyboard.find(x=>x.id===comment.id)!.mediaAssetIds}
  return {version:CONTENT_SELECTION.version,configHash:hash({policy:CONTENT_SELECTION,topicTerms,mode}),mode,selectionOrigin:editorial.selectedIds?'EXPLICIT_DRAFT_SELECTION_NOT_APPROVAL':'RULE_SUGGESTION_NOT_APPROVAL',sourceUrl:identity.url,root:structuredClone(c.root),rootType,rightsStatus:'UNKNOWN' as const,style,status,score:Math.round(Object.values(breakdown).reduce<number>((a,b)=>a+(b??0),0)),breakdown,selectionDiversity,topicRelevance:{method:'LEXICAL_ONLY',matchedTerms:matchedTopicTerms,status:topicTerms.length?(matchedTopicTerms.length?'OBSERVED_LEXICAL_MATCH':'UNCERTAIN'):'UNKNOWN'},reasons,estimate,
    reportedReplies:c.reportedReplyCount,observedReplies:c.observedReplyCount,verifiedReplies:comments.filter(x=>x.relationship==='PARENT_VERIFIED').length,verifiedDirectReplies:comments.filter(x=>x.relationship==='PARENT_VERIFIED'&&x.parentId===identity.id).length,verifiedNestedReplies:comments.filter(x=>x.relationship==='PARENT_VERIFIED'&&!!x.parentId&&x.parentId!==identity.id).length,confirmedConversationMembers:comments.filter(x=>x.relationship!=='PARENT_VERIFIED'&&x.membershipStatus==='THREAD_UI_CONFIRMED'&&x.context.classification==='OBSERVED_RELATIONSHIP_UNVERIFIED').length,unknownMembers:comments.filter(x=>x.context.classification==='UNKNOWN').length,completeness:c.status,comments,quotes,scriptDraft:narration,candidate,storyboard,projectProposal,conversation:quality,accuracy:'NOT_MEASURED',productionApproved:false};
}
export function rankConversations(collections:ThreadCollection[],style:ContentStyle,asOf:string,topicTerms:string[]=[]){
  const rows=collections.map(c=>selectConversation(c,style,asOf,topicTerms));
  rows.forEach((r,index)=>{const prior=rows.slice(0,index).find(x=>x.sourceUrl===r.sourceUrl||normalize(x.quotes[0].text)===normalize(r.quotes[0].text)||similarity(x.quotes[0].text,r.quotes[0].text)>=CONTENT_SELECTION.nearDuplicate);if(prior){r.reasons.push('DUPLICATE_ROOT_OF '+prior.sourceUrl);r.score=0}});
  const ranked=rows.sort((a,b)=>b.score-a.score||a.sourceUrl.localeCompare(b.sourceUrl));
  return {version:CONTENT_SELECTION.version,ranked,topCandidates:ranked.filter(x=>x.status==='READY_FOR_EDITORIAL_REVIEW'&&!x.reasons.some(r=>r.startsWith('DUPLICATE_ROOT_OF'))).slice(0,5),precisionAt5:'NOT_MEASURED_NO_HUMAN_LABELS',productionApproved:false};
}

// The cascade reuses the existing source-quality pass. It records structural
// disqualifiers separately from the existing editorial usefulness gate.
export function cascadeConversation(c:ThreadCollection, asOf:string, topicTerms:string[], options: {allowSynthetic?: boolean; durationPoolLimit?: number} = {}) {
  const prior=selectConversation(c,'SERIOUS',asOf,topicTerms);
  const verified=new Map(c.replies.map(row=>[row.id,row]));
  const ordered=prior.comments.filter(row=>verified.has(row.id)&&row.useful&&row.relationship==='PARENT_VERIFIED')
    .sort((a,b)=>Number(a.mixedPromotion)-Number(b.mixedPromotion)||b.score-a.score||a.id.localeCompare(b.id));
  const rows=prior.comments.map(row=>{
    const reply=verified.get(row.id);
    const blockers=[
      ...(!reply || row.relationship!=='PARENT_VERIFIED' ? ['PARENT_EVIDENCE_REQUIRED']:[]),
      ...(reply?.provenance.synthetic&&!options.allowSynthetic ? ['SYNTHETIC_SOURCE']:[]),
      ...(!row.displayText.trim() ? ['EMPTY_SOURCE']:[]),
      ...row.reasons.filter(reason=>['DUPLICATE','COMMERCIAL_CALL_TO_ACTION','SOURCE_AUTHOR_IDENTITY_MISMATCH'].includes(reason)),
    ];
    if(reply && cleanSourceProjection({...row.raw,text:reply.originalText,bodyText:reply.originalText}).text!==row.displayText)
      blockers.push('SOURCE_PROJECTION_MISMATCH');
    return {row, blockers, parentId:reply?.parentId};
  });
  const eligible=new Map(rows.filter(entry=>!entry.blockers.length && entry.row.useful).map(entry=>[entry.row.id,entry]));
  const pool: Array<{id:string; parentId?:string; text:string; score:number; mixedPromotion?:boolean}>=[];
  const limit=options.durationPoolLimit??CONTENT_SELECTION.maxSelectedComments;
  const add=(row:typeof ordered[number],capacity:number)=>{
    const chain:typeof pool=[];
    let entry=eligible.get(row.id);
    while(entry&&!pool.some(item=>item.id===entry.row.id)){
      if(chain.some(item=>item.id===entry.row.id))break;
      chain.unshift({id:entry.row.id,parentId:entry.parentId,text:entry.row.displayText,score:entry.row.score,
        ...(entry.row.mixedPromotion?{mixedPromotion:true}:{})});
      if(entry.parentId===c.root.id||pool.some(item=>item.id===entry.parentId)){
        if(pool.length+chain.length<=capacity)pool.push(...chain);
        break;
      }
      entry=eligible.get(entry.parentId!);
    }
  }
  for(const row of ordered)add(row,CONTENT_SELECTION.maxSelectedComments);
  if(limit>CONTENT_SELECTION.maxSelectedComments){
    const longer=ordered.map(row=>({row,words:tokens(row.displayText).length}))
      .sort((a,b)=>Number(a.row.mixedPromotion)-Number(b.row.mixedPromotion)||b.words-a.words);
    for(const entry of longer)add(entry.row,limit);
  }
  return {prior,rows,pool,legacyIds:ordered.slice(0,CONTENT_SELECTION.maxSelectedComments).map(row=>row.id),
    root:{id:c.root.id,text:prior.quotes[0].narrationText,score:0}};
}
