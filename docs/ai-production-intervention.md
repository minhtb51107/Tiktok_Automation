# Can thiệp kiến trúc AI và bàn giao kiểm định độc lập

**HOLD trên nhánh tính năng.** 20/28 bản nháp qua cổng lời thoại sau suy luận, dưới ngưỡng 21/28. Mẫu hồi quy phát sinh 2 phản hồi hỏng và số vị trí đọc đúng theo tham chiếu giảm từ 10 xuống 9. Không mở production. Không có MP4 mới.

[Chỉ số tổng hợp và từng dòng ẩn danh](intervention-results.json) · [Stage A](stage-a-antigravity.md) · [Stage A.2](stage-a2-antigravity.md) · [Thí nghiệm ghép cặp](../1_nest_backend/scripts/intervention.cjs) · [Kiểm tra bổ sung](../1_nest_backend/scripts/intervention-check.cjs)

- Mốc gốc `6aef9918ed29f0c15705d34e7327f2e1caab3c70`. Mốc triển khai trước khi gọi model `5c3c4f1492c7d7afab650cae6774382b851d53a5`, nhánh `feat/threads-card-1080p-sparse`.
- Đối chiếu thêm hai báo cáo tại thư mục Antigravity `314d5ee7-5a62-4ca8-8ae9-434b5192653b`, gồm `system_performance_audit_and_benchmark_design.md` và `stage_a_independent_evaluation_and_release_decision.md`.
- Khóa thiết kế trước khi sửa `ed31c53a7e91c3e3bdfaccfaff0b9263483574f8b3deea4fdc668247080018ca`. Khóa mã, payload và thứ tự trước khi suy luận `31cae412420d660b48c22c6ef1cc0d3478d089c548177ad90af96fe96d58d71d`. Chỉ đối chiếu hậu nghiệm sau khi mở kết quả. Không đổi lựa chọn lịch sử để cải thiện điểm.

## 1. Nguyên nhân và quyết định kiến trúc

Phễu lịch sử có 3/192 collection tạo video, 5/28 draft tới TTS. Audit quy 62,8% token cho nhóm bị giữ ở pronunciation và 24,6% cho nhóm thiếu thời lượng sau AI. 93,7% token chưa góp vào MP4 tại thời điểm chụp. Một số là công việc có thể tái sử dụng. Đó là chi phí chìm quan sát được, không thể quy hết cho số token của riêng prompt phát âm.

Đọc lại 39 phản hồi Qwen A.2 theo dấu vết A/B/C đã khóa. 32/39 đúng hình dạng JSON nghiêm ngặt, chỉ 7/39 đủ hợp đồng. Có 50 hàng bị validator loại, 10 do bằng chứng. Trong 23 đề xuất khớp tham chiếu, 14 bị loại qua đường gốc của từng arm. 15 mở rộng được nhận, có 3 sai theo nhãn agent. Không cộng các lần gọi cùng ngữ cảnh như những quan sát độc lập. Model từng đề xuất sai nghĩa ngay cả khi JSON hợp lệ. Ví dụ chọn “trường” trong trạng ngữ địa điểm. Việc bắt model tự sao chép hash, vị trí và ID đoạn chứng cứ cũng loại cả cách đọc đúng.

Điểm quan trọng hơn xuất hiện khi đối chiếu **toàn bộ 28 lựa chọn đã lưu**. 15 draft trượt trước AI. 12 có cảnh báo số, 8 có mục cần AI, 5 có cả hai. Với cơ chế cũ chỉ sửa được viết tắt, ngay cả model hoàn hảo cũng chỉ có thể giúp tối đa 3 draft nữa trên lựa chọn cố định, đưa tổng lên 16/28. Trong phép thử mới, baseline trả đúng “phỏng vấn” và “mình” nhưng sai evidence, “bạn” bị bác bởi validator. “nh → như” được nhận dù ngữ cảnh chỉ mức độ. Sửa parser đơn thuần không giải quyết được các lỗi này.

