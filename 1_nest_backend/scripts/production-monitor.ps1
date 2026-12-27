# Dot-sourced by the launcher. Read-only terminal presentation and checkpoint reads.
$script:monitorCache = @{}
$script:monitorPhases = @(
    'Tìm kiếm bài viết',
    'Thu thập bài viết & bình luận',
    'Đánh giá nội dung',
    'Chuẩn hóa lời thoại',
    'Tạo giọng đọc Kokoro',
    'Render video',
    'Kiểm định MP4',
    'Lưu vào kho'
)
$script:monitorShortPhases = @(
    'Tìm kiếm',
    'Thu thập',
    'Đánh giá',
    'Lời thoại',
    'Giọng đọc',
    'Render',
    'Kiểm định',
    'Nhập kho'
)

$script:monitorBlockers = @{
    INVENTORY_FULL = 'Kho video đã đầy — hệ thống tạm dừng sản xuất chờ bạn lấy bớt video ra.'
    VIDEO_TARGET_REACHED = 'Đã hoàn thành đủ mục tiêu video của hôm nay.'
    TTS_RESOURCE_WAIT = 'RAM máy đang thấp — đang chờ đủ bộ nhớ để tạo giọng đọc Kokoro.'
    TTS_RESOURCE_BLOCKED = 'Tạo giọng đọc đang bị chặn do giới hạn tài nguyên bộ nhớ.'
    DISCOVERY_FAILED = 'Chưa lấy được bài viết mới từ nguồn trong lượt tìm vừa rồi.'
    CONVERSATION_RESOURCE_GUARD_STOP_PHYSICAL = 'Lượt thu thập đã dừng khẩn cấp vì RAM khả dụng xuống dưới ngưỡng bảo vệ (256 MiB).'
    CONVERSATION_RESOURCE_GUARD_STOP_COMMIT = 'Lượt thu thập đã dừng vì bộ nhớ ảo dự phòng xuống dưới ngưỡng bảo vệ.'
    DISCOVERY_EXHAUSTED = 'Đã dùng hết số lượt tìm nguồn cho phép trong ngày.'
    AUTOMATION_BLOCKED = 'Chính sách sản xuất đang bị chặn.'
    SAVED_COLLECTION_REQUIRES_FRESH_EVIDENCE = 'Bản lưu quá 24 giờ, cần kiểm chứng lại đúng nguồn.'
    SAVED_COLLECTION_SCOPE_MISMATCH = 'Phiên chạy không khớp phạm vi lô đã lưu.'
    CONVERSATION_BROWSER_CLEANUP_UNVERIFIED = 'Chưa xác minh trình duyệt và bộ giám sát đã thoát.'
    BROWSER_AUDIT_INCOMPLETE = 'Thiếu bằng chứng thoát worker. Giữ chặn đến khi xác minh quyền sở hữu.'
    BROWSER_OWNERSHIP_UNVERIFIED = 'Chưa đủ bằng chứng xác định tiến trình của phiên bị gián đoạn.'
    VERIFIED_BROWSER_HANDOFF_REQUIRED = 'Chưa có kết quả kiểm tra hạ tầng hợp lệ cho lô đã lưu.'
    SAVED_SOURCE_RECHECK_INTERRUPTED = 'Kiểm tra lại nguồn bị gián đoạn. Cần xác minh trình duyệt đã thoát.'
    SAVED_REPLY_NOT_RECONFIRMED = 'Chưa đối chiếu được đầy đủ bình luận đã lưu.'
    SAVED_COLLECTIONS_SETTLED = 'Đã xử lý hết checkpoint đủ điều kiện trong lô.'
    DISCOVERY_RECOVERY_COOLDOWN = 'Đang tạm nghỉ ngắn trước khi thử tìm nguồn lại.'
    CONTENT_FIRST_AUTHORIZED_SOURCE_REQUIRED = 'Cần cấu hình nguồn công khai trong phạm vi được phép thu thập và sử dụng.'
    CONTENT_FIRST_FEED_ACCESS_RESTRICTED = 'Các nguồn đã cấu hình đang hạn chế truy cập.'
    NO_ENABLED_DISCOVERY_KEYWORDS = 'Chính sách hiện không có từ khóa tìm nguồn đang bật.'
    OUTSIDE_SCHEDULE = 'Đang ngoài khung giờ sản xuất đã cấu hình.'
    AI_BUDGET_EXHAUSTED = 'Đã dùng hết ngân sách yêu cầu AI của hôm nay.'
    AI_PROVIDER_COOLDOWN = 'Nhà cung cấp AI đang giới hạn tốc độ — đang chờ tự động kết nối lại.'
    AI_PROVIDER_QUOTA_EXHAUSTED = 'Tài khoản nhà cung cấp AI đã hết hạn mức sử dụng.'
    AI_PROVIDER_PROBING = 'Đang thử một yêu cầu AI qua luồng sản xuất hiện tại.'
    CANDIDATE_BUDGET_EXHAUSTED = 'Đã dùng hết số lượt xử lý ứng viên cho phép hôm nay.'
    RESOURCE_BLOCKED = 'Máy chưa đủ RAM hoặc dung lượng ổ đĩa trống để bắt đầu lượt mới.'
    SOURCE_COOLDOWN = 'Nguồn nội dung đang giới hạn lượt truy cập — đang chờ hạ nhiệt.'
    ACCESS_OR_REPEATED_SYSTEM_FAILURE = 'Nguồn bị hạn chế truy cập hoặc hệ thống gặp lỗi kỹ thuật lặp lại.'
    PILOT_WINDOW_ENDED = 'Cửa sổ chạy thử đã kết thúc theo cấu hình.'
    DRAINING = 'Đang hoàn tất nốt công việc dở dang trước khi dừng hẳn.'
    PRONUNCIATION_REVIEW_REQUIRED = 'Có ứng viên cần duyệt thủ công cách đọc từ viết tắt.'
    CONTENT_NOT_ENOUGH = 'Nội dung bài viết chưa đủ thời lượng để tạo video.'
    API_UNAVAILABLE = 'Backend đang chạy nhưng tạm thời chưa phản hồi API quản trị.'
}

$script:monitorActions = @{
    INVENTORY_FULL = 'Nhấn [I] mở kho video, sau đó duyệt/lưu trữ (Archive) video đã xuất hoặc loại bỏ (Reject) video không dùng để mở lại chỗ trống.'
    VIDEO_TARGET_REACHED = 'Không cần thao tác. Giữ tiến trình mở để tự động sản xuất tiếp vào đầu ngày sản xuất kế tiếp, hoặc nhấn [I] kiểm tra kho video.'
    CANDIDATE_BUDGET_EXHAUSTED = 'Hệ thống tự động mở lại lượt mới vào đầu ngày sản xuất kế tiếp. Nhấn [R] để xem chi tiết lý do các ứng viên bị loại.'
    AI_BUDGET_EXHAUSTED = 'Hệ thống tự động mở lại ngân sách AI vào đầu ngày sản xuất kế tiếp. Nhấn [R] để xem mức tiêu thụ token và chi phí.'
    AI_PROVIDER_COOLDOWN = 'Không cần thao tác thủ công — giữ tiến trình mở để hệ thống tự thử kết nối lại khi hết thời gian chờ.'
    AI_PROVIDER_PROBING = 'Chờ kết quả yêu cầu đang chạy.'
    AI_PROVIDER_QUOTA_EXHAUSTED = 'Kiểm tra số dư/hạn mức nhà cung cấp AI trước khi chạy tiếp hoặc chờ đến mốc cấp lại hạn mức.'
    TTS_RESOURCE_WAIT = 'Đóng bớt ứng dụng nặng không cần thiết để giải phóng RAM; hệ thống sẽ tự kiểm tra lại theo lịch.'
    TTS_RESOURCE_BLOCKED = 'Giải phóng thêm RAM vật lý/bộ nhớ ảo rồi khởi động lại lượt phục hồi khi máy ổn định.'
    CONVERSATION_RESOURCE_GUARD_STOP_PHYSICAL = 'Đóng bớt trình duyệt hoặc ứng dụng chiếm RAM để tránh vượt ngưỡng bảo vệ 256 MiB.'
    CONVERSATION_RESOURCE_GUARD_STOP_COMMIT = 'Giải phóng bộ nhớ hệ thống trước khi chạy lại lượt thu thập.'
    DISCOVERY_FAILED = 'Kiểm tra lại kết nối mạng hoặc trạng thái truy cập nguồn, nhấn [R] để xem chẩn đoán.'
    DISCOVERY_EXHAUSTED = 'Chờ sang ngày sản xuất mới hoặc tăng số lượt tìm nguồn trong chính sách.'
    BROWSER_WORKERS_UNVERIFIED = 'Không xác minh được PID. Chờ worker thoát rồi chạy Check -ReprobeBrowser; không tự tắt Chrome ngoài dự án.'
    BROWSER_NATIVE_PROBE_FAILED = 'Kiểm tra RAM, commit, monitor rồi chạy lại Check -ReprobeBrowser.'
    CONVERSATION_BROWSER_CLEANUP_UNVERIFIED = 'Khi worker đã dừng, chạy Check -BatchPilot -ReprobeBrowser với DataRoot và BatchId của sự cố.'
    DISCOVERY_RECOVERY_COOLDOWN = 'Đang chờ tự động thử lại, không cần thao tác.'
    SOURCE_COOLDOWN = 'Giữ tiến trình mở, hệ thống sẽ tự tiếp tục sau khi hết thời gian hạ nhiệt nguồn.'
    RESOURCE_BLOCKED = 'Giải phóng thêm RAM (tối thiểu >256 MiB) hoặc dung lượng ổ đĩa (tối thiểu >3 GiB).'
    ACCESS_OR_REPEATED_SYSTEM_FAILURE = 'Nhấn [R] và [L] để kiểm tra nguyên nhân lỗi trước khi bật lại.'
    PILOT_WINDOW_ENDED = 'Cửa sổ chạy thử đã khép lại an toàn. Nhấn [I] xem video đã tạo hoặc [R] xem tổng kết.'
    DRAINING = 'Chờ công việc đang chạy hoàn tất gọn rồi tiến trình sẽ chuyển sang trạng thái đã dừng.'
    API_UNAVAILABLE = 'Chờ vài giây nếu backend đang bận tải nặng, hoặc nhấn [L] xem vị trí log backend.'
}

$script:monitorReasons = @{
    CONTENT_NOT_ENOUGH = 'Nội dung quá ngắn, chưa đủ thời lượng 60–90 giây'
    NOT_ENOUGH_CONTENT = 'Nội dung quá ngắn, chưa đủ thời lượng 60–90 giây'
    NO_DURATION_FEASIBLE_SOURCE_SUBSET = 'Tổng bài gốc và bình luận hợp lệ chưa đủ 60–90 giây'
    NO_DURATION_FEASIBLE_VALIDATED_SELECTION = 'Các bình luận đạt duyệt chưa đủ thời lượng 60–90 giây'
    NO_FEASIBLE_SAVED_SELECTION_AFTER_EDITORIAL_FILTER = 'Sau lọc biên tập không còn tổ hợp đủ 60–90 giây'
    CONTENT_DURATION_TOO_LONG = 'Nội dung dài hơn giới hạn 90 giây'
    MEASURED_DURATION_OUT_OF_RANGE = 'Thời lượng đọc thực tế nằm ngoài khoảng 60–90 giây'
    AI_RATE_LIMITED = 'Bị giới hạn tốc độ từ nhà cung cấp AI'
    AI_PROVIDER_COOLDOWN = 'Tạm hoãn do nhà cung cấp AI đang giới hạn tốc độ'
    AI_PROVIDER_QUOTA_EXHAUSTED = 'Nhà cung cấp AI báo hết hạn mức'
    AI_PROVIDER_RETRY_LIMIT = 'Bản ghi dùng chính sách thử lại cũ'
    AI_PROVIDER_PROBING = 'Đang kiểm tra kết nối AI'
    AI_PROVIDER_FAILED = 'Lỗi gọi nhà cung cấp AI khi chấm nội dung'
    AI_FAILED = 'Không thể hoàn tất bước chấm điểm AI'
    AI_SCHEMA_INVALID = 'Phản hồi AI không đúng định dạng kiểm định'
    AI_BUDGET_EXHAUSTED = 'Hết ngân sách AI trước khi chấm xong ứng viên'
    DAILY_AI_LIMIT_REACHED = 'Chạm trần số yêu cầu AI trong ngày'
    PRONUNCIATION_REVIEW_REQUIRED = 'Cần duyệt thủ công cách đọc từ viết tắt'
    ROOT_TOPIC_REVIEW_REQUIRED = 'Cần xác nhận bài viết có đúng chủ đề không'
    REVIEW_BEFORE_RENDER = 'Đang chờ duyệt nội dung trước khi render'
    EXCEPTION_REVIEW_CAPACITY = 'Hàng đợi duyệt ngoại lệ đang đầy'
    CONTENT_QUALITY_FAILED = 'Không đạt tiêu chuẩn biên tập (lạc đề hoặc quảng cáo)'
    QUALITY_FAILED = 'Không đạt tiêu chuẩn biên tập'
    COMMERCIAL_CALL_TO_ACTION = 'Chứa nội dung quảng cáo hoặc mời gọi thương mại'
    TTS_FAILED = 'Lỗi trong bước tạo giọng đọc Kokoro'
    RENDER_FAILED = 'Lỗi trong bước render video MP4'
    RESOURCE_STOPPED = 'Dừng do RAM/tài nguyên xuống dưới ngưỡng bảo vệ'
    CONVERSATION_RESOURCE_GUARD_STOP_PHYSICAL = 'Dừng thu thập do RAM trống dưới 256 MiB'
    CONVERSATION_RESOURCE_GUARD_STOP_COMMIT = 'Dừng thu thập do bộ nhớ ảo dưới ngưỡng an toàn'
    CONVERSATION_NO_NEW_CANDIDATES = 'Không có bài viết mới (đều trùng lịch sử)'
    DISCOVERY_NO_NEW_CANDIDATES_AT_DISCOVERY = 'Không có bài viết mới (đều trùng lịch sử)'
    CONVERSATION_ACCESS_EMPTY = 'Nguồn tìm kiếm không trả bài công khai (có thể bị giới hạn truy cập)'
    PENDING_EDITORIAL = 'Đã thu thập xong, đang chờ đánh giá nội dung'
    COMPLETED = 'Hoàn thành — đã lưu vào kho video'
    WAITING_HUMAN = 'Đang chờ duyệt thủ công'
    CANCELLED = 'Đã hủy bỏ'
}

function Get-MonitorText($Value,[int]$Limit=120) {
    $raw=[string]$Value
    # Strip control chars and surrogate/symbol emoji so box borders stay aligned in Windows terminals.
    $text=($raw -replace '[\uD800-\uDFFF]','' -replace '[\u2600-\u27BF\uFE0E\uFE0F\u200D]','' -replace '[\p{Cc}\p{Cf}]',' ' -replace '\s+',' ').Trim()
    if ($text.Length -gt $Limit) { return $text.Substring(0,$Limit-1)+'…' }
    $text
}

