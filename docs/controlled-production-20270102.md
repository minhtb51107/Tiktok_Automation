# Controlled Production · controlled-20270102

Thư mục làm việc là `1_nest_backend` trong workspace chính. Dùng Windows PowerShell 5.1, cùng tài khoản Windows, trên máy đã chuẩn bị profile. Lệnh dưới đây dùng launcher hiện có. Giữ cửa sổ Start mở cho đến khi có báo cáo. Chỉ chạy một launcher Start, không mở backend riêng.

## Điều kiện khởi động

- Chỉ dùng root `D:\TikTokAutomationData\production\controlled-20270102` và profile cục bộ `.studio-data\controlled-20270102\onnx.local.json`. Không chép model, khóa hoặc state vào Git. Kiểm tra `dist/main.js` đã build. Các kho khác phải ngừng sản xuất để giữ danh sách loại trùng và ngân sách ổn định.
- Nghe lại d12, cảnh 2 (CS Air tại 6–9 giây, cách đọc cbi tại 22–25 giây) và cảnh 4 (Chaizoo tại 13–15 giây). Với d20 nghe cảnh 2–4, tập trung vào đại từ, số tiền, tiếng Anh và mức âm. Xem mốc trong `.studio-data/intervention-6aef991/architecture/listen-review.md`. WAV đã lưu phản ánh phiên trước bản sửa. Chỉ xác nhận sau khi người nghe đã kiểm tra và chấp nhận.
- Xác nhận phạm vi sử dụng nguồn, điều kiện truy cập Threads và chi phí LIVE trước khi dùng các cờ xác nhận. Check che khóa HF và tắt LIVE. Start kiểm tra credential cục bộ trước khi bật AUTO. Không suy ra hạn mức còn lại phía provider từ Check.
- Dành ít nhất 1.300 MiB RAM khả dụng, nên có từ 1.500 MiB trước khi mở backend. Cần 1.792 MiB commit khả dụng. Start kiểm tra giá trị thấp nhất của năm mẫu cả trước và sau khi khởi động backend. Nếu thiếu, đóng ứng dụng nặng do mình quản lý rồi kiểm tra lại. Tránh chạy build, ASR hoặc worker khác cùng lúc.

## PowerShell

Từ thư mục gốc của repo, chuẩn bị ở cả hai cửa sổ.

```powershell
Set-Location .\1_nest_backend
$pilot = '.\scripts\production-acceptance.ps1'
```

Kiểm tra cổng rồi chạy Check khi root chưa có công việc. Check khởi động backend cô lập để kiểm tra và lưu policy khi AUTO tắt, sau đó thu hồi backend.

```powershell
powershell.exe -NoProfile -ExecutionPolicy Bypass -File $pilot -Action CheckPort -Port 57374
powershell.exe -NoProfile -ExecutionPolicy Bypass -File $pilot -Action Check -BatchPilot -Controlled -Port 57374
```

Mở report.json theo đường dẫn in cuối lệnh. Kiểm tra cả hostProbe.hostReady và backendProbe.hostReady bằng true, backendStopped=true và chính sách DISABLED. CHECKED_NO_PRODUCTION chỉ xác nhận đã kiểm tra ngoại tuyến.

Chỉ sau khi đủ điều kiện và chủ sở hữu đồng ý, chạy một lần ở cửa sổ 1.

```powershell
powershell.exe -NoProfile -ExecutionPolicy Bypass -File $pilot -Action Start -BatchPilot -Controlled -ConfirmAuthorizedSources -ConfirmHumanListening -ConfirmLiveBudget -Port 57374
```

Cửa sổ 2, chọn từng lệnh khi cần. Q chỉ thoát Monitor. Stop yêu cầu ngừng nhận việc và chờ dọn worker thuộc runtime; dùng Status để xác nhận trạng thái cuối. Để launcher hoàn tất tổng kết.

