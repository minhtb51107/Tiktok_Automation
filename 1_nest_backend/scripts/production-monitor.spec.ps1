$ErrorActionPreference='Stop'
. (Join-Path $PSScriptRoot 'production-monitor.ps1')
function Read-Json($Path){[IO.File]::ReadAllText($Path,[Text.Encoding]::UTF8) | ConvertFrom-Json}
function Assert($Condition,$Description){if(!$Condition){throw $Description}}

$now=[DateTimeOffset]::Parse('2026-12-15T03:00:00+07:00')
$root=Join-Path ([IO.Path]::GetTempPath()) ('monitor-spec-'+[guid]::NewGuid().ToString('N'))
$null=New-Item -ItemType Directory -Path $root
$ledgerPath=Join-Path $root 'ai-inference-ledger.jsonl'
try {
    # 1. Stage checklist & inventory verification
    $status=@{active=$true;policy=@{mode='ENABLED';dailyVideoLimit=5;maxPendingVideos=12;dailyAttemptLimit=15;dailyAiRequestLimit=120;topics=@('kinh nghiệm đi làm')}}
    $batch=@{stage='RENDERING';status='RUNNING'}
    $marks=@(Get-MonitorStages $status $batch $null $null $false)
    Assert (($marks.mark -join ',') -eq 'DONE,DONE,DONE,DONE,DONE,ACTIVE,WAIT,WAIT') 'Active render checklist'
    $batch.status='FAILED'
    $marks=@(Get-MonitorStages $status $batch $null $null $false)
    Assert (($marks.mark -join ',') -eq 'DONE,DONE,DONE,DONE,DONE,FAIL,SKIP,SKIP') 'Failed render checklist'
    $batch.status='RUNNING';$batch.stage='DISCOVERING'
    $marks=@(Get-MonitorStages $status $batch $null @{stage='EXACT_ROOT_AND_REPLIES'} $false)
    Assert (($marks.mark -join ',') -eq 'DONE,ACTIVE,WAIT,WAIT,WAIT,WAIT,WAIT,WAIT') 'Exact root acquisition'
    Assert ((@(Get-MonitorStages $null @{stage='COMPLETED'} $null $null $false))[-1].mark -eq 'WAIT') 'Completed batch is not inventory proof'
    Assert ((@(Get-MonitorStages $null @{stage='COMPLETED'} $null $null $true))[-1].mark -eq 'DONE') 'Inventory version verified'

    # 2. Active production: post summary, elapsed without fake %/ETA, real bars, funnel, Vietnamese reasons
    $funnel=@{
        discovered=12;collected=7;collectedReplies=96;evaluated=5;rejected=2;waitingReview=0;tts=2;rendered=1;stored=2
        savedContinuations=0;savedContinuationExpiry=$null
        candidates=@(
            [pscustomobject]@{at='2026-12-15T02:55:00+07:00';sourceId='Dg44WKgoCfl';handle='@mong49839';title='1 ngày Xin kinh nghiệm định cư';status='NOT_ENOUGH_CONTENT';rawCode='NO_DURATION_FEASIBLE_SOURCE_SUBSET';reason=(Get-MonitorReasonText 'NO_DURATION_FEASIBLE_SOURCE_SUBSET')}
        )
    }
    $view=@{
        online=$true;started=$now.AddMinutes(-18);status=$status;policy=$status.policy;day='2026-12-15';topic='kinh nghiệm đi làm'
        usage=@{newVideos=2;attempts=5;discoveryAttempts=1;discoveryLimit=6;aiRequests=14}
        inventory=11;dailyLimit=5;remainingVideos=1;ledger=@{requests=14;tokens=12400;cost=0.0042};resource=@{at=$now;ram=1420;commit=6200;disk=24.3}
        now=$now;updated=$now;stages=@(Get-MonitorStages $status @{stage='RENDERING';status='RUNNING'} $null $null $false)
        stageStart=$now.AddSeconds(-37);sourceStart=$now.AddSeconds(-95);sourceId='DV0gmS_iVqc';handle='@an.bamii'
        title='13/03/2026 Kinh nghiệm đi làm từ năm nhất tự tin ứng tuyển vị trí năm 4'
        funnel=$funnel;events=@();offlineConstraints=@();simulated=$false
    }
    $frame=(Get-MonitorFrame $view 1 98).text -join "`n"
    Assert ($frame.Contains('ĐANG SẢN XUẤT') -and $frame.Contains('00:00:37') -and !$frame.Contains('ETA') -and !$frame.Contains('%')) 'Indeterminate stage has elapsed only, no fake ETA/%'
    Assert (!$frame.Contains('DỮ LIỆU MÔ PHỎNG')) 'Real view has no simulation watermark'
    Assert ($frame.Contains('2/5') -and $frame.Contains('11/12') -and $frame.Contains('còn 1 chỗ')) 'Bars and slots use actual policy limits'
    $view.dailyLimit=$null
    $inventoryFrame=(Get-MonitorFrame $view 1 98).text -join ' '
    Assert ($inventoryFrame.Contains('Lấp kho') -and !$inventoryFrame.Contains('2/5') -and $inventoryFrame.Contains('11/12')) 'Inventory mode has no daily video target'
    $view.dailyLimit=5
    Assert ($frame.Contains('@an.bamii (DV0gmS_iVqc)') -and $frame.Contains('Kinh nghiệm đi làm từ năm nhất') -and !$frame.Contains('13/03/2026 Kinh nghiệm')) 'Active candidate shows clean post summary without raw date prefix'
    Assert ($frame.Contains('Tìm thấy 12 → Thu thập 7 → Đánh giá 5 → Loại bỏ 2 → TTS 2 → Render 1 → Nhập kho 2')) 'All 7 funnel stages displayed cleanly'
    Assert ($frame.Contains('Tổng bài gốc và bình luận hợp lệ chưa đủ 60–90 giây') -and !$frame.Contains('NO_DURATION_FEASIBLE_SOURCE_SUBSET')) 'HOME uses Vietnamese reasons without raw technical codes'

    # Real frames & real WAV counts
    $view.frames=@{done=12;total=63}
    Assert (((Get-MonitorFrame $view 0 98).text -join ' ').Contains('12/63 frame')) 'Actual frame progress'
    $view.frames=$null
    $view.stages=@(Get-MonitorStages $status @{stage='GENERATING_VOICE';status='RUNNING'} $null $null $false)
    $view.audio=@{done=2;total=7}
    Assert (((Get-MonitorFrame $view 0 98).text -join ' ').Contains('2/7 WAV')) 'Actual WAV progress'

    # 3. Raw technical codes preserved in Detail views (R & L), hidden from HOME
    $status.active=$false
    $view.blocker='INVENTORY_FULL'; $view.inventory=12
    $homeInv=(Get-MonitorFrame $view 0 98).text -join ' '
    Assert ($homeInv.Contains('KHO VIDEO ĐÃ ĐẦY') -and $homeInv.Contains('còn 0 chỗ') -and !$homeInv.Contains('INVENTORY_FULL')) 'HOME translates INVENTORY_FULL cleanly'
    $repInv=(Get-MonitorDetail $view 'R' $null $root 98).text -join ' '
    Assert ($repInv.Contains('INVENTORY_FULL') -and $repInv.Contains('NO_DURATION_FEASIBLE_SOURCE_SUBSET')) 'Report detail view preserves raw technical codes'

    # 4. AI Cooldown + saved continuation + simulated badge
    $view.blocker='AI_PROVIDER_COOLDOWN'; $view.retry=$now.AddSeconds(60); $view.inventory=3
    $view.funnel.savedContinuations=4; $view.funnel.savedContinuationExpiry=$now.AddHours(10)
    $view.simulated=$true
    $coolFrame=(Get-MonitorFrame $view 0 98).text -join ' '
    Assert ($coolFrame.Contains('DỮ LIỆU MÔ PHỎNG') -and $coolFrame.Contains('giới hạn tốc độ') -and $coolFrame.Contains('03:01:00') -and $coolFrame.Contains('4 bộ dữ liệu đã thu thập') -and !$coolFrame.Contains('AI_PROVIDER_COOLDOWN')) 'Cooldown shows time, continuation count, and simulated tag'

    # 5. Disconnected vs Backend OFF separation + Offline Inventory + Offline Ledger/Day Usage
    $view.simulated=$false; $view.online=$false; $view.started=$now.AddHours(-2); $view.blocker='API_UNAVAILABLE'
    Assert (((Get-MonitorFrame $view 0 98).text -join ' ').Contains('MẤT KẾT NỐI')) 'Owned backend without API shows disconnected state'

    # Build isolated offline checkpoint tree to test Get-MonitorSnapshot & Get-MonitorOfflineInventory
    $null=New-Item -ItemType Directory -Path (Join-Path $root 'automation/days'),(Join-Path $root 'automation/videos'),(Join-Path $root 'product-jobs/autonomous'),(Join-Path $root 'renders/11111111-1111-1111-1111-111111111111/22222222-2222-2222-2222-222222222222') -Force
    [IO.File]::WriteAllText((Join-Path $root 'automation/policy.json'),'{"schemaVersion":"automation-policy/1","revision":5,"mode":"DISABLED","timezone":"Asia/Ho_Chi_Minh","schedule":{"start":"23:00","end":"07:00","enabled":false},"topics":["kinh nghiệm đi làm"],"dailyVideoLimit":3,"dailyAttemptLimit":15,"dailyRerenderLimit":0,"dailyAiRequestLimit":120,"maxPendingVideos":10,"maxPendingReviews":10,"renderPreset":"1080P60","approvalPolicy":"EXCEPTION_ONLY","maxConcurrentHeavyWorkers":1,"autoPublish":false}',[Text.UTF8Encoding]::new($false))
    [IO.File]::WriteAllText((Join-Path $root 'automation/days/2026-12-15.json'),'{"schemaVersion":"production-day/1","dayKey":"2026-12-15","reservations":[{"id":"d1","kind":"NEW_VIDEO","status":"FAILED","batchId":"33333333-3333-3333-3333-333333333333","dispatch":{"topic":"kinh nghiệm đi làm"},"acquisitionAttempts":8,"error":"CONVERSATION_RESOURCE_GUARD_STOP_PHYSICAL"}],"updatedAt":"2026-12-15T00:10:00+07:00"}',[Text.UTF8Encoding]::new($false))
    [IO.File]::WriteAllText((Join-Path $root 'product-jobs/autonomous/33333333-3333-3333-3333-333333333333.json'),'{"id":"33333333-3333-3333-3333-333333333333","status":"BLOCKED","stage":"DISCOVERING","request":{"topic":"kinh nghiệm đi làm","keywords":["đi làm"]},"collected":{"discoveredRoots":10,"collectedRoots":7,"collectedReplies":80},"results":[],"errors":["CONVERSATION_RESOURCE_GUARD_STOP_PHYSICAL"],"completedAt":"2026-12-15T00:10:00+07:00"}',[Text.UTF8Encoding]::new($false))
    [IO.File]::WriteAllText((Join-Path $root 'automation/videos/vid1.json'),'{"schemaVersion":"automation-video/1","id":"vid1abcdef012345","shortId":"vid1abcdef01","rootSourceId":"DfT3S5AE2S5","sessionId":"11111111-1111-1111-1111-111111111111","currentVersion":1,"reviewStatus":"PENDING","createdAt":"2026-12-12T01:00:00+07:00","versions":[{"version":1,"renderJobId":"22222222-2222-2222-2222-222222222222","selectedSourceIds":["DfT3S5AE2S5","r1","r2"],"preset":"1080P60","durationMs":68000}]}',[Text.UTF8Encoding]::new($false))
    [IO.File]::WriteAllText((Join-Path $root '11111111-1111-1111-1111-111111111111.json'),'{"id":"11111111-1111-1111-1111-111111111111","title":"Draft","items":[{"id":"i1","sourceReference":{"entityType":"POST"},"displayText":"Kinh nghiệm đi làm năm đầu tiên"}]}',[Text.UTF8Encoding]::new($false))
    [IO.File]::WriteAllBytes((Join-Path $root 'renders/11111111-1111-1111-1111-111111111111/22222222-2222-2222-2222-222222222222/video.mp4'),[byte[]]@(0,1,2,3))

    $offSnap=Get-MonitorSnapshot $root $null $null $null $now
    Assert (!$offSnap.online -and $null -eq $offSnap.blocker -and $offSnap.historicalError -eq 'CONVERSATION_RESOURCE_GUARD_STOP_PHYSICAL') 'Offline snapshot separates historical error from active blocker'
    Assert ($offSnap.usage.attempts -eq 8 -and $offSnap.inventory -eq 1 -and $offSnap.funnel.discovered -eq 10) 'Offline snapshot calculates actual attempts, inventory and funnel'
    $offlineBudget=Get-MonitorOfflineUsage @{reservations=@(
        @{dispatch=@{topic='fixture'};status='FAILED';acquisitionAttempts=0},
        @{dispatch=@{topic='fixture';recovery=@{continuation=$true}};status='COMPLETED'}
    )} @{dailyDiscoveryLimit=15}
    Assert ($offlineBudget.discoveryLimit -eq 15 -and $offlineBudget.discoveryAttempts -eq 1) 'Offline discovery follows saved policy and excludes recovery'
    $offHome=(Get-MonitorFrame $offSnap 0 98).text -join "`n"
    Assert ($offHome.Contains('BACKEND ĐÃ TẮT') -and $offHome.Contains('PHIÊN GẦN NHẤT (LỊCH SỬ') -and $offHome.Contains('Ứng viên 8/15')) 'Offline HOME clearly separates current stopped state from history'
    $incident=Join-Path $root 'automation/infrastructure'
    $null=[IO.Directory]::CreateDirectory($incident)
    [IO.File]::WriteAllText((Join-Path $incident 'browser.json'),'{"status":"BLOCKED","batchId":"batch98","failureCode":"CONVERSATION_BROWSER_CLEANUP_UNVERIFIED"}')
    $offline=Get-MonitorSnapshot $root $null $null $null $now
    $offline.policy.mode='BLOCKED'
    $offlineView=(Get-MonitorFrame $offline 0 98).text -join "`n"
    Assert ($offline.blocker -eq 'CONVERSATION_BROWSER_CLEANUP_UNVERIFIED' -and !$offline.funnel.savedContinuations -and
        $offlineView.Contains('BỊ CHẶN') -and !$offlineView.Contains('Không có điều kiện chặn') -and
        $offlineView.Contains('ReprobeBrowser')) 'Offline blocked state has a reason, action and zero dispatchable checkpoints'
    $cleared=@{active=$false;policy=$offSnap.policy;window=@{dayKey=$offSnap.day};infrastructure=@{status='CLEARED'}
        blocker='SAVED_COLLECTIONS_SETTLED';savedContinuations=0;savedPendingVerification=0;usage=$offSnap.usage;
        productionPower=@{state='IDLE';gapAt='2026-12-14T16:00:00Z';renewedAt='2026-12-14T16:00:01Z';maximumGapMs=30000}}
    $after=Get-MonitorSnapshot $root $cleared $null $null $now
    $screen=(Get-MonitorFrame $after 0 98).text -join ' '
    Assert ($after.blocker -eq 'SAVED_COLLECTIONS_SETTLED' -and !$after.funnel.savedContinuations -and
        $screen.Contains('Đã cấp lại yêu cầu') -and !$screen.Contains('Đang giữ yêu cầu')) 'Released lease with successful renewal and settled scope'
    $cleared.policy=@{mode='ENABLED';maxPendingVideos=10}
    $cleared.blocker=$null
    $cleared.savedPendingVerification=3
    $after=Get-MonitorSnapshot $root $cleared $null $null $now
    Assert (!$after.blocker -and $after.funnel.savedPendingVerification -eq 3 -and !$after.funnel.savedContinuations) 'Do not reapply an obsolete blocker or count expired inputs as ready'
    $offInv=(Get-MonitorDetail $offSnap 'I' $offSnap.inventorySummary $root 98).text -join "`n"
    Assert ($offInv.Contains('Đọc metadata offline từ đĩa') -and $offInv.Contains('vid1abcdef01') -and $offInv.Contains('68s') -and $offInv.Contains('Kinh nghiệm đi làm năm đầu tiên') -and $offInv.Contains('MP4 0 MB')) 'Offline inventory view reads disk metadata and MP4 presence'

    # 6. Hotkeys, overnight ledger scope & loopback read-only guard
    Assert ((Get-MonitorKeyAction 'HOME' 'I') -eq 'I' -and (Get-MonitorKeyAction 'R' 'R') -eq 'HOME' -and (Get-MonitorKeyAction 'L' 'Q') -eq 'QUIT') 'Read-only hotkeys preserved'
    [IO.File]::WriteAllLines($ledgerPath,[string[]]@(
        '{"ledgerId":"a","status":"PENDING","at":"2026-12-15T03:01:00+07:00"}',
        '{"ledgerId":"a","status":"SUCCEEDED","usage":{"totalTokens":150,"estimatedCostUsd":0.001}}',
        '{"ledgerId":"b","status":"PENDING","productionDayKey":"2026-12-15"}'
    ))
    $budget=Get-MonitorLedger $root '2026-12-14' @{enabled=$true;start='23:00';end='07:00'} $now
    Assert ($budget.requests -eq 1 -and $budget.tokens -eq 150 -and $budget.cost -eq 0.001) 'Overnight ledger scope'
    $budget=Get-MonitorLedger $root '2026-12-15' @{enabled=$true;start='23:00';end='07:00'} $now
    Assert ($budget.requests -eq 1 -and $null -eq $budget.tokens -and $null -eq $budget.cost) 'In-flight usage stays unknown'
    [IO.File]::WriteAllLines($ledgerPath,[string[]]@(
        '{"ledgerId":"429a","status":"PENDING","provider":"auto","productionDayKey":"2026-12-15"}',
        '{"ledgerId":"429a","status":"PROVIDER_FAILED","httpStatus":429,"at":"2026-12-15T23:58:00+07:00"}',
        '{"ledgerId":"429b","status":"PENDING","provider":"auto","productionDayKey":"2026-12-15","probeDeadlineAt":"2026-12-16T00:00:00+07:00"}',
        '{"ledgerId":"429b","status":"PROVIDER_FAILED","httpStatus":429,"at":"2026-12-15T23:59:00+07:00"}'
    ))
    $afterMidnight=[DateTimeOffset]::Parse('2026-12-16T00:00:30+07:00')
    $recovery=(Get-MonitorLedger $root '2026-12-16' @{enabled=$false} $afterMidnight).availability
    Assert ($recovery.code -eq 'AI_PROVIDER_COOLDOWN' -and $recovery.reason -eq 'BACKOFF' -and !$recovery.probeReady -and
        (Format-MonitorTime $recovery.nextProbeAt).Contains('00:01:00')) 'Offline provider backoff survives midnight and reports actual retry time'
    Assert ($null -eq (Read-MonitorConnection @{port=80} 0 'status')) 'Reject invalid owned listener port'
    Assert ($null -eq (Read-MonitorConnection @{port=14000} 15000 'status')) 'Respect explicit port'
    Assert ($null -eq (Read-MonitorConnection @{port=14000} 14000 'stop')) 'Reject mutation route'
    'PASS: redesign checklist, funnel, Vietnamese reasons, offline inventory, history separation, hotkeys, ledger and loopback guard'
} finally {
    if([IO.Directory]::Exists($root)){[IO.Directory]::Delete($root,$true)}
}
