# Stage A.2 — Controlled inference, bàn giao Antigravity

**HOLD. Giữ production đóng.** Cổng kỹ thuật phát âm trên draft dev cải thiện, lỗi vô hiệu hóa cache được sửa. Tỷ lệ phản hồi đầy đủ, sai từ chối và khả năng tổng quát hóa chưa đạt. Chưa có người độc lập xác nhận ngữ nghĩa. Không mở discovery, production LIVE, TTS, render hay publishing. Chỉ có phép thử inference được phê duyệt.

[Chỉ số tổng hợp, dấu vết từng đơn vị và digest](stage-a2-results.json) · [Runner offline Stage A sửa replay](../1_nest_backend/scripts/stage-a.cjs) · [Runner A.2](../1_nest_backend/scripts/stage-a2.cjs) · [Chấm offline](../1_nest_backend/scripts/stage-a2-score.cjs)

SHA-256 protocol `de29bacf622d5d00a1390ce2002110841775b07ac7e6e685acc26884620ace70`. Baseline 0567049 và candidate d0a9e21 được đối chiếu trực tiếp bằng Git. Kết quả này dùng cho review trên feature branch. Không merge main hoặc đổi policy.

Môi trường `Tiktok_Automation_main`, nhánh `feat/threads-card-1080p-sparse`, parent `d0a9e21e161bfbef66b7e391516f6662cdc1ecc3`. Antigravity xác nhận commit bằng Git và đối chiếu protocol, agentKey, scoreSha256. Giữ stage-a2.cjs và stage-a2-score.cjs theo đúng byte khóa (LF) trước khi đối chiếu.

## 1. Phạm vi candidate

- A: máy đọc, prompt và validator tại 0567049. D: d0a9e21 trước sửa, chỉ dùng đối chiếu offline. B: máy đọc đã sửa với builder và validator A. C: cùng máy đọc B với prompt và validator đã sửa. Khoanh 3 arm thật A/B/C. D chưa được gọi provider trong thí nghiệm này.
- Checkpoint thường và yêu cầu hủy đều công bố epoch **sau** replaceFile thành công. Lời gọi xếp hàng hoặc ghi thất bại không thể làm cache cũ mang epoch đã commit. Khi scan vắt qua commit, cả nhóm đang đợi bỏ snapshot trộn và đọc lại. Revision ngày, deadline, giới hạn tài nguyên, lúc đổi ngày và lập lịch thật giữ nguyên. Cache nằm trong bộ nhớ của backend một writer.
- Speech rules 3.4, numbers 6. Mở rộng tín hiệu phủ định phục vụ rule có sẵn. Rule đọc chữ cái xét biên từ đã được cấp phép thay thế cạnh nó, trước khi chốt edit. Giữ offset và kiểm tra fixed point, không chạy đến hết lỗi bằng vòng lặp. Với khoảng ngày, trace thực tế ở máy này đánh vần chữ viết tắt kế tiếp ở lượt hai. Cảnh báo số dùng cả từ Unicode chứa chữ và số để không cắt mất prefix/suffix. Giữ tương thích replay với phiên bản số 5 và từ điển 3.3. Không sửa văn bản hiển thị.
- Validator tích cực bổ sung bằng chứng ngữ cảnh. Thiếu tín hiệu riêng cho một nghĩa không chặn đường initials của nghĩa khác. Ví dụ hồ sơ/học sinh và bảo hành/bảo hiểm. Một chữ và cách đọc không theo initials vẫn cần bằng chứng cục bộ. Câu có thời gian đã trôi qua có thể được giải quyết offline. Giữ chốt sai vị trí, sai term, chứng cứ, decision, register và chữ tục. C không được phép suy diễn chỉ vì output nghe trôi chảy.
- Đã đưa reply selection và discovery về thuật toán baseline. Diff từ baseline ở product pipeline chỉ còn thay đổi liên quan status. Kết quả nghiên cứu cũ giữ tại [Stage A](stage-a-antigravity.md). So sánh rank trước đây có bất đối xứng fallback, không còn phù hợp để quy lỗi cho riêng scorer. Thin discussion có hai ca hoãn mô phỏng trên 120 dev, 0/32 eval, không có bằng chứng tiết kiệm crawl thực. Đã bỏ cả hai khỏi production.
- Sửa stage-a.cjs để so sánh trên cùng ID, thứ tự gốc trong pool và lựa chọn sau xử lý ngoại lệ đã lưu. Không lấy plan đầu thay cho lựa chọn đã qua review, điều chỉnh thời lượng hay pronunciationAlternative ở một nhánh. Cả hai cell kiểm tra cùng lựa chọn, fail nếu ID thiếu hoặc mất root. Scope và thứ tự reply dùng baseline. Đây là hiệu ứng speech có điều kiện trên reply cố định. Không tái tạo phản hồi provider giả để chạy lại fallback. Chỉ số deferral bằng 0 vì policy này bị tháo. Các con số ablation rank không còn là cổng phát hành.

