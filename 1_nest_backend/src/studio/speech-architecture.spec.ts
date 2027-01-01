import {it,expect} from '@jest/globals';
import {draftSpeechEligibility, contextualOverrides} from './draft-pronunciation';
import {normalizeSpeech, prepareTtsInput} from './speech-normalizer';
import {speechReady} from './product-pipeline';
import {synthesisHeadroom, ttsAdmission} from './tts-resource-policy';

const gate=(text:string)=>{
  const item={id:'occurrence',spokenText:text,originalText:text,sourceReference:{entityId:'occurrence',entityType:'POST' as const}};
  return draftSpeechEligibility(text,contextualOverrides(item));
};

it.each([
  ['Mình ghi CV. Rồi gửi CV, bạn ạ.', 'CV'],
  ['Em nộp JD cho HR rồi.', 'JD'],
  ['C đang tìm việc. E đang tìm hiểu.', 'chị'],
  ['Tôi đã nghe chuyện này rồi. T đi làm đây.', 'tôi đi làm'],
  ['Mình sẽ về thôi e.', 'em'],
  ['Đọc ở đây :v kkk', 'đọc ở đây'],
  ['Mình làm IT ở xa.', 'công nghệ thông tin'],
  ['Học ngành CNTT có khó không?', 'công nghệ thông tin'],
  ['Trao đổi với anh ở F&B.', 'ép en bi'],
  ['Thi môn thiết kế được B+.', 'bê cộng'],
])('one TTS projection and gate agree on %s',(text,reading)=>{
  const verdict=gate(text);
  expect(verdict.eligible).toEqual(true);
  expect(verdict.input.spokenText.toLocaleLowerCase('vi')).toContain(reading.toLocaleLowerCase('vi'));
  expect(prepareTtsInput(verdict.input.spokenText).spokenText).toBe(verdict.input.spokenText);
  expect(verdict.input.inputText).toBe(text);
  expect(speechReady(text)).toBe(true);
});

it.each(['Giá bn?', 'Trường THCS FDR chưa rõ.', 'Học phí 2t', 'thg người ta',
  'Giải thích chữ IT.', 'Chưa biết TB là gì.', 'Thích nội dung GĐHH mới.', 'Hỏi HT nào?', 'Đổi 3,4', 'Cần KN hôm nay.'])(
  'does not trust an ambiguous or unsupported expression in %s',text=>{
    const result=gate(text);
    if(text==='Giá bn?'){
      expect(result.input.spokenText).not.toContain('bạn');
    }else expect(result.eligible).toBe(false);
  });

it.each(['Khu B có nhiều cây.','Hạng C cũng tốt.', 'Thèm c', 'Vitamin E rất cần.',
  'Điểm A có ý nghĩa gì?', 'C major', 'Đáp án E đúng rồi.', 'B+ nhóm máu', 'C# và C++'])(
  'avoids expanding grade, label, letter, code or unit as a person: %s',text=>{
    const result=prepareTtsInput(text);
    expect(result.changes.some(c=>c.ruleId==='DRAFT_PRONOUN_SYNTAX')).toBe(false);
  });

it('keeps source bytes and protected occurrence offsets separate from social edits',()=>{
  const src='Cảm ơn @JD, xem https://domain.org/hcns?key=1 và #KN. T cũng xem rồi.';
  const projected=normalizeSpeech(src,{mode:'TTS'});
  expect(projected.originalText).toBe(src);
  for(const span of ['@JD','https://domain.org/hcns?key=1','#KN'])expect(projected.spokenText).toContain(span);
  expect(projected.ambiguousTerms).toEqual([]);
  expect(projected.spokenText).toContain('tôi cũng');
});

it('retains both emergency guards independently from backend projections',()=>{
  expect(synthesisHeadroom('COLD','onnx')).toBeGreaterThan(700);
  expect(synthesisHeadroom('WARM','onnx')).toBeGreaterThan(576);
  expect(synthesisHeadroom('COLD','pytorch')).toBe(896);
  for(const [ram,commit] of [[255,5000],[1300,511]]){
    const samples=Array.from({length:5},(_,i)=>({atMs:i*500,availableMiB:ram,systemCommitAvailableMiB:commit}));
    for(const state of ['COLD','WARM','RENDER'] as const)expect(ttsAdmission(samples,state,true).allowed).toBe(false);
  }
});
