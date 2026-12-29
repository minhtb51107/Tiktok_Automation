# Stage A — Bàn giao Antigravity, stage-a/1.0

**Quyết định: chưa đủ bằng chứng để phát hành cả gói.** Chỉ p95 HTTP đạt ngưỡng trong phép đo tuần tự trên bản sao. Có một hồi quy chọn reply trên draft giữ kín. Chưa có đủ draft độc lập, nhãn phân xử hoặc kết quả suy luận mới để xác nhận chuyển đổi và an toàn ngữ nghĩa. Không chạy LIVE. Không phát sinh yêu cầu AI, âm thanh, video hay thay đổi dữ liệu production trong đánh giá này.

Đối chiếu [số liệu và SHA-256](stage-a-results.json) và [runner](../1_nest_backend/scripts/stage-a.cjs). Baseline là SHA trong `protocol.baseline` lấy từ Git của workspace. Gói số liệu chỉ chứa tổng hợp. Corpus, transcript, ledger, các phiếu mù và bản biên dịch tham chiếu ở lab cục bộ.

## 1. Phạm vi bằng chứng

| Gate | Kết quả đo được | Kết luận |
|---|---|---|
| Draft → TTS-ready ≥75% | Cổng tĩnh trước suy luận, dev 6/23 → 10/23, holdout 1/1 → 0/1 | **NOT VERIFIED**. Dev dưới mục tiêu, holdout chỉ có 1 draft. Chưa chạy xử lý ngoại lệ bằng provider và nhập TTS thực. |
| Sai nghĩa nghiêm trọng ≤1% | 180 + 66 mục chờ gán nhãn, 0 quyết định đã phân xử | **NOT VERIFIED**. Mẫu số đánh giá độc lập bằng 0. |
| GET /status p95 ≤150 ms | 5.609,94 → 42,76 ms, 100 GET mỗi phiên bản | **PASS trong fixture HTTP tuần tự**. Lần lạnh 914,79 ms. Độ trễ khi liên tục ghi checkpoint chưa xác minh. |

### Corpus và chống rò rỉ

879 tệp JSON/JSONL từ bản sao đóng băng, policy DISABLED, SHA-256 theo tệp. Có 192 collection, 100 batch, 79 báo cáo, 43 assessment hội thoại, 279 assessment ứng viên, 3 bản ghi kho và ledger. Mốc thời gian lấy ngày thu thập UTC+7.

| Nhóm | Collection | Reply | Sử dụng |
|---|---:|---:|---|
| Dev đến hết 20/12/2026 | 120 | 1.438 | Phát triển |
| 21–24/12 | 31 | 319 | Cách ly thời gian |
| Audit | 4 | 80 | Đã lộ trong audit, loại khỏi so sánh |
| Trùng | 5 | 96 | Cách ly khỏi holdout |
| Eval từ 25/12 | 32 | 415 | Dự đoán và ablation sau lock |

Dùng ID root, SHA-256 nội dung root NFC gộp khoảng trắng và handle gốc/reply viết thường. Kiểm tra trùng với dữ liệu trước mốc và nguồn audit. Không loại hết diễn đạt lại, nội dung chép giữa reply hoặc phụ thuộc trong cùng hội thoại. Bộ chỉ chứa những bài đã thu được. Không suy rộng sang các bài chưa mở.

Trước khi mở kết quả eval, khóa runner, nguồn và JS trực tiếp của hai thư mục nghiệp vụ, JS tham chiếu, manifest, baseline, dev prediction và phiếu mù eval. Đã xác minh lại chữ ký và 879 tệp. SHA-256 lock trong JSON. Đây là khóa toàn vẹn cục bộ. Báo cáo timing, kết quả ablation và tệp Jest được băm lúc bàn giao, không nằm trong khóa ban đầu. Không dùng eval để hiệu chỉnh. Dữ liệu audit đã phơi bày một số lỗi điển hình, do đó đây là split giảm rò rỉ trong cùng corpus.