## 2. API và tính nhất quán

GET /api/studio/automation/status; Nest trên loopback, cùng snapshot, 100 lần mỗi arm, gồm mẫu đầu, nearest rank. Read là calls qua fs.promises.readFile. Sử dụng số cũ đã lưu cho A và D. C chạy trên backend cô lập. Cả hai bộ đếm continuation đều 0 trong 100 mẫu C. Không giả định các lần poll là quan sát độc lập.

| Phiên bản | p50 ms | p95 ms | Lạnh ms | Đọc lạnh / ấm |
|---|---:|---:|---:|---:|
| A | 3806,58 | 5609,94 | 9012,82 | 217 / 217 |
| D | 33,62 | 42,76 | 914,79 | 181 / 40 |
| C | 22,48 | 34,94 | 1303,83 | 181 / 40 |

Tái sử dụng verify-status-api.js của Antigravity trên bản sao tạm, chỉ điều chỉnh đường dẫn workspace và output cục bộ. Đã tránh ghi đè kết quả độc lập. Kiểm tra delay ghi thật: trước / trong / sau / đọc lạnh đối chứng = **1 / 1 / 2 / 2**, staleCacheBugReproduced=false. Trong D từng là 1/1/1/2. Fixture day write ghi lại ngày cho cùng count 1→1, có scan lại. Mốc 24 h đổi 1→0. Test riêng mock atomic rename thật trên thư mục tạm kiểm tra cả trường hợp rename lỗi, service mới và đọc đồng thời vắt qua epoch.

| Tình huống bổ sung | Kết quả C |
|---|---:|
| 49 GET ấm tuần tự của harness độc lập | p95 52,71 ms |
| 10 poll đồng thời, cold | p95 843,11 ms, 541 read |
| 10 poll đồng thời, warm | p95 133,82 ms, 400 read |
| Trong tick giả lập có stop, 35 poll | 0 lỗi HTTP, p95 914,84 ms |
| Stop khi đang tick | 201, 3647,92 ms |

**Đạt 150 ms cho phép đo tuần tự; không đạt ở cache lạnh và khi tick như trên.** Không tuyên bố SLA tổng quát. Chờ rename có thể đọc snapshot đã bền trước đó. Sau khi commit, request mới phải thấy epoch mới. Không bảo đảm giao dịch đa tiến trình hoặc tất cả tệp cùng commit.

## 3. Quét toàn corpus yêu cầu

Trước khi mở gap đã đóng băng bản biên dịch, runner và protocol. Bộ eval cũ chỉ là **Regression Set**. Thứ tự A / D / C. B dùng chung engine deterministic của C.

| Tập | Số item | Đủ điều kiện offline | Fallback NOT_IDEMPOTENT | Target lẻ cần xử lý | JSON payload byte trên item cần hỏi |
|---|---:|---:|---:|---:|---:|
| Dev | 1.558 | 1.268 / 1.307 / 1.312 | 9 / 12 / 3 | 338 / 265 / 264 | 134.186 / 107.358 / 107.024 |
| Regression | 447 | 391 / 396 / 396 | 2 / 2 / 0 | 56 / 50 / 50 | 20.300 / 18.430 / 18.430 |
| Cộng | 2.005 | 1.659 / 1.703 / 1.708 | 11 / 14 / 3 | 394 / 315 / 314 | 154.486 / 125.788 / 125.454 |
| Gap, tách riêng | 350 | 312 / 316 / 316 | 1 / 1 / 1 | 31 / 25 / 25 | 11.440 / 9.465 / 9.465 |

