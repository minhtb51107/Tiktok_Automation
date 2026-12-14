$ErrorActionPreference='Stop'
. (Join-Path $PSScriptRoot 'production-monitor.ps1')
function Read-Json($Path){[IO.File]::ReadAllText($Path,[Text.Encoding]::UTF8) | ConvertFrom-Json}
function Assert($Condition,$Description){if(!$Condition){throw $Description}}

$now=[DateTimeOffset]::Parse('2026-12-15T03:00:00+07:00')
$root=Join-Path ([IO.Path]::GetTempPath()) ('monitor-spec-'+[guid]::NewGuid().ToString('N'))
$null=New-Item -ItemType Directory -Path $root
$ledgerPath=Join-Path $root 'ai-inference-ledger.jsonl'
try {
    $status=@{active=$true;policy=@{mode='ENABLED';dailyVideoLimit=5;maxPendingVideos=12}}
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

    $view=@{online=$true;status=$status;policy=$status.policy;usage=@{newVideos=2};inventory=11;now=$now
        stages=@(Get-MonitorStages $status @{stage='RENDERING';status='RUNNING'} $null $null $false);stageStart=$now.AddSeconds(-37)}
    $frame=(Get-MonitorFrame $view 1).text -join "`n"
    Assert ($frame.Contains('00:00:37') -and !$frame.Contains('ETA') -and !$frame.Contains('%')) 'Indeterminate stage has elapsed only'
    Assert ($frame.Contains('======----------') -and $frame.Contains('2/5') -and $frame.Contains('11/12')) 'Bars use actual policy limits'
    $view.frames=@{done=12;total=63}
    Assert (((Get-MonitorFrame $view 0).text -join ' ').Contains('12/63 frame')) 'Actual frames'
    $view.stages=@(Get-MonitorStages $status @{stage='GENERATING_VOICE';status='RUNNING'} $null $null $false)
    $view.audio=@{done=2;total=7}
    Assert (((Get-MonitorFrame $view 0).text -join ' ').Contains('2/7 WAV')) 'Actual WAV count'
    $status.active=$false
    Assert (((Get-MonitorFrame $view 0).text -join ' ').Contains('ĐANG CHỜ')) 'Waiting state'
    $view.blocker='INVENTORY_FULL'
    Assert (((Get-MonitorFrame $view 0).text -join ' ') -match 'BỊ CHẶN.*Kho đã đầy.*INVENTORY_FULL') 'Localized blocker and code'
    $view.blocker='AI_PROVIDER_COOLDOWN';$view.retry=$now.AddSeconds(60);$view.continuing=$true
    $frame=(Get-MonitorFrame $view 0).text -join ' '
    Assert ($frame -match 'giới hạn tốc độ.*AI_PROVIDER_COOLDOWN.*03:01:00.*tiếp tục từ bộ dữ liệu đã thu thập') 'Cooldown deadline and saved continuation'
    $view.online=$false
    Assert (((Get-MonitorFrame $view 0).text -join ' ').Contains('ĐÃ DỪNG')) 'Stopped state'
    $view.started=$now.AddHours(-2)
    Assert (((Get-MonitorFrame $view 0).text -join ' ').Contains('MẤT KẾT NỐI')) 'Owned backend but no API'
    Assert ((Get-MonitorKeyAction 'HOME' 'I') -eq 'I' -and (Get-MonitorKeyAction 'R' 'R') -eq 'HOME' -and (Get-MonitorKeyAction 'L' 'Q') -eq 'QUIT') 'Read-only hotkeys'

    [IO.File]::WriteAllLines($ledgerPath,[string[]]@(
        '{"ledgerId":"a","status":"PENDING","at":"2026-12-15T03:01:00+07:00"}',
        '{"ledgerId":"a","status":"SUCCEEDED","usage":{"totalTokens":150,"estimatedCostUsd":0.001}}',
        '{"ledgerId":"b","status":"PENDING","productionDayKey":"2026-12-15"}'
    ))
    $budget=Get-MonitorLedger $root '2026-12-14' @{enabled=$true;start='23:00';end='07:00'}
    Assert ($budget.requests -eq 1 -and $budget.tokens -eq 150 -and $budget.cost -eq 0.001) 'Overnight ledger scope'
    $budget=Get-MonitorLedger $root '2026-12-15' @{enabled=$true;start='23:00';end='07:00'}
    Assert ($budget.requests -eq 1 -and $null -eq $budget.tokens -and $null -eq $budget.cost) 'In-flight usage stays unknown'
    Assert ($null -eq (Read-MonitorConnection @{port=80} 0 'status')) 'Reject invalid owned listener port'
    Assert ($null -eq (Read-MonitorConnection @{port=14000} 15000 'status')) 'Respect explicit port'
    Assert ($null -eq (Read-MonitorConnection @{port=14000} 14000 'stop')) 'Reject mutation route'
    'PASS: checklist, counters, lifecycle, hotkeys, ledger and loopback guard'
} finally {
    if([IO.File]::Exists($ledgerPath)){[IO.File]::Delete($ledgerPath)}
    [IO.Directory]::Delete($root)
}
