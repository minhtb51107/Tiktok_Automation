import {expect, it, jest} from '@jest/globals';
import {AutomationService} from './automation.service';
import {assessmentScope,rankNarratablePlans} from './product-pipeline';
import {draftSpeechEligibility,groupedPronunciationRequest,validateGroupedPronunciation,DRAFT_PRONUNCIATION_VERSION} from './draft-pronunciation';
import {offlineNormalize} from './offline-normalization';
import {lowDiscussionCard,lowDiscussionRoot} from '../data-engine/conversation-supply';

const speech=(text:string)=>{
  const item={id:'x',originalText:text,spokenText:text,revision:0};
  const input=offlineNormalize(item).proposedSpokenText;
  const gate=draftSpeechEligibility(input);
  expect(item.originalText).toEqual(text);
  expect(gate.input.inputText).toEqual(input);
  if(gate.eligible)expect(draftSpeechEligibility(gate.input.spokenText).input.spokenText).toEqual(gate.input.spokenText);
  return gate;
};
it.each([
  ['Đã làm xong r hẵng đi.', 'xong rồi hẵng'],
  ['Sao v?', 'vậy'],
  ['Em kh muốn nghỉ làm.', 'không muốn'],
  ['Ba năm kn trong nghề.', 'kinh nghiệm'],
  ['Công ty mời đi pv.', 'phỏng vấn'],
  ['Mấy ng cần hỗ trợ.', 'người'],
  ['Học c3', 'cấp ba'],
  ['Ngoại ngữ B1', 'bê một'],
  ['Tuyển ca 8g30-17g30', 'tám giờ ba mươi phút đến mười bảy giờ ba mươi phút'],
  ['Lịch làm T2 - sáng T7 (8H30-11H45,13H30-17H30)', 'mười ba giờ ba mươi phút đến mười bảy giờ ba mươi phút'],
  ['Điểm trung bình: 9.21', 'chín phẩy hai một'],
  ['Chứng chỉ CFA lv1','cấp độ một'],
])('keeps a stable TTS projection of %s',(text,reading)=>{
  const gate=speech(text);
  expect(gate.input.spokenText).toContain(reading);
  expect(gate.eligible).toBe(true);
});
it.each(['Tui đi cổng c3-7','Giá 7,8.','Mã ngữ cảnh A1','Gọi số 3/7/23x'])(
  'retains ambiguous numeric warnings on %s',t=>expect(speech(t).eligible).toBe(false));