- Đã sửa 3/3 regression mới trên dev. Tổng số được tính ở tất cả item bao gồm các dòng trước và sau cùng BLOCKED. Con số 0→3 của audit phản ánh ba lỗi mới trong phần thay đổi, không phải tổng warning trên tất cả item. Còn 3/2.005 và 1/350 fallback. Khi guard trả lại nguyên văn, không coi là xử lý thành công. Kiểm tra thêm lượt trên spokenText hợp lệ không thấy đổi. Không có item đã đạt bị rớt khi so với A. Trên 2.005 item, số cảnh báo 133 → 117, số item cảnh báo số 117 → 112. Tỷ lệ đủ điều kiện tăng 82,74% → 85,19%. Tổng target giảm 20,30%, byte giảm 18,79%. Mục tiêu gửi đi chỉ là một phần các blocker.
- Đối chiếu theo nội dung NFC và khoảng trắng với 78 dòng đổi đã được Antigravity kiểm tra: trùng 78 nguồn, trong đó 75 đầu ra C còn trùng D. Ba đầu ra đã sửa và tám thay đổi ngoài 78 cần đánh giá lại. Rà soát thủ công bởi agent thấy tối thiểu hai ca JD trong ngữ cảnh tuyển dụng bị chuyển thành đơn vị giây và một ca 1l có thể bị đọc nhầm là lít thay vì một lần. Hai ca JD trong 11 ca đổi lời đọc so với D là **ít nhất 2/11 rủi ro được nhận diện ở text đề xuất**, không phải mẫu đại diện hay tần suất lỗi trên âm thanh. Một trong số đó đã qua gate, một vẫn bị chặn. Có thể là lỗi cũ bị lộ sau khi không còn rollback. False activation độc lập trên cả corpus **NOT VERIFIED**. Không chỉnh rule sau khi xem kết quả.
- Cùng 23 draft dev sau fallback: 6 → 10 → 11 qua offline; replay ghép cặp A/C 5 tăng, không giảm, p hai phía 0,0625, Wilson 95% C 29,24–67,04%. 19 plan đối chiếu được gồm 4 → 7. Target 26 → 6 → 6, draft cần hỏi 11 → 5 → 5, payload 13.509 → 4.799 → 4.799 byte. So với A giảm 76,92% target và 64,48% payload. 7/23 bị chặn trong C không có target để gửi. Regression 1/1 → 1/1 → 1/1, không dùng làm ước lượng tổng quát. Gap không có draft hoàn chỉnh lưu sẵn. Chưa xác minh Draft → TTS-ready ≥75%.

## 4. Controlled inference

### Protocol và sai khác so với Mục 4