| Phương án | Đánh đổi | Quyết định |
|---|---|---|
| Thay model hoặc tăng token | Không tiếp cận được 12 draft vướng số. Chưa có đối chứng cho lợi ích từ đổi model | Chưa đổi provider hay model |
| Tăng độ dài prompt hoặc cho AI viết lại lời | Tăng trách nhiệm chép khóa và rủi ro làm sai nguồn. Prompt C chỉ đạt 3/12 toàn hợp đồng ở A.2 | Loại |
| Thay đổi ranking, mở crawl, tăng retry | Ablation Stage A không tăng số draft sạch so với speech-only. Có hồi quy, chi phí và rủi ro trùng | Giữ nguyên |
| Chỉ dùng quy tắc | Rẻ, có thể tự tin sai trên câu đa nghĩa. Đã kiểm tra đối chứng hậu nghiệm bên dưới | Không tự động áp dụng các nghĩa chưa xác nhận |
| Số theo ngữ cảnh, backend giữ định danh, Qwen xác nhận hoặc từ chối cách đọc | Nhẹ hơn, chặn viết lại tùy ý. Hẹp hơn khi thiếu bằng chứng hay có nhiều blocker | Triển khai và đo trên nhánh, chưa phát hành |

Không thấy bằng chứng cần thay scheduler hay cơ chế recovery. p95 status ấm 34,94 ms và p95 trong tick giả lập 914,84 ms là số A.2, chưa đo lại. Không có số mới về RAM khi render. Kết quả 3/3 video benchmark trước đây không giải thích được những ca chưa tới TTS.

### Phạm vi mã

- `spoken-numbers.ts` dùng vi-numbers-7 cho khoảng giờ, số viết liền đơn vị, năm kinh nghiệm, cấp học và học một kèm một, tuổi có dấu hiệu ngữ cảnh, điểm và mã trình độ. Đọc mã theo ký tự thay vì tự thêm tên thực thể. Giữ cảnh báo cho số tiền, ngày, tỉ số, đơn vị không rõ. `speech-normalizer.ts` xử lý điểm chữ có dấu cộng theo ngữ cảnh học tập. Dùng nguyên cơ chế edit vị trí, mask, fixed point và hash đầu vào TTS.
- `draft-pronunciation.ts` dùng `pronunciation-choice/1`. Từ điển nghĩa hữu hạn và kiểm tra ngữ cảnh phải chỉ ra đúng một cách đọc có cơ sở cho mỗi vị trí. Model nhận cửa sổ câu, ngữ cảnh gốc giới hạn, các nghĩa cạnh tranh và lựa chọn 0 để từ chối. Không được viết lời mới. Backend gắn lại đoạn chứng cứ, span, hash và ID nguồn. Đòi đúng tập khóa, số nguyên trong miền, không khóa trùng. Không sửa JSON hỏng. Từng quyết định còn phải qua kiểm tra nghĩa. Giữ provenance máy và cơ chế override từng vị trí của v2. Duy trì đối chiếu ref vi-numbers-6.
- `product-pipeline.ts` giữ tối đa một lần hỏi theo checkpoint. Gắn khóa với phiên bản, model, route, prompt, input và refs. Bỏ qua lần gọi nếu một blocker độc lập khiến draft chắc chắn vẫn phải chờ hoặc thử tập reply dự phòng. Giữ đường sửa giao thức di sản được phép trước đó. Không cấp lần thử mới cho attempt cũ. Candidate dùng tối đa 320 token đầu ra. Không thay đổi giao diện, model, chính sách nguồn, TTS engine, renderer, quota, duyệt cuối hay publishing.
- Regression ở `pronunciation-choice.spec.ts`, `product-pipeline.spec.ts`, `speech-normalizer.spec.ts`. Fixture lỗi provider chuyển sang input có đủ chứng cứ để gọi. Ca cũ “Cần vs thêm” nay kiểm tra không gọi khi thiếu chứng cứ.

## 2. Thiết kế và đối chứng

Đã xác minh 879 hash. Không huấn luyện, không discovery. Hai arm dùng cùng thứ tự item từ durationPool thuộc selectedSourceIds và không mang override cũ. Khóa trước 28 session riêng biệt, gồm 23 dev, 1 eval đã mở và 4 audit. Bộ phụ gồm đúng 24 nhóm A.2 với 10 gap, 8 kiểm soát, 6 hồi quy. Đây đều là regression đã xem, không có holdout mới. Hai tập có thể trùng nguồn.

Chạy HF Qwen/Qwen3-14B theo cấu hình hiện có, nhiệt độ 0, một request tại một thời điểm, đảo thứ tự arm theo vị trí, không retry. Bản gốc dùng trần 512 để đối chiếu A.2 thay vì 1.600 ở production. Candidate dùng 320 như mã mới. Không cô lập riêng tác động prompt khỏi các thay đổi routing và giới hạn output. So sánh draft là những lần gọi mới cùng phiên. Trên bộ phụ chỉ dùng lại phản hồi C cũ khi khớp digest, vì vậy latency bộ phụ không phải phép đo đồng thời. Chỉ dùng engine speech, không gọi lại editorial. Trần riêng 36 request, 0,02 USD, đồng thời áp dụng giới hạn hiện hành trong provider. Sổ riêng đối chiếu ledger trước khi gọi. 21 ID mới, đều có PENDING và PROVIDER_SUCCEEDED. Không ghi production.

