import {expect, it, jest} from '@jest/globals';
import {AutomationService} from './automation.service';
import {promises as fs} from 'node:fs';
import {randomUUID} from 'node:crypto';
import {tmpdir} from 'node:os';
import * as path from 'node:path';
import * as atomic from './atomic-file';
import {ProductPipelineService} from './product-pipeline';
import {groupedPronunciationTargets,draftSpeechEligibility,groupedPronunciationRequest,validateGroupedPronunciation,DRAFT_PRONUNCIATION_VERSION} from './draft-pronunciation';
import {offlineNormalize} from './offline-normalization';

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

it.each([
  ['tui có job kh cần kn nè, ib tui nhận JD tham khảo nha','kinh nghiệm'],
  ['Thời gian: 08:30–17:30 | T2–T6 & CN (Nghỉ T7)','thứ hai'],
  ['bọn cty bảo t kp nv chính thức nên k cho xem bctc cty','nhân viên'],
  ['Lịch làm T3–T5 & HR','thứ ba'],
  ['kh cần kn khi đi làm','kinh nghiệm'],
])('reaches a fixed point with interacting cues: %s',(source,expected)=>{
  const first=speech(source).input;
  expect(first.valid).toBe(true);
  expect(first.spokenText).toContain(expected);
  expect(speech(first.spokenText).input.spokenText).toBe(first.spokenText);
});
it('resolves elapsed time before requesting a model',()=>{
  expect(speech('Đợi 1 tuần r.').input.spokenText).toContain('tuần rồi');
});
it('reports complete mixed tokens with Unicode boundaries',()=>{
  for(const term of ['sv1','op3','1cty','to6','đ9x']){
    expect(speech('Phải xem '+term+'.').input.warnings.join()).toContain('REVIEW_NUMBER_CONTEXT: '+term);
  }
});
it.each([
  ['Anh nhớ mang hs bản cứng đi nộp.', 'hs','hồ sơ'],
  ['Hồi còn là hs cấp ba em thường đi bộ.', 'hs','học sinh'],
  ['Máy mới mua vẫn còn bh chính hãng.', 'bh','bảo hành'],
  ['Trường em có bh cho trẻ.', 'bh','bảo hiểm'],
  ['Làm sao bh đây?', 'bh','bây giờ'],
  ['Tôi đi trg sân.', 'trg','trong'],
  ['Học ở trg em có tổ chức lễ tốt nghiệp.', 'trg','trường'],
  ['Sao v được?', 'v','vậy'],
])('adds supported readings without vetoing ordinary initials: %s',(text,term,reading)=>{
  const [t]=groupedPronunciationTargets([{id:'s',sourceReference:{entityType:'COMMENT',entityId:'s'},originalText:text,spokenText:text}]).filter(x=>x.term===term);
  expect(t).toBeDefined();
  const score=(value:string)=>validateGroupedPronunciation(JSON.stringify({schemaVersion:DRAFT_PRONUNCIATION_VERSION,
    resolutions:[{ref:t.ref,term,decision:'EXPAND',reading:value,evidenceIds:t.segments.map(s=>s.id)}]}),[t]);
  expect(score(reading).accepted).toHaveLength(1);
  expect(score('bịa đặt').accepted).toHaveLength(0);
});

it('publishes the epoch only after atomic commit, including a concurrent cold scan and restart',async()=>{
  const dir=await fs.mkdtemp(path.join(tmpdir(),'stage-a2-'));
  const open=()=>Object.assign(new ProductPipelineService(null,null,null,null,null,null),{root:dir}) as any;
  const writer=open();
  const row={id:randomUUID(),status:'RUNNING',stage:'COLLECTED',errors:[],createdAt:new Date().toISOString()};
  const ready=(pipe:any)=>{
    const svc:any=new AutomationService({dayRevision:0,list:async()=>[{reservations:[{status:'RESERVED'}]}]} as any,null,pipe,null);
    svc.nextSavedAssessment=async(...args:any[])=>args[6].push(...args[2]);
    return ()=>svc.continuationCounts({dayKey:'2026-12-29'},5,6).then((x:any)=>x.ready);
  };
  const real=atomic.replaceFile;
  let unblock!:()=>void,entered!:()=>void;
  const pause=new Promise<void>(r=>unblock=r),writing=new Promise<void>(r=>entered=r);
  const mock=jest.spyOn(atomic,'replaceFile').mockImplementationOnce(async(a,b)=>{entered();await pause;await real(a,b)});
  try {
    const query=ready(writer),epoch=writer.checkpointEpoch;
    expect(await query()).toBe(0);
    const saving=writer.saveAuto(row);
    await writing;
    expect(writer.checkpointEpoch).toBe(epoch);
    expect(await Promise.all([query(),ready(writer)()])).toEqual([0,0]);
    unblock();await saving;
    expect(await Promise.all([query(),query(),ready(open())()])).toEqual([1,1,1]);
    const durable=writer.checkpointEpoch;
    mock.mockRejectedValueOnce(new Error('RENAME_FAILED'));
    await expect(writer.saveAuto({...row,id:randomUUID()})).rejects.toThrow('RENAME_FAILED');
    expect(writer.checkpointEpoch).toBe(durable);
    expect(await ready(open())()).toBe(1);
  }finally{
    unblock();mock.mockRestore();
    await fs.rm(dir,{recursive:true});
  }
});
it('discards a scan crossing an epoch even for callers already waiting', async()=>{
  let scans=0;
  const pipe:any={checkpointEpoch:0,listAuto:async()=>{scans++;return Array(pipe.checkpointEpoch).fill({})}};
  const service:any=new AutomationService({dayRevision:0,list:async()=>[{reservations:[{status:'RESERVED'}]}]} as any,null,pipe,null);
  service.nextSavedAssessment=async(...args:any[])=>{args[6].push(...args[2]);if(!pipe.checkpointEpoch)pipe.checkpointEpoch++};
  const read=()=>service.continuationCounts({dayKey:'2026-01-02'},1,2);
  expect(await Promise.all([read(),read()])).toEqual([{ready:1,pending:0},{ready:1,pending:0}]);
  expect(scans).toBe(2);
});