function Get-MonitorPostSnippet($Value,[int]$Limit=72) {
    $clean=Get-MonitorText $Value 240
    # Strip leading Threads card extraction date/age stamps (e.g., "13/03/2026 ", "1 ngày ").
    $clean=($clean -replace '^(?:\d{1,2}/\d{1,2}/\d{4}|\d+\s+(?:ngày|giờ|phút|tuần|tháng))\s+','').Trim()
    if ($clean.Length -gt $Limit) { return $clean.Substring(0,$Limit-1)+'…' }
    $clean
}

function Get-MonitorJson([string]$Path,[long]$Limit=2097152) {
    $file=Get-Item -LiteralPath $Path -ErrorAction SilentlyContinue
    if (!$file -or $file.Length -gt $Limit) { return }
    $stamp="$($file.LastWriteTimeUtc.Ticks):$($file.Length)"
    if ($script:monitorCache.ContainsKey($Path) -and $script:monitorCache[$Path].stamp -eq $stamp) {
        return $script:monitorCache[$Path].value
    }
    try { $value=Read-Json $Path } catch { return }
    if ($script:monitorCache.Count -ge 32) { $script:monitorCache.Clear() }
    $script:monitorCache[$Path]=@{stamp=$stamp;value=$value}
    $value
}

function Get-MonitorLocalTime($Value) {
    if ($null -eq $Value -or "$Value" -eq '') { return }
    try {
        $stamp=if($Value -is [ValueType] -and $Value -isnot [DateTime] -and $Value -isnot [DateTimeOffset]){
            [DateTimeOffset]::FromUnixTimeMilliseconds([long]$Value)
        }else{[DateTimeOffset]$Value}
        $stamp.ToOffset([TimeSpan]::FromHours(7))
    } catch {}
}

function Format-MonitorTime($Value) {
    $t=Get-MonitorLocalTime $Value
    if ($t) { return $t.ToString('HH:mm:ss dd/MM') }
    '—'
}

function Format-MonitorShortTime($Value) {
    $t=Get-MonitorLocalTime $Value
    if ($t) { return $t.ToString('HH:mm dd/MM') }
    '—'
}

function Format-MonitorElapsed($Value,$Now) {
    $t=Get-MonitorLocalTime $Value
    if (!$t) { return '—' }
    $d=$Now-$t
    if ($d.TotalSeconds -lt 0) { return '—' }
    '{0:00}:{1:00}:{2:00}' -f [math]::Floor($d.TotalHours),$d.Minutes,$d.Seconds
}

function Get-MonitorKey([string]$Text) {
    $sha=[Security.Cryptography.SHA256]::Create()
    try { [BitConverter]::ToString($sha.ComputeHash([Text.Encoding]::UTF8.GetBytes($Text))).Replace('-','').ToLowerInvariant() }
    finally { $sha.Dispose() }
}

function Get-MonitorDayKey($Time,$Schedule) {
    $t=Get-MonitorLocalTime $Time
    if (!$t) { return $null }
    if ($Schedule -and $Schedule.enabled -and $Schedule.start -gt $Schedule.end -and $t.ToString('HH:mm') -lt $Schedule.end) {
        $t=$t.AddDays(-1)
    }
    $t.ToString('yyyy-MM-dd')
}

function Get-MonitorNextDayReset($Now,$Schedule) {
    $t=Get-MonitorLocalTime $Now
    if (!$t) { return $null }
    if ($Schedule -and $Schedule.enabled -and $Schedule.start -match '^\d\d:\d\d$') {
        $candidate=Get-MonitorLocalTime ($t.ToString('yyyy-MM-dd')+'T'+$Schedule.start+':00+07:00')
        if ($candidate -and $candidate -le $t) { $candidate=$candidate.AddDays(1) }
        return $candidate
    }
    $next=$t.Date.AddDays(1)
    [DateTimeOffset]::new($next,[TimeSpan]::FromHours(7))
}

function Get-MonitorSourceId([string]$Url) {
    if ($Url -match '^https://(?:www\.)?threads\.(?:com|net)/@([\w.-]+)/post/([\w-]{1,64})/?$') {
        return @{handle=$Matches[1];id=$Matches[2]}
    }
    $null
}

function Get-MonitorReasonText([string]$Code,[string]$Fallback='Không đạt điều kiện xử lý') {
    if ($Code -and $script:monitorReasons.ContainsKey($Code)) { return $script:monitorReasons[$Code] }
    if ($Code -and $script:monitorBlockers.ContainsKey($Code)) { return $script:monitorBlockers[$Code] }
    $Fallback
}

function Get-MonitorBlockerText([string]$Code) {
    if ($Code -and $script:monitorBlockers.ContainsKey($Code)) { return $script:monitorBlockers[$Code] }
    if ($Code -and $script:monitorReasons.ContainsKey($Code)) { return $script:monitorReasons[$Code] }
    'Hệ thống đang tạm dừng — nhấn [R] để xem chi tiết kỹ thuật.'
}

function Get-MonitorActionText([string]$Code) {
    if ($Code -and $script:monitorActions.ContainsKey($Code)) { return $script:monitorActions[$Code] }
    'Nhấn [R] xem báo cáo chi tiết hoặc [L] xem nhật ký phiên gần nhất.'
}

function Get-MonitorDiscovery($Root,$Batch) {
    if ($Batch.stage -notin @('DISCOVERING','COLLECTING')) { return }
    $id=$Batch.discoveryRunId
    if (!$id -and $Batch.id -match '^[a-f0-9-]{36}$') {
        $id=Get-MonitorKey ('{"qualityRequest":"auto-'+$Batch.id+'"}')
    }
    if ($id -notmatch '^[a-f0-9]{64}$') { return }
    $path=Join-Path $Root "data-engine/content-quality-runs/$id.json"
    # The run can contain MBs of captures. Read just the fixed header fields.
    try {
        $stream=[IO.File]::Open($path,[IO.FileMode]::Open,[IO.FileAccess]::Read,([IO.FileShare]::ReadWrite -bor [IO.FileShare]::Delete))
        try {
            $buffer=New-Object byte[] 4096
            $header=[Text.Encoding]::UTF8.GetString($buffer,0,$stream.Read($buffer,0,$buffer.Length))
            $end=$header.IndexOf('"candidates"')
            if ($end -ge 0) {
                ($header.Substring(0,$end).TrimEnd().TrimEnd(',')+'}') | ConvertFrom-Json -ErrorAction Stop
            }
        } finally { $stream.Dispose() }
    } catch {}
}

function Get-MonitorLedger([string]$Root,[string]$Day,$Schedule,$Now=$null) {
    $path=Join-Path $Root 'ai-inference-ledger.jsonl'
    $file=Get-Item -LiteralPath $path -ErrorAction SilentlyContinue
    $nowKey=if($Now){(Get-MonitorLocalTime $Now).ToString('yyyy-MM-ddTHH:mm')}else{''}
    $stamp=if($file){"$($file.LastWriteTimeUtc.Ticks):$($file.Length):$Day`:$nowKey"}else{"missing:$Day"}
    if ($script:monitorLedger -and $script:monitorLedger.stamp -eq $stamp) { return $script:monitorLedger.value }
    $value=@{requests=$null;tokens=$null;cost=$null;availability=$null;rateLimitedToday=0}
    if ($file -and $Day -match '^\d{4}-\d{2}-\d{2}$' -and $file.Length -le 2097152) {
        try {
            $pending=@{}; $usage=@{}; $byId=[ordered]@{}
            foreach($line in [IO.File]::ReadLines($path)) {
                if (!$line.Trim()) { continue }
                $e=$line | ConvertFrom-Json -ErrorAction Stop
                $lid=[string]$e.ledgerId
                if ($lid) {
                    if (!$byId.Contains($lid)) { $byId[$lid]=New-Object System.Collections.ArrayList }
                    $null=$byId[$lid].Add($e)
                }
                if ($e.status -eq 'PENDING') {
                    $key=$e.productionDayKey
                    if (!$key) { $key=Get-MonitorDayKey $e.at $Schedule }
                    if ($key -eq $Day) { $pending[$lid]=$true }
                }
                if ($pending.ContainsKey($lid) -and $e.usage) { $usage[$lid]=$e.usage }
            }
            $tokens=0L; $cost=0.0; $unknownTokens=$false; $unknownCost=$false
            foreach($id in $pending.Keys) {
                $u=$usage[$id]
                if ($null -eq $u -or $null -eq $u.totalTokens) { $unknownTokens=$true } else { $tokens += $u.totalTokens }
                if ($null -eq $u -or $null -eq $u.estimatedCostUsd) { $unknownCost=$true } else { $cost += $u.estimatedCostUsd }
            }
            # Use the most recently used route when the backend is offline.
            $route=($byId.Values | ForEach-Object { $_ | Where-Object status -eq 'PENDING' } | Select-Object -Last 1).provider
            $failures=0; $last=$null; $probe=$null; $rateLimitedToday=0
            foreach($events in $byId.Values) {
                $start=$events | Where-Object status -eq 'PENDING' | Select-Object -First 1
                $hasOk=$false; $failed=$null
                foreach($ev in $events) {
                    if ($ev.status -eq 'PROVIDER_SUCCEEDED') { $hasOk=$true }
                    if ($ev.status -eq 'PROVIDER_FAILED') {
                        $limited=$ev.httpStatus -eq 429 -or $ev.failureCategory -eq 'AI_RATE_LIMITED'
                        if ($limited -and (Get-MonitorDayKey $ev.at $Schedule) -eq $Day) { $rateLimitedToday++ }
                        if ($limited -or $start.probeDeadlineAt) { $failed=$ev }
                    }
                }
                if (!$start -or $start.provider -ne $route) { continue }
                if ($hasOk) { $last=$null; $failures=0; $probe=$null; continue }
                if ($failed) { $last=$failed; $failures++; $probe=$null }
                elseif ($last -and $start.probeDeadlineAt) { $probe=$start; $failures++ }
            }
            $avail=$null
            if ($last -and $Now) {
                $nowDto=Get-MonitorLocalTime $Now
                $lastAt=Get-MonitorLocalTime $last.at
                $explicit=Get-MonitorLocalTime $last.retryAfterAt
                $delay=[Math]::Min(1800.0,60*[Math]::Pow(2,[Math]::Min(5,$failures-1)))
                $deadline=Get-MonitorLocalTime $probe.probeDeadlineAt
                $reason='BACKOFF'; $code='AI_PROVIDER_COOLDOWN'; $until=$null
                if ($deadline) {
                    $until=$deadline.AddSeconds($delay)
                    $reason=if($nowDto -lt $deadline){$code='AI_PROVIDER_PROBING';'PROBE_IN_FLIGHT'}else{'PROBE_UNCONFIRMED'}
                } elseif ($explicit) {
                    $reason='RETRY_AFTER'
                    $until=if($explicit -lt $lastAt.AddSeconds(1)){$lastAt.AddSeconds(1)}else{$explicit}
                } elseif (!$last.quotaExhausted -and $last.httpStatus -ne 402) {
                    $until=$lastAt.AddSeconds($delay)
                }
                if (!$deadline -and ($last.quotaExhausted -or $last.httpStatus -eq 402)) { $code='AI_PROVIDER_QUOTA_EXHAUSTED'; $reason='QUOTA' }
                $avail=@{code=$code;reason=$reason;nextProbeAt=$(if($until){$until.ToString('o')});probeReady=[bool]($until -and $until -le $nowDto)}
            }
            $value=@{
                requests=$pending.Count
                tokens=$(if(!$unknownTokens){$tokens}else{$null})
                cost=$(if(!$unknownCost){$cost}else{$null})
                availability=$avail
                rateLimitedToday=$rateLimitedToday
            }
        } catch { return $value }
    }
    $script:monitorLedger=@{stamp=$stamp;value=$value}
    $value
}

function Get-MonitorResources([string]$Root,$Now) {
    if ($script:monitorResources -and ($Now-$script:monitorResources.at).TotalSeconds -lt 10) {
        return $script:monitorResources
    }
    $data=@{at=$Now;ram=$null;commit=$null;disk=$null}
    try {
        $mem=Get-CimInstance Win32_PerfFormattedData_PerfOS_Memory -OperationTimeoutSec 2 -ErrorAction Stop
        $data.ram=[double]$mem.AvailableMBytes
        $data.commit=([double]$mem.CommitLimit-[double]$mem.CommittedBytes)/1MB
    } catch {}
    try { $data.disk=([IO.DriveInfo]::new([IO.Path]::GetPathRoot($Root))).AvailableFreeSpace/1GB } catch {}
    $script:monitorResources=$data
    $data
}

function Get-MonitorOfflineUsage($Day,$Policy) {
    if (!$Day -or !$Day.reservations) { return $null }
    $rows=@($Day.reservations)
    $candidates=@($rows | Where-Object {!$_.dispatch})
    $batches=@($rows | Where-Object {$_.dispatch})
    $newVideos=@($candidates | Where-Object {$_.kind -eq 'NEW_VIDEO' -and $_.status -eq 'COMPLETED'}).Count
    $waiting=@($candidates | Where-Object {$_.kind -eq 'NEW_VIDEO' -and $_.status -eq 'WAITING_HUMAN'}).Count
    $candAttempts=@($candidates | Where-Object {!$_.cachedRecovery -and !$_.chargedContinuation}).Count
    $batchAttempts=0
    foreach($r in $batches) {
        if ($r.status -in @('RESERVED','RUNNING') -or $r.dispatch.recovery.cacheOnly -or $r.dispatch.recovery.continuation) { continue }
        $evaluated=@($candidates | Where-Object {$_.batchId -eq $r.batchId -and $_.kind -eq 'NEW_VIDEO' -and !$_.cachedRecovery -and !$_.chargedContinuation}).Count
        $hasAcq=$null -ne $r.acquisitionAttempts
        $acq=if($hasAcq){[int]$r.acquisitionAttempts}else{0}
        $fallback=if(!$hasAcq -and !$r.infrastructureFailure -and $evaluated -eq 0){1}else{0}
        $batchAttempts += [math]::Max(0,[math]::Max($acq-$evaluated,$fallback))
    }
    $discoveryAttempts=@($batches | Where-Object {!$_.dispatch.recovery}).Count
    $aiReqs=@($candidates | ForEach-Object aiLedgerIds | Where-Object {$_} | Select-Object -Unique).Count
    @{
        newVideos=$newVideos
        waiting=$waiting
        attempts=$candAttempts+$batchAttempts
        discoveryAttempts=$discoveryAttempts
        discoveryLimit=$(if($Policy -and $Policy.PSObject.Properties['dailyDiscoveryLimit']){$Policy.dailyDiscoveryLimit}elseif($Policy -is [Collections.IDictionary] -and $Policy.Contains('dailyDiscoveryLimit')){$Policy.dailyDiscoveryLimit}else{6})
        rerenders=@($candidates | Where-Object {$_.kind -eq 'RERENDER'}).Count
        aiRequests=$aiReqs
        deferredExceptionReviews=@($rows | Where-Object {$_.error -eq 'EXCEPTION_REVIEW_CAPACITY'}).Count
    }
}