### Draft thực tế đã lưu, cùng 28 tổ hợp

| Chỉ số | 6aef991 | 5c3c4f1 |
|---|---:|---:|
| Qua speech trước inference | 13/28 | 16/28 |
| Có cảnh báo số sau inference | 12/28 | 4/28 |
| Request / target gửi đi | 8 / 11 | 7 / 8 |
| JSON đủ shape và phủ đủ vị trí | 8/8 | 7/7 |
| Đủ hợp đồng kể cả validator, cho phép từ chối | 2/8 | 6/7 |
| Đúng theo nhãn agent / mở rộng thực áp dụng | 1/2 | 5/5 |
| Số target mơ hồ còn lại | 9 | 5 |
| **Qua cổng lời thoại sau inference** | **13/28 (46,43%)** | **20/28 (71,43%)** |
| Wilson 95% mô tả | 29,53–64,19% | 52,94–84,75% |
| Token | 5.913 | 1.813 |
| USD theo đơn giá cấu hình | 0,0014622 | 0,0003942 |
| Tổng latency provider / p95 mỗi call | 19.206 / 4.003 ms | 6.400 / 1.086 ms |

Tăng 7, giảm 0 trên 28 draft. 3 ca nhờ xử lý số trước AI, 4 ca thêm sau xác nhận nghĩa. Cả 7 nằm trong 23 dev (11 → 18). Eval đã mở giữ 1/1, audit giữ 1/4. Không suy ra cải thiện ngoài mẫu. P95 n=7 hoặc 8 chính là max. Token giảm 69,34%, USD giảm 73,04% trên phần phát âm của bộ 28. Không suy ra tiết kiệm tương ứng cho cả pipeline.

**Cách đọc bảng.** Qua cổng là mọi item hợp lệ sau khi áp dụng đúng override và kiểm tra lại draftSpeechEligibility. Đã phát lại phản hồi thật qua resolveDraftPronunciation ở cả hai phiên bản, khớp digest input provider, dùng ghi batch nguyên tử và nạp lại 56 lượt bằng service mới. Không gọi lại provider, không có lần gửi trùng, giữ kết quả 13 và 20. Mutation của Studio trong đối chứng dùng projection bộ nhớ. Không có worker Kokoro thật, phê duyệt, scheduler hay kiểm định WAV. Đây là kiểm tra sau suy luận, chưa đo admission TTS thật. Không gọi semanticHits trong JSON là accuracy. Proxy này có thể cộng edit của cùng token ở vị trí khác. Bảng dùng trường correct và accepted gắn chính xác vị trí cho kết quả máy.

### Bộ 24 nhóm hồi quy A.2

| Chỉ số | C lưu sẵn | Candidate mới |
|---|---:|---:|
| Request / target | 12 / 20 | 6 / 6 |
| JSON đúng shape / toàn hợp đồng | 9/12 và 3/12 | 4/6 và 3/6 |
| Lỗi JSON nghiêm ngặt | 3 | 2 |
| Cách đọc áp dụng đúng theo agent | 3/3 | 2/2 |
| Phủ tham chiếu theo proxy A.2 | 10/22 | 9/22 |
| Gap / kiểm soát / hồi quy | 2/8, 2/6, 6/8 | 2/8, 3/6, 4/8 |
| Nhóm qua speech | 14/24 | 14/24 |
| Token / USD | 8.195 / 0,0021274 | 1.105 / 0,0002458 |
| Tổng latency / p95 mỗi call | 22.741 / 3.187 ms | 4.372 / 903 ms |

Mức sử dụng mới của cả hai phép đo là **21 request, 8.831 token, 0,0021022 USD**. Dựa trên usage và cấu hình, không phải hóa đơn. 12 phản hồi lưu sẵn không bị tính thêm. Sai lệch 2/6 response có tiền tố “>” trước object, không được mở khóa bằng sửa chuỗi hậu nghiệm. Một phản hồi chọn sai nghĩa của bh. Không có lời gọi mới ở gap, vì còn blocker hoặc không có đủ chứng cứ. Đó là thiếu phủ. Gộp hai tập cho mục đích kiểm tra wire có 11/13 JSON, 9/13 đủ cả validator. Không coi 13 lượt là các nguồn độc lập.

