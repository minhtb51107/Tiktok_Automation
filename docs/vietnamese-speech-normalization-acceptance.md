# Nghiệm thu chuẩn hóa lời thoại tiếng Việt

Baseline `deaedeb`. Dữ liệu gốc lấy từ `pilot-20261206`, ngày 20/12/2026. Hai draft phát triển là `DcwCqbvEiun` và `DVGdPAwE3W8`.

## Điều tra

- `DcwCqbvEiun` lưu ở trạng thái `WAITING_HUMAN`, với năm occurrence cần xử lý trong hai item. Checkpoint không ghi lần gọi AI. Khi dựng lại request từ session, code cũ tạo 17 mục, cộng lặp văn bản đến 14.632 ký tự và vượt giới hạn 12.000. Giới hạn phản hồi sáu quyết định cũng thấp hơn số mục mà request có thể gửi.
- `DVGdPAwE3W8` có một request đã được xác thực. Checkpoint chỉ ghi `KEEP_REGISTER` cho một chữ `t`, không có quyết định bị validator từ chối và còn 12 occurrence trong danh sách chưa giải quyết của AI. Cổng DRAFT thực sự chặn hai chỗ `bh` cùng `REVIEW_NUMBER_CONTEXT: d7` và `REVIEW_NUMBER_CONTEXT: D2`. Hai mã chữ-số do bộ đọc số phát hiện và chưa từng được gửi cho AI.
- Validator cũ cũng từ chối một số cách rút gọn bỏ nguyên âm ở giữa, dù cách đọc là một từ hợp lệ. Test tái hiện `bt → biết` ở lớp validator. Hai checkpoint trên không cho thấy provider đã trả cách đọc đó rồi bị từ chối.
- Lượt phục hồi đầu tiên trên bản sao dừng trước TTS với `CONTENT_FIRST_AUTHORIZED_SOURCE_REQUIRED`. Kiểm tra quyền tìm nguồn mới nằm ở đầu executor và chạy trước cả nhánh phục hồi đã được scope theo batch. Bản sửa đưa kiểm tra về nhánh discovery. Nhánh phục hồi vẫn kiểm tra collection, assessment, danh tính và nguyên văn nguồn. Regression kiểm chứng discovery thiếu quyền bị chặn và collection đã lưu vẫn phải vượt đánh giá lại.
- Lượt tiếp theo phát hiện các quy tắc mới ở chế độ SCRIPT làm lời thoại hợp lệ đã lưu không còn bằng projection deterministic hiện hành (`EDITORIAL_SCENE_NOT_VERBATIM`). Các quy tắc mới chỉ chạy ở chế độ TTS. Bản sửa giữ nguyên projection SCRIPT và không nới cổng kiểm định nguyên văn.

## Thiết kế và ranh giới

Giữ một bộ chuẩn hóa cho đường Studio và Kokoro. Quy tắc offline kiểm tra vai trò từ trong câu, tín hiệu thời gian và nhãn định danh liền kề. Chữ-số có nhãn rõ như số ghế được đọc theo từng ký tự và giữ số không ở đầu. Mã sự kiện không có nhãn xác nhận và số tiền hoặc số thập phân chưa rõ vẫn phải review.

Từ điển mở rộng cho mọi cách viết rút gọn sẽ có độ trễ thấp nhưng khó phân biệt các nghĩa cạnh tranh. Dùng AI để viết lại toàn đoạn có thể xử lý nhiều biến thể hơn, nhưng tăng khối lượng suy luận và khó kiểm chứng từng chỉnh sửa. Cách triển khai dùng các quy tắc cấu trúc và chỉ hỏi theo occurrence khi cần, chấp nhận giữ review nếu thiếu bằng chứng. Không cần thêm model hoặc tiến trình nền.

Mỗi request chỉ chứa các occurrence còn chặn DRAFT và mỗi item chỉ gửi một bộ đoạn ngữ cảnh. Mỗi quyết định vẫn gắn với đúng nguồn, span và phiên bản đầu vào. Cả hai đầu áp giới hạn 24 occurrence và request có giới hạn 12.000 byte UTF-8. Các occurrence không gửi được vẫn được ghi là chưa giải quyết. Tăng trần output từ 800 lên 1.600 token cho một request đã được cấp ngân sách, giữ nguyên giới hạn request, token và chi phí theo provider. Checkpoint đã có giữ nguyên cơ chế chống gọi lại. Định dạng phản hồi vẫn dùng envelope hiện hành để đọc được lịch sử. Đối với kiểu viết tắt lược nguyên âm, validator yêu cầu cả cấu trúc phụ âm phù hợp và từ đầy đủ xuất hiện trong đoạn được dẫn. Điều kiện này ưu tiên tránh đoán sai, đồng thời giới hạn số cách đọc mà fallback có thể tự chấp nhận.

Version từ điển và bộ đọc số được tăng để làm mới quyết định chuẩn hóa. Hash WAV hợp lệ vẫn dựa trên chuỗi chính xác gửi Kokoro, nên thay version không tự buộc tạo lại âm thanh đã khớp.

