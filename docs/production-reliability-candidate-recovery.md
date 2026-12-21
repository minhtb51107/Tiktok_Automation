# Độ tin cậy production và phục hồi ứng viên

Baseline `b5133947349b331cfc47a42952d65db20042577d`. Điều tra đọc `pilot-20261206` và báo cáo `run-20261221-014838-46f4c6a1`. Tái dựng snapshot 26 nguồn vào 02:25:07,530 ngày 21/12/2026 (UTC+7), thời điểm lưu collection thứ 26. Dùng thời điểm hoàn tất batch để tránh gán kết quả editorial về trước khi chúng được ghi.

## Bằng chứng incident

| Query | Collection trong snapshot | Thiếu tổ hợp | Lỗi kỹ thuật sau cổng duration | Chờ editorial |
|---|---:|---:|---:|---:|
| học hỏi | 12 | 11 | 1 | 0 |
| tâm sự | 5 | 5 | 0 | 0 |
| đời sống | 9 | 0 | 0 | 9 |
| Tổng | 26 | 16 | 1 | 9 |

Trong 16 ca thiếu tổ hợp, năm còn khoảng trống count, một thiếu counter, mười đã đạt count quan sát. Chỉ 17 nguồn có kết quả editorial xác định ở mốc replay. Nguồn khả thi duy nhất trong 17 nguồn đó bị chặn ở AI (1/1). Nhóm chờ editorial chưa có nhãn chất lượng. File lưu tiếp tục thay đổi sau snapshot và có 31 nguồn, 26 thiếu tổ hợp, một lỗi AI và bốn checkpoint chờ editorial. Giữ riêng hai tập số liệu.

`DhBaQTbGB6o` đã có 19 reply hữu ích và hai tổ hợp độc lập. Ledger `c108031b-74fb-46fe-a9c4-d95630839205` có kết quả `VALIDATED` với 889 token và 0,000259 USD đã ghi nhận. Ledger `699652a1-2a96-46b1-bd4c-e090e49aa96d` chỉ có `PENDING`. File lưu không cho biết provider đã xử lý yêu cầu thứ hai hay đã tính phí. Trên input đã lưu, replay chỉ đọc nhận diện đúng occurrence reply `DhC_PqGpKdI` bị giữ khóa và dùng lại kết quả ACCEPT của `DhDuvPxk_sD`. Bỏ occurrence chưa rõ kết quả còn 370/728 tổ hợp trước AI có thể xét, trong đó 0 tổ hợp hoàn toàn từ cache. Ngày 21 vẫn có `AI_COST_TRACKING_UNAVAILABLE`. Ngân sách ngày 22 có thể được đánh giá riêng nếu nguồn còn trong cửa sổ freshness.

`chuyện vui` và `chuyện phố` dùng tổng cộng chín lượt, không có candidate. Trace chỉ báo `CONVERSATION_NO_PUBLIC_CANDIDATES` và `DISCOVERY_UNKNOWN_AT_DISCOVERY`. Phân loại cũ dùng backoff ngắn cho UNKNOWN nên exploration có thể quay lại cả hai query. Áp dụng lịch 15/30/60 phút, tối đa 90 phút, lên các timestamp incident và chỉ cập nhật từ lượt được phép giữ bốn lượt và loại năm lượt khỏi lịch cũ. Đây là counterfactual của admission, chưa đo nội dung các query thay thế.

Hai resource stop trước snapshot ghi RAM khả dụng thấp nhất lần lượt 219,26 và 234,56 MiB. Cleanup được xác minh và monitor đã thoát. Batch `học hỏi` giữ năm checkpoint; batch `đi làm` chưa lưu collection. Sau snapshot, batch `kể chuyện` lưu thêm bốn checkpoint trước resource stop ở 126,72 MiB. Khi launcher kết thúc, reservation còn RUNNING nhưng batch đã BLOCKED; báo cáo ghi `A new LIVE authorization is required`. Regression tái hiện reconcile trên snapshot cũ gặp trạng thái terminal vừa được ghi.

## Thiết kế