```powershell
powershell.exe -NoProfile -ExecutionPolicy Bypass -File $pilot -Action Monitor -BatchPilot -Controlled -Port 57374
powershell.exe -NoProfile -ExecutionPolicy Bypass -File $pilot -Action Status -BatchPilot -Controlled -Port 57374
powershell.exe -NoProfile -ExecutionPolicy Bypass -File $pilot -Action Inventory -BatchPilot -Controlled -Port 57374
powershell.exe -NoProfile -ExecutionPolicy Bypass -File $pilot -Action Stop -BatchPilot -Controlled -Port 57374
```

Đọc `D:\TikTokAutomationData\production\controlled-20270102\standalone-acceptance\run-*\report.json`, log backend trong cùng thư mục và manifest theo từng video. Nếu runtime bị gián đoạn, dùng Status trước. Giữ nguyên checkpoint, ledger và lịch sử. Profile từ chối phiên khởi động mới sau khi root có công việc. Trạng thái CONTROLLED_DRAFTS_VALIDATED yêu cầu ba nguồn và ba hash khác nhau, kiểm định máy, video chờ duyệt, đóng backend và policy DISABLED. Người dùng quyết định chất lượng và quyền đăng.

## Thông số đã khóa

- `THREADS_PUBLIC_BROWSER`, TOPIC_FIRST. Bốn hướng tìm kiếm gồm kinh nghiệm đi làm, công việc, phỏng vấn, thực tập. Nguồn đã thấy trong các kho cùng cấp và .studio-data được loại trước khi thu thập sâu. Từ chối chạy nếu có dấu vết dùng AI cùng ngày chưa đối soát ở kho khác.
- 3 video mới, 15 lượt ứng viên, 15 lượt tìm nguồn, 60 request, 122.880 token, ngưỡng chi phí báo cáo 0,50 USD. Giới hạn theo ngày giờ Việt Nam và thời hạn launcher 180 phút, có thể dừng sớm hơn khi hết ngày. Không chạy lại để đặt lại số đã dùng.
- ONNX CPU cục bộ, 1 thread, chunk 145, arena tắt. Admission lạnh/ấm 800/768 MiB, ngưỡng khẩn cấp RAM/commit 256/512 MiB. Một worker nặng, 1080P60, autoPublish=false. Kho tối đa 10 video chờ. Không tự phê duyệt hoặc tự đăng.

## Bằng chứng trước khi chạy

Windows PowerShell 5.1, cổng 57374, lượt `run-20270102-172857-0a4e8b76`. Check hoàn tất, owned=true, active=false, heavyWorkerActive=false. Policy lưu UTF-8 ở revision 2, DISABLED. Backend đã đóng, không còn PID của phiên. Số discovery, ứng viên, yêu cầu AI và video mới đều bằng 0. RAM tối thiểu trước/sau khởi động là 850.36/839.14 MiB, commit còn 12753.8/12243.65 MiB. Máy chưa đủ RAM chạy Start ở thời điểm đo.

Đọc 8 kho, gồm 964 collection và 27 bản ghi video từ 7 nguồn đã render. Launcher truyền đủ 304 ID phân biệt hoa thường. Kiểm thử cô lập xác minh backend hợp nhất danh sách này với lịch sử nội bộ và bỏ qua nguồn cũ trước enrichment. Chưa kiểm tra discovery LIVE.

Replay cũ và mới trên 2.540 mục cho 1.673 → 1.687 mục vượt gate, 818 → 803 mục bị giữ, 1.662 → 1.556 occurrence chưa xử lý, 0 sai lệch khi chạy lại normalization. Readiness offline vẫn 8/28 (7 tập gốc và 1 tổ hợp thay thế). Bộ đối chứng kỹ thuật 28 câu gồm 14 cách đọc mong đợi và 14 ca cần chặn. Đọc đúng 4 → 13, sai 4 → 0, từ chối nhầm 6 → 1, chấp nhận nhầm 7 → 0. WORKSHOP bị giữ vì RKSH. Bộ cũ 24 câu vẫn ghi một xung đột nhãn ở B+ (trước lọt nguyên ký hiệu, sau đọc theo ngữ cảnh). Đây là nhãn kỹ thuật. Chưa có điểm chính xác ngữ nghĩa do người nghe xác nhận.
