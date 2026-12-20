# Thu thập hội thoại thích ứng theo khả năng dựng video

Baseline `b896519`. Đối soát `pilot-20261206` đến hết phút 22:58 ngày 20/12/2026 tại Asia/Ho_Chi_Minh. Số request AI và trạng thái vận hành đến từ báo cáo `run-20261220-220825-e29aa111`. Replay lấy các collection đã hoàn tất trong cửa sổ và nối với batch, search card, trace, kiểm định quan hệ và assessment đã lưu. Trạng thái ứng viên là bản ghi cuối còn giữ trong batch. Không có event journal đủ chi tiết để dựng lại chính xác từng trạng thái trung gian.

## Bằng chứng baseline

| Chỉ số | Quan sát |
|---|---:|
| Discovery run có checkpoint / search card trong các run đó | 16 / 114 |
| Collection hoàn tất / lượt ứng viên theo báo cáo | 76 / 77 |
| Đủ điều kiện thời lượng ước tính trước AI | 14 |
| Dừng thiếu nội dung trước / sau editorial | 49 / 5 |
| Chờ duyệt / quality failed / AI budget exhausted / AI failed / pending editorial | 2 / 5 / 6 / 1 / 8 |
| Request AI / TTS / MP4 mới | 55 / 0 / 0 |
| Thao tác browser / median mỗi collection | 296 / 4 |
| Median tác vụ exact root có audit / RAM khả dụng thấp nhất trong audit đó | 7,69 giây / 276,93 MiB |
| Median cả exact root và lượt hội thoại / tổng thời gian có audit | 28,814 giây / 2.245,72 giây |

Toàn bộ 76 trace dừng vì không thấy permalink mới sau một chuỗi thao tác. Cả 296 thao tác đều là scroll. Có 24 khoảng trống giữa reply count ở detail và số reply quan sát, 13 detail không có count và 39 collection đạt hoặc vượt count quan sát được. Trong 54 ca thiếu nội dung, 16 có khoảng trống count, 9 không có count và 8 có tín hiệu `hasNextPage` ở nhánh structured direct replies của payload đã lưu. Tín hiệu này không chứng minh browser có nút công khai để tải trang tiếp. Đạt count quan sát cũng không chứng minh tất cả reply đã được xác minh đúng quan hệ.

Search card và detail có 63 cặp counter khả dụng, với cùng giá trị trong mẫu. Kiểm tra so khớp prefix bảo thủ không xác nhận trường hợp card bị cắt ngắn trong 76 bài. Card không có dấu đầy đủ nguyên văn nên kết quả đó không loại trừ mất nội dung do projection hoặc định dạng khác. Replay không thấy card nào đủ bộ điều kiện hạ ưu tiên mới. Chưa có mẫu dùng để đo bỏ sót ở bộ lọc đó.

Có 14 collection với 0 reply xác minh, tám collection có ít nhất một reply với parent chain không nối được đến đúng root, và tất cả có ít nhất một context DOM thiếu bằng chứng quan hệ. Context DOM có thể gồm bài được đề xuất. Không quy mọi context thiếu bằng chứng thành draft bị mất. Năm ca sau editorial đã có tổ hợp theo heuristic nhưng assessment đã lưu không còn tập hợp phù hợp. Sáu ca dừng ở `AI_COST_TRACKING_UNAVAILABLE`, một ca ở `AI_PROVIDER_FAILED`. Hai lỗi provider là nguyên nhân riêng ngoài chứng cứ nguồn.

## Các giới hạn

- **20 / 28 reply lưu.** 20 collection đã đạt ít nhất 20 reply xác minh, hai đạt 28. Trong 14 collection có reply bị đánh dấu vượt cap, replay dựng lại được 92 reply bổ sung từ quan hệ structured đã lưu, sau khi cùng graph verifier kiểm tra lại. Không có collection nào chuyển từ thiếu sang có tổ hợp khả thi trong phép replay này. Không nhập các reply replay vào production.
- **12 ứng viên trong optimizer.** 22 collection có trên 12 reply hữu ích, 13 trong nhóm thiếu nội dung. Với 49 ca rớt trước AI, kể cả lấy tám reply xác minh dài nhất trước khi lọc hữu ích hoặc kiểm tra chain, tổng token vẫn dưới ngưỡng ước tính. Tăng pool 12 một mình không giải quyết các ca đó.
- **8 reply trong video.** Bỏ riêng cap 8 chỉ làm ba trong 49 ca vượt được cận trên tổng token thô. 46 ca vẫn dưới ngưỡng ngay cả khi cộng toàn bộ reply đã xác minh. Cận trên không chứng minh ba ca còn lại có tập hợp gắn kết, phù hợp thời lượng hoặc qua editorial. Giữ cả ba giới hạn.