function Read-MonitorHeaderText([string]$Path,[int]$MaxBytes=8192) {
    try {
        $stream=[IO.File]::Open($Path,[IO.FileMode]::Open,[IO.FileAccess]::Read,([IO.FileShare]::ReadWrite -bor [IO.FileShare]::Delete))
        try {
            $len=[int][math]::Min($MaxBytes,$stream.Length)
            $buf=New-Object byte[] $len
            $read=$stream.Read($buf,0,$len)
            [Text.Encoding]::UTF8.GetString($buf,0,$read)
        } finally { $stream.Dispose() }
    } catch { $null }
}

function Get-MonitorJsonStringField([string]$Text,[string]$Field) {
    if (!$Text) { return $null }
    $m=[regex]::Match($Text,'"' + [regex]::Escape($Field) + '"\s*:\s*"((?:\\.|[^"\\])*)"')
    if (!$m.Success) { return $null }
    try { ('"'+$m.Groups[1].Value+'"') | ConvertFrom-Json } catch { $m.Groups[1].Value }
}

function Get-MonitorCollectionMeta([string]$Root,[string]$CollectionId,[string]$SourceId) {
    if ($CollectionId -notmatch '^[a-f0-9]{64}$') { return $null }
    $path=Join-Path $Root "data-engine/thread-collections/$CollectionId.json"
    $fi=Get-Item -LiteralPath $path -ErrorAction SilentlyContinue
    if (!$fi) { return $null }
    $ck="tc:$CollectionId"
    $stamp="$($fi.LastWriteTimeUtc.Ticks):$($fi.Length)"
    if ($script:monitorCache.ContainsKey($ck) -and $script:monitorCache[$ck].stamp -eq $stamp) {
        $cached=$script:monitorCache[$ck].value
        if (!$SourceId -or $cached.id -eq $SourceId) { return $cached }
        return $null
    }
    # Stream only the first 8 KB (root.id, root.originalText, root.provenance.observedAt) to keep RAM minimal.
    $head=Read-MonitorHeaderText $path 8192
    if (!$head) { return $null }
    $rootIdx=$head.IndexOf('"root"')
    $slice=if($rootIdx -ge 0){$head.Substring($rootIdx)}else{$head}
    $meta=@{
        id=(Get-MonitorJsonStringField $slice 'id')
        title=(Get-MonitorJsonStringField $slice 'originalText')
        observedAt=(Get-MonitorJsonStringField $slice 'observedAt')
    }
    if ($script:monitorCache.Count -ge 32) { $script:monitorCache.Clear() }
    $script:monitorCache[$ck]=@{stamp=$stamp;value=$meta}
    if (!$SourceId -or $meta.id -eq $SourceId) { return $meta }
    $null
}

function Get-MonitorCollectionTitle([string]$Root,[string]$CollectionId,[string]$SourceId) {
    $meta=Get-MonitorCollectionMeta $Root $CollectionId $SourceId
    if ($meta) { return $meta.title }
    $null
}

function Get-MonitorSessionTitle([string]$Root,[string]$SessionId) {
    if ($SessionId -notmatch '^[a-f0-9-]{36}$') { return $null }
    $path=Join-Path $Root "$SessionId.json"
    $fi=Get-Item -LiteralPath $path -ErrorAction SilentlyContinue
    if (!$fi) { return $null }
    $ck="sess:$SessionId"
    $stamp="$($fi.LastWriteTimeUtc.Ticks):$($fi.Length)"
    if ($script:monitorCache.ContainsKey($ck) -and $script:monitorCache[$ck].stamp -eq $stamp) {
        return $script:monitorCache[$ck].value
    }
    $head=Read-MonitorHeaderText $path 49152
    $display=Get-MonitorJsonStringField $head 'displayText'
    if (!$display) { $display=Get-MonitorJsonStringField $head 'title' }
    if ($script:monitorCache.Count -ge 32) { $script:monitorCache.Clear() }
    $script:monitorCache[$ck]=@{stamp=$stamp;value=$display}
    $display
}

function Get-MonitorRowDiagnosis($Row,$Batch) {
    $rawCode=$null
    if ($Row.status -eq 'COMPLETED') {
        return @{status='COMPLETED';rawCode='COMPLETED';reason=(Get-MonitorReasonText 'COMPLETED')}
    }
    if ($Row.status -eq 'PENDING_EDITORIAL') {
        return @{status='PENDING_EDITORIAL';rawCode='PENDING_EDITORIAL';reason=(Get-MonitorReasonText 'PENDING_EDITORIAL')}
    }
    $warnings=@($Row.warnings | Where-Object {$_})
    if ($warnings -contains 'AI_RATE_LIMITED') { $rawCode='AI_RATE_LIMITED' }
    elseif ($warnings -contains 'AI_PROVIDER_QUOTA_EXHAUSTED') { $rawCode='AI_PROVIDER_QUOTA_EXHAUSTED' }
    elseif ($warnings -contains 'AI_PROVIDER_COOLDOWN') { $rawCode='AI_PROVIDER_COOLDOWN' }
    elseif ($warnings -contains 'AI_PROVIDER_RETRY_LIMIT') { $rawCode='AI_PROVIDER_RETRY_LIMIT' }
    elseif ($warnings -contains 'PRONUNCIATION_REVIEW_REQUIRED') { $rawCode='PRONUNCIATION_REVIEW_REQUIRED' }
    elseif ($warnings -contains 'ROOT_TOPIC_REVIEW_REQUIRED') { $rawCode='ROOT_TOPIC_REVIEW_REQUIRED' }
    elseif ($warnings -contains 'REVIEW_BEFORE_RENDER') { $rawCode='REVIEW_BEFORE_RENDER' }
    elseif ($warnings -contains 'MEASURED_DURATION_OUT_OF_RANGE') { $rawCode='MEASURED_DURATION_OUT_OF_RANGE' }
    elseif ($Row.reviewDeferral) { $rawCode=[string]$Row.reviewDeferral }
    elseif ($Row.failureCode) { $rawCode=[string]$Row.failureCode }
    elseif ($warnings.Count) { $rawCode=[string]$warnings[0] }
    else { $rawCode=[string]$Row.status }

    # Refine duration/editorial reason from root route when available.
    if ($rawCode -in @('CONTENT_NOT_ENOUGH','NOT_ENOUGH_CONTENT') -and $Row.editorial.routes) {
        $rootRoute=$Row.editorial.routes | Where-Object {$_.reasons -contains 'NO_DURATION_FEASIBLE_SOURCE_SUBSET'} | Select-Object -First 1
        if ($rootRoute) { $rawCode='NO_DURATION_FEASIBLE_SOURCE_SUBSET' }
    } elseif ($rawCode -in @('CONTENT_QUALITY_FAILED','QUALITY_FAILED') -and $Row.editorial.routes) {
        $promo=$Row.editorial.routes | Where-Object {$_.reasons -contains 'COMMERCIAL_CALL_TO_ACTION'} | Select-Object -First 1
        if ($promo) { $rawCode='COMMERCIAL_CALL_TO_ACTION' }
    }
    @{status=[string]$Row.status;rawCode=$rawCode;reason=(Get-MonitorReasonText $rawCode)}
}

function Get-MonitorDayFunnel([string]$Root,$Day,$FallbackBatch,$Now) {
    $batchIds=New-Object System.Collections.Generic.List[string]
    if ($Day -and $Day.reservations) {
        foreach($r in @($Day.reservations | Where-Object {$_.dispatch -and $_.batchId})) {
            $bid=[string]$r.batchId
            if ($bid -match '^[a-f0-9-]{36}$' -and !$batchIds.Contains($bid)) { $batchIds.Add($bid) }
        }
    }
    if (!$batchIds.Count -and $FallbackBatch -and $FallbackBatch.id -match '^[a-f0-9-]{36}$') {
        $batchIds.Add([string]$FallbackBatch.id)
    }
    $batches=@()
    foreach($bid in $batchIds) {
        $b=Get-MonitorJson (Join-Path $Root "product-jobs/autonomous/$bid.json")
        if ($b) { $batches += $b }
    }
    $discoveredSet=[Collections.Generic.HashSet[string]]::new([StringComparer]::Ordinal)
    $discoveredFallback=0; $collected=0; $collectedReplies=0
    $evaluated=0; $rejected=0; $technical=0; $deferred=0; $recovered=0; $waitingReview=0; $tts=0; $rendered=0; $stored=0
    $savedContinuations=0; $nextExpiry=$null
    $candidateItems=@()
    foreach($b in $batches) {
        if ($b.dispatch.recovery -and $b.collected) { $recovered++ }
        elseif ($b.collected) {
            if ($b.collected.discoveredSourceIds -and @($b.collected.discoveredSourceIds).Count) {
                foreach($sid in $b.collected.discoveredSourceIds) { if ($sid) { $null=$discoveredSet.Add([string]$sid) } }
            } elseif ($b.collected.discoveredRoots) {
                $discoveredFallback += [int]$b.collected.discoveredRoots
            }
            $collected += [int]($b.collected.collectedRoots)
            $collectedReplies += [int]($b.collected.collectedReplies)
        }
        $bTime=if($b.completedAt){$b.completedAt}else{$b.updatedAt}
        foreach($r in @($b.results)) {
            if (!$r) { continue }
            $parsed=Get-MonitorSourceId ([string]$r.sourceUrl)
            $sid=if($parsed){$parsed.id}else{'—'}
            $handle=if($parsed){'@'+$parsed.handle}else{''}
            if ($r.status -ne 'PENDING_EDITORIAL') { $evaluated++ }
            if ($r.status -eq 'COMPLETED') { $stored++ }
            elseif ($r.status -eq 'WAITING_HUMAN') { if($r.reviewDeferral){$deferred++}else{$waitingReview++} }
            elseif ($r.status -in @('NOT_ENOUGH_CONTENT','QUALITY_FAILED')) { $rejected++ }
            elseif ($r.status -in @('AI_FAILED','TTS_FAILED','RENDER_FAILED','RESOURCE_STOPPED','ACCESS_BLOCKED')) { $technical++ }
            $didTts=($r.audioExecution -and @($r.audioExecution).Count -gt 0) -or $r.status -eq 'TTS_FAILED' -or
                $r.checkpoint -in @('PREPARED','RENDER_SUBMITTED') -or
                ($b.status -eq 'RUNNING' -and $b.stage -eq 'GENERATING_VOICE' -and $r.sessionId)
            if ($didTts) { $tts++ }
            $didRender=[bool]$r.renderJobId -or $r.status -eq 'RENDER_FAILED' -or ($b.status -eq 'RUNNING' -and $b.stage -eq 'RENDERING' -and $r.renderJobId)
            if ($didRender) { $rendered++ }
            $diag=Get-MonitorRowDiagnosis $r $b
            $meta=Get-MonitorCollectionMeta $Root ([string]$r.collectionId) $sid
            $title=if($meta){$meta.title}else{$null}
            $isParked=($r.status -eq 'PENDING_EDITORIAL' -or ($r.status -eq 'AI_FAILED' -and (@($r.warnings) -contains 'AI_RATE_LIMITED' -or @($r.warnings) -contains 'AI_PROVIDER_COOLDOWN' -or @($r.warnings) -contains 'AI_PROVIDER_RETRY_LIMIT')))
            if ($isParked -and $meta -and $meta.observedAt -and !$r.sessionId -and !$r.reviewDeferral -and
                ($r.status -ne 'PENDING_EDITORIAL' -or $r.collectionSupply.feasible -ne $false) -and
                ($null -eq $b.browserInfrastructure -or $b.browserInfrastructure.cleanupVerified -eq $true)) {
                $obs=Get-MonitorLocalTime $meta.observedAt
                if ($obs -and $Now -and ($Now - $obs).TotalHours -le 24) {
                    $savedContinuations++
                    $exp=$obs.AddHours(24)
                    if (!$nextExpiry -or $exp -lt $nextExpiry) { $nextExpiry=$exp }
                }
            }
            $candidateItems += [pscustomobject]@{
                at=$bTime; batchId=$b.id; sourceId=$sid; handle=$handle; title=$title
                status=$diag.status; rawCode=$diag.rawCode; reason=$diag.reason
                aiReqs=@($r.aiLedgerIds | Where-Object {$_}).Count
            }
        }
        # Capture batch-level discovery/resource stop when batch ended without results.
        if (@($b.results).Count -eq 0 -and $b.status -in @('FAILED','BLOCKED') -and @($b.errors).Count -gt 0) {
            $errCode=[string]$b.errors[0]
            $kw=if($b.request.keywords){($b.request.keywords -join ', ')}else{$b.request.topic}
            $dropped=if($b.collected.collectedRoots -gt 0){" ($($b.collected.collectedRoots) bài chưa đánh giá)"}else{''}
            $candidateItems += [pscustomobject]@{
                at=$bTime; batchId=$b.id; sourceId=$null; handle="Tìm '$(Get-MonitorText $kw 12)'"
                title=$null; status=$b.status; rawCode=$errCode
                reason=(Get-MonitorReasonText $errCode)+$dropped; aiReqs=0
            }
        }
    }
    $discovered=if($discoveredSet.Count -gt 0){$discoveredSet.Count}else{$discoveredFallback}
    @{
        batches=$batches
        discovered=$discovered; collected=$collected; collectedReplies=$collectedReplies
        evaluated=$evaluated; rejected=$rejected; waitingReview=$waitingReview; technical=$technical; deferred=$deferred; recovered=$recovered
        tts=$tts; rendered=$rendered; stored=$stored
        savedContinuations=$savedContinuations; savedContinuationExpiry=$nextExpiry
        candidates=@($candidateItems | Sort-Object {$_.at} -Descending)
    }
}