## 2. Conversion và ablation ghép cặp

Một draft là một session phân biệt có pool và lựa chọn đã lưu. Giữ tốc độ, bỏ override phát âm khi replay. Mỗi item qua normalizer và cổng draft offline. Draft chỉ đạt khi mọi item đủ điều kiện. Đây là chỉ báo sớm, chưa bao gồm suy luận, phê duyệt hoặc âm thanh. Các hàng speech dùng lại lựa chọn lịch sử. Rank dùng tổ hợp mới từ pool đã lưu, giữ lựa chọn được review. Joint chạy cả hai. Tổ hợp đã đổi chưa được xác nhận lại bằng WAV.

| Cấu hình | Draft dev | Draft eval | Phương án đầu đủ thời lượng và qua cổng dev | Tương ứng eval | Draft có mục gửi suy luận dev / eval |
|---|---:|---:|---:|---:|---:|
| Base | 6/23 | 1/1 | 12/45 | 0/7 | 11 / 0 |
| Speech | 10/23 | 1/1 | 14/45 | 0/7 | 5 / 0 |
| Rank | 7/23 | 0/1 | 14/45 | 1/7 | 10 / 1 |
| Joint | 10/23 | 0/1 | 17/45 | 1/7 | 5 / 1 |

- Dev 26,09% [12,55–46,47] → 43,48% [25,63–63,19]. 4 tăng, 0 giảm, McNemar chính xác hai phía p=0,125. 6 ổn định đạt, 13 luôn trượt. Trong 4 ca tăng, 3 chỉ cần speech và 1 có thể được giải quyết bởi từng nhánh riêng. Rank không tăng thêm số draft đạt so với speech. Đổi tổ hợp ở 11/23. Giới hạn vào 19 draft dựng lại được tổ hợp cũ trong bộ tối ưu, bốn nhánh đạt 4/7/5/7 trên 19.
- Eval 100% [20,65–100] → 0% [0–79,35], p=1. Chuỗi theo thứ tự base/speech/rank/joint là **1100**. Tổ hợp lưu qua cả hai bộ speech. Chỉ đổi lựa chọn đã đưa vào hai item không qua cổng với một cảnh báo và một mục cần suy luận. Payload rank 901 byte, joint 1.261 byte. Bằng chứng quy được hồi quy replay cho thay đổi lựa chọn, chưa tách được tác động riêng của từng trọng số hoặc chứng minh mô hình sẽ từ chối. Scorer dùng tổng penalty, cảnh báo 2, item không đủ điều kiện nhưng không có warning 1. Điểm cộng toàn tổ hợp và thứ tự utility không bảo đảm giữ trạng thái sạch của phương án cũ.
- Thời lượng lịch sử 67,7 giây thuộc tổ hợp cũ. Không gán cho phương án mới. Trên toàn bộ dev chỉ 1 timeline có cả ước lượng và đo khớp lựa chọn, MAE 1,417 s, eval 0. Thiếu bằng chứng hiệu chuẩn thời lượng.
- Phương án đầu kiểm tra trên pool heuristic trước provider, không phải draft đã chọn sau xác minh. Dev tăng 5 gồm 2 do speech, 2 do rank, 1 cần cả hai. Eval 6/7 luôn trượt, 1/7 qua nhờ rank. Tổ hợp đề xuất ở tầng này không nhất thiết tạo được draft.
- Khoảng trong báo cáo là Wilson 95% theo từng mẫu số, có tính mô tả. Các reply cùng hội thoại tương quan. Các giá trị p thăm dò chưa hiệu chỉnh nhiều phép so sánh. Không gộp dev và eval để tuyên bố khả năng tổng quát hóa.

### Phễu lịch sử theo collection