## 3. Đối chứng bổ sung và ca thất bại

**Ablation sau khi mở kết quả, chỉ dùng chẩn đoán.** Với chính bộ câu hỏi đã khóa, thay Qwen bằng luôn chọn phương án 1 rồi chạy validator thì 22/28 và 17/24 qua speech. Lấy duy nhất cách đọc có căn cứ cục bộ cho từng target, bỏ quyền phủ quyết của model, cho 23/28 và 18/24. Candidate thực tế đạt 20/28 và 14/24. Cả 5 mở rộng được nhận trong 28 draft đều ở vị trí đầu. Mô hình trên thiết kế này chỉ có quyền phủ quyết. Chưa chứng minh được ích lợi ngữ nghĩa của lần gọi so với rule. Không chạy các nhánh ablation này trong production, không coi tỷ lệ giả định là nghiệm thu. Không có lý do thực nghiệm để mua model khác cho cùng nhiệm vụ.

- Trên 192 collection có 2.540 item tính cả audit và overlap. Giữ nguyên cặp root và reply từng collection, không coi các item là độc lập. Qua speech offline 2.188 → 2.200, 12 tăng, không có giảm. 19 văn bản TTS thay đổi. NOT_IDEMPOTENT 4 → 4. Các thay đổi đầu ra chưa được nghe độc lập.
- Tám draft còn vướng theo chỉ số trong design.json. d0, d14, d19, d21 có cách ghi khoảng năm, địa danh, thời gian hoặc mã sự kiện chưa an toàn. d1 chọn nghĩa không được chứng thực. d24 và d25 model từ chối. d27 có hai mục chưa rõ, không đủ điều kiện gọi gộp. Một vị trí không có lựa chọn được xác thực có thể chặn cả nhóm. Cơ chế này giảm chi phí đồng thời làm mất cơ hội sửa một phần.
- Đối chiếu ảnh chụp session thật chỉ đọc cho thấy 2 session có lời thoại lịch sử không qua kiểm tra verbatim hiện tại, 3 session chứa tổng cộng 7 reply bị bộ lọc quảng cáo hiện tại loại, 1 khác biệt pool và display ngoài khoảng trắng. Không khẳng định đó là 6 lỗi mới. Lọc thêm theo các chỉ dấu này còn 22/28, speech sau AI 10 → 16. Không coi các ca có quảng cáo là usable. Cần đối chiếu lại dữ liệu đầu vào khi chuyển từ pool sang session.
- Trong 16 checkpoint DRAFT ban đầu thỏa bộ lọc sơ bộ chưa có renderJobId, đang chờ và chưa editorialRecovery, có 13 qua kiểm tra bổ sung trên. Số đủ điều kiện lời thoại 4 → 8. Có 12 review EXPIRED và 4 OPEN trong 16 session lúc đối chiếu. EXPIRED không phải duyệt. Cần kiểm tra lại toàn bộ lịch sử render kể cả các root khác, quyền, trạng thái review, tuổi checkpoint, media và ledger trước khi chạy thật.
- Gọi lại hàm pronunciationAlternative hiện hành với collection, assessment hợp lệ, giới hạn pool hiện có, tốc độ đã lưu và không dùng override cũ. Chỉ xét nhóm sơ bộ an toàn, chưa có quyết định mới được áp và không có dấu hiệu chuyển sang audio. Baseline tìm thấy 2 plan ở 8 ca khảo sát, candidate 2 ở 5 ca (d14 và d27). Đây là mô phỏng nhánh draft mới tại thời điểm collection. Đường phục hồi có editorialRecovery không được tự đổi lựa chọn. Không cộng những plan này vào tỷ lệ chính và không xác nhận thời lượng thật.
- 0 nhãn HUMAN_CONFIRMED. 5/5 mở rộng draft đúng theo AGENT_ASSESSED cho khoảng Wilson 95% 56,55–100%. Chưa đo được lỗi nghiêm trọng ≤1% hoặc độ chính xác ≥98%. Hai nhánh có số request và độ khó khác nhau. Cỡ mẫu nhỏ, có tương quan, các quy tắc đã được xây từ dữ liệu này. Không dùng nhãn agent, lựa chọn đầu, hay chính validator làm chuẩn sự thật.

## 4. Nghiệm thu và quyết định