## So sánh trên dữ liệu đã lưu

Tập giữ lại được cố định trước khi sửa code. Từ báo cáo incident ngày 20/12 chọn các collection khác hai source ID phát triển, lấy root và reply có `extractionStatus: VERIFIED`, rồi loại trùng bằng post ID. Chạy cùng hàm `draftSpeechEligibility` và cùng dữ liệu trước/sau, không gọi AI. Tập giữ lại đo theo **item**, vì nhiều collection chưa có tập reply được chọn để tạo draft.

| Mẫu | Item qua cổng trước → sau | Occurrence chữ còn chặn trước → sau | Cảnh báo số trước → sau |
|---|---:|---:|---:|
| `DcwCqbvEiun`, 5 item | 3 → 5 | 5 → 0 | 0 → 0 |
| `DVGdPAwE3W8`, 5 item | 3 → 3 | 2 → 0 | 2 → 2 |
| Giữ lại, 391 item | 348 → 348 | 65 → 65 | 19 → 19 |

Ở nhóm phát triển, một trong hai draft vượt cổng lời thoại. Các quyết định mới gồm `vs → với`, `bt → biết`, `ng → người` và `bh → bây giờ` trong các ngữ cảnh tương ứng. Tập giữ lại giữ nguyên toàn bộ quyết định, gồm 43 item còn bị chặn. Kết quả kiểm tra tương thích trên dữ liệu ngoài nhóm phát triển chưa chứng minh tăng tỷ lệ giải quyết ngoài mẫu. Tập này chưa có nhãn cách đọc độc lập để tính độ chính xác ngữ nghĩa hoặc tỷ lệ chuẩn hóa sai. Hồi quy có fixture riêng cho nhiều occurrence, hai nghĩa của cùng cách viết và bằng chứng giả.

Một lượt đo xử lý offline tập giữ lại mất 440 ms ở baseline và 431 ms ở bản cuối. Đây là số đo đơn lượt trên máy dùng chung tài nguyên. Phép đo cache độc lập trên bản mới ghi 391/391 cache hit khi chạy lại, với 391/391 hash đầu vào giữ nguyên. Không phát sinh request hoặc chi phí AI trong replay.

## Kết quả launcher và Kokoro

Launcher Windows PowerShell 5.1 chạy tuần tự trên bản sao cục bộ `threads-speech-acceptance-7526f667`, với LIVE discovery tắt. Đối chiếu bản sao và data root gốc cho thấy cùng tập ID discovery run, collection, assessment, batch và reservation. AI ledger giống nhau theo từng byte. Báo cáo launcher vẫn chứa tổng lượt discovery lịch sử của từng batch.

| Draft | Kết quả thực tế |
|---|---|
| `DcwCqbvEiun` | Qua kiểm định nguồn và phát âm, Kokoro tạo năm WAV được đo bằng FFprobe (2.336, 12.348, 11.804, 22.333 và 24.773 ms). Hai WAV có cách đọc thay đổi khớp hash Kokoro và là PCM 24 kHz mono. Bản lưu giữ nguyên `originalText` và `displayText`. Timeline đo được 76,2 giây, gồm 2.286 frame tại 30 FPS. Render job `34103885-6c9c-4adb-9946-d375ef3f2588` đã nhận yêu cầu 1080×1920, 60 FPS, 4.572 frame. Worker từ chối ở bước xác minh ảnh với `RENDER_PRESET_UNSUPPORTED: UNCONFIRMED_STATIC_IMAGE`. Không có MP4. |
| `DVGdPAwE3W8` | Launcher phục hồi thực tế chỉ còn `REVIEW_NUMBER_CONTEXT: d7` và `REVIEW_NUMBER_CONTEXT: D2`. Cả hai occurrence nằm trong reply đã xác minh, nhưng collection không có bằng chứng đủ rõ để mở rộng mã thành ngày, đêm diễn hoặc định danh khác. Draft vẫn `WAITING_HUMAN`. Không tạo WAV hoặc render. |

Ảnh gây lỗi có ID `source-0118206c-74bb-4eed-ba60-a7ceb81db27a-0`. File cache WebP đọc được một frame 2.046×1.364, có chunk `VP8X`, `ICCP`, `VP8 ` và không có chunk hoạt ảnh. SHA-256 của file khớp ID phục vụ `1a85c7b9834d9c505ee487f6c74165e6d84cfb6f0cd6aaf5919b87a8d9f737a1`. Bộ xác minh SPARSE_STATIC hiện chỉ nhận codec ảnh JPEG và PNG. Điều kiện 1080P60 của workflow vẫn được giữ.

Kokoro và kiểm định WAV xác nhận đường chạy thật cùng nội dung đầu vào đã kiểm tra. Phiên này không có đánh giá nghe độc lập và không có MP4 để kiểm định hình ảnh hoặc chất lượng xuất bản.

Regression cuối chạy `draft-pronunciation`, `speech-normalizer`, `product-pipeline` và `spoken-numbers`, 195/195 PASS. Nest build PASS.