| Nhóm | Khả thi theo bộ lập kế hoạch offline | Có ít nhất 1 ACCEPT trong assessment lớn nhất | Có draft replay | Có dấu vết TTS | MP4 machine validated |
|---|---:|---:|---:|---:|---:|
| Dev / 120 | 45 | 32 | 23 | 3 | 2 |
| Eval / 32 | 7 | 5 | 1 | 1 | 1 |

Các cột lấy tín hiệu riêng từ cùng corpus, không phải mỗi cột đều là tập con của cột trước. TTS là checkpoint audioExecution, MP4 là marker lịch sử, chưa mở media. Không có conversion MP4 mới để so sánh. 5/28 trong audit đo luồng lịch sử có fallback khác cả split và điểm chặn.

## 3. Speech và editorial

Tách text hiển thị và lời đọc. Bổ sung quy tắc cho vị trí ngữ pháp, giờ, lịch ngày trong tuần, mã cấp học và trình độ có tín hiệu ngữ cảnh. Validator trước đây loại token một ký tự quá sớm và kiểm tra chữ đầu thiếu ngoại lệ ngữ nghĩa. Nay chỉ chấp nhận cách đọc ngữ cảnh có bằng chứng cục bộ, đúng occurrence, term, span và quyết định. Gợi ý root tối đa 260 code point dùng làm ngữ cảnh. Không dùng root thay chứng cứ của tác giả khác. Làm rõ định dạng yêu cầu và phản hồi, giữ REVIEW khi thiếu căn cứ. Giữ truy hồi phiên bản cũ với đối chiếu vị trí và từ. 16 bản ghi phản hồi dev có dữ liệu đọc được trong trace: 11 đúng hình dạng giao thức, 5 không parse strict JSON. Dữ liệu đã lưu có thể rút gọn. Không suy ra tỷ lệ đúng nghĩa hay chất lượng của prompt mới.

| Replay kỹ thuật | Dev cũ → mới | Eval cũ → mới |
|---|---:|---:|
| Root và reply qua cổng | 1.268 → 1.307 / 1.558 | 391 → 396 / 447 |
| Thêm đạt / mất đạt | 39 / 0 | 5 / 0 |
| Thay đổi số điểm chặn trên item | −73 | −6 |
| Draft joint còn cảnh báo | 12 → 11 | 0 → 1 |
| Mục phát âm trong draft | 26 → 6 | 0 → 1 |
| Tổng byte payload có mục cần xử lý | 13.509 → 4.799 | 0 → 1.261 |
| Thời gian vòng speech tổng, ms | 2.630,86 → 3.707,07 | 402,96 → 1.045,91 |
| p95 mỗi collection, ms | 51,60 → 64,84 | 37,39 → 72,48 |

Timing dùng performance.now cho replay có memoization trong một lượt. Candidate còn làm thêm bookkeeping, máy có thể chịu tải khác nhau, không quy mức tăng cho riêng validator. 8/13 draft dev bị chặn ở joint không có target để hỏi AI. Giảm target không tự giải quyết được loại blocker này. Không có xác nhận phát âm bằng tai hay hiệu quả provider mới.

Giữ các chốt nguồn và lọc thương mại. Chỉ ưu tiên lại các phương án gần điểm nằm trong cùng nhóm mixed và có dự báo 60–90 s. Rank ưu tiên khả năng đọc trong cách biệt utility ≤3, dự trữ tối đa hai phương án trong 12 lựa chọn gần, chênh ≤5. Scope không vượt chi phí theo số reply chưa cache của hợp ba phương án cũ.

| Replay scope, không có cache đầu vào | Dev | Eval |
|---|---:|---:|
| Reply trong scope | 263 → 234 | 49 → 47 |
| Hàng thiếu trong assessment lưu | 109 → 90 | 14 → 12 |
| Có ít nhất một plan sạch theo speech mới | 22/45 → 22/45 | 2/7 → 2/7 |
| Có phương án sạch thay được reply chính | 20 → 16 (mất 5, thêm 1) | 2 → 2 |
| Utility giảm nhiều nhất | 2,9191 | 2,2254 |

