import { expect, it } from '@jest/globals';
import { draftPronunciation, groupedPronunciationTargets, scopedMachineOverrides, validateGroupedPronunciation } from './draft-pronunciation';

const item=(id:string,text:string)=>({id,sourceReference:{entityType:'COMMENT' as const,entityId:id},spokenText:text,originalText:text});

it('keeps supported tense or register markers as literal DRAFT advisories and retains material ambiguity',()=>{
  const result=draftPronunciation('Tối qua t đã hỏi. Cần vs thêm.');
  expect(result.advisory.map(row=>row.term)).toEqual(['t']);
  expect(result.material.map(row=>row.term)).toContain('vs');
  expect(result.input.spokenText).toContain('t đã hỏi');
});

it('accepts source-anchored grouped readings within exact contexts and refuses guesses',()=>{
  const a=item('a','Ở đây cv nghĩa là công việc.');
  const b=item('b','Ở đây cv nghĩa là chương trình.');
  const targets=groupedPronunciationTargets([a,b]);
  const response=JSON.stringify([
    {itemId:'a',term:'cv',reading:'công việc',quote:'cv nghĩa là công việc'},
    {itemId:'b',term:'cv',reading:'chương trình',quote:'cv nghĩa là chương trình'},
  ]);
  const readings=validateGroupedPronunciation(response,targets);
  expect(readings.map(row=>row.provenance)).toEqual(['MACHINE_SOURCE_ANCHORED','MACHINE_SOURCE_ANCHORED']);
  expect(scopedMachineOverrides(a,readings)).toEqual({cv:'công việc'});
  expect(scopedMachineOverrides(b,readings)).toEqual({cv:'chương trình'});
  expect(scopedMachineOverrides({...a,originalText:'Cần gửi cv.',spokenText:'Cần gửi cv.'},readings)).toEqual({});
  expect(()=>validateGroupedPronunciation(response.replace('cv nghĩa là công việc','cv là công việc'),targets))
    .toThrow('AI_PRONUNCIATION_EVIDENCE_UNVERIFIED');
});