**Không chạy E2E vì chưa qua điều kiện đã khóa.** 20/28 dưới 75%. 6/7 đủ validator trên draft và 3/6 trên bộ phụ không đạt 95%. Hai lỗi JSON nghiêm ngặt và chưa có đánh giá ngữ nghĩa độc lập. Không điều chỉnh mẫu số hoặc đổi thứ tự đáp án để đạt ngưỡng. Không chạy lại thí nghiệm sau khi xem kết quả.

| Bằng chứng vận hành | Kết quả |
|---|---|
| TTS thật, renderer thật, nhập kho | Chưa chạy, 0 MP4 mới |
| 3 nguồn chưa từng render trong 90 phút, 2–3 video/giờ, USD/MP4 | NOT VERIFIED |
| 60–90 giây, 1080×1920, 60 FPS, audio, mức tiêu thụ RAM mới | NOT VERIFIED |
| Production, nguồn, ledger gốc, giới hạn, phê duyệt và publishing | Giữ nguyên. Không khởi động AUTO |

**Quyết định kỹ thuật.** Chỉ giữ thay đổi trên nhánh đánh giá. Ưu tiên kiểm định độc lập phần đọc số. Chưa chọn Qwen3-14B làm cổng quyết định bắt buộc cho phát âm. Không có bằng chứng thay model sẽ sửa được giới hạn bao phủ. Giữ đường abstain cho mơ hồ. Trước khi phát hành cần đối chứng mù trên nguồn mới theo tác giả và thời gian, đảo thứ tự lựa chọn theo khóa cố định và so trực tiếp với quy tắc không dùng model. Chỉ giữ bước AI ở nơi chứng minh giảm sai nghĩa hoặc giải được thêm ca an toàn. Đánh giá lại các session khác biệt và phạm vi chưa có bằng chứng trước khi xem xét chạy scheduler cô lập. Không tự khôi phục experiment đã bị loại.

## 5. Bàn giao Antigravity

Thư mục làm việc `Tiktok_Automation_main/1_nest_backend`. Chạy đối chiếu trong bản sao lab riêng. Giữ LF cho runner, byte JS gốc, thư mục baseline chứa bản biên dịch trước thay đổi, các phụ thuộc JS không đổi từ cùng cây và dist của candidate. Thư mục .studio-data gồm stage-a-0567049, stage-a2, intervention-6aef991. Không đưa snapshot, raw provider, dữ liệu cá nhân hoặc cấu hình vào Git.

- design.json và locked.json khóa dữ liệu, nhãn agent, thứ tự, mã, giới hạn và digest. Đầu vào dùng 879 tệp đã xác minh, units và agent-key của A.2. Mỗi lần gọi có response riêng ghi độc quyền. opening, closed và ledger riêng xác minh 21 ID mới. score.json là bảng trước phân tích bổ sung.
- audit-input/projections.json chứa projection cần thiết của các item đã chọn. alternatives.json chứa cả nguồn dự phòng theo thứ tự design. Hai tệp chỉ dùng cho kiểm tra hậu nghiệm, có digest riêng, không thay đổi tập chọn ban đầu. integration.json là kết quả đối chiếu. Giữ các file cục bộ. Bản JSON trong Git chỉ chứa số liệu và chỉ số dòng ẩn danh.
- Đối chiếu hash theo intervention-results.json, đặc biệt locked, design, score và integration. Khi di chuyển máy, khác bytecode hoặc xuống dòng phải phục hồi bản đã khóa. Không tạo khóa mới để bỏ qua lỗi. Chạy score trước check. Lệnh check tạo thư mục resolver tạm biệt lập trong bản sao benchmark, không ghi vào production. Không chạy invoke lần nữa.

~~~powershell
node scripts/stage-a.cjs verify .studio-data/stage-a-0567049
node scripts/intervention.cjs score
node scripts/intervention-check.cjs
~~~

Regression cuối trên máy Windows, chạy tuần tự. Nest build thành công, 309/309 qua trên 7 suite. Lần đầu có một assertion phiên bản số 6 đã được cập nhật thành 7, bổ sung kiểm tra bỏ qua câu không đủ bằng chứng. Có thể chạy lại trên workspace kiểm định sau khi sao lưu dist đã khóa.

~~~powershell
npm.cmd run build
.\node_modules\.bin\jest.cmd --runInBand --runTestsByPath src/studio/pronunciation-choice.spec.ts src/studio/stage-a.spec.ts src/studio/draft-pronunciation.spec.ts src/studio/speech-normalizer.spec.ts src/studio/product-pipeline.spec.ts src/studio/automation.spec.ts src/data-engine/ai-provider.spec.ts
~~~
