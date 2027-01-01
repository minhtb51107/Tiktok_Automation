import {describe, it, expect} from '@jest/globals';
import {draftSpeechEligibility,contextualOverrides} from './draft-pronunciation';
import {prepareTtsInput} from './speech-normalizer';
import {speechReady} from './product-pipeline';

function verify(text:string) {
  const item={id:'t',spokenText:text,originalText:text,sourceReference:{entityId:'t',entityType:'POST' as const}};
  const result=draftSpeechEligibility(text,contextualOverrides(item));
  expect(result.input.originalText).toBe(text);
  expect(result.input.inputText).toBe(text);
  expect(prepareTtsInput(result.input.spokenText).spokenText).toBe(result.input.spokenText);
  return result;
}

describe('typographic capitals and abbreviated forms',()=>{
  it.each([
    'HÃY GỌI CHO CHỊ THƯ.',
    'Tôi mời mọi người qua TRANG mới.',
    'Cả TEAM gửi lời chào.',
    'Bọn mình gặp RHYDER và MARTIN.',
    'Tôi là THANH, tôi thích DESIGN.',
    'Đang xem THE VOICE.',
    'Chiều nay ở bên KÊNH TRUYỀN HÌNH.',
  ])('retains a readable lexical form in %s',text=>{
    expect(verify(text).eligible).toBe(true);
    expect(speechReady(text)).toBe(true);
  });

  it.each(['VNTT','XRV','GĐHH','TMĐT','ABC','FPT','QLXD','ZZUX','QTZ','IIG','KĐT','IT','WXYZ','ĐGHQ','QHLB','BCT','TQD'])(
    'does not assume a reading for %s',term=>{
      expect(verify('Mình thấy '+term+' hôm qua.').eligible).toBe(false);
    });
  it('keeps the local disambiguation of IT and the precedence of source evidence',()=>{
    expect(verify('Mình học ngành IT.').input.spokenText).toContain('công nghệ thông tin');
    expect(verify('Mã TEAM là gì?').eligible).toBe(false);
    expect(verify('Dự án nội bộ hiện có mã TRANG.').eligible).toBe(false);
  });
  it.each(['Nhớ cbi kĩ rồi đi.', 'Nên cbi kỹ nhé.', 'Mình cbi đồ nhé.', 'Chị đã cbi xong.'])(
    'uses local syntactic evidence for %s',text=>{
      expect(verify(text).input.spokenText.toLowerCase()).toContain('chuẩn bị');
      expect(verify(text).eligible).toBe(true);
    });
  it.each(['Công ty CBI vừa tuyển.', 'Mã CBI trước đây.', 'Em hỏi cbi là gì?','Ông gửi từ cbi kĩ quá.'])(
    'keeps unsupported shorthand in %s',text=>{
      expect(verify(text).input.spokenText).not.toContain('chuẩn bị');
      expect(verify(text).eligible).toBe(false);
    });
  it('keeps evidence at the same occurrence and respects opaque spans',()=>{
    const v=verify('Nhớ cbi kĩ. Tên CBI chưa rõ. Xem @cbi và https://example.org/cbi.');
    expect(v.input.spokenText).toContain('chuẩn bị kĩ. Tên CBI chưa rõ.');
    expect(v.material.map(t=>t.term)).toEqual(['CBI']);
    expect(v.input.spokenText).toContain('https://example.org/cbi');
  });
});

describe('only positive evidence licenses attached letter plus',()=>{
  it.each([['Nếu được B+ thì em sẽ vui.', 'bê cộng'],['Thi được C+ nhé.', 'xê cộng'],
    ['Học phần A+.', 'a cộng'],['Điểm D＋!', 'đê cộng']])('reads %s in context',(text,speech)=>{
    const v=verify(text);
    expect(v.eligible).toBe(true);
    expect(v.input.spokenText).toContain(speech);
    expect(v.input.spokenText).not.toMatch(/[+＋]/u);
    expect(speechReady(text)).toBe(true);
  });
  it.each(['B+','C++','D+1','F+','K+','Nhóm máu B+','Đăng ký dịch vụ B+','Lập trình C+','Phần mềm mới được B+'])(
    'blocks a grade-like suffix lacking academic evidence in %s',text=>{
      expect(verify(text).eligible).toBe(false);
      expect(speechReady(text)).toBe(false);
    });
  it('preserves both source spans and the unresolved occurrence',()=>{
    const text='Điểm B+. Xét nghiệm B+.';
    const result=verify(text);
    expect(result.input.spokenText).toBe('Điểm bê cộng. Xét nghiệm B+.');
    expect(result.material.map(m=>m.start)).toEqual([text.lastIndexOf('B+')]);
    expect(result.eligible).toBe(false);
  });
});