Không vượt trần scope hay đổi tier ở 52/52 pool. Số phương án dự phòng sạch giảm ở dev. Chưa biết giá trị thảo luận thực tế, tỷ lệ quảng cáo lọt và nDCG. Không dùng điểm utility thay đánh giá của người.

## 4. Chi phí và latency

Replay tốn **0 request mới, 0 USD mới**. Ledger lịch sử theo ID phân biệt gắn với kết quả trong split. Dev 270 ID, 265 có usage, 296.873 token, 0,0792462 USD. Eval 36/36 có usage, 28.614 token, 0,0082396 USD. Riêng pronunciation liên kết 21 và 1 lượt. Đây là tập con của ledger.

| Kịch bản giữ lịch sử | Dev ID / có usage | Token | USD | Eval ID / có usage | Token | USD |
|---|---:|---:|---:|---:|---:|---:|
| Base | 260 / 255 | 263.768 | 0,0712916 | 35 / 35 | 28.032 | 0,0080980 |
| Speech | 254 / 249 | 228.120 | 0,0633932 | 35 / 35 | 28.032 | 0,0080980 |
| Rank | 259 / 254 | 257.510 | 0,0699004 | 36 / 36 | 28.614 | 0,0082396 |
| Joint | 254 / 249 | 228.120 | 0,0633932 | 36 / 36 | 28.614 | 0,0082396 |

Kịch bản chỉ bỏ ID phát âm cũ khi không còn target. Giữ nguyên các lần thử liên kết nếu vẫn cần hỏi. Trên dev chênh −6 ID, −35.648 token, −0,0078984 USD. Eval +1 ID, +582 token, +0,0001416 USD. Không định giá prompt mới, lượt editorial mới hoặc kết quả cache chưa có. Không coi đây là hóa đơn hoặc chi phí tiết kiệm đã đạt. Chưa đo latency provider sau thay đổi.


## 5. Discovery trước lần mở sâu

Giữ nguyên kiểm tra quyền, danh tính và tài nguyên. Xếp sau card ngắn (≤20 token theo tokenizer hiện có), số reply chính xác 0–2 và không có dấu rút gọn. Chỉ cân nhắc bỏ lần mở sâu nếu cả card và root đã xác nhận cùng báo ít, đang ở nhánh adaptive và còn card sau có ≥24 reply. Dữ liệu thiếu, xấp xỉ, bài dài và bài ngắn thảo luận nhiều được giữ lại. Xếp sau vẫn giữ URL. Nếu đã phát sinh mã CONVERSATION_DEFER_THIN_DISCUSSION tại root thì executor đi tiếp. Cần phân biệt với retry chính URL đó trong cùng lượt.

| Phép đối chiếu | Dev / 120 | Eval / 32 |
|---|---:|---:|
| Quan sát / xác minh | 2.660 / 1.438 | 864 / 415 |
| Cổng giả định ≤12 từ và thiếu counter hoặc <25 reply | 23 bỏ, mất 2/45 khả thi | 7 bỏ, mất 0/7 |
| Cổng mới, chỉ xét root mỏng | 8 | 0 |
| Baseline hoãn / replay đủ điều kiện hoãn | 0 / 2 | 0 / 0 |
| Bỏ sót theo khả thi offline, 95% | 0/45 [0–7,87%] | 0/7 [0–35,43%] |
| Thời gian audit ngoài EXACT_ROOT có thể tránh / tổng | 42,592 / 2.529,688 s | 0 / 812,864 s |

