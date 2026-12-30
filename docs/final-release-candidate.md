# Release candidate · lời thoại và phục hồi production

**HOLD — bàn giao Antigravity kiểm định độc lập.** Production chính giữ DISABLED. Không cấp quyền đăng. Thay đổi chỉ áp dụng cho đường sản xuất DRAFT. Mọi số liệu dưới đây dùng cohort đã mở, không phải holdout độc lập mới.

## Cổng phát âm

Đối chiếu báo cáo final_architecture_verification_and_release_selection.md với baseline 849310d. Chạy từ thư mục backend sau Nest build. Cần corpus riêng của Stage A, Stage A.2 và intervention, cùng Git history chứa baseline.

```powershell
node scripts/rc-speech.cjs
powershell.exe -NoProfile -ExecutionPolicy Bypass -File scripts/rc-launcher.spec.ps1 -DataRoot $isolatedE2E
node scripts/release-verify.cjs $isolatedE2E $savedCopy $pilot $otherRoots
```

Replay kiểm SHA-256 từng collection và khóa lựa chọn nguồn. Cột legacy chạy mã cổng cũ tại baseline với cách đọc do corroborated(t) xác lập. Đây chỉ là ablation offline. Cột selected áp dụng điều kiện phát âm RC trên cùng nội dung. Cột verified xác minh thêm projection và quảng cáo. Cột screen là chỉ báo lịch sử độc lập. Không suy ra TTS hay thời lượng đo thực từ một cột riêng.

| Thí nghiệm | Kết quả | Cách diễn giải |
|---|---:|---|
| Baseline đã lưu | 20/28 | Sau lượt xác nhận Qwen lịch sử |
| Rules-only với cổng literal cũ | 23/28 | Khớp dự đoán, gồm d01, d24, d25 |
| Antigravity có thay reply | 25/28 | Dự báo kèm d14 và d27, cần kiểm lại toàn bộ tổ hợp theo cổng mới |
| RC chặn literal không có căn cứ | 3/28 | d13, d20, d23 qua cổng lời thoại trên lựa chọn đã lưu. Không thêm tổ hợp thay thế hợp lệ trong replay giới hạn |
| Khớp cả projection và gate của session | 2/28 | d20 và d23. Chỉ d20 cùng vượt screen lịch sử |
| Stage A.2 | 19/24 → 14/24 | Cùng 24 nhóm, so sánh legacy bỏ model với RC siết literal |

192 collection, 2.540 item, 35 cách đọc có căn cứ, 1.550 item qua cổng, 940 item có ít nhất một điểm cần giải nghĩa, 2.188 occurrence tồn đọng. Các nhóm có thể chồng nhau. Audit trước đó chấm 30 cách đọc. Năm lượt áp dụng tăng thêm cần phúc tra độc lập. Không có mẫu HUMAN_CONFIRMED mới.

Trong 28 lựa chọn, cổng RC khi bỏ corroborated chỉ cho 2/28 qua. d20 là trường hợp duy nhất được mở toàn bộ. Khi cố định cổng này trên Stage A.2, quy tắc tăng từ 10/24 lên 14/24 nhóm. Việc siết literal mất 5 nhóm so với ablation legacy.

Bản ghi DRAFT_CORROBORATED gắn item, source, offset, phiên bản, hash và đoạn bằng chứng. Override đã có được ưu tiên. Phần còn mơ hồ đi qua nhánh chọn lại tập reply đã xác minh khi còn đủ điều kiện. Mọi cách đọc tắt chưa rõ nghĩa tiếp tục chắn TTS tự động. Không dùng điểm tin cậy AI để bỏ qua cổng.

## Chạy tách biệt

d24 qua launcher và backend thật trên bản sao, report run-20261230-210655-abf592e2. Đọc r thành rồi được lưu tại offset 195, không phát sinh request AI. Các từ chưa rõ như t, c, e còn giữ review. d25 chỉ replay, k trong câu nói về điểm được mở thành không. Cả hai chưa có TTS hay MP4 mới. Dữ liệu gốc và ledger giữ nguyên.

