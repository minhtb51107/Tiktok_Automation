// Predeclared challenge separate from the historical posts. Test expectations
// are engineering judgements. Not annotated by the original authors or listeners.
const {draftSpeechEligibility,contextualOverrides}=require('../dist/studio/draft-pronunciation');
const {offlineNormalize}=require('../dist/studio/offline-normalization');
const cases=[
 ['T đã nghỉ làm từ tháng trước.','tôi đã nghỉ làm'],
 ['Hôm nay e cũng thấy vui.', 'em cũng thấy vui'],
 ['B ơi, mình còn chỗ không?', 'bạn ơi'],
 ['C đang cần thêm thời gian.', 'chị đang cần'],
 ['Mình nộp CV rồi, HR hẹn phỏng vấn.', 'CV rồi, HR'],
 ['Tôi học ngành CNTT ở trường cũ.', 'công nghệ thông tin'],
 ['Muốn ứng tuyển phải đọc JD kỹ.', 'JD'],
 ['Tôi nộp hs bản cứng.', 'hồ sơ'],
 ['Tổ chức buổi gặp ở khu B.', 'khu B'],
 ['Nếu được B+ thì em sẽ vui.',null],
 ['Giá bn vậy?', 'bao nhiêu'],
 ['Gọi bn ơi, t có chuyện này.', 'bạn ơi, tôi có'],
 ['Lúc đó mình có một trăm nghìn đồng.','một trăm nghìn đồng'],
 ['Mình xem bài https://vi.example.org/x/cv rồi.', 'https://vi.example.org/x/cv'],
 ['Mã TQD chưa được định nghĩa.',null],
 ['Số tiền 2t.',null],
 ['Thiếu tài liệu cho dự án TB.',null],
 ['Mới mua ck.',null],
 ['Hỏi họ về thg đó đi.',null],
 ['Có ai xem KN chưa?',null],
 ['Tôi nghĩ đó là nhóm GĐHH.',null],
 ['Em muốn hỏi anh về vị trí đó.', 'em muốn hỏi anh'],
 ['Đọc giùm mình ns nhé.',null],
 ['Mã cá nhân là XCVB.',null],
];
const results=cases.map(([text,reading],index)=>{
  const source={id:'case-'+index,originalText:text,spokenText:text,revision:0};
  const item={...source,spokenText:offlineNormalize(source).proposedSpokenText};
  const result=draftSpeechEligibility(item.spokenText,contextualOverrides(item));
  const correct=reading!==null&&result.input.spokenText.toLocaleLowerCase('vi').includes(reading.toLocaleLowerCase('vi'));
  const outcome=reading===null?(result.eligible?'FA':'TR'):(result.eligible?(correct?'TP':'WRONG_READING'):'FR');
  return {index,outcome,text,reading,spoken:result.input.spokenText,reasons:result.material.map(t=>t.term),warnings:result.input.warnings};
});
console.log(JSON.stringify({label:'AGENT_ASSESSED',summary:Object.fromEntries(
  ['TP','TR','FR','FA','WRONG_READING'].map(outcome=>[outcome,results.filter(t=>t.outcome===outcome).length])),results}));