function Get-MonitorOfflineInventory([string]$Root,$ApiVideos=$null) {
    $source=if($null -ne $ApiVideos){'API'}else{'OFFLINE'}
    $raw=if($null -ne $ApiVideos){@($ApiVideos)}else{
        @(Get-ChildItem -LiteralPath (Join-Path $Root 'automation/videos') -Filter '*.json' -File -ErrorAction SilentlyContinue |
            ForEach-Object { Get-MonitorJson $_.FullName } | Where-Object {$_})
    }
    $items=@()
    foreach($v in $raw) {
        $ver=@($v.versions | Where-Object {$_.version -eq $v.currentVersion} | Select-Object -First 1)[0]
        if (!$ver -and $v.versions) { $ver=@($v.versions | Select-Object -Last 1)[0] }
        $title=Get-MonitorSessionTitle $Root ([string]$v.sessionId)
        $author=$null
        $mp4Path=$null; $mp4Exists=$false; $mp4MB=$null
        if ($v.sessionId -match '^[a-f0-9-]{36}$' -and $ver.renderJobId -match '^[a-f0-9-]{36}$') {
            $mp4Path=Join-Path $Root "renders/$($v.sessionId)/$($ver.renderJobId)/video.mp4"
            $fi=Get-Item -LiteralPath $mp4Path -ErrorAction SilentlyContinue
            if ($fi) { $mp4Exists=$true; $mp4MB=[math]::Round($fi.Length/1MB,1) }
        }
        $statusKey=if($v.archive){'ARCHIVED'}elseif($v.reviewStatus){[string]$v.reviewStatus}else{'PENDING'}
        $statusLabel=switch($statusKey){
            'APPROVED'{'Đã duyệt'} 'REJECTED'{'Đã loại'} 'ARCHIVED'{'Đã lưu trữ'} default{'Chờ duyệt'}
        }
        $replies=if($ver.selectedSourceIds){[math]::Max(0,@($ver.selectedSourceIds).Count-1)}else{$null}
        $items += [pscustomobject]@{
            id=$v.id; shortId=$(if($v.shortId){$v.shortId}else{([string]$v.id).Substring(0,[math]::Min(12,([string]$v.id).Length))})
            rootSourceId=$v.rootSourceId; version=$v.currentVersion; statusKey=$statusKey; statusLabel=$statusLabel
            preset=$ver.preset; durationSec=$(if($ver.durationMs){[math]::Round($ver.durationMs/1000.0,1)}else{$null})
            replies=$replies; createdAt=$v.createdAt; title=$title; author=$author
            mp4Exists=$mp4Exists; mp4MB=$mp4MB; mp4Path=$mp4Path; archived=[bool]$v.archive
        }
    }
    $sorted=@($items | Sort-Object {$_.createdAt} -Descending)
    @{
        source=$source
        items=$sorted
        waiting=@($sorted | Where-Object {!$_.archived -and $_.statusKey -in @('PENDING','APPROVED')}).Count
        pending=@($sorted | Where-Object {!$_.archived -and $_.statusKey -eq 'PENDING'}).Count
        approved=@($sorted | Where-Object {!$_.archived -and $_.statusKey -eq 'APPROVED'}).Count
        archived=@($sorted | Where-Object {$_.archived}).Count
        rejected=@($sorted | Where-Object {$_.statusKey -eq 'REJECTED'}).Count
    }
}

function Get-MonitorStageIndex([string]$Stage) {
    switch ($Stage) {
        'DISCOVERING' { 0; break }
        {$_ -in @('COLLECTING','VALIDATING','EXACT_ROOT_AND_REPLIES')} { 1; break }
        'SCORING' { 2; break }
        {$_ -in @('NORMALIZING','CHECKING_DURATION')} { 3; break }
        {$_ -in @('GENERATING_VOICE','PREPARING_TIMELINE')} { 4; break }
        'RENDERING' { 5; break }
        'VERIFYING' { 6; break }
        'COMPLETED' { 7; break }
        default { -1 }
    }
}

function Get-MonitorStages($Status,$Batch,$Row,$Discovery,[bool]$InInventory) {
    $index=Get-MonitorStageIndex $Batch.stage
    if ($Batch.stage -eq 'DISCOVERING' -and $Discovery.stage -eq 'EXACT_ROOT_AND_REPLIES') { $index=1 }
    $rowFinished=$Row -and $Batch.status -notin @('RUNNING','QUEUED') -and $Row.status -notin @('COMPLETED','WAITING_HUMAN')
    $failed=$Batch.ttsWait.status -ne 'WAITING' -and ($rowFinished -or ($Batch.status -in @('FAILED','CANCELLED','BLOCKED') -and $Row.status -ne 'WAITING_HUMAN'))
    if($Batch.stage -eq 'COMPLETED' -and $Row.status -ne 'COMPLETED'){
        $index=switch ($Row.checkpoint) {
            'RESERVED'{1} 'COLLECTED'{2} 'ASSESSED'{3} 'DRAFT'{4} 'PREPARED'{5} 'RENDER_SUBMITTED'{5}
            default{-1}
        }
    }
    $audioReady=$Batch.stage -eq 'PREPARING_TIMELINE' -and $Row.audioExecution -and
        @($Row.audioExecution.itemId | Where-Object {$_} | Select-Object -Unique).Count -eq @($Row.selectedSourceIds | Where-Object {$_}).Count
    for($i=0;$i -lt $script:monitorPhases.Count;$i++) {
        $mark='WAIT'
        if ($i -lt $index -or ($i -eq 4 -and $audioReady) -or ($i -eq 6 -and $Row.artifact.validation -eq 'MACHINE_VALIDATED') -or ($i -eq 7 -and $InInventory)) { $mark='DONE' }
        elseif ($i -eq $index -and $failed) { $mark='FAIL' }
        elseif ($i -eq $index -and $Status.active -and $Batch.status -eq 'RUNNING' -and $index -ne 7) { $mark='ACTIVE' }
        elseif ($i -gt $index -and $failed -and $index -ge 0) { $mark='SKIP' }
        [pscustomobject]@{name=$script:monitorPhases[$i];short=$script:monitorShortPhases[$i];mark=$mark}
    }
}

function Get-MonitorSnapshot([string]$Root,$Status,$State,$Started,$Now) {
    $policy=if($Status){$Status.policy}else{Get-MonitorJson (Join-Path $Root 'automation/policy.json')}
    $online=[bool]$Status
    $batch=$null; $latestBatch=$null
    foreach($file in @(Get-ChildItem -LiteralPath (Join-Path $Root 'product-jobs/autonomous') -Filter '*.json' -File -ErrorAction SilentlyContinue |
        Sort-Object LastWriteTimeUtc -Descending | Select-Object -First 5)) {
        $candidate=Get-MonitorJson $file.FullName
        if (!$candidate) { continue }
        if (!$latestBatch) { $latestBatch=$candidate }
        if ($Status.active -and $candidate.status -in @('QUEUED','RUNNING')) { $batch=$candidate; break }
        if ($Status.active) { continue }
        if ($candidate.status -in @('QUEUED','RUNNING') -or $candidate.ttsWait.status -in @('WAITING','RETRYING')) { $batch=$candidate; break }
    }
    if(!$batch){$batch=$latestBatch}
    $dayKey=$Status.policy.pilotWindow.dayKey
    if (!$dayKey) { $dayKey=$Status.window.dayKey }
    if (!$dayKey) { $dayKey=Get-MonitorDayKey $Now $policy.schedule }
    $day=if($dayKey -match '^\d{4}-\d{2}-\d{2}$'){Get-MonitorJson (Join-Path $Root "automation/days/$dayKey.json")}
    $discovery=Get-MonitorDiscovery $Root $batch
    $row=@($batch.results | Select-Object -Last 1)[0]
    $wait=$batch.ttsWait
    if ($wait.status -in @('WAITING','RETRYING')) {
        $waitingRow=$batch.results | Where-Object sessionId -eq $wait.sessionId | Select-Object -First 1
        if ($waitingRow) { $row=$waitingRow }
    }
    $sourceId=$null; $handle=$null; $title=$null; $inInventory=$false
    $parsed=Get-MonitorSourceId ([string]$row.sourceUrl)
    if ($parsed) {
        $sourceId=$parsed.id; $handle='@'+$parsed.handle
        $title=Get-MonitorCollectionTitle $Root ([string]$row.collectionId) $sourceId
        if (!$title -and $row.sessionId -match '^[a-f0-9-]{36}$') {
            $title=Get-MonitorSessionTitle $Root ([string]$row.sessionId)
        }
        if ($row.artifact.validation -eq 'MACHINE_VALIDATED' -and $row.renderJobId) {
            $videoId=Get-MonitorKey ('["video","'+$sourceId+'"]')
            $video=Get-MonitorJson (Join-Path $Root "automation/videos/$videoId.json")
            $inInventory=$video.rootSourceId -eq $sourceId -and [bool]($video.versions | Where-Object renderJobId -eq $row.renderJobId)
        }
    }
    $frames=$null
    if ($batch.stage -eq 'RENDERING' -and $row.renderJobId -match '^[a-f0-9-]{36}$') {
        $job=Get-MonitorJson (Join-Path $Root "jobs/$($row.renderJobId).json")
        if ($job.sessionId -eq $row.sessionId -and $job.renderProgress.totalFrames -gt 0) {
            $frames=@{done=$job.renderProgress.renderedFrames;total=$job.renderProgress.totalFrames}
        }
    }
    $audio=$null
    if ($batch.stage -eq 'GENERATING_VOICE' -and $row.selectedSourceIds.Count -gt 0 -and $null -ne $row.audioExecution) {
        $wav=@($row.audioExecution | Where-Object {$_.itemId -and $_.assetId} | ForEach-Object itemId | Select-Object -Unique)
        $audio=@{done=$wav.Count;total=$row.selectedSourceIds.Count}
    }
    $ledger=Get-MonitorLedger $Root $dayKey $policy.schedule $Now
    $usage=$Status.usage
    if (!$usage -and $day) { $usage=Get-MonitorOfflineUsage $day $policy }
    $inventory=$null
    if ($Status -and $null -ne $Status.capacity.inventoryUsed) { $inventory=$Status.capacity.inventoryUsed }
    elseif ($Status -and $null -ne $Status.capacity.videoSlots) { $inventory=$policy.maxPendingVideos-$Status.capacity.videoSlots }
    else {
        # Lightweight count from small automation/videos/*.json (~1 KB each) without reading session files on HOME.
        $inventory=@(Get-ChildItem -LiteralPath (Join-Path $Root 'automation/videos') -Filter '*.json' -File -ErrorAction SilentlyContinue |
            ForEach-Object { Get-MonitorJson $_.FullName } | Where-Object {$_ -and !$_.archive -and $_.reviewStatus -in @('PENDING','APPROVED')}).Count
    }

    # Distinguish LIVE blocker from historical last-session error!
    $aiRecovery=if($online){if($Status.aiRecovery){$Status.aiRecovery}else{$Status.aiAvailability}}else{$ledger.availability}
    $aiAvail=if($aiRecovery -and !$aiRecovery.probeReady){$aiRecovery}
    $blocker=$null
    $historicalError=$null
    if ($online) {
        $blocker=if($Status.policy.mode -eq 'ENABLED' -and $aiAvail){$aiAvail.code}else{$Status.blocker}
        if (!$blocker -and $wait.status -eq 'WAITING') { $blocker='TTS_RESOURCE_WAIT' }
        if ($batch.status -in @('FAILED','BLOCKED') -and $batch.dispatch.dayKey -eq $dayKey) {
            # The status API owns the active blocker. Do not revive failures from settled jobs.
            $historicalError=@(@($row.warnings)+@($batch.errors) | Where-Object {$_ -match '^[A-Z][A-Z0-9_]{3,100}$'} | Select-Object -First 1)[0]
        }
    } elseif ($Started) {
        $blocker='API_UNAVAILABLE'
    } else {
        # Backend is OFF: keep old batch failure strictly in historicalError, never as active blocker!
        if ($batch.status -in @('FAILED','BLOCKED')) {
            $historicalError=@(@($row.warnings)+@($batch.errors) | Where-Object {$_ -match '^[A-Z][A-Z0-9_]{3,100}$'} | Select-Object -First 1)[0]
        }
    }
    $dailyLimit=if($Status.productionTarget){$Status.productionTarget.dailyLimit}
        elseif($policy.productionMode -eq 'DAILY_TARGET' -or $policy.pilotWindow -or
            (!$policy.productionMode -and $null -ne $Status.capacity.remainingDailyVideos)){$policy.dailyVideoLimit}
    $remaining=$Status.productionTarget.remainingVideos
    if($null -eq $remaining -and $null -ne $inventory -and $policy){
        $remaining=[Math]::Max(0,$policy.maxPendingVideos-$inventory)
        if($null -ne $dailyLimit -and $null -ne $usage.newVideos){
            $remaining=[Math]::Min($remaining,[Math]::Max(0,$dailyLimit-$usage.newVideos))
        }
    }
    $offlineConstraints=@()
    if (!$online -and !$Started) {
        if ($aiAvail -and $aiAvail.code) { $offlineConstraints += $aiAvail.code }
        if ($policy -and $usage -and $null -ne $policy.dailyAttemptLimit -and $null -ne $usage.attempts -and $usage.attempts -ge $policy.dailyAttemptLimit) { $offlineConstraints += 'CANDIDATE_BUDGET_EXHAUSTED' }
        if ($usage -and $usage.discoveryLimit -gt 0 -and $usage.discoveryAttempts -ge $usage.discoveryLimit) { $offlineConstraints += 'DISCOVERY_EXHAUSTED' }
        if ($policy -and $null -ne $inventory -and $inventory -ge $policy.maxPendingVideos) { $offlineConstraints += 'INVENTORY_FULL' }
        if ($null -ne $dailyLimit -and $null -ne $usage.newVideos -and $usage.newVideos -ge $dailyLimit) { $offlineConstraints += 'VIDEO_TARGET_REACHED' }
    }

    $topic=if($Status.active -or $wait.status -eq 'WAITING'){
        if($row.discoveredTopic.label){$row.discoveredTopic.label}else{$batch.request.topic}
    }
    if (!$topic) { $topic=if($policy.discoveryStrategy -eq 'CONTENT_FIRST'){'Khám phá nội dung'}else{$policy.topics -join ', '} }
    $retry=if ($wait.status -eq 'WAITING') {$wait.nextProbeAt}
    if (!$retry -and $aiRecovery.nextProbeAt) { $retry=$aiRecovery.nextProbeAt }
    if (!$retry -and $blocker -eq 'DISCOVERY_RECOVERY_COOLDOWN') { $retry=$Status.discoveryRetryAt }
    if (!$retry -and $Status.infrastructure.nextProbeAt) {
        $probe=Get-MonitorLocalTime $Status.infrastructure.nextProbeAt
        if($probe -gt $Now){$retry=$probe}
    }
    $stageStart=($batch.stageEvents | Where-Object stage -eq $batch.stage | Select-Object -Last 1).at
    $reservation=if($sourceId -and $Status.active){
        $day.reservations | Where-Object {$_.batchId -eq $batch.id -and $_.candidateKey -eq $sourceId} | Select-Object -Last 1
    }
    $nextWindow=$null
    if ($Status.window -and $Status.window.open -eq $false -and $policy.schedule.enabled -and $policy.schedule.start -match '^\d\d:\d\d$') {
        $nextWindow=Get-MonitorNextDayReset $Now $policy.schedule
    } elseif ($blocker -in @('VIDEO_TARGET_REACHED','CANDIDATE_BUDGET_EXHAUSTED','AI_BUDGET_EXHAUSTED','DISCOVERY_EXHAUSTED') -or
        ($offlineConstraints -contains 'CANDIDATE_BUDGET_EXHAUSTED')) {
        $nextWindow=Get-MonitorNextDayReset $Now $policy.schedule
    }

    $infra=if($online){$Status.infrastructure}else{Get-MonitorJson (Join-Path $Root 'automation/infrastructure/browser.json')}
    $infraStopped=$infra.status -in @('BLOCKED','PROBING','COOLDOWN')
    if ($infraStopped) { $blocker=if($infra.lastProbeFailure){$infra.lastProbeFailure}else{$infra.failureCode} }
    elseif ($policy.mode -eq 'BLOCKED' -and !$blocker) { $blocker='AUTOMATION_BLOCKED' }
    $funnel=Get-MonitorDayFunnel $Root $day $batch $Now
    $funnel.savedPendingVerification=0
    if ($infraStopped -or $policy.mode -eq 'BLOCKED' -or !$online) { $funnel.savedContinuations=0; $funnel.savedContinuationExpiry=$null }
    elseif ($online -and $null -ne $Status.savedContinuations) {
        $funnel.savedPendingVerification=[int]$Status.savedPendingVerification
        $funnel.savedContinuations=[int]$Status.savedContinuations
        if (!$funnel.savedContinuations) { $funnel.savedContinuationExpiry=$null }
    }
    $events=@(foreach($e in @($batch.stageEvents | Select-Object -Last 8)) {
        $index=Get-MonitorStageIndex $e.stage
        $label=if($index -ge 0){$script:monitorPhases[$index]}else{Get-MonitorText $e.stage}
        [pscustomobject]@{at=$e.at;label=$label;status=$e.status;rawCode=$e.stage;reason=$null}
    })
    if ($day) {
        $candById=@{}
        foreach($c in $funnel.candidates) { if ($c.sourceId -and !$candById.ContainsKey($c.sourceId)) { $candById[$c.sourceId]=$c } }
        $events+=@(foreach($r in @($day.reservations | Where-Object {$_.finishedAt -and $_.candidateKey} | Select-Object -Last 8)) {
            $info=$candById[$r.candidateKey]
            $lbl=if($info -and $info.handle){"$($info.handle) ($($r.candidateKey))"}else{"Ứng viên $($r.candidateKey)"}
            [pscustomobject]@{at=$r.finishedAt;label=$lbl;status=$r.status;rawCode=$(if($info){$info.rawCode}else{$r.error});reason=$(if($info){$info.reason}else{$null})}
        })
    }
    $lastSessionAt=if($batch.completedAt){$batch.completedAt}elseif($batch.updatedAt){$batch.updatedAt}else{$day.updatedAt}
    @{
        now=$Now; status=$Status; policy=$policy; online=$online; started=$Started
        topic=$topic; day=$dayKey; usage=$usage; inventory=$inventory; inventorySummary=$null
        dailyLimit=$dailyLimit; remainingVideos=$remaining
        ledger=$ledger; aiAvailability=$aiAvail; aiRecovery=$aiRecovery; resource=(Get-MonitorResources $Root $Now)
        blocker=$blocker; historicalError=$historicalError; offlineConstraints=$offlineConstraints
        infrastructure=$infra; productionPower=$Status.productionPower
        retry=$retry; nextWindow=$nextWindow; lastSessionAt=$lastSessionAt
        batch=$batch; latestBatchId=$batch.id; latestBatchStatus=$batch.status; latestBatchStage=$batch.stage
        stageStart=$stageStart; batchStart=$batch.startedAt; sourceStart=$reservation.createdAt
        sourceId=$sourceId; handle=$handle; title=$title
        continuing=[bool]($Status.active -and $batch.dispatch.recovery.continuation)
        stages=@(Get-MonitorStages $Status $batch $row $discovery $inInventory)
        frames=$frames; audio=$audio; funnel=$funnel
        events=@($events | Sort-Object {$_.at} | Select-Object -Last 10)
        logDirectory=$State.logDirectory
        simulated=$false
    }
}