- Hash protocol và code trong JSON. Bản lab lưu từng hash payload, thứ tự, occurrence, cả ba bản JS, manifest corpus và reference. Đã đối chiếu digest sau thu thập. Trước call đầu đã lưu khóa đầu vào và phiếu AGENT_ASSESSED, trước khi xem bất kỳ câu trả lời provider nào. Không thay đổi implementation, input hoặc ngưỡng sau đó. Tệp chấm điểm và phân tích hậu nghiệm tách khỏi khóa. Blind ở đây là chưa được xem phản hồi khi đặt nhãn, không phải chấm mù bằng con người.
- 24 đơn vị ghép cặp (72 ô), mỗi nhánh nhận cùng nhóm text. 10 gap có 10 root và 10 tác giả root khác nhau, 4 khả thi theo proxy, 6 theo thứ tự supply. Có một tác giả root trùng lịch sử dev, không thấy nguyên văn đoạn đã chọn trùng dev. Có tín hiệu văn bản gần trùng, cùng chủ đề, nên chưa đủ điều kiện khẳng định độc lập thống kê hoặc giữ kín tuyệt đối. Tập gap được ưu tiên bằng metadata đã đóng băng. Không tạo nhãn mới để tinh chỉnh.
- 8 đơn vị kiểm soát tổng hợp có đa nghĩa, chữ đơn và negative controls. Một đơn vị có nhiều vị trí. 6 nguồn hồi quy từ audit và eval. Chỉ có 5 draft lưu riêng biệt, vì vậy dùng 5 draft có root tương ứng và 1 hội thoại regression cùng nhóm. Các đơn vị thật là trích đoạn gồm root và tối đa hai reply trực tiếp, không phải sáu video hoàn chỉnh. Tổng 37 đoạn. Những mẫu đã xuất hiện trong kiểm thử validator không được tính như holdout.
- 27 vị trí trong hợp các target, 22 có cách đọc tham chiếu và 5 yêu cầu giữ an toàn. Trong đó gap có 8 vị trí chấm được trên 5/10 nhóm phát sinh call. 4 kiểm soát âm gồm mã điểm, hai phát ngôn tục và một cách viết đa nghĩa. Mã điểm không đi qua model nên không tính là một quyết định từ model. Giữ nguyên điều kiện tạo target và chấm quyết định xác định tới đúng token đã sửa. Không ép gọi cho input đã sạch.
- Dùng provider HF đã cấu hình, model theo JSON tổng hợp, temperature 0, 512 output token, JSON object, chạy tuần tự, xoay thứ tự ABC/BCA/CAB, cách ít nhất một giây, không retry. B thay dependency speech của bộ đóng gói A. C dùng contract và validator mới. So sánh C/B đồng thời thay prompt, evidence và validator. Từng arm có ref riêng. Không diễn giải sai khác ngẫu nhiên của đầu ra một lần là hiệu ứng riêng validator.
- Thực tế 39 call đã hạch toán, 33 ô không có target. Không còn target bị cắt ngoài request. Giới hạn nhỏ nhất giữa 72, policy và provider. Chính sách 120/ngày, provider 100/ngày, 204.800 token đầu ra và 0,50 USD. 0 request đầu ngày trong ledger đối chiếu, 19.968 token đầu ra dự phòng. Sổ lab riêng. Chi phí USD dựa trên usage thực nhân đơn giá cấu hình, không có hóa đơn xác nhận. Trần thử riêng 0,05 USD. Không reset ledger sản xuất.

### Kết quả định lượng

| Chỉ số | A gốc | B chỉ sửa speech | C thêm prompt và validator |
|---|---:|---:|---:|
| Call / 24 nhóm | 15 | 12 | 12 |
| Token vào / ra | 6.630 / 1.852 | 4.921 / 1.425 | 6.974 / 1.221 |
| Tổng token | 8.482 | 6.346 | 8.195 |
| USD theo cấu hình | 0,0024372 | 0,0018392 | 0,0021274 |
| Mean / p95 call ms | 2325,5 / 3931 | 2134,6 / 3635 | 1895,1 / 3187 |
| Đúng JSON nghiêm ngặt và đúng shape | 13/15 | 10/12 | 9/12 |
| Đúng toàn bộ ref, term, evidence, quyết định và đủ row | 2/15 | 2/12 | 3/12 |
| Target gửi / chưa được validator giải quyết | 27 / 20 | 20 / 15 | 20 / 17 |
| EXPAND đúng trong số EXPAND được nhận | 5/7 | 4/5 | 3/3 |
| Câu trả lời đúng bị từ chối, kể cả sai evidence | 6/9 | 6/9 | 2/5 |
| Sai do mở rộng trap | 1 | 1 | 0 |
| Mở rộng sai trên tổng mở rộng đã nhận | 2/7 | 1/5 | 0/3 |
| Tự giải đúng + AI đúng | 0 + 5 | 7 + 4 | 7 + 3 |
| Đúng theo nhãn agent / 22 | 5 | 11 | 10 |
| Giải hết target tham chiếu của nhóm, không mở rộng sai | 2/15 | 6/15 | 6/15 |
| USD / nhóm giải hết theo proxy | 0,00121860 | 0,00030653 | 0,00035457 |