it('does not interpret letter names, financial amounts or addresses as social function words',()=>{
  expect(speech('Mã D2').input.spokenText).toContain('đê hai');
  expect(speech('2g').input.spokenText).toContain('hai gam');
  for(const [s,wrong] of [['Đội A vs B','với'],['mã kh có hai chữ','không'],['Gửi CV văn phòng','công việc'],
    ['biến r đi qua điểm A','rồi'],['5 kn','kinh nghiệm'],['Giá 8.91 triệu','giờ']])
    expect(speech(s).input.spokenText).not.toContain(wrong);
});
it('permits a contextual single-letter reading but requires a real local span, decision and evidence',()=>{
  const item=(id:string,text:string)=>({id,sourceReference:{entityType:'COMMENT' as const,entityId:id},originalText:text,spokenText:text});
  const data=groupedPronunciationRequest([item('root','Làm xong rồi thì sao?'),item('reply','Xong r tiếp tục.')]);
  const target=data.targets.find(r=>r.term==='r');
  expect(target).toBeTruthy();
  expect(data.input.rootHint).toEqual('Làm xong rồi thì sao?');
  const wrap=(patch:Record<string,unknown>)=>JSON.stringify({schemaVersion:DRAFT_PRONUNCIATION_VERSION,
    resolutions:[{ref:target.ref,term:'r',decision:'EXPAND',reading:'rồi',evidenceIds:[target.segments[0].id],...patch}]});
  expect(validateGroupedPronunciation(wrap({}),[target]).accepted).toHaveLength(1);
  for(const invalid of [{reading:'rõ'},{decision:'KEEP_REGISTER'},{evidenceIds:['root']},{term:'R'},{reading:'rồi.'},{reading:'rồi nghỉ'}])
    expect(validateGroupedPronunciation(wrap(invalid),[target]).accepted).toHaveLength(0);
  expect(()=>validateGroupedPronunciation('[]',[target])).toThrow('AI_PRONUNCIATION_SCHEMA_INVALID');
  const missing=groupedPronunciationRequest([item('root','Làm xong rồi.'),item('b','Biến r tiếp theo.')]).targets;
  const r=missing.find(t=>t.term==='r');
  expect(r).toBeTruthy();
  expect(validateGroupedPronunciation(wrap({ref:r.ref,evidenceIds:[r.segments[0].id]}),[r]).accepted).toHaveLength(0);
});
it('chooses a verified near tie over speech risk, respecting quality and mixed-content tiers',()=>{
  const a={id:'root',text:'Em xin lời khuyên.',score:95};
  const rows=['Phải đi d9.','Em đã thử phương án thứ hai.','Mình có một kinh nghiệm khác.'].map((text,i)=>({id:String(i),text,score:85}));
  const plan=(ids:string[],utility:number,mixedCount=0)=>({ids,utility,mixedCount,minimumSeconds:60,expectedSeconds:75,maximumSeconds:90});
  const original=[plan(['0'],95),plan(['1'],93),plan(['2'],90),plan(['1','2'],100,1)];
  expect(rankNarratablePlans(original,a,rows)[0].ids).toEqual(['1']);
  expect(original[0].ids).toEqual(['0']);
  expect(rankNarratablePlans([original[0],...original.slice(2)],a,rows)[0]).toBe(original[0]);
  expect(rankNarratablePlans(original,{...a,text:'Chọn d2.'},rows)).toBe(original);
  expect([...assessmentScope(original,new Set(['1']))]).toEqual(['0']);
  const backup=[plan(['a','b'],80),plan(['a','c'],79),plan(['a','c','d'],78),plan(['b','c'],77)];
  expect(assessmentScope(backup,new Set())).toEqual(new Set(['a','b','c']));
});
it('requires both a short body and exact low discussion evidence',()=>{
  const card=(v:number|null,approximate=false)=>({post:{originalText:'Một thắc mắc',engagement:{replies:v},
    engagementFields:{replyCount:{status:'AVAILABLE',value:v,approximate}}}} as any);
  expect(lowDiscussionCard(card(2))).toBe(true);
  expect(lowDiscussionCard(card(null))).toBe(false);
  expect(lowDiscussionCard(card(2,true))).toBe(false);
  expect(lowDiscussionRoot('Câu hỏi...',1)).toBe(false);
  expect(lowDiscussionRoot('Câu hỏi',50)).toBe(false);
  expect(lowDiscussionRoot('Thảo luận '.repeat(80),1)).toBe(false);
});
it('shares a window for reads, invalidates on logical writes, new day and age boundary, retries after read failure',async()=>{
  let reads=0;
  const store:any={dayRevision:0,list:async()=>[{reservations:[{status:'RESERVED'}]}]};
  const pipeline:any={checkpointEpoch:Promise.resolve(),listAuto:async()=>{reads++;return []}};
  const service:any=new AutomationService(store,null,pipeline,null);
  service.nextSavedAssessment=async(...args:any[])=>{args[6].push('verified');args[8](Date.now()+100)};
  jest.useFakeTimers();
  try{
    const query=(dayKey='2026-01-03')=>service.continuationCounts({dayKey},5,6);
    await expect(Promise.all([query(),query()])).resolves.toEqual([{ready:1,pending:0},{ready:1,pending:0}]);
    expect(reads).toBe(1);
    jest.advanceTimersByTime(101);
    await query(); expect(reads).toBe(2);
    store.dayRevision++;
    await query(); expect(reads).toBe(3);
    pipeline.checkpointEpoch=Promise.resolve();
    await query(); expect(reads).toBe(4);
    await query('2026-01-04');expect(reads).toBe(5);
    service.nextSavedAssessment=async()=>{throw Error('BAD_CHECKPOINT')};
    await expect(query()).rejects.toThrow('BAD_CHECKPOINT');
    service.nextSavedAssessment=async()=>{};
    await expect(query()).resolves.toEqual({ready:0,pending:0});
    expect(reads).toBe(7);
  }finally{jest.useRealTimers()}
});