function Format-MonitorCount($Value) {
    if ($null -eq $Value) { '—' } else { [string]$Value }
}

function Format-MonitorBarSpans($Done,$Total,[int]$Width=16,[string]$FillColor='Green') {
    if ($null -eq $Done -or $null -eq $Total -or $Total -le 0 -or $Done -lt 0) {
        return @(
            @{text=('░' * $Width);color='DarkGray'},
            @{text=' —';color='DarkGray'}
        )
    }
    $ratio=[math]::Min(1.0,([double]$Done/$Total))
    $full=[int][math]::Floor($Width*$ratio)
    if ($Done -gt 0 -and $full -eq 0) { $full=1 }
    $empty=$Width-$full
    @(
        @{text=('█' * $full);color=$FillColor},
        @{text=('░' * $empty);color='DarkGray'},
        @{text=" $Done/$Total";color='White'}
    )
}

function Format-MonitorBar($Done,$Total,[int]$Width=16) {
    if ($null -eq $Done -or $null -eq $Total -or $Total -le 0 -or $Done -lt 0) { return ('░' * $Width)+' —' }
    $full=[int][math]::Floor($Width*[math]::Min(1.0,([double]$Done/$Total)))
    if ($Done -gt 0 -and $full -eq 0) { $full=1 }
    ('█' * $full)+('░' * ($Width-$full))+" $Done/$Total"
}

function New-MonitorLine([string]$Text,[string]$Color='Gray') {
    [pscustomobject]@{text=$Text;color=$Color;spans=@(@{text=$Text;color=$Color;bg=$null})}
}

function New-MonitorSpanLine($Spans) {
    $list=@($Spans | Where-Object {$null -ne $_ -and $null -ne $_.text -and $_.text.Length -gt 0})
    $joined=($list | ForEach-Object {$_.text}) -join ''
    $primary=if($list.Count){$list[0].color}else{'Gray'}
    [pscustomobject]@{text=$joined;color=$primary;spans=$list}
}

function New-MonitorBoxTop([string]$Title,[int]$Width=94,[string]$BorderColor='DarkCyan',[string]$TitleColor='Cyan') {
    $inner=$Width-2
    if (!$Title) { return New-MonitorLine ('┌'+('─'*$inner)+'┐') $BorderColor }
    $head="─ $Title "
    $fill=[math]::Max(1,$inner-$head.Length)
    New-MonitorSpanLine @(
        @{text='┌─ ';color=$BorderColor},
        @{text=$Title;color=$TitleColor},
        @{text=' '+('─'*$fill)+'┐';color=$BorderColor}
    )
}

function New-MonitorBoxBottom([int]$Width=94,[string]$BorderColor='DarkCyan') {
    New-MonitorLine ('└'+('─'*($Width-2))+'┘') $BorderColor
}

function New-MonitorBoxRow($Spans,[int]$Width=94,[string]$BorderColor='DarkCyan') {
    $maxContent=$Width-4
    $out=New-Object System.Collections.ArrayList
    $null=$out.Add(@{text='│ ';color=$BorderColor})
    $used=0
    foreach($s in @($Spans)) {
        if ($null -eq $s -or $null -eq $s.text -or !$s.text.Length) { continue }
        $rem=$maxContent-$used
        if ($rem -le 0) { break }
        $t=[string]$s.text
        if ($t.Length -gt $rem) {
            $t=if($rem -gt 1){$t.Substring(0,$rem-1)+'…'}else{'…'}
        }
        $null=$out.Add(@{text=$t;color=$(if($s.color){$s.color}else{'Gray'});bg=$s.bg})
        $used += $t.Length
    }
    $pad=$maxContent-$used
    if ($pad -gt 0) { $null=$out.Add(@{text=(' '*$pad);color='Gray'}) }
    $null=$out.Add(@{text=' │';color=$BorderColor})
    New-MonitorSpanLine $out
}

function New-MonitorBoxWrapped([string]$Prefix,[string]$Text,[int]$Width=94,[string]$PrefixColor='DarkGray',[string]$TextColor='Gray',[string]$BorderColor='DarkCyan') {
    $maxContent=$Width-4
    $avail=[math]::Max(16,$maxContent-$Prefix.Length)
    $clean=Get-MonitorText $Text 400
    if (!$clean) { return New-MonitorBoxRow @(@{text=$Prefix;color=$PrefixColor},@{text='—';color='DarkGray'}) $Width $BorderColor }
    $words=$clean -split ' '
    $lines=@(); $cur=''
    foreach($w in $words) {
        if ($w.Length -gt $avail) {
            if ($cur) { $lines += $cur; $cur='' }
            for($pos=0; $pos -lt $w.Length; $pos += $avail) {
                $chunk=$w.Substring($pos,[math]::Min($avail,$w.Length-$pos))
                if ($pos+$avail -lt $w.Length) { $lines += $chunk } else { $cur=$chunk }
            }
        } elseif (!$cur) { $cur=$w }
        elseif (($cur.Length+1+$w.Length) -le $avail) { $cur="$cur $w" }
        else { $lines += $cur; $cur=$w }
    }
    if ($cur) { $lines += $cur }
    $indent=' ' * $Prefix.Length
    $result=@()
    for($i=0;$i -lt $lines.Count;$i++) {
        $p=if($i -eq 0){$Prefix}else{$indent}
        $result += New-MonitorBoxRow @(@{text=$p;color=$PrefixColor},@{text=$lines[$i];color=$TextColor}) $Width $BorderColor
    }
    $result
}

function Get-MonitorStateBadge($View) {
    if (!$View.online -and $View.started -and $View.policy.mode -ne 'BLOCKED' -and $View.infrastructure.status -ne 'BLOCKED') {
        return @{label='MẤT KẾT NỐI';pill=' ! MẤT KẾT NỐI BACKEND ';fg='White';bg='DarkRed';border='Red';tone='Red'}
    }
    if ($View.policy.mode -eq 'BLOCKED' -or $View.infrastructure.status -in @('BLOCKED','PROBING')) {
        return @{label='BỊ CHẶN';pill=' ! HỆ THỐNG BỊ CHẶN ';fg='White';bg='DarkRed';border='Red';tone='Red'}
    }
    if (!$View.online) {
        return @{label='BACKEND ĐÃ TẮT';pill=' ○ BACKEND ĐÃ TẮT ';fg='Black';bg='DarkGray';border='DarkGray';tone='Yellow'}
    }
    if ($View.status.active) {
        return @{label='ĐANG SẢN XUẤT';pill=' ● ĐANG SẢN XUẤT ';fg='Black';bg='Green';border='DarkCyan';tone='Green'}
    }
    if ($View.blocker -eq 'INVENTORY_FULL') {
        return @{label='KHO ĐÃ ĐẦY';pill=' ■ KHO VIDEO ĐÃ ĐẦY ';fg='Black';bg='Yellow';border='DarkYellow';tone='Yellow'}
    }
    if ($View.blocker -eq 'VIDEO_TARGET_REACHED') {
        return @{label='ĐẠT MỤC TIÊU';pill=' ✓ ĐẠT MỤC TIÊU NGÀY ';fg='Black';bg='Cyan';border='DarkCyan';tone='Cyan'}
    }
    if ($View.blocker -in @('AI_PROVIDER_COOLDOWN','AI_PROVIDER_PROBING','AI_PROVIDER_QUOTA_EXHAUSTED','TTS_RESOURCE_WAIT','DISCOVERY_RECOVERY_COOLDOWN','SOURCE_COOLDOWN')) {
        return @{label='TẠM CHỜ';pill=' ⏳ TẠM CHỜ TỰ ĐỘNG ';fg='Black';bg='Yellow';border='DarkYellow';tone='Yellow'}
    }
    if ($View.blocker -in @('CANDIDATE_BUDGET_EXHAUSTED','AI_BUDGET_EXHAUSTED','DISCOVERY_EXHAUSTED')) {
        return @{label='HẾT NGÂN SÁCH NGÀY';pill=' ■ HẾT NGÂN SÁCH NGÀY ';fg='Black';bg='Yellow';border='DarkYellow';tone='Yellow'}
    }
    if ($View.blocker -in @('RESOURCE_BLOCKED','ACCESS_OR_REPEATED_SYSTEM_FAILURE','TTS_RESOURCE_BLOCKED')) {
        return @{label='BỊ CHẶN';pill=' ! BỊ CHẶN ';fg='White';bg='DarkRed';border='Red';tone='Red'}
    }
    if ($View.policy.mode -eq 'DISABLED') {
        return @{label='ĐÃ TẮT TỰ ĐỘNG';pill=' ○ ĐÃ TẮT TỰ ĐỘNG ';fg='Black';bg='DarkGray';border='DarkGray';tone='Yellow'}
    }
    return @{label='ĐANG CHỜ';pill=' ◐ ĐANG CHỜ LƯỢT MỚI ';fg='Black';bg='DarkCyan';border='DarkCyan';tone='Cyan'}
}

