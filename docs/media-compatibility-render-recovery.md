# Tương thích media và phục hồi render Threads

Baseline `e07c106`. Ca nghiệm thu là `DcwCqbvEiun`, session `225bfa8b-a3c1-41d1-b89f-2d086339f183`, render thất bại `34103885-6c9c-4adb-9946-d375ef3f2588`.

## Lifecycle và quyết định thiết kế

Acquisition chỉ lưu ảnh có bằng chứng thuộc bài cần dùng. Cache giữ nguyên byte nguồn và phục vụ theo SHA-256. Studio đối chiếu URL và loại media với source projection, kiểm tra cache, rồi đưa URI cục bộ và vai trò ảnh vào preview. Sparse planner kiểm tra layout và thu thập các URI ảnh của card và avatar. Baseline dùng codec do FFprobe báo và chỉ chấp nhận JPEG hoặc PNG. Vì vậy ảnh WebP tĩnh có thể qua cache và preview nhưng bị chặn ở worker. Ca này là ảnh 2.046×1.364, có ICC profile và một frame, SHA-256 `1a85c7b9834d9c505ee487f6c74165e6d84cfb6f0cd6aaf5919b87a8d9f737a1`.

Bản sửa dùng chung bước kiểm tra cấu trúc ảnh ở cache và worker. Worker chỉ lấy URI loopback, tắt redirect, giới hạn tải 10 MiB và đối chiếu SHA-256 với URI nguồn khi có. Kiểm tra RIFF WebP và các chunk APNG loại ảnh có tín hiệu hoạt ảnh trước khi decode. FFprobe kiểm tra codec, kích thước và tối đa hai frame. FFmpeg kiểm tra một frame giải mã hợp lệ. GIF một frame có thể qua cổng này nếu được khai báo làm ảnh, còn media có kiểu động trong timeline vẫn theo điều kiện của sparse planner. File hỏng, media video gắn nhầm vai trò ảnh và định dạng ảnh chưa hỗ trợ có lý do riêng. Kiểm định dùng bản scratch từ byte nhận được và dọn file đó sau mỗi lượt.

Chọn hiển thị trực tiếp ảnh đã xác minh qua Chromium hiện có để giữ byte nguồn, provenance, aspect ratio, ICC và alpha đến bước compositing. Chuyển WebP sang PNG có thể tăng tương thích nhưng thêm bản sao, chi phí decode và nguy cơ đổi thông tin màu khi không bảo toàn ICC. Chọn Standard Remotion có thể phù hợp với thành phần động trong các preset hiện hỗ trợ, nhưng không giải quyết đường chuyển timeline 30 FPS sang preset SPARSE_STATIC 60 FPS. Lỗi xác minh vẫn chặn preset yêu cầu SPARSE_STATIC. Resource guard và pipeline mix audio giữ nguyên.

## Phục hồi

`RecoverDraftMedia` tiếp tục hỗ trợ `LOCAL_MEDIA_REQUIRED` trước khi submit. Với render đã kết thúc, thao tác này chỉ áp dụng cho kết quả lỗi tương thích ảnh tĩnh của contract cũ. Cả StudioJob và RenderStore phải xác nhận job gốc đã thất bại. Session revision, preset, selected source IDs, hash timeline, hash preview và các WAV hiện hành phải khớp. Thao tác ghi lại ID render cũ và SHA-256 WAV, rồi dùng một request ID dẫn xuất từ batch, source và render cũ cho job mới. Manifest, snapshot và lịch sử lỗi cũ được giữ riêng.

Khi restart sau lúc StudioJobs đã ghi request nhưng batch chưa ghi job ID mới, executor tìm lại request đó. Nếu worker dừng trước khi tạo MP4 hoàn chỉnh, StudioJobs ghi lần chạy gián đoạn và giữ bằng chứng, không tạo job thứ ba. Có regression cho cửa sổ giữa hai lần ghi. Launcher phục hồi dùng đúng batch, session và render cũ, không đổi preset, không thu thập mới và không cấp ngân sách inference.