Kết quả bác bỏ cách giải thích rằng chỉ cần nới cap lưu reply là đủ. Với collection thiếu coverage, dữ liệu hiện có không đủ để kết luận bài gốc và toàn bộ hội thoại thiếu nội dung.

## Thay đổi

ContentDiscovery hạ ưu tiên card rất ngắn có counter reply bằng 0 được quan sát trực tiếp, giữ candidate ngoài nhóm đó trước. Card thiếu metadata, có dấu rút gọn hoặc có bài dài vẫn vào ranking bình thường. Tại trang canonical, chỉ dừng sớm cho trường hợp zero có bằng chứng exact và không thấy hội thoại, hoặc khi đã có hai tổ hợp khả thi không dùng chung reply. Các tổ hợp đều qua bộ lọc usefulness, quan hệ và duration optimizer hiện có. AI vẫn quyết định editorial ở bước sau.

Trong một lượt browser, tracker đo permalink mới trên toàn bộ lịch sử snapshot và body mở rộng trên permalink cũ. Chỉ cho phép thêm cửa sổ quan sát bên trong ngân sách hiện hành khi còn khoảng trống count và có tiến triển thực tế. Dừng nếu lặp lại mà không có tiến triển. Giới hạn thao tác, request, card, thời gian và resource guard giữ nguyên. Cùng graph verifier kiểm tra các reply từ 20 đến 28 khi tập 20 thiếu. Chỉ lưu tập mở rộng nếu nó tạo được tổ hợp khả thi. Checkpoint vẫn lưu ngay sau từng collection. Reconcile tiếp tục từ collection đã lưu và xác minh hash, không thêm vòng truy cập lại cùng URL.

Trace mới ghi nguồn reply được báo, quan sát, xác minh, hữu ích và độ phủ. Product pipeline giữ nguyên cổng thời lượng và lưu cảnh báo coverage riêng khi bằng chứng còn thiếu. Ảnh hưởng lên chất lượng nguồn chưa thể suy ra từ replay vì trace cũ không lưu đầy đủ danh sách reply ở từng mốc scroll và hồ sơ AI cho reply chưa thu thập.

Ở checkpoint cuối của replay, chỉ ba collection có hai tổ hợp không dùng chung reply. Không thể quy con số đó thành số lượt dừng sớm thực tế. Ba nhóm có tổ hợp trước AI là `tâm sự` 8/15, `kể chuyện` 5/21, `đi làm` 1/12. `Đời sống` và `mẹo hay` lần lượt 0/15 và 0/13. Đây là kết quả của mẫu ngày 20/12, không phải nhãn cho toàn bộ chủ đề.

## Nghiệm thu có giới hạn

Launcher dùng bản sao `threads-adaptive-pilot-5b79ca30`, mục tiêu một video, tối đa sáu lượt ứng viên, 18 lượt AI, preset 1080P60 và một worker. Lượt đầu phát hiện phép đối chiếu UTF-8 của TOPIC_FIRST được áp cả vào CONTENT_FIRST. Bản sửa giữ kiểm tra UTF-8 trên request, API và JSON lưu, rồi kiểm tra danh sách keyword chỉ khi chọn TOPIC_FIRST. Lượt chạy lại đi qua kiểm tra policy, sau đó API Start trả HTTP 403 `CONTENT_FIRST_AUTHORIZED_SOURCE_REQUIRED`. Runtime hiện tại báo `authorizedSearch=false` và danh sách feed được phép trống. Backend của bản sao đã dừng. Phát sinh 0 discovery, 0 lượt AI, 0 TTS và 0 MP4. Chưa có mức tăng conversion LIVE hay số đo thao tác/tài nguyên trên mỗi MP4 thành công.

Khi runtime đã được cấu hình một phương thức CONTENT_FIRST thực sự được cấp quyền và status xác nhận, chạy từ `1_nest_backend`.

```powershell
powershell.exe -NoProfile -File scripts/production-acceptance.ps1 -Action Start -BatchPilot -DataRoot '<bản sao pilot>' -Port 57376 -DiscoveryStrategy CONTENT_FIRST -VideoTarget 1 -AttemptBudget 6 -AiRequestBudget 18 -MaxRunMinutes 20
```

Tám suite regression, 165 test PASS. Nest build PASS. Replay theo từng source được xuất ra CSV và JSON từ bản dữ liệu đọc tại chỗ. AI ledger trên bản sao và dữ liệu gốc vẫn giống nhau từng byte sau pilot.