function Get-MonitorFrame($View,[int]$FrameNumber,[int]$BoxWidth=98) {
    $w=[math]::Max(76,[math]::Min($BoxWidth,112))
    $badge=Get-MonitorStateBadge $View
    $lines=New-Object System.Collections.ArrayList
    $add={param($item) foreach($x in @($item)){ if($null -ne $x){$null=$lines.Add($x)} } }

    # ── HEADER BAR ──
    $hdrSpans=@(
        @{text=' TIKTOK AUTOMATION ';color='Black';bg='Cyan'},
        @{text='  BẢNG ĐIỀU KHIỂN SẢN XUẤT   ';color='White'},
        @{text=$badge.pill;color=$badge.fg;bg=$badge.bg}
    )
    if ($View.simulated) {
        $hdrSpans += @{text='  ';color='Gray'}
        $hdrSpans += @{text=' DỮ LIỆU MÔ PHỎNG ';color='White';bg='DarkMagenta'}
    }
    & $add (New-MonitorSpanLine $hdrSpans)
    & $add (New-MonitorSpanLine @(
        @{text=' [I]';color='Cyan'},@{text=' Kho video   ';color='Gray'},
        @{text='[R]';color='Cyan'},@{text=' Báo cáo & mã lỗi   ';color='Gray'},
        @{text='[L]';color='Cyan'},@{text=' Nhật ký   ';color='Gray'},
        @{text='[Q]';color='Cyan'},@{text=' Thoát   ';color='Gray'},
        @{text="│ VN $(Format-MonitorTime $View.now)";color='DarkGray'}
    ))

    # ── PANEL 1: TRẠNG THÁI HIỆN TẠI & VIỆC CẦN LÀM ──
    & $add (New-MonitorBoxTop 'TRẠNG THÁI HIỆN TẠI' $w $badge.border 'Cyan')
    if ($View.online -and $View.productionPower.gapAt) {
        $renewal=if($View.productionPower.renewedAt -and ([datetimeoffset]$View.productionPower.renewedAt -ge [datetimeoffset]$View.productionPower.gapAt)){'Đã cấp lại yêu cầu.'}else{'Chưa xác minh cấp lại.'}
        & $add (New-MonitorBoxWrapped 'Windows: ' ("Khoảng ngắt lớn nhất: {0:N1}s. {1}" -f ($View.productionPower.maximumGapMs/1000),$renewal) $w 'DarkGray' 'Yellow' $badge.border)
    }
    if ($View.online -and $View.productionPower.state -eq 'FAILED') {
        & $add (New-MonitorBoxWrapped 'Windows: ' 'Yêu cầu chống ngủ chưa được xác nhận. Xem log backend.' $w 'DarkGray' 'Yellow' $badge.border)
    }
    if ($View.online -and $View.productionPower.state -eq 'HELD') {
        & $add (New-MonitorBoxWrapped 'Windows: ' 'Đang giữ yêu cầu chạy nền cho worker.' $w 'DarkGray' 'Cyan' $badge.border)
    }
    $modeLabel=switch($View.policy.mode){'ENABLED'{'Bật tự động'} 'DRAINING'{'Đang hoàn tất để dừng'} 'BLOCKED'{'Bị chặn'} default{'Đang tắt'}}
    $uptime=if($View.online){Format-MonitorElapsed $View.started $View.now}else{'—'}
    & $add (New-MonitorBoxRow @(
        @{text='Ngày: ';color='DarkGray'},@{text="$($View.day)  ·  ";color='White'},
        @{text='Chủ đề: ';color='DarkGray'},@{text="$(Get-MonitorText $View.topic 28)  ·  ";color='White'},
        @{text='Chính sách: ';color='DarkGray'},@{text=$modeLabel;color=$(if($View.policy.mode -eq 'ENABLED'){'Green'}else{'Yellow'})},
        @{text='  ·  Uptime: ';color='DarkGray'},@{text=$uptime;color='Gray'}
    ) $w $badge.border)

    if (!$View.online -and !$View.started) {
        # Backend OFF — clearly separate inactivity reason from historical data!
        $why=if ($View.policy.mode -eq 'BLOCKED' -or $View.infrastructure.status -in @('BLOCKED','PROBING','COOLDOWN')) {
            "Backend đang tắt. $(Get-MonitorBlockerText $View.blocker) [$($View.blocker)]"
        }elseif($View.policy.mode -eq 'ENABLED'){
            'Backend đã dừng nhưng chính sách vẫn ở trạng thái bật — checkpoint phiên trước được bảo toàn an toàn.'
        }else{
            'Backend chưa khởi chạy (dịch vụ sản xuất đang tắt). Không có tiến trình thu thập, AI hay render nào đang chạy.'
        }
        & $add (New-MonitorBoxWrapped 'Lý do dừng:     ' $why $w 'DarkGray' 'Yellow' $badge.border)
        $condParts=@()
        if ($View.offlineConstraints -contains 'INVENTORY_FULL') {
            $condParts += "Kho đang đầy ($($View.inventory)/$($View.policy.maxPendingVideos)) — cần xuất/lưu trữ hoặc loại bớt video."
        }
        if ($View.offlineConstraints -contains 'AI_PROVIDER_COOLDOWN') {
            $condParts += "Nhà cung cấp AI đang tạm chờ đến $(Format-MonitorTime $View.retry)."
        } elseif ($View.offlineConstraints -contains 'AI_PROVIDER_QUOTA_EXHAUSTED') {
            $condParts += 'Tài khoản nhà cung cấp AI đã báo hết hạn mức.'
        }
        if ($View.offlineConstraints -contains 'CANDIDATE_BUDGET_EXHAUSTED') {
            $condParts += "Đã hết lượt ứng viên hôm nay ($($View.usage.attempts)/$($View.policy.dailyAttemptLimit))."
        }
        if ($View.offlineConstraints -contains 'VIDEO_TARGET_REACHED') {
            $condParts += "Đã đủ mục tiêu hôm nay ($($View.usage.newVideos)/$($View.policy.dailyVideoLimit) video)."
        }
        if ($View.infrastructure.status -in @('BLOCKED','PROBING','COOLDOWN')) {
            $condParts += "Lô $($View.infrastructure.batchId). Xác minh worker đã thoát, chạy Check -ReprobeBrowser trước khi bật lại."
        } elseif ($View.policy.mode -eq 'BLOCKED') {
            $condParts += 'Cần xử lý điều kiện chặn trước khi khởi động lại Daily.'
        }
        $condText=if($condParts.Count){
            ($condParts -join ' ') + $(if($View.nextWindow){" Mốc mở lại sớm nhất: $(Format-MonitorTime $View.nextWindow)."}else{''})
        }else{
            'Không có điều kiện chặn. Có thể khởi chạy dịch vụ Daily bất cứ lúc nào (hoặc nhấn [I] để xem kho video offline).'
        }
        & $add (New-MonitorBoxWrapped 'Điều kiện tiếp: ' $condText $w 'DarkGray' 'White' $badge.border)
    } elseif ($View.status.active) {
        $activeHint=if($View.continuing -and $View.policy.collectionScope){'Đang tiếp tục checkpoint, kiểm tra permalink nếu quá hạn. Không tìm bài mới.'}elseif($View.continuing){'Đang chạy tiếp từ bộ dữ liệu đã thu thập trước đó (không thu thập lại).'
        }else{'Hệ thống đang tự động xử lý bài viết theo tuần tự (1 tiến trình nặng tại một thời điểm).'}
        & $add (New-MonitorBoxWrapped 'Hoạt động:      ' $activeHint $w 'DarkGray' 'Green' $badge.border)
    } else {
        $reasonText=if($View.blocker){Get-MonitorBlockerText $View.blocker}elseif($View.policy.mode -eq 'DISABLED'){'Tự động hóa đang tắt theo yêu cầu người dùng.'}else{'Hệ thống đang chờ lượt sản xuất kế tiếp.'}
        & $add (New-MonitorBoxWrapped 'Tình trạng:     ' $reasonText $w 'DarkGray' $badge.tone $badge.border)
        $condPieces=@()
        if ($View.infrastructure.status -in @('BLOCKED','PROBING','COOLDOWN')) {
            $condPieces += "Lô $($View.infrastructure.batchId). Xác minh tiến trình và bộ nhớ trước khi tiếp tục."
        }
        if ($View.blocker -eq 'INVENTORY_FULL' -and $View.policy.maxPendingVideos -gt 0) {
            $condPieces += "Cần giải phóng ít nhất 1 chỗ trống (kho dưới $($View.policy.maxPendingVideos)/$($View.policy.maxPendingVideos)) để tự động tiếp tục"
        }
        if ($View.retry) { $condPieces += "Tự kiểm tra lại lúc $(Format-MonitorTime $View.retry)" }
        if ($View.nextWindow) { $condPieces += "Cửa sổ/ngày mới mở lúc $(Format-MonitorTime $View.nextWindow)" }
        if ($View.funnel.savedContinuations -gt 0) {
            $expStr=if($View.funnel.savedContinuationExpiry){" (còn hạn đến $(Format-MonitorShortTime $View.funnel.savedContinuationExpiry))"}else{''}
            $condPieces += "$($View.funnel.savedContinuations) bộ dữ liệu đã thu thập sẵn sàng chạy tiếp$expStr"
        }
        if ($View.funnel.savedPendingVerification -gt 0) {
            $condPieces += "$($View.funnel.savedPendingVerification) checkpoint cần kiểm chứng lại nguồn trước khi biên tập"
        }
        if ($condPieces.Count) {
            & $add (New-MonitorBoxWrapped 'Điều kiện tiếp: ' ($condPieces -join ' · ') $w 'DarkGray' 'Cyan' $badge.border)
        }
        $actionText=if($View.blocker){Get-MonitorActionText $View.blocker}else{'Nhấn [I] xem kho video hoặc [R] xem báo cáo chi tiết.'}
        & $add (New-MonitorBoxWrapped 'Cần làm gì:     ' $actionText $w 'DarkGray' 'White' $badge.border)
    }
    & $add (New-MonitorBoxBottom $w $badge.border)

    # ── PANEL 2: MỤC TIÊU, KHO, NGÂN SÁCH, TÀI NGUYÊN & PHỄU ──
    $boxTitle=if($View.online){'TIẾN ĐỘ HÔM NAY, KHO VIDEO, TÀI NGUYÊN & PHỄU'}else{"SỐ LIỆU ĐÃ LƯU NGÀY $($View.day) & TÀI NGUYÊN MÁY"}
    & $add (New-MonitorBoxTop $boxTitle $w 'DarkCyan' 'Cyan')
    $target=if($null -ne $View.dailyLimit){"Mục tiêu ngày: $($View.dailyLimit) video"}else{'Lấp kho'}
    if($View.aiRecovery){
        $aiReason=switch($View.aiRecovery.reason){
            'RETRY_AFTER'{'Theo thời gian chờ nhà cung cấp yêu cầu'}
            'BACKOFF'{'Tăng thời gian chờ sau lỗi liên tiếp'}
            'PROBE_IN_FLIGHT'{'Đang chờ kết quả yêu cầu kiểm tra'}
            'PROBE_UNCONFIRMED'{'Chưa có kết quả xác nhận của yêu cầu trước'}
            'QUOTA'{'Nhà cung cấp báo hết hạn mức'}
            default{'Nhà cung cấp yêu cầu chờ'}
        }
        $aiWhen=if($View.aiRecovery.probeReady){'Có thể thử khi đủ điều kiện'}
            elseif($View.aiRecovery.nextProbeAt){"Thử sớm nhất $(Format-MonitorTime $View.aiRecovery.nextProbeAt)"}
            else{'Chưa có lịch mở lại từ nhà cung cấp'}
        & $add (New-MonitorBoxWrapped 'Phục hồi AI: ' "$aiReason · $aiWhen" $w 'DarkGray' 'Yellow' 'DarkCyan')
    }
    & $add (New-MonitorBoxRow @(
        @{text='Chế độ: ';color='DarkGray'},@{text=$target;color='Cyan'},
        @{text="  ·  Còn theo mục tiêu và kho: $(Format-MonitorCount $View.remainingVideos) video";color='Gray'}
    ) $w 'DarkCyan')
    $vFill=if($View.dailyLimit -gt 0 -and $View.usage.newVideos -ge $View.dailyLimit){'Cyan'}else{'Green'}
    $invFill=if($null -ne $View.inventory -and $View.policy.maxPendingVideos -gt 0 -and $View.inventory -ge $View.policy.maxPendingVideos){'Red'}elseif($null -ne $View.inventory -and $View.policy.maxPendingVideos -gt 0 -and $View.inventory -ge [math]::Ceiling($View.policy.maxPendingVideos*0.8)){'Yellow'}else{'Cyan'}
    $invFree=if($null -ne $View.inventory -and $View.policy.maxPendingVideos -gt 0){[math]::Max(0,$View.policy.maxPendingVideos-$View.inventory)}else{$null}
    $today=if($null -ne $View.dailyLimit){Format-MonitorBarSpans $View.usage.newVideos $View.dailyLimit 16 $vFill}
        else{@{text=(Format-MonitorCount $View.usage.newVideos);color='Green'}}
    $barRow=@(@{text='Video hôm nay:  ';color='DarkGray'}) + $today +
        @(@{text='     Kho video: ';color='DarkGray'}) + (Format-MonitorBarSpans $View.inventory $View.policy.maxPendingVideos 16 $invFill) +
        $(if($null -ne $invFree){@(@{text=" (còn $invFree chỗ)";color=$(if($invFree -eq 0){'Red'}else{'DarkGray'})})}else{@()})
    & $add (New-MonitorBoxRow $barRow $w 'DarkCyan')

    $reqs=if($null -ne $View.ledger.requests){$View.ledger.requests}else{$View.usage.aiRequests}
    $costText=if($null -ne $View.ledger.cost){'{0:F5} USD' -f $View.ledger.cost}else{'—'}
    $attColor=if($null -ne $View.usage.attempts -and $View.policy.dailyAttemptLimit -gt 0 -and $View.usage.attempts -ge $View.policy.dailyAttemptLimit){'Yellow'}else{'White'}
    $attemptLimit=if($View.policy -and $null -eq $View.policy.dailyAttemptLimit){'không giới hạn'}else{Format-MonitorCount $View.policy.dailyAttemptLimit}
    $discoveryLimit=if($View.usage -and $null -eq $View.usage.discoveryLimit){'không giới hạn'}else{Format-MonitorCount $View.usage.discoveryLimit}
    $aiColor=if($null -ne $reqs -and $View.policy.dailyAiRequestLimit -gt 0 -and $reqs -ge $View.policy.dailyAiRequestLimit){'Yellow'}else{'White'}
    & $add (New-MonitorBoxRow @(
        @{text='Ngân sách ngày: ';color='DarkGray'},
        @{text='Ứng viên ';color='Gray'},@{text="$(Format-MonitorCount $View.usage.attempts)/$attemptLimit";color=$attColor},
        @{text='  ·  Tìm nguồn ';color='Gray'},@{text="$(Format-MonitorCount $View.usage.discoveryAttempts)/$discoveryLimit";color='White'},
        @{text='  ·  AI ';color='Gray'},@{text="$(Format-MonitorCount $reqs)/$(Format-MonitorCount $View.policy.dailyAiRequestLimit)";color=$aiColor},
        @{text='  ·  Token ';color='Gray'},@{text=(Format-MonitorCount $View.ledger.tokens);color='White'},
        @{text='  ·  ';color='Gray'},@{text=$costText;color='White'}
    ) $w 'DarkCyan')

    $res=$View.resource
    $ramVal=if($null -ne $res.ram){'{0:F0} MiB' -f $res.ram}else{'—'}
    $ramColor=if($null -ne $res.ram -and $res.ram -lt 384){'Red'}elseif($null -ne $res.ram -and $res.ram -lt 1024){'Yellow'}else{'Green'}
    $comVal=if($null -ne $res.commit){'{0:F0} MiB' -f $res.commit}else{'—'}
    $diskVal=if($null -ne $res.disk){'{0:F1} GiB' -f $res.disk}else{'—'}
    $diskColor=if($null -ne $res.disk -and $res.disk -lt 5){'Red'}elseif($null -ne $res.disk -and $res.disk -lt 15){'Yellow'}else{'Green'}
    $resClock=if($res.at){(Get-MonitorLocalTime $res.at).ToString('HH:mm:ss')}else{'—'}
    & $add (New-MonitorBoxRow @(
        @{text='Tài nguyên máy: ';color='DarkGray'},
        @{text='RAM trống ';color='Gray'},@{text=$ramVal;color=$ramColor},
        @{text='  ·  Commit còn ';color='Gray'},@{text=$comVal;color='White'},
        @{text='  ·  Đĩa trống ';color='Gray'},@{text=$diskVal;color=$diskColor},
        @{text="  ($resClock)";color='DarkGray'}
    ) $w 'DarkCyan')

    # Full 7-step production funnel on its own clean sub-line so 'Nhập kho' never clips!
    $f=$View.funnel
    if ($f) {
        & $add (New-MonitorBoxRow @(@{text=('─'*($w-4));color='DarkGray'}) $w 'DarkCyan')
        $fSpans=@(
            @{text='Phễu: ';color='Cyan'},
            @{text='Tìm thấy ';color='Gray'},@{text="$($f.discovered)";color='White'},
            @{text=' → Thu thập ';color='DarkGray'},@{text="$($f.collected)";color='White'},
            @{text=' → Đánh giá ';color='DarkGray'},@{text="$($f.evaluated)";color='White'},
            @{text=' → Loại bỏ ';color='DarkGray'},@{text="$($f.rejected)";color=$(if($f.rejected -gt 0){'Yellow'}else{'White'})},
            @{text=' → TTS ';color='DarkGray'},@{text="$($f.tts)";color='White'},
            @{text=' → Render ';color='DarkGray'},@{text="$($f.rendered)";color='White'},
            @{text=' → Nhập kho ';color='DarkGray'},@{text="$($f.stored)";color=$(if($f.stored -gt 0){'Green'}else{'White'})}
        )
        & $add (New-MonitorBoxRow $fSpans $w 'DarkCyan')
        if ($f.waitingReview -gt 0) {
            & $add (New-MonitorBoxRow @(
                @{text='      └─ ';color='DarkGray'},
                @{text="Đang chờ duyệt thủ công: $($f.waitingReview) ứng viên ";color='Yellow'},
                @{text='(nhấn [R] để xem chi tiết)';color='DarkGray'}
            ) $w 'DarkCyan')
        }
    }
    & $add (New-MonitorBoxBottom $w 'DarkCyan')

    # ── PANEL 3: CÔNG VIỆC ĐANG CHẠY (khi online & active) HOẶC PHIÊN GẦN NHẤT (LỊCH SỬ) ──
    if ($View.online -and $View.status.active) {
        & $add (New-MonitorBoxTop 'BÀI VIẾT ĐANG XỬ LÝ' $w 'Green' 'Green')
        $candHead=if($View.handle){"$($View.handle) ($($View.sourceId))"}elseif($View.sourceId){$View.sourceId}else{'Đang tìm bài viết phù hợp…'}
        $elapsed=if($View.sourceStart){Format-MonitorElapsed $View.sourceStart $View.now}elseif($View.stageStart){Format-MonitorElapsed $View.stageStart $View.now}else{Format-MonitorElapsed $View.batchStart $View.now}
        & $add (New-MonitorBoxRow @(
            @{text='Ứng viên:       ';color='DarkGray'},@{text=$candHead;color='Cyan'},
            @{text='    Đã chạy: ';color='DarkGray'},@{text=$elapsed;color='White'}
        ) $w 'Green')
        if ($View.title) {
            & $add (New-MonitorBoxWrapped 'Nội dung:       ' (Get-MonitorPostSnippet $View.title 160) $w 'DarkGray' 'White' 'Green')
        }
        # Current active stage & real progress (never fake % or ETA!)
        $activeIdx=-1
        for($i=0;$i -lt $View.stages.Count;$i++){ if($View.stages[$i].mark -eq 'ACTIVE'){ $activeIdx=$i; break } }
        if ($activeIdx -ge 0) {
            $activeStage=$View.stages[$activeIdx]
            $spin=@('|','/','-','\')[$FrameNumber%4]
            $progSpans=@(
                @{text='Công đoạn:      ';color='DarkGray'},
                @{text="$($activeIdx+1)/$($View.stages.Count) $($activeStage.name)  ";color='Cyan'}
            )
            if ($activeIdx -eq 5 -and $View.frames) {
                $progSpans += (Format-MonitorBarSpans $View.frames.done $View.frames.total 14 'Cyan')
                $progSpans += @{text=' frame';color='Gray'}
            } elseif ($activeIdx -eq 4 -and $View.audio) {
                $progSpans += (Format-MonitorBarSpans $View.audio.done $View.audio.total 14 'Green')
                $progSpans += @{text=' WAV';color='Gray'}
            } else {
                $stageEl=if($View.stageStart){Format-MonitorElapsed $View.stageStart $View.now}else{Format-MonitorElapsed $View.batchStart $View.now}
                $progSpans += @{text="$spin đang xử lý ($stageEl)";color='Yellow'}
            }
            & $add (New-MonitorBoxRow $progSpans $w 'Green')
        }
        # Compact 2-column 8-step checklist (Consolas-safe Unicode glyphs!)
        $sym=@{DONE='✓';ACTIVE='►';FAIL='✕';SKIP='·';WAIT='○'}
        $lbl=@{DONE='Xong';ACTIVE='Đang chạy';FAIL='Lỗi';SKIP='Bỏ qua';WAIT='Chờ'}
        $col=@{DONE='Green';ACTIVE='Cyan';FAIL='Red';SKIP='DarkGray';WAIT='DarkGray'}
        $half=4
        for($i=0;$i -lt $half;$i++) {
            $l=$View.stages[$i]; $r=$View.stages[$i+$half]
            $lText=('{0} {1}. {2,-14} {3,-11}' -f $sym[$l.mark],($i+1),$l.short,$lbl[$l.mark])
            $rText=('{0} {1}. {2,-14} {3,-11}' -f $sym[$r.mark],($i+$half+1),$r.short,$lbl[$r.mark])
            & $add (New-MonitorBoxRow @(
                @{text=$lText;color=$col[$l.mark]},
                @{text='    ';color='DarkGray'},
                @{text=$rText;color=$col[$r.mark]}
            ) $w 'Green')
        }
        & $add (New-MonitorBoxBottom $w 'Green')
    } else {
        # Historical last-session panel — explicitly labelled as history!
        $histTitle=if(!$View.online -and !$View.started){'PHIÊN GẦN NHẤT (LỊCH SỬ — KHÔNG PHẢI LỖI ĐANG CHẠY)'}else{'KẾT QUẢ LƯỢT GẦN NHẤT'}
        $histBorder=if(!$View.online -and !$View.started){'DarkGray'}else{'DarkCyan'}
        & $add (New-MonitorBoxTop $histTitle $w $histBorder 'Gray')
        if ($View.latestBatchId) {
            $bStatusVi=switch($View.latestBatchStatus){'COMPLETED'{'Hoàn thành'} 'PARTIAL'{'Hoàn thành một phần'} 'BLOCKED'{'Đã tạm dừng (bị chặn)'} 'FAILED'{'Chưa tạo được video'} 'CANCELLED'{'Đã hủy'} default{'Đã ghi nhận'}}
            $bTime=Format-MonitorTime $View.lastSessionAt
            & $add (New-MonitorBoxRow @(
                @{text='Thời điểm:      ';color='DarkGray'},@{text="$bTime  ·  ";color='Gray'},
                @{text='Kết quả phiên trước: ';color='DarkGray'},@{text=$bStatusVi;color=$(if($View.latestBatchStatus -eq 'COMPLETED'){'Green'}else{'Yellow'})}
            ) $w $histBorder)
            if ($View.historicalError) {
                & $add (New-MonitorBoxWrapped 'Sự cố phiên cũ: ' (Get-MonitorBlockerText $View.historicalError) $w 'DarkGray' 'Gray' $histBorder)
            }
        } else {
            & $add (New-MonitorBoxRow @(@{text='Chưa có dữ liệu phiên sản xuất nào được lưu.';color='DarkGray'}) $w $histBorder)
        }
        & $add (New-MonitorBoxBottom $w $histBorder)
    }

    # ── PANEL 4: KẾT QUẢ ỨNG VIÊN GẦN ĐÂY (TIẾNG VIỆT DỄ HIỂU — LÝ DO ĐỨNG TRƯỚC ĐỂ KHÔNG BỊ CẮT) ──
    $candTitle=if($View.online -and $View.status.active){'ỨNG VIÊN VỪA XỬ LÝ'}else{'ỨNG VIÊN GẦN ĐÂY (LỊCH SỬ)'}
    $candBorder=if($View.online -and $View.status.active){'DarkCyan'}else{'DarkGray'}
    & $add (New-MonitorBoxTop $candTitle $w $candBorder 'Cyan')
    $cands=@($View.funnel.candidates | Select-Object -First 5)
    if (!$cands.Count) {
        & $add (New-MonitorBoxRow @(@{text='Chưa có ứng viên nào được xử lý trong ngày này.';color='DarkGray'}) $w $candBorder)
    } else {
        foreach($c in $cands) {
            $icon=if($c.status -eq 'COMPLETED'){'✓'}elseif($c.status -eq 'WAITING_HUMAN'){'?'}elseif($c.status -eq 'PENDING_EDITORIAL'){'○'}else{'✕'}
            $icColor=if($c.status -eq 'COMPLETED'){'Green'}elseif($c.status -eq 'WAITING_HUMAN'){'Yellow'}elseif($c.status -eq 'PENDING_EDITORIAL'){'Cyan'}else{'Red'}
            $who=if($c.handle){Get-MonitorText $c.handle 18}elseif($c.sourceId){$c.sourceId}else{'Hệ thống'}
            $snip=if($c.title){Get-MonitorPostSnippet $c.title 24}else{''}
            $desc=if($snip){"$($c.reason) · `"$snip`""}else{$c.reason}
            & $add (New-MonitorBoxRow @(
                @{text="$(Format-MonitorShortTime $c.at) ";color='DarkGray'},
                @{text="$icon ";color=$icColor},
                @{text=("{0,-18} " -f $who);color='White'},
                @{text=$desc;color=$(if($c.status -eq 'COMPLETED'){'Green'}else{'Gray'})}
            ) $w $candBorder)
        }
    }
    & $add (New-MonitorBoxBottom $w $candBorder)
    $lines
}

function Read-MonitorConnection($State,[int]$ExpectedPort,[string]$Route) {
    if (!$State -or $Route -notin @('status','videos')) { return }
    $number=0
    if (![int]::TryParse([string]$State.port,[ref]$number) -or $number -lt 1024 -or $number -gt 65535 -or
        ($ExpectedPort -and $ExpectedPort -ne $number)) { return }
    try {
        $owner=Get-Owned $State $number
        if (!$owner) { return }
        $connected=@{started=$owner.StartTime;data=$null;ok=$false}
        if (Test-OwnedLoopbackListener $number $owner.Id) {
            try {
                $token=[Net.NetworkCredential]::new('',(ConvertTo-SecureString $State.credential)).Password
                $connected.data=Invoke-JsonApi "http://127.0.0.1:$number/api/studio/automation/$Route" GET $null 2 -NoRedirect
                $connected.ok=$true
            } catch {}
        }
        $connected
    } catch {}
}

function Get-MonitorDetail($View,[string]$Page,$Inventory,[string]$Root,[int]$BoxWidth=98) {
    $w=[math]::Max(76,[math]::Min($BoxWidth,112))
    $lines=New-Object System.Collections.ArrayList
    $add={param($item) foreach($x in @($item)){ if($null -ne $x){$null=$lines.Add($x)} } }
    $pageName=switch($Page){'I'{'KHO VIDEO'} 'R'{'BÁO CÁO & MÃ KỸ THUẬT'} 'L'{'NHẬT KÝ CHI TIẾT'} default{'CHI TIẾT'}}
    & $add (New-MonitorSpanLine @(
        @{text=' TIKTOK AUTOMATION ';color='Black';bg='Cyan'},
        @{text="  $pageName   ";color='White'},
        @{text="VN $(Format-MonitorTime $View.now)";color='DarkGray'}
    ))
    & $add (New-MonitorSpanLine @(
        @{text=' [I]';color=$(if($Page -eq 'I'){'Yellow'}else{'Cyan'})},@{text=' Kho video   ';color='Gray'},
        @{text='[R]';color=$(if($Page -eq 'R'){'Yellow'}else{'Cyan'})},@{text=' Báo cáo & mã lỗi   ';color='Gray'},
        @{text='[L]';color=$(if($Page -eq 'L'){'Yellow'}else{'Cyan'})},@{text=' Nhật ký   ';color='Gray'},
        @{text='[Q]';color='Cyan'},@{text=' Thoát   ';color='DarkGray'},
        @{text="(nhấn lại [$Page] để về Trang chính)";color='DarkGray'}
    ))

    switch ($Page) {
        'I' {
            $invData=if($Inventory -is [hashtable] -and $Inventory.ContainsKey('items')){$Inventory}else{Get-MonitorOfflineInventory $Root $Inventory}
            $srcTag=if($invData.source -eq 'API'){'API trực tiếp'}else{'Đọc metadata offline từ đĩa (backend đang tắt)'}
            & $add (New-MonitorBoxTop "KHO VIDEO — $srcTag" $w 'DarkCyan' 'Cyan')
            $maxCap=if($View.policy.maxPendingVideos){$View.policy.maxPendingVideos}else{10}
            $free=[math]::Max(0,$maxCap-$invData.waiting)
            & $add (New-MonitorBoxRow @(
                @{text='Đang giữ chỗ: ';color='DarkGray'},@{text="$($invData.waiting)/$maxCap ";color=$(if($free -eq 0){'Red'}else{'Cyan'})},
                @{text="(còn $free chỗ)  ·  Chờ duyệt: ";color='DarkGray'},@{text="$($invData.pending)  ";color='Yellow'},
                @{text='Đã duyệt: ';color='DarkGray'},@{text="$($invData.approved)  ";color='Green'},
                @{text='Lưu trữ: ';color='DarkGray'},@{text="$($invData.archived)  ";color='Cyan'},
                @{text='Đã loại: ';color='DarkGray'},@{text="$($invData.rejected)";color='DarkGray'}
            ) $w 'DarkCyan')
            & $add (New-MonitorBoxRow @(@{text=('─'*($w-4));color='DarkGray'}) $w 'DarkCyan')
            if (!$invData.items.Count) {
                & $add (New-MonitorBoxRow @(@{text='Kho hiện chưa có video nào.';color='DarkGray'}) $w 'DarkCyan')
            } else {
                foreach($v in @($invData.items | Select-Object -First 12)) {
                    $stColor=switch($v.statusKey){'APPROVED'{'Green'} 'ARCHIVED'{'Cyan'} 'REJECTED'{'DarkGray'} default{'Yellow'}}
                    $dur=if($null -ne $v.durationSec){"$($v.durationSec)s"}else{'—'}
                    $mp4=if($v.mp4Exists){"MP4 $($v.mp4MB) MB"}else{'Thiếu MP4'}
                    $mp4Col=if($v.mp4Exists){'Green'}else{'Red'}
                    $repTxt=if($null -ne $v.replies){"$($v.replies) BL"}else{'—'}
                    & $add (New-MonitorBoxRow @(
                        @{text="$($v.shortId) ";color='Cyan'},
                        @{text="v$($v.version) ";color='DarkGray'},
                        @{text=("{0,-11} " -f $v.statusLabel);color=$stColor},
                        @{text="$($v.preset) · $dur · $repTxt · ";color='White'},
                        @{text=$mp4;color=$mp4Col},
                        @{text="  ($(Format-MonitorShortTime $v.createdAt))";color='DarkGray'}
                    ) $w 'DarkCyan')
                    $snip=if($v.title){Get-MonitorPostSnippet $v.title ($w-24)}else{"Nguồn gốc: $($v.rootSourceId)"}
                    & $add (New-MonitorBoxRow @(
                        @{text="   └─ $($v.rootSourceId): ";color='DarkGray'},
                        @{text=$snip;color='Gray'}
                    ) $w 'DarkCyan')
                }
            }
            & $add (New-MonitorBoxRow @(@{text=('─'*($w-4));color='DarkGray'}) $w 'DarkCyan')
            & $add (New-MonitorBoxWrapped 'Thư mục MP4: ' (Join-Path $Root 'renders') $w 'DarkGray' 'DarkGray' 'DarkCyan')
            & $add (New-MonitorBoxBottom $w 'DarkCyan')
        }
        'R' {
            & $add (New-MonitorBoxTop "BÁO CÁO & CHẨN ĐOÁN KỸ THUẬT — NGÀY $($View.day)" $w 'DarkCyan' 'Cyan')
            $reqs=if($null -ne $View.ledger.requests){$View.ledger.requests}else{$View.usage.aiRequests}
            & $add (New-MonitorBoxRow @(
                @{text='Video hôm nay: ';color='DarkGray'},@{text="$(Format-MonitorCount $View.usage.newVideos)$(if($null -ne $View.dailyLimit){"/$($View.dailyLimit)"})  ·  ";color='Green'},
                @{text='Ứng viên: ';color='DarkGray'},@{text="$(Format-MonitorCount $View.usage.attempts)/$(Format-MonitorCount $View.policy.dailyAttemptLimit)  ·  ";color='White'},
                @{text='AI: ';color='DarkGray'},@{text="$(Format-MonitorCount $reqs)/$(Format-MonitorCount $View.policy.dailyAiRequestLimit)  ·  ";color='White'},
                @{text='Token: ';color='DarkGray'},@{text="$(Format-MonitorCount $View.ledger.tokens)  ·  ";color='White'},
                @{text=$(if($null -ne $View.ledger.cost){'{0:F6} USD' -f $View.ledger.cost}else{'—'});color='White'}
            ) $w 'DarkCyan')
            $f=$View.funnel
            & $add (New-MonitorBoxWrapped 'Kết quả: ' "Thu mới $($f.collected) · Dùng lại $($f.recovered) · Loại nội dung $($f.rejected) · Lỗi kỹ thuật $($f.technical) · Chờ duyệt $($f.waitingReview) · Hoãn duyệt $($f.deferred) · Nhập kho $($f.stored)" $w 'DarkGray' 'White' 'DarkCyan')
            & $add (New-MonitorBoxRow @(
                @{text='Phễu: ';color='Cyan'},
                @{text="Tìm thấy $($f.discovered) → Thu thập $($f.collected) → Đánh giá $($f.evaluated) → Loại bỏ $($f.rejected) → TTS $($f.tts) → Render $($f.rendered) → Nhập kho $($f.stored)";color='Gray'}
            ) $w 'DarkCyan')
            & $add (New-MonitorBoxRow @(
                @{text='Bình luận thu thập: ';color='DarkGray'},@{text="$($f.collectedReplies) bình luận xác minh";color='White'},
                $(if($f.waitingReview -gt 0){@{text="  ·  Chờ duyệt thủ công: $($f.waitingReview)";color='Yellow'}}else{@{text='';color='Gray'}})
            ) $w 'DarkCyan')
            & $add (New-MonitorBoxRow @(@{text=('─'*($w-4));color='DarkGray'}) $w 'DarkCyan')
            # Preserve FULL untruncated raw technical codes in Detail mode!
            $rawBlocker=if($View.blocker){$View.blocker}else{'NONE'}
            $rawAi=if($View.aiAvailability.code){$View.aiAvailability.code}else{'AVAILABLE'}
            $rawHist=if($View.historicalError){$View.historicalError}else{'NONE'}
            & $add (New-MonitorBoxRow @(
                @{text='Mã chặn hiện tại:      ';color='DarkGray'},@{text=$rawBlocker;color=$(if($rawBlocker -ne 'NONE'){'Yellow'}else{'Green'})},
                @{text='   AI availability: ';color='DarkGray'},@{text=$rawAi;color=$(if($rawAi -ne 'AVAILABLE'){'Yellow'}else{'Green'})}
            ) $w 'DarkCyan')
            & $add (New-MonitorBoxRow @(
                @{text='Lỗi phiên lịch sử:     ';color='DarkGray'},@{text=$rawHist;color=$(if($rawHist -ne 'NONE'){'Yellow'}else{'Gray'})}
            ) $w 'DarkCyan')
            & $add (New-MonitorBoxRow @(
                @{text='Batch gần nhất:        ';color='DarkGray'},@{text="$(Format-MonitorCount $View.latestBatchId)  [$(Format-MonitorCount $View.latestBatchStatus) / $(Format-MonitorCount $View.latestBatchStage)]";color='Gray'}
            ) $w 'DarkCyan')
            if ($View.offlineConstraints.Count) {
                & $add (New-MonitorBoxWrapped 'Ràng buộc offline:     ' ($View.offlineConstraints -join ', ') $w 'DarkGray' 'Yellow' 'DarkCyan')
            }
            if ($View.funnel.savedContinuations -gt 0) {
                & $add (New-MonitorBoxRow @(
                    @{text='Dữ liệu chờ tiếp tục:  ';color='DarkGray'},
                    @{text="$($View.funnel.savedContinuations) collection hợp lệ (hạn 24h sớm nhất: $(Format-MonitorTime $View.funnel.savedContinuationExpiry))";color='Cyan'}
                ) $w 'DarkCyan')
            }
            & $add (New-MonitorBoxRow @(@{text=('─'*($w-4));color='DarkGray'}) $w 'DarkCyan')
            & $add (New-MonitorBoxRow @(@{text='Chi tiết ứng viên trong ngày (mã gốc + mô tả tiếng Việt):';color='Cyan'}) $w 'DarkCyan')
            $shown=@($View.funnel.candidates | Select-Object -First 8)
            if (!$shown.Count) {
                & $add (New-MonitorBoxRow @(@{text='Chưa có ứng viên nào trong ngày này.';color='DarkGray'}) $w 'DarkCyan')
            } else {
                foreach($c in $shown) {
                    $idPart=if($c.sourceId){$c.sourceId}else{$c.handle}
                    & $add (New-MonitorBoxRow @(
                        @{text="$(Format-MonitorShortTime $c.at) ";color='DarkGray'},
                        @{text=("{0,-13} " -f (Get-MonitorText $idPart 13));color='White'},
                        @{text="[$($c.rawCode)] ";color='DarkYellow'},
                        @{text=$c.reason;color='Gray'}
                    ) $w 'DarkCyan')
                }
            }
            & $add (New-MonitorBoxRow @(@{text=('─'*($w-4));color='DarkGray'}) $w 'DarkCyan')
            & $add (New-MonitorBoxWrapped 'Báo cáo JSON: ' (Join-Path $Root 'standalone-acceptance/latest-report.json') $w 'DarkGray' 'DarkGray' 'DarkCyan')
            & $add (New-MonitorBoxBottom $w 'DarkCyan')
        }
        'L' {
            & $add (New-MonitorBoxTop 'NHẬT KÝ CÔNG ĐOẠN & ỨNG VIÊN (KÈM MÃ GỐC)' $w 'DarkCyan' 'Cyan')
            if (!$View.events.Count) {
                & $add (New-MonitorBoxRow @(@{text='Chưa có sự kiện nào được ghi nhận.';color='DarkGray'}) $w 'DarkCyan')
            } else {
                foreach($e in $View.events) {
                    $stCol=if($e.status -in @('FAILED','BLOCKED')){'Yellow'}elseif($e.status -eq 'COMPLETED'){'Green'}else{'Gray'}
                    $codeTag=if($e.rawCode){"[$($e.rawCode)] "}else{''}
                    & $add (New-MonitorBoxRow @(
                        @{text="$(Format-MonitorTime $e.at) ";color='DarkGray'},
                        @{text=("{0,-8} " -f (Get-MonitorText $e.status 8));color=$stCol},
                        @{text="$codeTag";color='DarkYellow'},
                        @{text="$(Get-MonitorText $e.label 24)";color='White'},
                        $(if($e.reason){@{text=" — $($e.reason)";color='Gray'}}else{@{text='';color='Gray'}})
                    ) $w 'DarkCyan')
                }
            }
            $run=[IO.Path]::GetFileName([string]$View.logDirectory)
            if ($run -match '^run-\d{8}-\d{6}-[a-f0-9]{8}$') {
                & $add (New-MonitorBoxRow @(@{text=('─'*($w-4));color='DarkGray'}) $w 'DarkCyan')
                & $add (New-MonitorBoxWrapped 'Log backend:  ' (Join-Path $Root "standalone-acceptance/$run") $w 'DarkGray' 'DarkGray' 'DarkCyan')
            }
            & $add (New-MonitorBoxBottom $w 'DarkCyan')
        }
    }
    $lines
}

function Get-MonitorKeyAction([string]$Page,[string]$Key) {
    if($Key -eq 'Q'){return 'QUIT'}
    if($Key -notin @('I','R','L')){return $Page}
    if($Key -eq $Page){return 'HOME'}
    $Key.ToUpperInvariant()
}

function Write-MonitorConsole($Lines,[int]$Width,[int]$Height,[int]$PreviousLines,[bool]$Plain,[ConsoleColor]$DefaultBg=[ConsoleColor]::Black) {
    [Console]::SetCursorPosition(0,0)
    $count=[math]::Min($Lines.Count,$Height-1)
    for($i=0;$i -lt [math]::Min([math]::Max($count,$PreviousLines),$Height-1);$i++) {
        [Console]::SetCursorPosition(0,$i)
        if ($i -ge $count) {
            if (!$Plain) { [Console]::BackgroundColor=$DefaultBg; [Console]::ForegroundColor=[ConsoleColor]::Gray }
            [Console]::Write(' ' * ($Width-1))
            continue
        }
        $line=$Lines[$i]
        if ($Plain -or !$line.spans) {
            $value=[string]$line.text
            if($value.Length -ge $Width){$value=$value.Substring(0,$Width-2)+'…'}
            [Console]::Write($value.PadRight($Width-1))
            continue
        }
        $written=0
        $maxLen=$Width-1
        foreach($span in $line.spans) {
            if ($written -ge $maxLen) { break }
            $txt=[string]$span.text
            if (!$txt.Length) { continue }
            $rem=$maxLen-$written
            if ($txt.Length -gt $rem) { $txt=if($rem -gt 1){$txt.Substring(0,$rem-1)+'…'}else{'…'} }
            [Console]::ForegroundColor=if($span.color){[ConsoleColor]$span.color}else{[ConsoleColor]::Gray}
            [Console]::BackgroundColor=if($span.bg){[ConsoleColor]$span.bg}else{$DefaultBg}
            [Console]::Write($txt)
            $written += $txt.Length
        }
        [Console]::BackgroundColor=$DefaultBg
        [Console]::ForegroundColor=[ConsoleColor]::Gray
        if ($written -lt $maxLen) { [Console]::Write(' ' * ($maxLen-$written)) }
    }
    $count
}

function Start-ProductionMonitor([string]$Root,[string]$StatePath,[int]$ExpectedPort,[bool]$Once,[bool]$Plain) {
    $ProgressPreference='SilentlyContinue'
    $interactive=!$Once -and ![Console]::IsInputRedirected -and ![Console]::IsOutputRedirected
    $oldEncoding=[Console]::OutputEncoding
    $oldColor=$null; $oldBg=$null
    $page='HOME';$lastPage='';$inventory=$null;$frame=0;$lastSize='';$previousLines=0;$updated=$null
    try {
        [Console]::OutputEncoding=[Text.UTF8Encoding]::new($false)
        if($interactive){
            try { $oldColor=[Console]::ForegroundColor; $oldBg=[Console]::BackgroundColor; [Console]::SetCursorPosition(0,[Console]::CursorTop) }
            catch { $interactive=$false }
        }
        do {
            $tick=[Diagnostics.Stopwatch]::StartNew()
            $state=Get-MonitorJson $StatePath
            $live=Read-MonitorConnection $state $ExpectedPort 'status'
            $now=Get-MonitorLocalTime ([DateTimeOffset]::Now)
            if($live.ok -or !$live.started){$updated=$now}
            $view=Get-MonitorSnapshot $Root $live.data $state $live.started $now
            $view.updated=$updated
            if ($page -eq 'I' -and $lastPage -ne 'I') {
                if ($live.data) {
                    $result=Read-MonitorConnection $state $ExpectedPort 'videos'
                    $inventory=if($result.ok){Get-MonitorOfflineInventory $Root @($result.data | Where-Object {$_})}else{Get-MonitorOfflineInventory $Root $null}
                } else {
                    $inventory=Get-MonitorOfflineInventory $Root $null
                }
            }
            $boxWidth=if($interactive){[math]::Min([math]::Max([Console]::WindowWidth-2,76),112)}else{98}
            $lines=if($page -eq 'HOME'){Get-MonitorFrame $view $frame $boxWidth}else{Get-MonitorDetail $view $page $inventory $Root $boxWidth}
            if(!$interactive){$lines.text;return}
            $width=[Console]::WindowWidth; $height=[Console]::WindowHeight
            $size="$width x $height"
            if($width -lt 12 -or $height -lt 4){$lines.text;return}
            if($size -ne $lastSize -or $page -ne $lastPage){[Console]::Clear();$previousLines=0}
            try { $previousLines=Write-MonitorConsole $lines $width $height $previousLines ($Plain -or $width -lt 80 -or $height -lt 24) $oldBg }
            catch [ArgumentOutOfRangeException] { $lastSize=''; continue }
            $lastSize=$size;$lastPage=$page;$frame++
            do {
                if([Console]::KeyAvailable){
                    $page=Get-MonitorKeyAction $page ([Console]::ReadKey($true).Key.ToString())
                    if($page -eq 'QUIT'){return}
                    if($page -ne $lastPage){break}
                }
                Start-Sleep -Milliseconds 100
            } while($tick.ElapsedMilliseconds -lt 2500)
        } while($true)
    } finally {
        if($interactive -and $null -ne $oldColor){
            [Console]::ForegroundColor=$oldColor
            if($null -ne $oldBg){[Console]::BackgroundColor=$oldBg}
            try{[Console]::SetCursorPosition(0,[math]::Min($previousLines,[Console]::WindowHeight-1))}catch{}
        }
        [Console]::OutputEncoding=$oldEncoding
    }
}
