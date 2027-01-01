// Predeclared challenge separate from the historical posts. Test expectations
// are engineering judgements. Not annotated by the original authors or listeners.
const {draftSpeechEligibility,contextualOverrides}=require('../dist/studio/draft-pronunciation');
const {offlineNormalize}=require('../dist/studio/offline-normalization');
// Additional cases locked separately; preserve the first challenge labels, including item 9.
const releaseCases=[
 ['GỬI THƯ MỜI CHO KHÁCH.', 'gửi thư mời cho khách'],
 ['CƠM TRƯA NGON QUÁ.', 'cơm trưa ngon quá'],
 ['Mời bạn vào NHÀ SÁCH.', 'nhà sách'],
 ['Tụi mình đang bàn kế hoạch cho WORKSHOP.', 'workshop'],
 ['Họ đang làm PODCAST cuối tuần.', 'podcast'],
 ['Tôi đọc sách của WILLIAM.', 'william'],
 ['Xin chào DANIEL!', 'daniel'],
 ['Tôi vừa gặp PHƯƠNG ở đây.', 'phương'],
 ['Tối nay mình cbi đồ cho chuyến bay.', 'chuẩn bị đồ'],
 ['Chị ấy đang cbi hồ sơ xin việc.', 'chuẩn bị hồ sơ'],
 ['Các em nhớ cbi trước nhé.', 'chuẩn bị trước'],
 ['Môn này đạt A+ rồi.', 'a cộng'],
 ['Học phần cuối em được C+.', 'xê cộng'],
 ['Xếp loại D+.', 'đê cộng'],
 ['Mình gặp tổ chức CBI tại hội thảo.',null],
 ['Chỉ số cbi hôm nay.',null],
 ['Cụm cbi này nghĩa là gì?',null],
 ['Thử gọi KQXR trước.',null],
 ['Văn bản của ĐHXD.',null],
 ['Danh mục XYZQ chưa được xác minh.',null],
 ['Mã HANOI chưa có hướng dẫn.',null],
 ['Mã TEAM đang được thử.',null],
 ['Mã định danh FOKL chưa rõ.',null],
 ['Điểm truy cập A+.',null],
 ['Bộ lọc C+ hoạt động thế nào?',null],
 ['Mục tiêu A+.',null],
 ['Phản ứng khi nhóm máu A+?',null],
 ['Kết quả xét nghiệm D+.',null],
];
const cases=process.argv.includes('--release')?releaseCases:[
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