Tổng 23.023 token, 83.238 ms cộng latency provider, 0,0064038 USD. Không tính thời gian pacing vào latency. Tỷ lệ 3/3 có khoảng Wilson 95% 43,85–100%. Cận trên hai phía cho 0/3 lỗi là 56,15%. Không đủ căn cứ công bố an toàn. Không có dự đoán mới về chi phí trên MP4. Một nhóm giải hết mục có nhãn vẫn có thể vướng các gate khác của draft.

| Coverage đúng theo agent | A | B | C |
|---|---:|---:|---:|
| Gap | 1/8 | 3/8 | 2/8 |
| Bẫy | 2/6 | 3/6 | 2/6 |
| Hồi quy | 2/8 | 5/8 | 6/8 |

Gap C so với A +12,5 điểm phần trăm, thấp hơn +20. Coverage trên phần kiểm soát và regression có đóng góp của deterministic. C chỉ đạt 9/12 wire shape, 3/12 theo contract đầy đủ và 0/4 contract đầy đủ trên gap. Có 3 phản hồi không parse JSON nghiêm ngặt ở C. Có 3 hàng bị loại vì evidence, và probe vẫn còn nhiều quyết định chưa được xác thực. Review, thiếu evidence, bỏ sót hoặc parse lỗi đều không được coi là mở rộng đúng. 0 false rejection đo được ở C trên bẫy có mẫu số chỉ 1 đề xuất đúng. Không diễn giải 0/1 là bằng chứng khái quát.

**Kiểm tra phụ tách validator**. Giữ nguyên các request/response A/B/C và target, đổi duy nhất bộ validate từ D sang C. Với cùng 23 đề xuất mở rộng khớp khóa tham chiếu, số nhận đúng tăng 10 → 14. Bốn lần được khôi phục gồm 3 lượt cùng một nghĩa học sinh và 1 lượt bảo hành. Hai quyết định phủ định không có căn cứ đã bị chặn. Không cộng số này như 23 nguồn độc lập. Thiếu mẫu xác nhận cho các nghĩa được xử lý sẵn ở offline. Bộ test cục bộ bảo vệ đường cũ, không chứng minh false rejection ngoài mẫu.

### Điều kiện phát hành

**NO-GO** cho cả gói và cho rollout unattended. Không đạt 95% giao thức và zero malformed; không đạt tăng 20 điểm gap. Sai nghĩa nghiêm trọng ≤1%, độ chính xác ngữ nghĩa ≥98%, false rejection trong vận hành, và TTS-ready ≥75% đều **NOT VERIFIED**. Không có nhãn HUMAN_CONFIRMED, chưa xác minh âm thanh. Trạng thái instant cache có bằng chứng vận hành, p95 lạnh và lúc scheduler hoạt động chưa đạt. Không thay fallback, không tăng chi phí, không chạy lại inference để lựa kết quả đẹp.

### Phạm vi mẫu và giám sát

Đã xác minh 16 root khác nhau và 16 tác giả root khác nhau cho 16 nhóm tự nhiên. 24 đơn vị thử độc lập ở mức nhóm, không coi từng target hay ba câu trả lời trên cùng đơn vị là ba mẫu độc lập. Có 24 đơn vị mỗi arm, 15 đơn vị có ít nhất một nhãn cách đọc và 9 đơn vị thiếu tham chiếu dương. Mẫu số phủ là hợp target A/B/C, phép chấm cơ học không bắt được các từ bị bỏ sót đồng thời cả ba nhánh. Nhãn AGENT_ASSESSED không có giá trị phê duyệt. Bộ câu hỏi ẩn nhánh, dùng cùng context và không gửi đáp án. Nhãn do agent đặt sau khi xem input nên có thiên lệch. Phiếu blind và hash input không chứng minh phán quyết độc lập của người.

