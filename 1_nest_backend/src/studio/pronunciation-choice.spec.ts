import {it,expect,jest} from '@jest/globals';
import {draftSpeechEligibility,corroboratedReadings,contextualOverrides,
  scopedMachineOverrides} from './draft-pronunciation';
import {ProductPipelineService} from './product-pipeline';

const source=(text:string,id='private')=>({id,sourceReference:{entityType:'COMMENT' as const,entityId:id},
  selected:true,originalText:text,displayText:text,spokenText:text});
const pupil=source('Tôi là hs cấp ba.');
const document=source('Cần thêm hs bản cứng.', 'other');
it('binds each reading to its own context, even with an unresolved sibling',()=>{
  const text='Tôi là hs cấp ba. Cần thêm hs bản cứng. Cần vs thêm.';
  const item=source(text);
  const readings=corroboratedReadings([item]);
  expect(readings.map(r=>r.reading)).toEqual(['học sinh','hồ sơ']);
  expect(readings.every(r=>r.provenance==='DRAFT_CORROBORATED'&&r.evidenceIds.length===1)).toBe(true);
  const gate=draftSpeechEligibility(text,scopedMachineOverrides(item,readings));
  expect(gate.input.spokenText).toContain('học sinh cấp ba. Cần thêm hồ sơ');
  expect(gate.eligible).toBe(false);
  expect(scopedMachineOverrides(source('Đổi '+text),readings)).toEqual({});
  expect(scopedMachineOverrides(document,readings)).toEqual({});
});
it.each(['Giá bn?', 'Tốn bn vậy?', 'Mất bn hả?', 'Hết bn?', 'Giá là bn ạ?', 'Tiền hết bn nhé?'])(
  'never treats a price as a person in %s',text=>{
    const rows=corroboratedReadings([source(text)]);
    expect(rows.some(r=>r.reading==='bạn')).toBe(false);
  });
it('keeps local senses separate across clauses',()=>{
  const row=source('Hỏi gì bn ơi, giá bn?');
  const resolved=draftSpeechEligibility(row.spokenText,contextualOverrides(row));
  expect(resolved.input.spokenText).toEqual('Hỏi gì bạn ơi, giá bao nhiêu?');
});
it.each(['Đọc đb thôi.', 'Hỏi KN trước.', 'Hôm qua ns thế.', 'Xem RV ngay.', 't đi làm','c cũng thấy','e đang học','Giá 5,6','Đi cùng ck.', 'Tôi ck tiền.'])(
  'holds unresolved narration in %s',text=>expect(draftSpeechEligibility(text,contextualOverrides(source(text))).eligible).toBe(false));
it('distinguishes a spouse from financial shorthand',()=>{
  const item=source('Về quê cùng ck nuôi con.');
  expect(draftSpeechEligibility(item.spokenText,contextualOverrides(item)).input.spokenText).toContain('cùng chồng nuôi con');
});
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
it('persists the local reading and replays it without budget reservations',async()=>{
  const completeJson=jest.fn();
  const mutate=jest.fn(async(_id,patch)=>patch);
  const restart=()=>Object.assign(new ProductPipelineService({mutate} as any,null,
    {provider:{completeJson,config:()=>({model:'m',credential:'present'})}} as any,null),
    {checkAuto:async()=>{},saveAuto:async()=>{}}) as any;
  const row:any={};
  const run=(entry:any,item:any)=>restart().resolveDraftPronunciation({results:[entry],dispatch:{aiRequestLimit:5}},entry,{items:[item]});
  await run(row,pupil);
  expect(row.pronunciation.corroborated[0]).toMatchObject({reading:'học sinh',provenance:'DRAFT_CORROBORATED'});
  await run(structuredClone(row),source('Mã hs còn mơ hồ.'));
  expect(completeJson).not.toHaveBeenCalled();
  expect(mutate).toHaveBeenCalledTimes(1);
});

it('requires independent anchors from this author before rendering an address form',()=>{
  const x=source('Anh đã xem tin. Anh cũng có ý kiến. Khi a đi làm.');
  expect(draftSpeechEligibility(x.spokenText,contextualOverrides(x)).input.spokenText).toContain('Khi anh đi làm');
  expect(corroboratedReadings([source('A đi làm.'),source('Anh đã xem tin. Anh cũng có ý kiến.','peer')])).toEqual([]);
});
