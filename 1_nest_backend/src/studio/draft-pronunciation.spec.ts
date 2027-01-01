import { expect, it } from '@jest/globals';
import { DRAFT_PRONUNCIATION_VERSION, draftPronunciation, draftSpeechEligibility, groupedPronunciationRequest, groupedPronunciationTargets, replayGroupedPronunciation, scopedMachineOverrides, validateGroupedPronunciation } from './draft-pronunciation';
import { verbatimNarration } from './production-contract';

const item=(id:string,text:string)=>({id,sourceReference:{entityType:'COMMENT' as const,entityId:id},spokenText:text,originalText:text});
const envelope=(resolutions:unknown[])=>JSON.stringify({schemaVersion:DRAFT_PRONUNCIATION_VERSION,resolutions});

it('resolves a syntactic subject but parks ambiguous shorthand',()=>{
  const result=draftPronunciation('Tối qua t đã hỏi. Cần vs thêm.');
  expect(result.input.spokenText).toContain('Tối qua tôi đã hỏi.');
  expect(result.material.map(row=>row.term)).toContain('vs');
});

it('validates and scopes decisions using natural context and exact occurrence identity',()=>{
  const source=item('a','Cần vs thêm trước giờ làm. Phỏng vấn offline, PV bắt đầu lúc tám giờ.');
  const [first]=groupedPronunciationTargets([source]);
  expect(first.term).toBe('vs');
  const response={ref:first.ref,term:first.term,decision:'EXPAND',reading:'với',evidenceIds:[first.segments[0].id]};
  const readings=validateGroupedPronunciation(envelope([response]),[first]).accepted;
  expect(readings[0].provenance).toBe('MACHINE_INFERRED_CONTEXT');
  const overrides=scopedMachineOverrides(source,readings);
  expect(draftPronunciation(source.spokenText,overrides).input.spokenText).toContain('Cần với thêm');
  expect(source.originalText).toContain('Cần vs thêm');
  const changed={...source,originalText:'Cần vs thêm ở nhà.',spokenText:'Cần vs thêm ở nhà.'};
  expect(scopedMachineOverrides(changed,readings)).toEqual({});
  for(const patch of [{evidenceIds:['fake']},{ref:'wrong'},{reading:'một câu không liên quan'}]){
    expect(validateGroupedPronunciation(envelope([{...response,...patch}]),[first]).rejected).toHaveLength(1);
  }
  expect(validateGroupedPronunciation(envelope([]),[first]).unresolved).toEqual([first.occurrenceId]);
  expect(()=>validateGroupedPronunciation('[]',[first])).toThrow('AI_PRONUNCIATION_SCHEMA_INVALID');
  expect(()=>validateGroupedPronunciation('{',[first])).toThrow('AI_PRONUNCIATION_MALFORMED_JSON');
});

it('binds two unfamiliar occurrences in one item to different readings',()=>{
  const source={...item('a','Công ty cần một tt trực ca. Bộ phận tt kiểm tra hồ sơ.'),
    sourceUrl:'https://www.threads.net/@example/post/ValidId'};
  const targets=groupedPronunciationTargets([source]).filter(target=>target.term==='tt');
  expect(targets.map(target=>target.sourceId)).toEqual(['ValidId','ValidId']);
  const response=targets.map((target,index)=>({ref:target.ref,term:target.term,
    decision:'EXPAND',reading:index===0?'tổ trưởng':'thanh tra',
    evidenceIds:[target.segments[index].id]}));
  const readings=validateGroupedPronunciation(envelope(response),targets).accepted;
  const overrides=scopedMachineOverrides(source,readings);
  expect(draftPronunciation(source.spokenText,overrides).input.spokenText)
    .toBe('Công ty cần một tổ trưởng trực ca. Bộ phận thanh tra kiểm tra hồ sơ.');
  const partial=validateGroupedPronunciation(envelope([{...response[0],evidenceIds:['s2']},response[1]]),targets);
  expect(partial.accepted.map(row=>row.reading)).toEqual(['thanh tra']);
  expect(partial.rejected[0].reason).toBe('EVIDENCE_UNVERIFIED');
  const duplicate=validateGroupedPronunciation(envelope([response[0],response[0],response[1]]),targets);
  expect(duplicate.rejected.map(row=>row.reason)).toEqual(['DUPLICATE_OCCURRENCE','DUPLICATE_OCCURRENCE']);
  expect(duplicate.accepted).toHaveLength(1);
});

it('prepares harmless draft identifiers and preserves material number and word warnings',()=>{
  const result=draftSpeechEligibility('Dựng phim 3D, dùng 2FA và thử RTX3060.');
  expect(result.eligible).toBe(true);
  expect(result.input.spokenText).toContain('ba đê');
  expect(draftSpeechEligibility('Chọn giá 5,6.').eligible).toBe(false);
  expect(draftSpeechEligibility('Cần vs thêm.').eligible).toBe(false);
  expect(draftSpeechEligibility('Nộp CV qua cổng.').eligible).toBe(true);
});