Chỉ hai ca dev có thể hoãn, chưa tới 1,69% thời gian ghi nhận và 0/2 khả thi [0–65,76%]. Trên eval không có ca hoãn để đo precision. Không mất ca nào theo đối chiếu mở rộng gồm supply, checkpoint khả thi lịch sử hoặc draft. Quy tắc thô mất cả hai ca đã có tín hiệu khả thi lịch sử. Giữ 16 và 5 bài ngắn có ít nhất 24 reply. Giả lập trên thứ tự URL đã lưu, không mô phỏng thay đổi thứ tự động, chi phí chuyển sang bài khác hoặc cuộc hội thoại chưa thu. Không chứng minh giảm 35% thời gian crawl hay đo RAM Chromium.

## 6. Status

Hai lượt 100 GET tuần tự gồm cả mẫu đầu, nearest-rank. Nest TestingModule, HTTP loopback có token ngẫu nhiên, controller/service/store thật, pipeline đọc checkpoint thật, giả định worker rảnh và capability được bật trong adapter test. Không khởi chạy scheduler hay trình duyệt. Đếm fs.promises.readFile trong đoạn đo, không phải toàn bộ I/O vật lý. Trạng thái hai bộ đếm continuation đều 0/0 trong 200 phản hồi.

| Controller /api/studio/automation/status | Base | Candidate |
|---|---:|---:|
| p50 / p95 / p99 ms | 3.806,58 / 5.609,94 / 7.029,79 | 33,62 / 42,76 / 100,66 |
| Lạnh và max ms | 9.012,82 | 914,79 |
| >150 ms | 100/100 | 1/100 |
| Lượt đọc lần đầu / lần sau | 217 / 217 | 181 / 40 |
| Tổng lượt đọc | 21.700 | 4.141 |

Giảm 99,24% p95 và 80,92% lượt đọc toàn lượt. Loại bỏ hydrate chẩn đoán không dùng và trì hoãn xác thực run đắt tiền tới sau sàng lọc, vẫn kiểm tra trước tiếp nhận. Cache chung Promise chỉ đếm continuation, theo revision ngày, epoch ghi checkpoint, điều kiện truy cập, ngân sách, ngày, giới hạn 60 giây và mốc hết hạn. Scheduler vẫn lập kế hoạch từ kho. Hai tối ưu đường đọc được đo cùng nhau, chưa thể quy tốc độ riêng cho từng phần. Kiểm thử chia sẻ lượt đọc, đổi ngày, hết hạn, ghi, phục hồi khi lỗi đọc. Không đủ dữ liệu suy ra p95 của mọi restart hoặc nhiều writer. 100 mẫu cùng tiến trình có tương quan. Cần Antigravity đối chiếu với hai bộ đếm khác 0, thay đổi reservation khi poll, restart nguội và payload đầy đủ.

## 7. Nhãn vi-review/1 và độ tin cậy

Phiếu lấy từ blocker và cảnh báo số baseline, sắp theo hash rồi lấy xoay vòng nhóm từ và nhóm số. Không phải mẫu ngẫu nhiên toàn bộ lời đọc. Dev 180 mục, 25 hội thoại/264 reply. Eval chỉ có 66/120 mục và 7/15 hội thoại dự kiến, 84 reply. Không bổ sung bằng mẫu lặp. Có nguy cơ bỏ sót lỗi mới xuất hiện trên token sạch baseline. Với nhiều token số giống nhau, phải kiểm tra thủ công offset vì bộ lấy mẫu dùng indexOf. Không dùng nội dung riêng tư làm fixture Git.