d20 chạy trực tiếp resolveDraftPronunciation trên session thật đọc vào RAM, với adapter chỉ ghi trong RAM và không cấu hình provider. Giữ nguyên nguồn, projection và nội dung hiển thị. Cổng thoại đi từ 2/4 đến 4/4 item, đây là mở khóa toàn bộ ở bước lời thoại. Hash mới theo thứ tự 7718b989290e, e28b7f752340, 24278341e9ef, b97c1c1a02ca. Hai item cần thay cách đọc, gồm ck và ba lần A/a. Đầu vào WAV đầu dài 11.475 s vẫn trùng hash. Checkpoint thứ hai có 1/5 chunk ghi xong, đọc ck cũ. Khi hash đổi phải giữ file cũ và tổng hợp theo khóa mới. Kiểm lại bytes và chữ ký trước khi dùng. Không cắt ghép chunk giữa các khóa.

## Hạ tầng và phục hồi

| E2E gốc | Pha | RAM tối thiểu lúc admission, MiB | Commit reserve, MiB | RAM thấp nhất khi chạy, MiB | RSS đỉnh ghi nhận, MiB | Thời gian job lỗi |
|---|---|---:|---:|---:|---:|---:|
| d12 | Cold | 344,17 | 10.666,74 | 244,85 | 518,30 | 23.375 ms |
| d20 | Warm | 677,54 | 9.466,24 | 248,55 | 750,67 | 12.505 ms |
| d26 | Cold | 531,75 | 10.577,09 | thiếu sample | thiếu sample | 3.270 ms |

Cả ba bị guard, commit còn dư. d26 dừng phía Node trước khi có bằng chứng model load. Ba điểm dữ liệu không xác lập rò bộ nhớ hoặc OOM. Đây là biên vận hành tạm thời. Dành thêm 640 MiB cold và 480 MiB warm trên sàn 256 MiB, tương ứng yêu cầu 896/736 MiB trước synthesis tự động. Đo tối thiểu năm mẫu, đo lại có giới hạn, duy trì guard khi chạy, giữ sàn commit 512 MiB và admission commit 1.792/1.024 MiB. Các cảnh báo cold/warm cũ còn hiệu lực. Máy có thể bỏ lỡ cơ hội khi bộ nhớ sát biên.

Không rearm tự động hàng loạt. Một lệnh phục hồi TTS chỉ rõ batch và session được phép đặt lại một đợt đo sau ADMISSION_DENIED với retries bằng 0. Giữ previousProbes, kiểm input và danh tính worker, không cấp thêm lượt tổng hợp khi đã dùng. Khi không qua, để nguyên checkpoint. Tách worker proxy bằng no_proxy/NO_PROXY cho loopback. Giữ proxy ngoài và bypass đã có. Smoke FFmpeg qua HTTP local và proxy fixture trả 400 trước sửa, exit 0 sau sửa, proxy chỉ nhận một lần. Chưa kiểm chứng render mới dưới proxy.

## Kiểm định DRAFT cũ

Dùng manifest, inventory, SHA-256, probe và PCM giải mã từ MP4. 10/10 scene đối chiếu đúng chuỗi và hash đầu vào Kokoro ở thời điểm tổng hợp. Tương quan nhỏ nhất 0,9992 giữa WAV và track giải mã tại vị trí timeline, lệch tối đa quan sát 0,375 ms qua tìm kiếm ±50 ms. Kiểm tra lặp trên đầu vào từng cảnh bằng gate RC. Đối chiếu bổ sung bằng Whisper base tiếng Việt chạy CPU cục bộ trên hai MP4. ASR có thể tự sửa lỗi và đọc sai tên riêng.

- d11, 72,100 s, 4.326 frame, 69,509 s narration. TTS 203,3 s, render 219,7 s ở lần chạy cũ. Cùng reply đọc CV theo cả hai dạng, còn t trước tuổi và trong cụm công ty t. ASR đoạn từ 12,92 s ghi được CV nhưng nghe máy trả T2K ở đoạn tiếp theo. Cần nghe lại cách xưng hô và giọng điệu.
- d22, 76,233 s, 4.574 frame, 73,599 s narration. TTS 215,9 s, render 229,4 s lịch sử. Input chứa 14 chữ t/T, RV, đb. ASR ở 15,72–25,26 s có chuỗi âm tiết rời thay cho RV, khoảng 28–36 s biến đại từ thành tế. Đều là cờ kiểm tra, chưa có nhãn người nghe.
- Cả hai là AVC 1080×1920 60 FPS, AAC stereo 48 kHz, chưa được duyệt. Xem kết quả theo session trong JSON riêng. Source d22 đã có bản khác ở pilot trước đó. Đối chiếu manifest local tìm thấy bản có timestamp 25/12, đánh giá độc lập còn ghi nhận ngày 20/12. Không tính là nguồn mới.

