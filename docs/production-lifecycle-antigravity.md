# Antigravity | Bàn giao kiểm chứng vòng đời production

Nhánh `feat/threads-card-1080p-sparse`, nền `f10d16de886d968130d1ca48028c02cccb209d0a`. Dùng SHA bàn giao được gửi kèm. Workspace chính `D:/LCOM108_NMLT/code/100_bai_code/Tiktok_Automation_main`. Mọi đường dẫn dữ liệu dưới đây tính từ `D:/TikTokAutomationData/production/pilot-20261206`.

## Phạm vi và kết quả thật

Batch `4cc758dd-e74e-4275-a661-0697c10233a1` đã xử lý xong phạm vi đủ điều kiện. Giữ backend dừng, policy DISABLED và autoPublish=false. Không chạy lại batch hoặc thay đổi các quyết định nguồn. Kiểm tra launcher chỉ đọc từ thư mục `1_nest_backend`:

```powershell
powershell.exe -NoProfile -ExecutionPolicy Bypass -File scripts/production-acceptance.ps1 -BatchPilot -DataRoot 'D:/TikTokAutomationData/production/pilot-20261206' -Port 57492 -Action Status
```

- Bản sao lưu `D:/TikTokAutomationData/backups/lifecycle-20261226-1798226488554/sha256.csv`. Kiểm tra lại 166/166 hash trong backup. 163 tệp nguồn khớp từng byte, gồm batch, discovery run, chín collection, tám sổ ngày cũ và kho cũ. Ba tệp thay đổi là policy, hạ tầng browser và ledger nối thêm.
- Bằng chứng re-probe trong `standalone-acceptance/run-20261226-022355-4c97474c/report.json`. Khoảng gián đoạn khi cleanup 2.049,223 giây. Kiểm tra cây tiến trình trước và sau native probe. Mười PID cũ vắng mặt, năm mẫu, RAM khả dụng thấp nhất 770,05 MiB và commit reserve thấp nhất 5.669,13 MiB trong probe. Monitor thoát mã 0, không còn PID. Lưu proof theo batch và mã chẩn đoán. Sau restart trạng thái vẫn CLEARED.
- Phiên `standalone-acceptance/run-20261227-202343-3e0551e5`, từ 20:23:42 đến 20:38:37 ngày 27/12/2026 (UTC+7), khoảng 895 giây cả vòng đời launcher. Đọc report.json, backend.stdout.log, checkpoint con và inventory cùng nhau. Báo cáo gốc còn result=ERROR do launcher cũ bỏ qua phần tổng kết, stopReason=SAVED_COLLECTIONS_SETTLED và backendStopped=true. Replay chỉ đọc bằng Windows PowerShell 5.1 với code cuối cho CHECKPOINTS_SETTLED, ba kết quả và một MP4 khớp kho. Fixture thiếu bằng chứng artifact và dừng giữa chừng trả trạng thái riêng. Báo cáo gốc được giữ nguyên.
- Chín checkpoint COLLECTED. Sáu nguồn có cờ khả thi thời lượng bằng false, giữ nguyên checkpoint. Ba nguồn cần xác minh lại vì quá 24 giờ, sau phiên còn 0 checkpoint đủ điều kiện và 0 chờ xác minh trong phạm vi này. Chỉ kiểm tra lại đúng permalink, không chạy truy vấn discovery. Cả sáu audit browser xác nhận cleanup, monitor thoát và không còn PID. Không lấy reply mới thay cho nguồn cũ.
- `DKmfX8GJe-T` được xác minh. Ba lượt audio 127.661, 75.366 và 80.069 ms. Render SPARSE_STATIC mất 247.682 ms. `DgfPKRwEwk6` và `DQuSYxhEgC2` dừng ở SAVED_REPLY_NOT_RECONFIRMED trước AI và TTS. Chưa đủ bằng chứng xác nhận toàn bộ reply đã lưu. Không kết luận reply bị xóa.
- Ba reservation continuation, 0 lượt acquisition mới. 817 dòng ledger ban đầu còn nguyên từng byte. Thêm 21 sự kiện tương ứng 7 khóa invocation riêng biệt chưa dùng, mỗi khóa có PENDING → PROVIDER_SUCCEEDED → VALIDATED. 6.092 token, ước tính 0,0016944 USD, 7/120 lượt của ngày. Con số 279 trong applicationReport là lũy kế.
- Video `renders/f3a93c8a-f589-4635-a8db-0b6ae9d0c813/92a094c2-ed33-4baa-b387-cc573ff550d4/video.mp4`. SHA-256 `0e5fd78c1c7a5c4ba90d56739cb8495c523379057eb844280dc185d220d63cc1` khớp artifact và một phiên bản trong inventory. Kho tăng từ 2 lên 3. H.264 1080×1920 60/1, 4.062 frame. Cả hình và AAC dài 67,700 giây. FFmpeg giải mã tuần tự hết hai stream với -xerror. DRAFT, MACHINE_VALIDATED, PENDING. Chưa duyệt chất lượng nội dung, chưa xuất bản.