- Hai người bản ngữ độc lập đọc mù, người thứ ba phân xử. Không hiển thị lựa chọn hệ thống. Thêm trường cấp đầu `human: true` chỉ khi người thật đã đánh giá, `reviewer` khác nhau và `guide: "vi-review/1"`. Giữ nguyên mọi ID và span UTF-16. Ghi `decision` EXPAND (rõ cách mở rộng), KEEP_REGISTER (giữ đúng sắc thái), AMBIGUOUS (đa nghĩa có căn cứ), NO_CONTEXT (thiếu dữ kiện). `readings` liệt kê cách đọc chấp nhận được ở hai nhóm đầu, mảng rỗng ở hai nhóm còn lại. `severity` CRITICAL nếu đọc sai có thể đổi người, phủ định, con số, đơn vị, thực thể hoặc quan hệ; MINOR cho sai khác giọng điệu nhỏ. Chấm dựa trên ngữ cảnh, không dựa vào output của engine.
- Reply: grade 0 lạc đề, sai quan hệ, quảng cáo thuần hoặc không có giá trị riêng; 1 có ích nhưng hạn chế; 2 kinh nghiệm hoặc lập luận cụ thể, hữu ích và đúng ngữ cảnh. Đánh dấu promo độc lập với grade. Hàng mixed có thể hữu ích. nDCG@8 chỉ đo thứ tự đề xuất trong pool, không thay xác nhận chất lượng toàn video. Loại nhóm ideal DCG bằng 0 và công bố mẫu số. Kiểm tra độ đồng thuận Cohen κ quyết định, κ trọng số bậc hai cho grade và phần giao cách đọc.
- Kiểm tra span chính xác, offset và ID duy nhất trước khi ký. Tách ca thay khoảng lớn để thẩm định bằng người. Grade đo rule tại span với context đã đóng gói. Phải đánh giá độc lập cả câu cuối và âm thanh để xác nhận mất nghĩa toàn pipeline. Không xem quyết định model, chuỗi qua validator, đánh giá AI cũ hoặc test là nhãn độc lập.
- Ngay cả giả sử 0 lỗi trên 66 span độc lập, cận trên Wilson 95% hai phía vẫn khoảng 5,50%. Cần ít nhất 381 quyết định độc lập không lỗi để cận này ≤1%. Lấy mẫu theo root và phân cụm có thể cần nhiều hơn. Hiện chưa có nhãn độc lập hay κ. Chưa kiểm tra nDCG, false activation, quảng cáo lọt hoặc chất lượng biến thể chưa gặp.

## 8. Kiểm toán và tái lập

Bằng chứng gốc trên máy Windows, chạy từ thư mục backend. Dùng cùng runtime Windows, Node và dependency lock, cùng line ending và ICU. Hash phụ thuộc byte CRLF/LF, bản biên dịch và thứ tự tệp. Ưu tiên đối chiếu artifact tại chỗ. Không truyền dữ liệu thô qua Git. SHA-256 dùng để đối chiếu nội bộ, không phải chữ ký bên thứ ba.

```powershell
$lab = (Resolve-Path '.studio-data/stage-a-0567049').Path
$ticket = (Get-FileHash "$lab/lock.json" -Algorithm SHA256).Hash.ToLowerInvariant()
node scripts/stage-a.cjs verify $lab
Get-Content "$lab/ablation-candidate-dev.json" -Raw -Encoding UTF8 | ConvertFrom-Json | Select-Object -ExpandProperty summary
Get-Content "$lab/ablation-eval.json" -Raw -Encoding UTF8 | ConvertFrom-Json | Select-Object -ExpandProperty summary
```

Đối chiếu ticket và từng hash với JSON bàn giao. Các tệp raw có dữ liệu người dùng, chỉ đọc trong lab. Runner dùng tạo mới độc quyền. Không chạy lệnh tạo output trên thư mục đã có kết quả.

**Tái lập độc lập khi cần.** Dùng thư mục lab trống có thư mục con corpus, chỉ lấy đúng danh sách tệp và byte từ manifest trên bản sao được phép. Dùng hai bản nguồn độc lập trên máy kiểm định, bản gốc có Git HEAD đúng baseline và gắn cùng runner ở scripts. Build tuần tự mỗi bản, không chạy backend production. Dùng đường dẫn tuyệt đối cho lab, gán $lab tới thư mục trống mới. Sau mỗi câu lệnh phải kiểm tra exit 0.

