import {it,expect,jest} from '@jest/globals';
import {draftSpeechEligibility,pronunciationChoiceRequest,validatePronunciationChoices,
  scopedMachineOverrides, CHOICE_VERSION,DRAFT_PRONUNCIATION_VERSION} from './draft-pronunciation';
import {ProductPipelineService} from './product-pipeline';

const source=(text:string,id='private')=>({id,sourceReference:{entityType:'COMMENT' as const,entityId:id},
  selected:true,originalText:text,displayText:text,spokenText:text});
const pupil=source('Tôi là hs cấp ba.');
const document=source('Cần thêm hs bản cứng.', 'other');
it('binds a repeated token to the local occurrence without model-authored evidence',()=>{
  const {input,targets}=pronunciationChoiceRequest([pupil,document]);
  expect(targets).toHaveLength(2);
  expect(JSON.stringify(input)).not.toContain('private');
  const {accepted}=validatePronunciationChoices('{"q2":2,"q1":1}',targets);
  expect(accepted.map(t=>t.reading)).toEqual(['học sinh','hồ sơ']);
  expect(accepted.every(t=>t.evidenceIds[0]==='s1')).toBe(true);
  const applied=scopedMachineOverrides(document,accepted);
  expect(draftSpeechEligibility(document.spokenText,applied).input.spokenText).toContain('hồ sơ');
  expect(scopedMachineOverrides(source(document.spokenText+' Thay đổi','other'),accepted)).toEqual({});
  expect(document.displayText).toBe(document.originalText);
  const partial=validatePronunciationChoices('{"q1":1,"q2":1}',targets);
  expect(partial.accepted).toHaveLength(1);
  expect(partial.rejected).toHaveLength(1);
  expect(partial.unresolved).toHaveLength(1);
  expect(validatePronunciationChoices('{"q1":0,"q2":0}',targets).accepted).toHaveLength(0);
});
it('does not ask the model to authorize an unsupported expansion',()=>{
  const blocked=pronunciationChoiceRequest([source('Cần vs thêm.')]);
  expect(blocked.targets).toHaveLength(0);
  expect(blocked.omitted).toHaveLength(1);
});
it.each(['{}','[]','{"q1":2,"q1":1}','{"q1":2,"q2":1}','{"q2":1}',
  '{"q1":3}','{"q1":true}','{"q1":"1"}','{"q1":"học sinh"}','> {"q1":1}', '{"q1":1.0}'])(
  'does not repair or coerce %s',s=>expect(()=>validatePronunciationChoices(s,pronunciationChoiceRequest([pupil]).targets)).toThrow());
it.each([
  ['Đợi thêm 12tuần','mười hai tuần'],['Từ 50–65 hrs','năm mươi đến sáu mươi lăm giờ'],
  ['Yêu cầu ứng viên có 3YoE','ba năm kinh nghiệm'],['Mới lấy B2','bê hai'],
  ['38t nghỉ hưu','ba mươi tám tuổi'],['Gia sư kèm 1-1.','một kèm một'],
  ['Chị dạy cả c1-2-3.','cấp một, hai, ba'],['Thi môn toán được B+','bê cộng'],
  ['GPA thang 4 là 3.82','ba phẩy tám hai'],['Nước 3l','ba lít'],
])('keeps the value and becomes stable for %s',(text,expected)=>{
  const gate=draftSpeechEligibility(text);
  expect(gate.input.spokenText).toContain(expected);
  expect(gate.eligible).toBe(true);
  expect(draftSpeechEligibility(gate.input.spokenText).input.spokenText).toBe(gate.input.spokenText);
});
it.each(['Vay 25t khởi nghiệp','Tỉ số 1-1','Đi d7 chơi','Giá 2,3','Đọc 1l','Đơn 4YoE','12thángnay','Tỷ lệ 3.82'])(
  'does not spend inference on a draft blocked by %s',text=>{
    expect(draftSpeechEligibility(text).eligible).toBe(false);
    expect(pronunciationChoiceRequest([source(text,'a'),pupil]).targets).toHaveLength(0);
  });
it('cannot consume another attempt for an earlier protocol or a changed input after restart',async()=>{
  const completeJson=jest.fn(async(req:any)=>{
    await req.beforeInvocation('ledger');
    return {ledgerId:'ledger',content:'{"q1":1}',model:'m'};
  });
  const mutate=jest.fn(async(_id,patch)=>patch);
  const restart=()=>Object.assign(new ProductPipelineService({mutate} as any,null,
    {provider:{completeJson,config:()=>({model:'m',credential:'present'})}} as any,null),
    {checkAuto:async()=>{},saveAuto:async()=>{}}) as any;
  const row:any={};
  const run=(entry:any,item:any)=>restart().resolveDraftPronunciation({results:[entry],dispatch:{aiRequestLimit:5}},entry,{items:[item]});
  await run(row,pupil);
  expect(row.pronunciation.protocolAttempts[0]).toMatchObject({version:CHOICE_VERSION,status:'VALIDATED',ledgerId:'ledger'});
  await run(structuredClone(row),source(pupil.spokenText+' Đã sửa.'));
  await run({pronunciation:{protocolAttempts:[{version:DRAFT_PRONUNCIATION_VERSION,status:'RESERVED'}]}},pupil);
  expect(completeJson).toHaveBeenCalledTimes(1);
  expect(mutate).toHaveBeenCalledTimes(1);
});