SHA-256 tham chiếu từ inventory của hai bản DRAFT cũ

- d11 `28bf37741f80dac127676fad424c4dd729ae24037e3486bf8095c1676eecc33d`
- d22 `e369b2a00bfbf244c3a949779db1e5a6ff947967df7d698effdf810e7ade4d04`

## Kết quả khôi phục d20 và bàn giao

Giữ cohort cố định d10, d11, d12, d20, d22, d26. Dữ liệu gốc 2/6 MP4 kiểm định máy, 1/6 có nguồn chưa tìm thấy trong các kho trước. d10 bị proxy loopback ở renderer. d12/d20/d26 bị resource guard. Hai bản cũ bị giữ nếu phát lại cổng lời thoại RC. RC tạo 0 MP4 mới, tổng MP4 trong cohort vẫn 2/6. Dữ liệu không đủ ước tính video/giờ. Chưa có xác nhận chất lượng từ người nghe.

Kiểm tra d20 trên bản sao rc-rules-849310d, session 702b84b0, batch 553c7ce3. Lượt đầu ba ngưỡng thấp nhất theo probe 891,33 / 814,27 / 836,90 MiB. Sau khi triển khai rearm có scope, chạy đúng một lần qua launcher, 21:20:35–21:23:13 giờ VN. Các probe 732,08 / 766,77 / 560,82 MiB. Commit cuối còn 8.654,8 MiB. Kết quả TTS_RESOURCE_BLOCKED, ADMISSION_DENIED, SYNTHESIS_HEADROOM. Tiêu 0 retry synthesis. Không khởi tạo model, không thêm WAV hoặc render. Hash của session, WAV gốc, manifest và chunk đầu không đổi. Không hạ floor hoặc lặp lại rearm. Lệnh tái hiện dưới đây chỉ áp dụng trên bản sao **đủ điều kiện, chưa rearm** khi có đủ dư địa vật lý cho cả backend lẫn worker. Giữ production gốc DISABLED. Không khởi động song song.

```powershell
$batch = (Get-ChildItem "$savedCopy/product-jobs/autonomous/553c*.json").BaseName
$session = (Get-ChildItem "$savedCopy/702b*.json").BaseName
powershell.exe -NoProfile -ExecutionPolicy Bypass -File scripts/production-acceptance.ps1 -Action Start -BatchPilot -ResumeEditorialBatch $batch -RetryEditorialTts -SessionId $session -DataRoot $savedCopy -Port 57419 -MaxRunMinutes 26
```

Không discovery. d24 và d20 đều ghi 0 yêu cầu mới, 0 USD phát sinh tại provider. Kiểm SHA-256 ledger ở pilot, bản E2E gốc và cả hai bản sao cùng prefix 078cd9a8bf0e. Các policy cuối DISABLED. Tình trạng d20 tại cuối phiên ở run-20261230-211953-c7c6dde2/report.json. Policy production chính tắt xuyên suốt.

Nest build thành công. 4/4 Python checkpoint Kokoro. 322/322 ca Jest ở 9 suite trên bản RC, 45,768 s. PowerShell 5.1 kiểm hai MP4 thật, từ chối job cũ và session anh em. Kiểm tra cục bộ trong .studio-data/intervention-6aef991 với final-regression.json, release-build.log, rc-ablation.json, media-release.json, asr-e15b.json, asr-225b.json. Không đưa văn bản cá nhân, WAV, manifest hay ledger vào Git.

Điều kiện phát hành tiếp theo là giải phóng RAM bên ngoài trước khi xét lại d20 theo quy trình được phép, kiểm WAV và chunk đúng khóa, kiểm lại MP4 đúng root/session/job mới và nghe lời thoại. Antigravity cần đánh giá độc lập các trường hợp chặn quá mức và nghĩa của cách đọc mới. Chưa đủ bằng chứng để bật vận hành unattended.