```powershell
# Thư mục backend tham chiếu
npm.cmd run build
Copy-Item -Recurse dist "$lab/dist-base"
node scripts/stage-a.cjs freeze $lab
node scripts/stage-a.cjs baseline $lab
node scripts/stage-a.cjs pack $lab
node scripts/stage-a.cjs status $lab baseline 100

# Thư mục backend candidate đã bàn giao
npm.cmd run build
node scripts/stage-a.cjs status $lab optimized 100
node scripts/stage-a.cjs predict $lab dev
node scripts/stage-a.cjs ablate $lab dev
node scripts/stage-a.cjs lock $lab
$ticket = (Get-FileHash "$lab/lock.json" -Algorithm SHA256).Hash.ToLowerInvariant()
node scripts/stage-a.cjs predict $lab eval $ticket
node scripts/stage-a.cjs ablate $lab eval $ticket
```

Outputs baseline được tính trước bằng engine gốc cho các fold, các tệp cũ dev.json và ablation-dev.json là bản thử giữa chừng. Đọc đúng candidate-dev.json và ablation-candidate-dev.json. Replay độc lập có đồng hồ mới nên không kỳ vọng cùng hash timing. So khớp các ID theo thứ tự, các đếm, decision, bảng bốn nhánh và ledger. Trong mỗi split lấy summary của ablation; thứ tự vector tỷ lệ là số đạt, mẫu số, %, cận dưới, cận trên. scenario là mô phỏng theo ledger. Pattern 1100 là hai nhánh đầu đạt. Đối chiếu các truy vấn tệp bằng nearest rank đã nêu.

Nếu có phiếu thật, lưu ba bản theo mẫu blind-<fold>.json thành labels-<fold>-a.json, labels-<fold>-b.json và labels-<fold>-adjudicated.json trong lab. Dùng `node scripts/stage-a.cjs grade $lab dev` hoặc `node scripts/stage-a.cjs grade $lab eval $ticket`. Xác minh danh tính và tính độc lập ngoài runner, đối chiếu cả mẫu chưa được dự đoán; không tự ký thay. Lệnh grade không cấp quyền phát hành.

### Regression

Nest build thành công trước lock. Đã đối chiếu lại digest bản biên dịch hiện tại. Jest lần đầu 361/362 qua 15 suite. Một fixture dùng ngữ cảnh mã định danh hợp lệ nên không tạo rủi ro như kỳ vọng. Chỉnh fixture sang câu có blocker thật, lưu lại kết quả của riêng stage-a.spec.ts 21/21. Tổng hợp thay đúng 21 ca của suite cũ, **362/362**, 15 suite. Hai fixture phiên bản dictionary và numbers cập nhật theo version. Test không nằm trong chữ ký engine. Danh sách suite xác định bởi regression-a.json tại lab. Runner qua node --check. Không benchmark lại holdout hoặc gọi production để bổ sung log.

### Iteration tiếp theo, chưa triển khai

Ưu tiên kiểm tra tính đơn điệu của draft đang qua cổng khi đổi tổ hợp, coverage của phương án dự phòng và chất lượng lời đọc. Tách ablation normalization, validator theo span, prompt và rank trên nguồn khác. Đóng băng trước một khoảng thời gian tương lai chưa mở, loại cả tác giả, root và bản sao của toàn bộ 192 collection. Chọn liên tiếp draft độc lập có checkpoint, không lọc theo thành công. Chốt trước mẫu số và cách xử lý fallback thiếu phản hồi. Ví dụ với 100 draft độc lập cần ít nhất 84/100 để cận dưới Wilson 95% vượt 75%. Chấm mù cả trường hợp tự động mở rộng, token sạch và mơ hồ. Chỉ dùng tập eval hiện tại làm regression từ đây. Thẩm định riêng giá trị nội dung, thời lượng đo thật, provider latency, chi phí và trạng thái sau ghi. Mọi LIVE cần nghiệm thu riêng.