## Phân biệt kiểm thử và LIVE

- Replay lịch sử với mục tiêu 3 có thể bàn giao sau collection thứ ba ở khoảng 92 giây. Chỉ số khả thi là tín hiệu cung ứng. Quan sát cũ cho một video, hai lỗi xác minh. Chưa có phép so sánh LIVE với batch thích ứng mới.
- Windows S0: sáu cặp HELD/RELEASED ở phiên thật, không còn sáu PID phụ. Có lượt giữ xuyên mốc 5 phút. Đã kiểm tra API thật, gia hạn sau khoảng ngắt mô phỏng, thoát khi lỗi, EOF và tiến trình cha thử nghiệm biến mất. Backend giữ SystemRequired và ExecutionRequired trong thời gian có worker tới khi dọn voice. Không giữ màn hình, không chỉnh power plan. Không có kết quả powercfg /requests do quyền hiện tại.
- Chưa thử ngủ/thức S0 vật lý. Khi chạy pin, Windows có thể thu hồi yêu cầu sau 5 phút kể từ khi hết thời gian chờ ngủ. Xem [PowerSetRequest](https://learn.microsoft.com/en-us/windows/win32/api/winbase/nf-winbase-powersetrequest).
- 113/113 Jest theo thứ tự, 5 suite production-lifecycle, automation, product-pipeline, browser-resource-policy, conversation-quality. Nest build thành công. Parser PowerShell 5.1 và fixture Monitor đạt. Xử lý restart giữa lúc xác minh, Dashboard và tổng kết launcher bản cuối mới được kiểm tra offline.

## Nghiệm thu độc lập tiếp theo

1. Operator chỉ dùng launcher trên backend loopback. Kiểm tra trạng thái, nguồn được phép, ngân sách còn lại, tài nguyên, kho và đúng một heavy worker. Chỉ bắt đầu một lượt LIVE riêng khi được ủy quyền. Giữ DRAFT, nguồn mới, cùng giới hạn. Không tái chạy ba checkpoint đã xử lý.
2. Ghi nguồn điện, thời gian nhàn rỗi thực, sự kiện ngủ/thức Windows, thời gian giữ yêu cầu, PID, khoảng ngắt, gia hạn và cleanup. Trên máy dành riêng cho thử nghiệm, kiểm chứng idle, một lần suspend/resume thật, drain, shutdown và khởi động lại. Xác nhận không rò worker, không tính phí hai lần, không mất checkpoint. Không ép máy dùng chung vào sleep.
3. Với sự cố mới, dừng khi chưa xác minh được quyền sở hữu. Chỉ chạy `-Action Check -ReprobeBrowser -BatchId <incident>` khi backend thuộc launcher đã dừng và đã xác định đúng sự cố. Muốn tiếp tục phạm vi cũ sau khi có proof hợp lệ, dùng `-Action Start -ResumeCollections <original-batch> -ConfirmAuthorizedSources` cùng tham số chung ở trên khi thực sự có quyền nguồn. Giữ cùng scope nếu khởi động lại. Thiếu audit hoặc PID chưa xác minh phải giữ BLOCKED. Không sửa state hoặc dừng tiến trình người dùng.
4. Đối chiếu thời điểm bàn giao batch mới, editorial thực tế, nguồn và parent, ledger, kết quả nhập kho, hash và chất lượng nghe nhìn. Ghi riêng số DRAFT hợp lệ và số video người dùng chấp nhận.