Các mức cấu hình trong bảng budget là tham số thực nghiệm. Điều kiện request và cấp quyền chung trong ứng dụng vẫn có hiệu lực. Không suy rộng số liệu ledger từ ảnh chụp thành số dư nhà cung cấp qua mọi client. Chỉ chấm lại offline, không phát lại request.

## 5. Đối chiếu độc lập

- Làm việc từ thư mục backend chính thức. Chỉ dùng dữ liệu đã ẩn khỏi Git. Lab cục bộ `.studio-data/stage-a-0567049` giữ corpus đóng băng và dist-base. Thư mục cạnh nó `.studio-data/stage-a2` giữ dist-a của d0a9e21, protocol, units, ledger riêng, agent-key, phản hồi và báo cáo. Xác minh lại 879 hash bằng lệnh dưới. Dùng bản JS nguyên trạng trong dist của phiên bản sửa để giữ chữ ký. Đối chiếu Git trước khi build lại. Nếu line ending hay bytecode khác, đối chiếu tệp gốc đã khóa, không thay chữ ký. Mọi tệp đầu ra dùng ghi độc quyền. Luôn làm việc trên bản sao lab riêng.
- Các lệnh đọc offline, từ backend. Tạo bản sao mới của lab và giữ đúng tên hai thư mục kề nhau nếu cần ghi lại score. Lệnh cuối chỉ chạy khi tệp comparison.json chưa tồn tại trên bản sao. Không gọi invoke khi kiểm định.

~~~powershell
$lab = '.studio-data/stage-a-0567049'
$run = '.studio-data/stage-a2'
node scripts/stage-a.cjs verify $lab
$lock = (Get-FileHash "$run/protocol.json" -Algorithm SHA256).Hash.ToLowerInvariant()
$key = (Get-FileHash "$run/agent-key.json" -Algorithm SHA256).Hash.ToLowerInvariant()
Get-Content "$run/comparison.json" -Raw -Encoding UTF8 | ConvertFrom-Json | Select-Object -ExpandProperty table
node scripts/stage-a2-score.cjs $lab $run $lock $key
~~~

Đối chiếu hai hash với protocol và agentKey trong JSON tổng hợp. Các file raw giữ cục bộ, không đính kèm nội dung thật hay credentials. Khi xác minh false rejection, phân biệt phản hồi sai ref, thiếu segment, schema, đọc sai nghĩa và từ chối đúng. Bộ chấm đếm đề xuất đúng theo từ khớp NFC/chữ thường/khoảng trắng và ref, không coi validation fail là phán quyết bất đồng ngữ nghĩa. Mục critical là gắn cờ bảo thủ cho mọi expansion khác tham chiếu, không phải quyết định chính thức về mức nghiêm trọng.

Runner stage-a.cjs tại d0a9e21 chỉ dùng tái kiểm toán Stage A. Bản hiện tại dùng giao thức 2.0. Tái lập development bằng bản sao riêng có before.json, manifest.json, blind-dev.json, dist-base và corpus. Chạy predict rồi ablate trên dev. Kết quả ablation-candidate-dev mới đã chạy trên 23 session, không có thay đổi reply giữa các nhánh. Đã mở eval và gap. Hai tập từ đây là regression. Mọi iteration tiếp phải có tập khác biệt theo tác giả, root, thời gian và các bản gần trùng, và nhãn người Việt chấm mù trước khi xác nhận phát hành.

### Kiểm thử kỹ thuật

Nest build thành công. Regression 338/338 trên 11 suite thực có, gồm 36 ca stage-a.spec.ts. Một lần khai báo nhầm đường dẫn suite discovery không tồn tại. Sau đó chạy suite discovery-diagnostics thật cùng evaluation-router và ai-provider, 50/50, cộng 288/288 ở tám suite trước. Test tách reader đồng thời, TTL, đọc chồng ghi, lỗi rename, restart, phủ định, lịch, ranh giới số, từ đa nghĩa và bằng chứng sai. Chỉ báo cáo riêng 39 request provider ở trên, không dùng Jest để suy ra độ chính xác người nghe.