```powershell
powershell.exe -NoProfile -File scripts/production-acceptance.ps1 -Action Start -BatchPilot -DataRoot '<bản sao chứa job và WAV>' -Port 57375 -ResumeEditorialBatch 0c8b5769-da8c-4368-82a2-72478f685744 -RecoverDraftMedia -SessionId 225bfa8b-a3c1-41d1-b89f-2d086339f183 -SourceId DcwCqbvEiun
```

Chạy lệnh từ `1_nest_backend`. Dùng một bản sao chứa checkpoint thực tế và backend build hiện tại.

## Kiểm thử

Bảy suite, 67 test PASS và Nest build PASS. Regression bao phủ PNG và WebP tĩnh, APNG và WebP động, GIF nhiều frame, video gắn nhầm, ảnh hỏng, định dạng chưa hỗ trợ, redirect và hash không khớp. Một probe FFprobe/FFmpeg chạy worker verifier qua HTTP loopback trên toàn bộ cache ảnh của bản sao, gồm 5 JPEG và 2 WebP. Cả 7 ảnh qua kiểm định.

## MP4 thực tế

Lượt phục hồi trên `threads-media-recovery-19a3c8d6` trả về `SAVED_DRAFTS_VALIDATED`. Job mới `33373430-1326-4d2a-85c3-e94fe09d0326` hoàn tất qua SPARSE_STATIC và vào kho DRAFT. File có SHA-256 `ba68df8f66916d8699fb7dd5a8779ef8da505e9c6e6d708725cbb586fb8710eb`. H.264/yuv420p 1080×1920, 60 FPS, 4.572 frame, 76,200 giây. AAC stereo 48 kHz có cùng thời lượng. FFmpeg giải mã toàn bộ 4.572 frame, gồm cả hai stream, không báo lỗi. Kiểm tra trực quan tám trạng thái card lấy từ MP4 cho thấy hai trang của cảnh có đính kèm hiển thị ảnh gốc trên gameplay. Đối chiếu waveform đầu và cuối của cả năm cảnh với WAV tại mốc timeline cho độ lệch tối đa một mẫu của phép đo 3 kHz, khoảng 0,33 ms. Hệ số tương quan thấp nhất đo được là 0,998. Đây là phép đo đồng bộ, không phải đánh giá chất lượng đọc.

Kiểm tra SHA-256 cho thấy job JSON, manifest, snapshot và worker log của job cũ vẫn nguyên byte. Hash preview và timeline của hai job bằng nhau. Giữ nguyên năm WAV và ảnh gốc, tạo 0 WAV mới. Inference ledger giống nhau từng byte. Không có thêm discovery run, collection, assessment hoặc batch.

Worker chạy 262,27 giây. Kiểm định ảnh 0,537 giây, chuẩn bị gameplay 24,08 giây, chụp tám trạng thái card 8,224 giây, thu và mix audio 41,431 giây, ghép hình và encode 129,936 giây, encode audio và mux cuối 5,690 giây. Có 26 mẫu tài nguyên. RAM khả dụng thấp nhất đo được là 336,10 MiB, working set cao nhất đo được của cây tiến trình là 992,67 MiB. Từ lúc launcher gọi start đến khi thoát là 318,29 giây, gồm cả xác minh và dừng backend.

Sau khi backend dừng, chạy lại launcher trên cùng bản sao. API trả HTTP 409 `SAVED_EDITORIAL_RECOVERY_INELIGIBLE`. Launcher ghi `RECOVERY_INELIGIBLE` và dừng backend sau khi xác minh phiên do nó sở hữu đang idle. Vẫn chỉ có hai thư mục render (job thất bại gốc và job thay thế), SHA-256 MP4 không đổi. Phần ghi cảnh báo lịch sử và báo cáo retry được hoàn thiện sau lượt render để phân biệt lỗi cũ với trạng thái mới. Kết quả MP4 được giữ nguyên cho nghiệm thu.
