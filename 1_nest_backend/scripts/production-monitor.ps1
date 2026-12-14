# Dot-sourced by the launcher. Read-only terminal presentation and checkpoint reads.
$script:monitorCache = @{}
$script:monitorPhases = @('Tìm kiếm bài viết','Thu thập bài viết và bình luận','Đánh giá nội dung','Chuẩn hóa lời thoại',
    'Tạo giọng đọc Kokoro','Render video','Kiểm định MP4','Lưu vào kho')
$script:monitorBlockers = @{
    INVENTORY_FULL='Kho đã đầy, đang chờ bạn lấy video ra.'
    VIDEO_TARGET_REACHED='Đã hoàn thành mục tiêu hôm nay.'
    TTS_RESOURCE_WAIT='Đang chờ máy có đủ RAM để tạo giọng đọc.'
    TTS_RESOURCE_BLOCKED='Tạo giọng đọc đang bị chặn do giới hạn tài nguyên.'
    DISCOVERY_FAILED='Chưa tìm được nguồn phù hợp trong lượt tìm kiếm hiện tại.'
    CONVERSATION_RESOURCE_GUARD_STOP_PHYSICAL='Lượt thu thập đã dừng do RAM khả dụng xuống dưới ngưỡng bảo vệ.'
    CONVERSATION_RESOURCE_GUARD_STOP_COMMIT='Lượt thu thập đã dừng do bộ nhớ commit dự phòng xuống dưới ngưỡng bảo vệ.'
    DISCOVERY_EXHAUSTED='Đã hết lượt tìm nguồn trong cửa sổ này.'
    DISCOVERY_RECOVERY_COOLDOWN='Đang chờ trước khi thử tìm nguồn lại.'
    AI_BUDGET_EXHAUSTED='Đã sử dụng hết ngân sách AI hôm nay.'
    AI_PROVIDER_COOLDOWN='Nhà cung cấp AI giới hạn tốc độ. Đang chờ trước khi kết nối lại.'
    AI_PROVIDER_QUOTA_EXHAUSTED='Hạn mức của nhà cung cấp AI đã hết.'
    AI_PROVIDER_RETRY_LIMIT='Đã hết lượt tự động kết nối lại với nhà cung cấp AI hôm nay.'
    CANDIDATE_BUDGET_EXHAUSTED='Đã hết lượt xử lý ứng viên hôm nay.'
    RESOURCE_BLOCKED='Máy chưa đủ tài nguyên để bắt đầu lượt mới.'
    SOURCE_COOLDOWN='Nguồn đang giới hạn lượt truy cập.'
    ACCESS_OR_REPEATED_SYSTEM_FAILURE='Nguồn bị hạn chế truy cập hoặc lỗi lặp lại.'
    PILOT_WINDOW_ENDED='Cửa sổ sản xuất đã kết thúc.'
    DRAINING='Đang hoàn tất công việc trước khi dừng nhận việc mới.'
    PRONUNCIATION_REVIEW_REQUIRED='Cần kiểm tra cách đọc.'
    CONTENT_NOT_ENOUGH='Nội dung chưa đủ để tạo video.'
    API_UNAVAILABLE='Chưa đọc được trạng thái từ backend.'
}
function Get-MonitorText($Value,[int]$Limit=120) {
    $text=([string]$Value -replace '[\p{Cc}\p{Cf}]',' ' -replace '\s+',' ').Trim()
    if ($text.Length -gt $Limit) { return $text.Substring(0,$Limit-1)+'…' }
    $text
}
function Get-MonitorJson([string]$Path,[long]$Limit=2097152) {
    $file=Get-Item -LiteralPath $Path -ErrorAction SilentlyContinue
    if (!$file -or $file.Length -gt $Limit) { return }
    $stamp="$($file.LastWriteTimeUtc.Ticks):$($file.Length)"
    if ($script:monitorCache.ContainsKey($Path) -and $script:monitorCache[$Path].stamp -eq $stamp) {
        return $script:monitorCache[$Path].value
    }
    try { $value=Read-Json $Path } catch { return }
    if ($script:monitorCache.Count -ge 24) { $script:monitorCache.Clear() }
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
function Get-MonitorLedger([string]$Root,[string]$Day,$Schedule) {
    $path=Join-Path $Root 'ai-inference-ledger.jsonl'
    $file=Get-Item -LiteralPath $path -ErrorAction SilentlyContinue
    $stamp=if($file){"$($file.LastWriteTimeUtc.Ticks):$($file.Length):$Day"}else{"missing:$Day"}
    if ($script:monitorLedger -and $script:monitorLedger.stamp -eq $stamp) { return $script:monitorLedger.value }
    $value=@{requests=$null;tokens=$null;cost=$null}
    if ($file -and $Day -match '^\d{4}-\d{2}-\d{2}$' -and $file.Length -le 2097152) {
        try {
            $pending=@{}; $usage=@{}
            foreach($line in [IO.File]::ReadLines($path)) {
                if (!$line.Trim()) { continue }
                $e=$line | ConvertFrom-Json -ErrorAction Stop
                if ($e.status -eq 'PENDING') {
                    $key=$e.productionDayKey
                    if (!$key) {
                        $t=Get-MonitorLocalTime $e.at
                        if (!$t) { continue }
                        if ($Schedule.enabled -and $Schedule.start -gt $Schedule.end -and $t.ToString('HH:mm') -lt $Schedule.end) {
                            $t=$t.AddDays(-1)
                        }
                        $key=$t.ToString('yyyy-MM-dd')
                    }
                    if ($key -eq $Day) { $pending[$e.ledgerId]=$true }
                }
                if ($pending.ContainsKey([string]$e.ledgerId) -and $e.usage) { $usage[$e.ledgerId]=$e.usage }
            }
            $tokens=0L; $cost=0.0; $unknownTokens=$false; $unknownCost=$false
            foreach($id in $pending.Keys) {
                $u=$usage[$id]
                if ($null -eq $u.totalTokens) { $unknownTokens=$true } else { $tokens += $u.totalTokens }
                if ($null -eq $u.estimatedCostUsd) { $unknownCost=$true } else { $cost += $u.estimatedCostUsd }
            }
            $value=@{requests=$pending.Count;tokens=if(!$unknownTokens){$tokens};cost=if(!$unknownCost){$cost}}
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
        [pscustomobject]@{name=$script:monitorPhases[$i];mark=$mark}
    }
}
function Get-MonitorSnapshot([string]$Root,$Status,$State,$Started,$Now) {
    $policy=if($Status){$Status.policy}else{Get-MonitorJson (Join-Path $Root 'automation/policy.json')}
    $batch=$null
    $latestBatch=$null
    foreach($file in @(Get-ChildItem -LiteralPath (Join-Path $Root 'product-jobs/autonomous') -Filter '*.json' -File -ErrorAction SilentlyContinue |
        Sort-Object LastWriteTimeUtc -Descending | Select-Object -First 3)) {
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
    if (!$dayKey) {
        $date=$Now
        if ($policy.schedule.enabled -and $policy.schedule.start -gt $policy.schedule.end -and $Now.ToString('HH:mm') -lt $policy.schedule.end) {
            $date=$Now.AddDays(-1)
        }
        $dayKey=$date.ToString('yyyy-MM-dd')
    }
    $day=if($dayKey -match '^\d{4}-\d{2}-\d{2}$'){Get-MonitorJson (Join-Path $Root "automation/days/$dayKey.json")}
    $discovery=Get-MonitorDiscovery $Root $batch
    $row=@($batch.results | Select-Object -Last 1)[0]
    $wait=$batch.ttsWait
    if ($wait.status -in @('WAITING','RETRYING')) {
        $waitingRow=$batch.results | Where-Object sessionId -eq $wait.sessionId | Select-Object -First 1
        if ($waitingRow) { $row=$waitingRow }
    }
    $sourceId=$null; $title=$null; $inInventory=$false
    if ($row.sourceUrl -match '^https://(?:www\.)?threads\.(?:com|net)/@[\w.-]+/post/([\w-]{1,64})/?$') {
        $sourceId=$Matches[1]
        if ($row.collectionId -match '^[a-f0-9]{64}$') {
            $record=Get-MonitorJson (Join-Path $Root "data-engine/thread-collections/$($row.collectionId).json")
            if ($record.collection.root.id -eq $sourceId) { $title=$record.collection.root.originalText }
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
    $blocker=if($Status.policy.mode -eq 'ENABLED' -and $Status.aiAvailability){$Status.aiAvailability.code}else{$Status.blocker}
    if (!$Status -and $Started) { $blocker='API_UNAVAILABLE' }
    if (!$blocker -and $wait.status -eq 'WAITING') { $blocker='TTS_RESOURCE_WAIT' }
    if (!$blocker -and $batch.status -in @('FAILED','BLOCKED')) { $blocker=@(@($row.warnings)+@($batch.errors) | Where-Object {$_ -match '^[A-Z][A-Z0-9_]{3,100}$'} | Select-Object -First 1)[0] }
    $usage=$Status.usage
    if (!$usage -and $day) {
        $usage=@{newVideos=@($day.reservations | Where-Object {!$_.dispatch -and $_.kind -eq 'NEW_VIDEO' -and $_.status -eq 'COMPLETED'}).Count
            attempts=$null;aiRequests=@($day.reservations | ForEach-Object aiLedgerIds | Where-Object {$_} | Select-Object -Unique).Count}
    }
    $inventory=$null
    if ($Status -and $null -ne $Status.capacity.videoSlots) { $inventory=$policy.maxPendingVideos-$Status.capacity.videoSlots }
    elseif (!$Started) {
        $inventory=@(Get-ChildItem -LiteralPath (Join-Path $Root 'automation/videos') -Filter '*.json' -File -ErrorAction SilentlyContinue |
            ForEach-Object { Get-MonitorJson $_.FullName } | Where-Object {!$_.archive -and $_.reviewStatus -in @('PENDING','APPROVED')}).Count
    }
    $topic=if($Status.active -or $wait.status -eq 'WAITING'){$batch.request.topic}
    if (!$topic) { $topic=$policy.topics -join ', ' }
    $retry=if ($wait.status -eq 'WAITING') {$wait.nextProbeAt}
    if (!$retry -and $blocker -eq $Status.aiAvailability.code) { $retry=$Status.aiAvailability.nextProbeAt }
    if (!$retry -and $Status.infrastructure.nextProbeAt) {
        $probe=Get-MonitorLocalTime $Status.infrastructure.nextProbeAt
        if($probe -gt $Now){$retry=$probe}
    }
    $stageStart=($batch.stageEvents | Where-Object stage -eq $batch.stage | Select-Object -Last 1).at
    $reservation=if($sourceId -and $Status.active){
        $day.reservations | Where-Object {$_.batchId -eq $batch.id -and $_.candidateKey -eq $sourceId} | Select-Object -Last 1
    }
    $nextWindow=if ($Status.window -and $Status.window.open -eq $false -and $policy.schedule.enabled -and $policy.schedule.start -match '^\d\d:\d\d$') {
        $start=Get-MonitorLocalTime ($Now.ToString('yyyy-MM-dd')+'T'+$policy.schedule.start+':00+07:00')
        if($start -and $start -le $Now){$start=$start.AddDays(1)}
        $start
    }
    $events=@(foreach($e in @($batch.stageEvents | Select-Object -Last 8)) {
        $index=Get-MonitorStageIndex $e.stage
        $label=if($index -ge 0){$script:monitorPhases[$index]}else{Get-MonitorText $e.stage}
        [pscustomobject]@{at=$e.at;label=$label;status=$e.status}
    })
    if ($day) {
        $events+=@(foreach($r in @($day.reservations | Where-Object {$_.finishedAt -and $_.candidateKey} | Select-Object -Last 8)) {
            [pscustomobject]@{at=$r.finishedAt;label="Ứng viên $($r.candidateKey)";status=$r.status}
        })
    }
    @{
        now=$Now; status=$Status; policy=$policy; online=[bool]$Status; started=$Started
        topic=$topic; day=$dayKey; usage=$usage; inventory=$inventory; ledger=(Get-MonitorLedger $Root $dayKey $policy.schedule)
        resource=(Get-MonitorResources $Root $Now); blocker=$blocker; retry=$retry; nextWindow=$nextWindow
        stageStart=$stageStart; batchStart=$batch.startedAt; sourceStart=$reservation.createdAt; sourceId=$sourceId; title=$title
        continuing=[bool]($Status.active -and $batch.dispatch.recovery.continuation)
        stages=@(Get-MonitorStages $Status $batch $row $discovery $inInventory)
        frames=$frames; audio=$audio; events=@($events | Sort-Object {$_.at} | Select-Object -Last 8)
        logDirectory=$State.logDirectory
    }
}
function Format-MonitorCount($Value) {
    if ($null -eq $Value) { '—' } else { [string]$Value }
}
function Format-MonitorBar($Done,$Total,[int]$Width=16) {
    if ($null -eq $Done -or $null -eq $Total -or $Total -le 0 -or $Done -lt 0) { return "[ $('-' * $Width) ] —" }
    $full=[math]::Floor($Width*[math]::Min(1.0,([double]$Done/$Total)))
    "[ $('=' * $full)$('-' * ($Width-$full)) ] $Done/$Total"
}
function New-MonitorLine([string]$Text,[string]$Color='Gray') {
    [pscustomobject]@{text=$Text;color=$Color}
}
function Get-MonitorFrame($View,[int]$FrameNumber) {
    $state=if(!$View.online -and $View.started){'MẤT KẾT NỐI'}elseif(!$View.online){'ĐÃ DỪNG'}
        elseif($View.policy.mode -eq 'BLOCKED'){'BỊ CHẶN'}elseif($View.status.active){'ĐANG CHẠY'}
        elseif($View.blocker -in @('INVENTORY_FULL','RESOURCE_BLOCKED','ACCESS_OR_REPEATED_SYSTEM_FAILURE')){'BỊ CHẶN'}
        elseif($View.policy.mode -eq 'DISABLED'){'ĐÃ DỪNG'}else{'ĐANG CHỜ'}
    New-MonitorLine 'PRODUCTION  •  BẢNG ĐIỀU KHIỂN' Cyan
    New-MonitorLine 'I  Kho video    R  Báo cáo    L  Nhật ký    Q  Thoát Monitor'
    New-MonitorLine ''
    New-MonitorLine ("$state  |  VN $(Format-MonitorTime $View.now)  |  Uptime $(Format-MonitorElapsed $View.started $View.now)") $(if($state -eq 'BỊ CHẶN'){'Red'}elseif($View.status.active){'Green'}else{'Yellow'})
    New-MonitorLine ("Ngày $($View.day)  |  Cập nhật $(Format-MonitorTime $View.updated)  |  Chủ đề $(Get-MonitorText $View.topic 70)")
    New-MonitorLine ("Video hôm nay  $(Format-MonitorBar $View.usage.newVideos $View.policy.dailyVideoLimit)    Kho  $(Format-MonitorBar $View.inventory $View.policy.maxPendingVideos)")
    $cost=if($null -ne $View.ledger.cost){'{0:F6} USD' -f $View.ledger.cost}else{'—'}
    $requests=if($null -ne $View.ledger.requests){$View.ledger.requests}else{$View.usage.aiRequests}
    New-MonitorLine ("Ứng viên $(Format-MonitorCount $View.usage.attempts)/$(Format-MonitorCount $View.policy.dailyAttemptLimit)  |  AI $(Format-MonitorCount $requests)/$(Format-MonitorCount $View.policy.dailyAiRequestLimit)  |  Token $(Format-MonitorCount $View.ledger.tokens)  |  $cost")
    $res=$View.resource
    New-MonitorLine ('RAM {0} MiB | Commit còn {1} MiB | Đĩa {2} GiB | Mẫu {3}' -f
        (Format-MonitorCount $res.ram),$(if($null -ne $res.commit){'{0:F0}' -f $res.commit}else{'—'}),
        $(if($null -ne $res.disk){'{0:F1}' -f $res.disk}else{'—'}),(Format-MonitorTime $res.at))
    if ($View.blocker) {
        $description=$script:monitorBlockers[$View.blocker]
        if (!$description) { $description='Cần xem báo cáo để xác định lý do.' }
        New-MonitorLine "$description  [$(Get-MonitorText $View.blocker 80)]" Yellow
    }
    if ($View.retry) { New-MonitorLine ("Mốc kiểm tra đã lưu  $(Format-MonitorTime $View.retry)") Yellow }
    if ($View.continuing) { New-MonitorLine 'Đang tiếp tục từ bộ dữ liệu đã thu thập.' Cyan }
    if ($View.nextWindow) { New-MonitorLine ("Cửa sổ tiếp theo  $(Format-MonitorTime $View.nextWindow)") Yellow }
    New-MonitorLine ''
    $candidateLabel=if($View.status.active){'ỨNG VIÊN'}else{'ỨNG VIÊN GẦN NHẤT'}
    $sourceElapsed=if($View.sourceStart){"  $(Format-MonitorElapsed $View.sourceStart $View.now)"}
    New-MonitorLine ("$candidateLabel  $(Format-MonitorCount $View.sourceId)$sourceElapsed  $(Get-MonitorText $View.title 70)") Cyan
    $marker=@{DONE='XONG';WAIT='CHỜ';FAIL='LỖI';SKIP='BỎ QUA';ACTIVE='ĐANG CHẠY'}
    $color=@{DONE='Green';WAIT='DarkGray';FAIL='Red';SKIP='DarkGray';ACTIVE='Cyan'}
    for($i=0;$i -lt $View.stages.Count;$i++) {
        $s=$View.stages[$i];$detail=''
        if ($s.mark -eq 'ACTIVE') {
            if ($i -eq 5 -and $View.frames) { $detail="  $(Format-MonitorBar $View.frames.done $View.frames.total 12) frame" }
            elseif ($i -eq 4 -and $View.audio) { $detail="  $(Format-MonitorBar $View.audio.done $View.audio.total 12) WAV" }
            else {
                $spin=@('|','/','-','\')[$FrameNumber%4]
                $detail=if($View.stageStart){"  $spin $(Format-MonitorElapsed $View.stageStart $View.now)"}
                    else{"  $spin  Lượt $(Format-MonitorElapsed $View.batchStart $View.now)"}
            }
        }
        New-MonitorLine ('{0}. {1,-28} {2}{3}' -f ($i+1),$s.name,$marker[$s.mark],$detail) $color[$s.mark]
    }
    New-MonitorLine ''
    New-MonitorLine 'HOẠT ĐỘNG GẦN ĐÂY' Cyan
    foreach($e in @($View.events | Select-Object -Last 6)) {
        $label=switch($e.status){'RUNNING'{'Đang chạy'} 'QUEUED'{'Chờ'} 'COMPLETED'{'Xong'} 'FAILED'{'Lỗi'} 'BLOCKED'{'Bị chặn'} 'WAITING_HUMAN'{'Chờ duyệt'} 'CANCELLED'{'Đã hủy'} default{'Đã ghi nhận'}}
        New-MonitorLine ("$(Format-MonitorTime $e.at)  $label  $(Get-MonitorText $e.label 70)") $(if($e.status -in @('FAILED','BLOCKED')){'Yellow'}elseif($e.status -eq 'COMPLETED'){'Green'}else{'Gray'})
    }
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

function Get-MonitorDetail($View,[string]$Page,$Inventory,[string]$Root) {
    New-MonitorLine 'PRODUCTION  •  CHI TIẾT' Cyan
    New-MonitorLine 'I  Kho video    R  Báo cáo    L  Nhật ký    Q  Thoát Monitor'
    New-MonitorLine ''
    switch ($Page) {
        'I' {
            New-MonitorLine 'KHO VIDEO' Cyan
            if ($null -eq $Inventory) { New-MonitorLine 'Chưa đọc được kho từ backend.' Yellow; break }
            if (!$Inventory.Count) { New-MonitorLine 'Kho chưa có video.'; break }
            foreach($v in @($Inventory | Select-Object -First 15)) {
                $label=if($v.archive){'Đã lưu trữ'}else{switch($v.reviewStatus){'APPROVED'{'Đã duyệt'} 'REJECTED'{'Đã loại'} default{'Chờ duyệt'}}}
                New-MonitorLine ("$(Get-MonitorText $v.id 64)  v$($v.currentVersion)  $label  $(Get-MonitorText $v.rootSourceId 25)")
            }
        }
        'R' {
            New-MonitorLine "BÁO CÁO NGÀY $($View.day)" Cyan
            New-MonitorLine "Video đã xong  $(Format-MonitorCount $View.usage.newVideos)   Ứng viên  $(Format-MonitorCount $View.usage.attempts)"
            New-MonitorLine "AI  $(Format-MonitorCount $View.ledger.requests) yêu cầu   $(Format-MonitorCount $View.ledger.tokens) token   $(Format-MonitorCount $View.ledger.cost) USD"
            if($View.blocker){New-MonitorLine "Mã trạng thái  $(Get-MonitorText $View.blocker 80)" Yellow}
            New-MonitorLine (Join-Path $Root 'standalone-acceptance/latest-report.json')
        }
        'L' {
            New-MonitorLine 'NHẬT KÝ CÔNG ĐOẠN' Cyan
            foreach($e in $View.events) {
                New-MonitorLine ("$(Format-MonitorTime $e.at)  $(Get-MonitorText $e.status 25)  $(Get-MonitorText $e.label 70)")
            }
            $run=[IO.Path]::GetFileName([string]$View.logDirectory)
            if ($run -match '^run-\d{8}-\d{6}-[a-f0-9]{8}$') {
                New-MonitorLine ''
                New-MonitorLine 'Thư mục log backend (mở riêng khi cần chẩn đoán)'
                New-MonitorLine (Join-Path $Root "standalone-acceptance/$run")
            }
        }
    }
}

function Get-MonitorKeyAction([string]$Page,[string]$Key) {
    if($Key -eq 'Q'){return 'QUIT'}
    if($Key -notin @('I','R','L')){return $Page}
    if($Key -eq $Page){return 'HOME'}
    $Key.ToUpperInvariant()
}

function Write-MonitorConsole($Lines,[int]$Width,[int]$Height,[int]$PreviousLines,[bool]$Plain) {
    [Console]::SetCursorPosition(0,0)
    $count=[math]::Min($Lines.Count,$Height-1)
    for($i=0;$i -lt [math]::Min([math]::Max($count,$PreviousLines),$Height-1);$i++) {
        $value=''
        if ($i -lt $count) {
            $value=$Lines[$i].text
            if(!$Plain){[Console]::ForegroundColor=[ConsoleColor]$Lines[$i].color}
        }
        [Console]::SetCursorPosition(0,$i)
        if($value.Length -ge $Width){$value=$value.Substring(0,$Width-2)+'…'}
        [Console]::Write($value.PadRight($Width-1))
    }
    $count
}

function Start-ProductionMonitor([string]$Root,[string]$StatePath,[int]$ExpectedPort,[bool]$Once,[bool]$Plain) {
    $ProgressPreference='SilentlyContinue'
    $interactive=!$Once -and ![Console]::IsInputRedirected -and ![Console]::IsOutputRedirected
    $oldEncoding=[Console]::OutputEncoding
    $oldColor=$null
    $page='HOME';$lastPage='';$inventory=$null;$frame=0;$lastSize='';$previousLines=0;$updated=$null
    try {
        [Console]::OutputEncoding=[Text.UTF8Encoding]::new($false)
        if($interactive){
            try { $oldColor=[Console]::ForegroundColor; [Console]::SetCursorPosition(0,[Console]::CursorTop) }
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
            if ($page -eq 'I' -and $lastPage -ne 'I' -and $live.data) {
                $result=Read-MonitorConnection $state $ExpectedPort 'videos'
                $inventory=if($result.ok){,@($result.data | Where-Object {$_})}
            }
            $lines=if($page -eq 'HOME'){Get-MonitorFrame $view $frame}else{Get-MonitorDetail $view $page $inventory $Root}
            if(!$interactive){$lines.text;return}
            $width=[Console]::WindowWidth; $height=[Console]::WindowHeight
            $size="$width x $height"
            if($width -lt 12 -or $height -lt 4){$lines.text;return}
            if($height -lt 28){$lines=@($lines | Where-Object text)}
            if($size -ne $lastSize -or $page -ne $lastPage){[Console]::Clear();$previousLines=0}
            try { $previousLines=Write-MonitorConsole $lines $width $height $previousLines ($Plain -or $width -lt 86 -or $height -lt 25) }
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
            try{[Console]::SetCursorPosition(0,[math]::Min($previousLines,[Console]::WindowHeight-1))}catch{}
        }
        [Console]::OutputEncoding=$oldEncoding
    }
}
