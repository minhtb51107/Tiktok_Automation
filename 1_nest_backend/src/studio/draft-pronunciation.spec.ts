import { expect, it } from '@jest/globals';
import { DRAFT_PRONUNCIATION_VERSION, draftPronunciation, groupedPronunciationTargets, scopedMachineOverrides, validateGroupedPronunciation } from './draft-pronunciation';

const item=(id:string,text:string)=>({id,sourceReference:{entityType:'COMMENT' as const,entityId:id},spokenText:text,originalText:text});
const envelope=(resolutions:unknown[])=>JSON.stringify({schemaVersion:DRAFT_PRONUNCIATION_VERSION,resolutions});

it('keeps register advisories and retains material ambiguity',()=>{
  const result=draftPronunciation('Tối qua t đã hỏi. Cần vs thêm.');
  expect(result.advisory.map(row=>row.term)).toEqual(['t']);
  expect(result.material.map(row=>row.term)).toContain('vs');
});

it('validates and scopes decisions using natural context and exact occurrence identity',()=>{
  const source=item('a','Cần vs thêm trước giờ làm. Phỏng vấn offline, PV bắt đầu lúc tám giờ.');
  const [first]=groupedPronunciationTargets([source]);
  expect(first.term).toBe('vs');
  const response={ref:first.ref,term:first.term,decision:'EXPAND',reading:'với',evidenceIds:[first.segments[0].id]};
  const readings=validateGroupedPronunciation(envelope([response]),[first]);
  expect(readings[0].provenance).toBe('MACHINE_INFERRED_CONTEXT');
  const overrides=scopedMachineOverrides(source,readings);
  expect(draftPronunciation(source.spokenText,overrides).input.spokenText).toContain('Cần với thêm');
  expect(source.originalText).toContain('Cần vs thêm');
  const changed={...source,originalText:'Cần vs thêm ở nhà.',spokenText:'Cần vs thêm ở nhà.'};
  expect(scopedMachineOverrides(changed,readings)).toEqual({});
  for(const patch of [{evidenceIds:['fake']},{ref:'wrong'},{reading:'một câu không liên quan'}]){
    expect(()=>validateGroupedPronunciation(envelope([{...response,...patch}]),[first]))
      .toThrow('AI_PRONUNCIATION_EVIDENCE_UNVERIFIED');
  }
  expect(validateGroupedPronunciation(envelope([]),[first])).toEqual([]);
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
  const readings=validateGroupedPronunciation(envelope(response),targets);
  const overrides=scopedMachineOverrides(source,readings);
  expect(draftPronunciation(source.spokenText,overrides).input.spokenText)
    .toBe('Công ty cần một tổ trưởng trực ca. Bộ phận thanh tra kiểm tra hồ sơ.');
  expect(()=>validateGroupedPronunciation(envelope([{...response[0],evidenceIds:['s2']}]),targets))
    .toThrow('AI_PRONUNCIATION_EVIDENCE_UNVERIFIED');
});