it('holds unregistered initialisms instead of inventing letter readings',()=>{
  const letters=draftSpeechEligibility('Mã KHTC gửi hồ sơ qua mạng.');
  expect(letters.eligible).toBe(false);
  expect(letters.input.spokenText).toContain('Mã KHTC');
  expect(letters.material).toEqual(expect.arrayContaining([
    expect.objectContaining({term:'KHTC',start:3,end:7}),
  ]));
  expect(draftSpeechEligibility('Kế hoạch tài chính (KHTC) và kết hợp tổ chức (KHTC) là hai cách hiểu.').eligible)
    .toBe(false);
});

it('sends each context once and reserves model coverage for material occurrences',()=>{
  const source=item('a',('Cần vs thêm. '.repeat(9)+'Tôi đã đọc bản CV rồi. '+'Đây là lời chia sẻ. '.repeat(80)).trim());
  const {input,targets,omitted}=groupedPronunciationRequest([source]);
  expect(omitted).toEqual([]);
  expect(input.contexts).toHaveLength(1);
  expect(input.occurrences).toHaveLength(9);
  expect(targets.map(target=>target.term)).toEqual(Array(9).fill('vs'));
  const rows=targets.map(target=>({ref:target.ref,term:target.term,decision:'EXPAND',reading:'với',
    evidenceIds:[target.segments.find(segment=>segment.start<=target.start&&segment.end>=target.end).id]}));
  expect(validateGroupedPronunciation(envelope(rows),targets).accepted).toHaveLength(9);
  expect(()=>validateGroupedPronunciation(envelope(rows),targets,true)).toThrow('AI_PRONUNCIATION_SCHEMA_INVALID');
  const overflow=groupedPronunciationRequest([item('b','Cần vs thêm. '.repeat(29).trim())]);
  expect(overflow.targets).toHaveLength(24);
  expect(overflow.omitted).toHaveLength(5);
});

it('requires support in cited context for compressed single-word readings',()=>{
  const source=item('a','Mới bt chuyện ấy. Ai biết chuyện ấy cũng ngạc nhiên.');
  const [target]=groupedPronunciationRequest([source]).targets;
  const row={ref:target.ref,term:'bt',decision:'EXPAND',reading:'biết',evidenceIds:['s1','s2']};
  expect(validateGroupedPronunciation(envelope([row]),[target]).accepted).toHaveLength(1);
  expect(validateGroupedPronunciation(envelope([{...row,reading:'bật'}]),[target]).rejected)
    .toEqual([{occurrenceId:target.occurrenceId,reason:'READING_UNSUPPORTED'}]);
});

it('reads a labelled code while retaining ambiguous quantities and event shorthand',()=>{
  expect(draftSpeechEligibility('Vé ghi ghế B4 và cổng d07.').input.spokenText).toBe('Vé ghi ghế bê bốn và cổng đê không bảy.');
  expect(draftSpeechEligibility('Bả đi d7 rồi.').eligible).toBe(false);
  expect(draftSpeechEligibility('Giá ghi 7,8.').eligible).toBe(false);
});

it('keeps a saved verbatim projection current while changing only the TTS transport',()=>{
  const text='Mình gặp đúng ng này rồi. T bt t đã hỏi.';
  const source={...item('a',text),displayText:text,revision:1};
  expect(verbatimNarration(source as Parameters<typeof verbatimNarration>[0])).toBe(true);
  expect(draftSpeechEligibility(source.spokenText).input.spokenText)
    .toBe(text);
  expect(draftSpeechEligibility(source.spokenText).eligible).toBe(false);
});

it('replays exact historical references and rejects an ambiguous expansion with matching initials',()=>{
  const source=item('a','Căn cứ trên năng lực và KN. Cần vs thêm.');
  const targets=groupedPronunciationTargets([source],true);
  const decisions=targets.map(target=>({ref:target.ref,term:target.term,decision:'EXPAND',
    reading:target.term==='KN'?'kỹ năng':'với',
    evidenceIds:[target.segments.find(s=>s.start<=target.start&&s.end>=target.end).id]}));
  const replay=replayGroupedPronunciation(envelope(decisions),[source]);
  expect(replay.accepted.map(row=>row.term)).toEqual(['vs']);
  expect(replay.rejected.map(row=>row.reason)).toEqual(['READING_UNSUPPORTED']);
  expect(replayGroupedPronunciation(envelope(decisions),[{...source,originalText:'Changed'}]).accepted).toEqual([]);
});