- Giữ khóa invocation và accounting cho request không rõ kết quả. Retry danh tính cũ có thể dùng khi ledger chứng minh provider đã từ chối theo quy tắc hiện có. Với reply bị khóa, ưu tiên cache hợp lệ và thử tập tổ hợp khác nếu có. Cách này giữ nguyên chuẩn bằng chứng nhưng có thể loại cả nguồn nếu mọi tổ hợp cần reply bị khóa. Cổng chi phí của ngày có request chưa rõ được kiểm tra trước discovery; nguồn thực sự đủ cache vẫn có thể tiếp tục. Đọc checkpoint qua restart dùng cùng hash và invocation identity.
- Giữ một executor và một worker. Ưu tiên collection đã có dấu hiệu khả thi trước discovery mới và trước collection chưa xác định, đối chiếu reservation đã tính từ lịch sử. Checkpoint có dự báo thiếu theo contract hiện tại không tiêu một lượt recovery để ra cùng kết quả. Resume từ scheduler trả lại trạng thái terminal vừa ghi để tick kế tiếp reconcile, giữ nguyên lịch sử lần dừng. Probe và giới hạn bộ nhớ hiện hành vẫn áp dụng. Search yếu hoặc rỗng riêng lẻ không xóa bằng chứng resource lỗi.
- Phân loại ambiguous empty độc lập với lỗi access và hạ tầng. Cooldown áp trên từng query, giảm trọng số trong exploration sau khi một query không trả nguồn lặp lại. Search khác đủ điều kiện hoặc nguồn có lịch sử chuyển đổi được ưu tiên. Không dùng count reply làm bằng chứng thay cho quan hệ hoặc duration; giữ cảnh báo coverage riêng.

Regression gồm 5 suite, 106 test PASS và Nest build PASS. Replay incident chạy read-only và không mở provider client.

## Pilot LIVE có giới hạn

Launcher chạy trên bản sao `threads-reliability-pilot-fd6f97a7`, dùng CONTENT_FIRST và nguồn search đã được runtime cho phép. Mục tiêu 3 DRAFT, tối đa 15 ứng viên, 8 lượt discovery và 18 request AI. Cửa sổ launcher 40 phút. Không chọn chủ đề hoặc ứng viên thủ công. Phiên từ 01:26:32 đến 01:41:25 ngày 22/12, thoát sau 14 phút 53 giây với `TTS_RESOURCE_BLOCKED`.

- `DhBaQTbGB6o` được phục hồi trước discovery, dùng bốn request mới (3.404 token, 0,0010492 USD ước tính) và không gửi lại invocation chưa rõ kết quả. Kokoro chạm guard vật lý trong lúc load model, tự retry một lần và hoàn tất bốn WAV. Job `213f296e-bdf7-493a-8326-9bdeac712f29` tạo MP4 `MACHINE_VALIDATED`, 1080×1920 60 FPS, H.264/AAC, SPARSE_STATIC, 64,8 giây và 3.888 frame. FFmpeg giải mã hết video và audio. Render mất 211,512 giây, working set cây tiến trình cao nhất lấy mẫu 834,68 MiB và RAM khả dụng thấp nhất lấy mẫu 692,29 MiB khi render.
- `DQZf5XokiNP` là checkpoint thứ hai từ batch `kể chuyện` bị dừng bởi browser guard. Bảy request AI thành công (5.511 token, 0,0016286 USD ước tính). Kokoro dừng vì RAM trong lúc load model, rồi tạo được ba WAV sau retry. Lần inference tiếp theo chạm lại resource guard với working set worker đỉnh 861,45 MiB theo telemetry. Retry budget đã hết. Session, ba WAV, ledger và checkpoint vẫn tồn tại. Chưa có render cho bài này.
- Tổng cộng hai lần continuation, 0 discovery mới, 11/18 AI request, 8.915 token và 0,0026778 USD ước tính. Có 1 MP4 phục hồi và 0 MP4 nguồn mới. Chưa đạt nghiệm thu ba MP4 và chưa đo conversion sau thay đổi trên query LIVE mới. Chính sách và backend cô lập đã dừng. SHA-256 của ledger, policy, ngày incident và batch lỗi trong data root gốc giữ nguyên.

Launcher của lượt LIVE chỉ đếm artifact từ discovery mới nên ghi `NO_VALIDATED_VIDEO` mặc dù inventory có MP4 phục hồi. Bản sửa cuối báo hai nhóm riêng và vẫn yêu cầu ba video fresh để báo PASS cho pilot ba nguồn. Windows PowerShell 5.1 chạy lại logic kiểm định trên báo cáo và inventory thật, cho 0 fresh, 1 recovered, SHA-256 `cd05f9e6e0c14d4c1ef24d88ce9cf0234b6722f3d4e66d15f3ee200b94df44cb` và 0 lỗi kiểm định. Báo cáo LIVE gốc được giữ lại.
