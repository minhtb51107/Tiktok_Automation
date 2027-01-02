# Run in a regular Windows PowerShell window, independently of any IDE.
[CmdletBinding()]
param(
    [Parameter(Mandatory)][ValidateSet('Start','Status','Stop','Check','CheckPort','Inventory','Approve','Archive','Reject','RejectReview','Monitor','Configure','Produce','RetryAI')][string]$Action,
    [string]$DataRoot = (Join-Path $env:TEMP 'production-auto-v121-saved-FAEjyj'),
    [string]$BatchId = '97ce64ca-8ee6-4cde-92e1-741130c97587',
    [string]$SessionId = '578a7376-0afc-41be-b032-3b593643d77b',
    [string]$SourceId = 'DYFgbQ2k-FR',
    [ValidateRange(1024,65535)][int]$Port = 57374,
    [string]$RuntimeConfig,
    [switch]$RetryTimeout,
    [switch]$ContinueAdmission,
    [switch]$BatchPilot,
    [switch]$Controlled,
    [switch]$ConfirmHumanListening,
    [switch]$ConfirmLiveBudget,
    [switch]$ReprobeBrowser,
    [string]$ResumeCollections,
    [switch]$Daily,
    [switch]$ConfirmAuthorizedSources,
    [string]$VideoId,
    [string]$ReviewId,
    [int]$ReviewRevision,
    [int]$Version,
    [switch]$ConfirmReject,
    [switch]$MonitorOnce,
    [switch]$MonitorText,
    [string]$ResumeEditorialBatch,
    [switch]$RetryEditorialTts,
    [switch]$RecoverDraftPronunciation,
    [switch]$RecoverDraftMedia,
    [switch]$ProbeDiscovery,
    [ValidateNotNullOrEmpty()][string]$Topics = 'kinh nghi'+[char]0x1EC7+'m '+[char]0x0111+'i l'+[char]0x00E0+'m',
    [ValidateRange(1,100)][int]$VideoTarget = 3,
    [ValidateRange(1,100)][int]$AttemptBudget = 15,
    [ValidateSet('INVENTORY','DAILY_TARGET')][string]$ProductionMode,
    [ValidateSet('CONTENT_FIRST','TOPIC_FIRST')][string]$DiscoveryStrategy,
    [ValidateRange(1,100)][int]$InventoryCapacity,
    [ValidateRange(1,100)][int]$DiscoveryBudget,
    [string]$KeywordPoolFile,
    [ValidateRange(1,720)][int]$PronunciationReviewTtlHours,
    [switch]$UnlimitedDiscovery,
    [switch]$UnlimitedCandidates,
    [ValidateRange(1,100)][int]$AdditionalVideos = 1,
    [ValidateRange(1,120)][int]$AiRequestBudget = 120,
    [switch]$UseSchedule,
    [ValidatePattern('^(?:[01]\d|2[0-3]):[0-5]\d$')][string]$ScheduleStart = '23:00',
    [ValidatePattern('^(?:[01]\d|2[0-3]):[0-5]\d$')][string]$ScheduleEnd = '07:00',
    [ValidateRange(1,1440)][int]$MaxRunMinutes = 180,
    [string]$ItemId = '5ffe9fd3-06e0-44a7-bea2-4a9ceebc164f'
)
$ErrorActionPreference = 'Stop'
if (!$Controlled -and $Action -in @('Start','Check','Configure','Produce','RetryAI') -and
    [IO.Path]::GetFileName([IO.Path]::GetFullPath($DataRoot).TrimEnd([char[]]"\\/")) -eq 'controlled-20270102'){
    throw 'This dedicated pilot requires the scoped -Controlled entry point.'
}
if ($Controlled) {
    . (Join-Path $PSScriptRoot 'controlled-preflight.ps1')
    $DataRoot=$controlledRoot
    $RuntimeConfig=$controlledConfig
    $BatchPilot=[switch]$true
    $PSBoundParameters['DataRoot']=$DataRoot
    $PSBoundParameters['BatchPilot']=$BatchPilot
    if($Action -notin @('Check','Start','Status','Stop','Monitor','Inventory') -or
       $Daily -or $ProbeDiscovery -or $ReprobeBrowser -or $ResumeEditorialBatch -or $ResumeCollections -or
       $RetryEditorialTts -or $RecoverDraftPronunciation -or $RecoverDraftMedia -or $ContinueAdmission -or $RetryTimeout){
        throw 'Controlled production accepts only a fresh bounded pilot or read-only monitoring and drain.'
    }
    if($Action -in @('Start','Check')){
        if($Action -eq 'Start' -and !($ConfirmHumanListening -and $ConfirmAuthorizedSources -and $ConfirmLiveBudget)){
            throw 'HOLD: confirm human listening, authorized sources and bounded live spend before Start.'
        }
        if(!(Test-Path -LiteralPath (Join-Path $DataRoot '.standalone-batch-pilot-v1') -PathType Leaf)){
            throw 'Initialize the dedicated empty controlled root and verified local profile first.'
        }
        $controlledProfile=[IO.File]::ReadAllText($RuntimeConfig)|ConvertFrom-Json
        Assert-ControlledEmpty $DataRoot
        $policyFile=Join-Path $DataRoot 'automation/policy.json'
        if(Test-Path -LiteralPath $policyFile){
            $disabled=[IO.File]::ReadAllText($policyFile)|ConvertFrom-Json
            if($disabled.mode -ne 'DISABLED' -or $disabled.autoPublish -ne $false){throw 'Controlled policy must be disabled before preflight.'}
        }elseif($Action -eq 'Start'){throw 'Check the controlled root first.'}
        $control=Get-ControlledArchive $DataRoot
        if(!$PSBoundParameters.ContainsKey('SourceId')){$SourceId=@($control.ids|Sort-Object -CaseSensitive)[0]}
        if(!$control.ids.Contains($SourceId)){throw 'Controlled pilot requires an archived exclusion anchor.'}
        $control.summary.excluded=$control.ids.Count
        Assert-ControlledAssets $controlledProfile
        $hostProbe=Test-ControlledHeadroom $controlledProfile
        if($Action -eq 'Start' -and !$hostProbe.hostReady){throw 'Controlled acceptance requires sustained 1300 MiB RAM and 1792 MiB available commit.'}
        $VideoTarget=3; $AttemptBudget=15; $DiscoveryBudget=15; $AiRequestBudget=60; $MaxRunMinutes=180
        $UseSchedule=[switch]$false
        $Topics=('["kinh nghi\u1ec7m \u0111i l\u00e0m","c\u00f4ng vi\u1ec7c","ph\u1ecfng v\u1ea5n","th\u1ef1c t\u1eadp"]'|ConvertFrom-Json) -join ','
        $DiscoveryStrategy='TOPIC_FIRST'
    }
}
function Assert-LoopbackPort([int]$Number) {
    # Use the same executable, address and TCP bind as the backend. A Windows
    # excluded port can reject a bind even when there is no listening process.
    $node = (Get-Command node.exe -ErrorAction Stop).Source
    $probe = 'const s=require("node:net").createServer(); s.once("error",e=>{console.log(e.code);process.exitCode=1}); s.listen(Number(process.argv[2]),"127.0.0.1",()=>s.close());'
    $result = @($probe | & $node - $Number)
    if ($LASTEXITCODE -ne 0) {
        $reason = switch ($result | Select-Object -Last 1) {
            'EACCES' { 'EACCES (binding denied; Windows may reserve this port)' }
            'EADDRINUSE' { 'EADDRINUSE (already in use)' }
            default { 'BIND_PROBE_FAILED' }
        }
        throw "Cannot bind 127.0.0.1:${Number}: $reason. Select an available port with -Port."
    }
}
function Get-BackendBindFailure([string]$Run) {
    foreach ($name in 'backend.stderr.log','backend.stdout.log') {
        $log = Join-Path $Run $name
        if (!(Test-Path -LiteralPath $log)) { continue }
        $match = [regex]::Match(((Get-Content -LiteralPath $log -Tail 60) -join "`n"), '\blisten\s+(EACCES|EADDRINUSE)\b')
        if ($match.Success) { return $match.Groups[1].Value }
    }
}
function Test-OwnedLoopbackListener([int]$Number,[int]$ProcessId) {
    return @(Get-NetTCPConnection -State Listen -LocalPort $Number -ErrorAction SilentlyContinue |
        Where-Object { $_.LocalAddress -eq '127.0.0.1' -and $_.OwningProcess -eq $ProcessId }).Count -gt 0
}
if ($Action -eq 'CheckPort') {
    Assert-LoopbackPort $Port
    Write-Output "Loopback port 127.0.0.1:$Port is bindable."
    return
}
$inventoryAction=$Action -in @('Inventory','Approve','Archive','Reject')
$policyAction=$Action -in @('Configure','Produce','RetryAI','RejectReview')
$policyPatch=@{}
if ($policyAction) {
    foreach($field in @{
        VideoTarget='dailyVideoLimit';AttemptBudget='dailyAttemptLimit';ProductionMode='productionMode';DiscoveryStrategy='discoveryStrategy'
        InventoryCapacity='maxPendingVideos';DiscoveryBudget='dailyDiscoveryLimit';PronunciationReviewTtlHours='pronunciationReviewTtlHours'
    }.GetEnumerator()) {
        if($PSBoundParameters.ContainsKey($field.Key)){$policyPatch[$field.Value]=$PSBoundParameters[$field.Key]}
    }
    if($KeywordPoolFile){
        $poolJson=[IO.File]::ReadAllText((Resolve-Path -LiteralPath $KeywordPoolFile).Path,[Text.Encoding]::UTF8)
        if(!$poolJson.TrimStart().StartsWith('[')){throw 'KeywordPoolFile must contain a JSON array.'}
        $parsedPool=ConvertFrom-Json -InputObject $poolJson
        $policyPatch.keywordPool=@(foreach($entry in $parsedPool){
            if($null -eq $entry){throw 'KeywordPoolFile entries must be keyword objects.'}
            $entry
        })
    }
    if($UnlimitedDiscovery){
        if($PSBoundParameters.ContainsKey('DiscoveryBudget')){throw 'Choose DiscoveryBudget or UnlimitedDiscovery.'}
        $policyPatch.dailyDiscoveryLimit=$null
    }
    if($UnlimitedCandidates){
        if($PSBoundParameters.ContainsKey('AttemptBudget')){throw 'Choose AttemptBudget or UnlimitedCandidates.'}
        $policyPatch.dailyAttemptLimit=$null
    }
    if ($Action -eq 'Configure' -and !$policyPatch.Count) { throw 'Provide at least one policy option to Configure.' }
}
if ($Action -eq 'Monitor' -and !$PSBoundParameters.ContainsKey('DataRoot')) { throw 'Monitor requires an explicit existing DataRoot.' }
if ($Action -eq 'Reject' -and !$ConfirmReject) { throw 'Review the video and pass -ConfirmReject to reject the exact version.' }
if ($Action -eq 'RejectReview' -and (!$ConfirmReject -or $ReviewRevision -lt 1 -or $ReviewId -notmatch '^[a-f0-9]{12,64}$')) {
    throw 'Supply the exact ReviewId, ReviewRevision and ConfirmReject.'
}
if (($ReprobeBrowser -or $ResumeCollections) -and (!$BatchPilot -or !$PSBoundParameters.ContainsKey('DataRoot') -or
    $Daily -or $ProbeDiscovery -or $ResumeEditorialBatch -or $RetryTimeout -or $ContinueAdmission -or
    ($ReprobeBrowser -and ($Action -ne 'Check' -or $ResumeCollections -or !$PSBoundParameters.ContainsKey('BatchId'))) -or
    ($ResumeCollections -and ($Action -ne 'Start' -or !$ConfirmAuthorizedSources -or $ResumeCollections -notmatch '^[a-f0-9-]{36}$')))) {
    throw 'Specify BatchPilot, existing DataRoot and either Check -ReprobeBrowser -BatchId or Start -ResumeCollections <batch> -ConfirmAuthorizedSources.'
}
if ($Daily -and (!$ConfirmAuthorizedSources -or !$BatchPilot -or !$PSBoundParameters.ContainsKey('DataRoot') -or
    $Action -ne 'Start' -or $ResumeEditorialBatch -or $ProbeDiscovery -or
    @('Topics','VideoTarget','AttemptBudget','AiRequestBudget','UseSchedule','ScheduleStart','ScheduleEnd','MaxRunMinutes' |
        Where-Object { $PSBoundParameters.ContainsKey($_) }).Count)) {
    throw 'Daily requires Start, BatchPilot, ConfirmAuthorizedSources and an explicit existing DataRoot. It uses the saved production policy.'
}
if (($inventoryAction -or $policyAction) -and (!$BatchPilot -or !$PSBoundParameters.ContainsKey('DataRoot'))) {
    throw 'Inventory and policy commands require BatchPilot and an explicit existing DataRoot.'
}
if (!$Daily -and $BatchPilot -and $Action -in @('Start','Check') -and ($VideoTarget -gt 3 -or $AttemptBudget -gt 15)) {
    throw 'Bounded pilot limits are 3 videos and 15 candidate attempts. Configure an owned Daily runtime for ongoing production.'
}
if ($Action -in @('Approve','Archive','Reject') -and ($VideoId -notmatch '^[a-zA-Z0-9_-]{1,64}$' -or $Version -lt 1)) {
    throw 'Supply VideoId and the exact current Version.'
}
if ($RecoverDraftMedia -and (!$ResumeEditorialBatch -or $RetryEditorialTts -or $RecoverDraftPronunciation -or $Action -ne 'Start' -or
    !$PSBoundParameters.ContainsKey('SessionId') -or $SessionId -notmatch '^[a-f0-9-]{36}$')) {
    throw 'RecoverDraftMedia requires Start, ResumeEditorialBatch and an explicit SessionId.'
}
if ($RecoverDraftPronunciation -and (!$ResumeEditorialBatch -or $RetryEditorialTts -or $Action -ne 'Start' -or
    !$PSBoundParameters.ContainsKey('SessionId') -or $SessionId -notmatch '^[a-f0-9-]{36}$')) {
    throw 'RecoverDraftPronunciation requires Start, ResumeEditorialBatch and an explicit SessionId.'
}
if ($RetryEditorialTts -and (!$ResumeEditorialBatch -or $Action -ne 'Start' -or
    !$PSBoundParameters.ContainsKey('SessionId') -or $SessionId -notmatch '^[a-f0-9-]{36}$')) {
    throw 'RetryEditorialTts requires Start, ResumeEditorialBatch and an explicit SessionId.'
}
if ($ResumeEditorialBatch -and (!$BatchPilot -or $ProbeDiscovery -or $Action -eq 'Check' -or
    !($PSBoundParameters.ContainsKey('DataRoot')) -or $ResumeEditorialBatch -notmatch '^[a-f0-9-]{36}$')) {
    throw 'ResumeEditorialBatch requires BatchPilot and an explicit existing DataRoot.'
}
if ($ProbeDiscovery -and (!$BatchPilot -or $Action -ne 'Check')) { throw 'ProbeDiscovery requires BatchPilot Check.' }
if ($ContinueAdmission -and $RetryTimeout) { throw 'Select one recovery operation.' }
if ($ContinueAdmission -and !$PSBoundParameters.ContainsKey('ItemId')) { $ItemId = '18ff2031-b1c4-4b4d-a72e-3605179b4c99' }
$backend = (Resolve-Path (Join-Path $PSScriptRoot '..')).Path
if ($BatchPilot) {
    if ($ContinueAdmission -or $RetryTimeout) { throw 'BatchPilot uses fresh discovery.' }
    if (!$PSBoundParameters.ContainsKey('DataRoot')) { $DataRoot = Join-Path $env:TEMP 'production-auto-v123-live-pilot-utf8' }
    $DataRoot = [IO.Path]::GetFullPath($DataRoot)
    $failedRoot = Join-Path $env:TEMP 'production-auto-v123-live-pilot'
    if ($Action -in @('Start','Check') -and [string]::Equals($DataRoot.TrimEnd([IO.Path]::DirectorySeparatorChar), $failedRoot, 'OrdinalIgnoreCase')) {
        throw 'Use the new UTF-8 pilot root. The failed pilot is preserved as evidence.'
    }
    if ($ResumeEditorialBatch -and !(Test-Path -LiteralPath (Join-Path $DataRoot "product-jobs/autonomous/$ResumeEditorialBatch.json") -PathType Leaf)) {
        throw 'Saved editorial batch is missing from the requested data root.'
    }
    $marker = Join-Path $DataRoot '.standalone-batch-pilot-v1'
    if ($Daily -and !(Test-Path -LiteralPath (Join-Path $DataRoot 'automation/policy.json') -PathType Leaf)) {
        throw 'Daily requires an existing saved production policy.'
    }
    if ($Action -in @('Start','Check') -and !(Test-Path -LiteralPath $DataRoot)) {
        $null=New-Item -ItemType Directory -Path $DataRoot
    }
    if (!(Test-Path -LiteralPath $DataRoot)) {
        [pscustomobject]@{runtimeOnline=$false; savedPolicy='UNINITIALIZED'; dataRoot=$DataRoot} | ConvertTo-Json
        return
    }
    if ((Get-Item -LiteralPath $DataRoot -Force).Attributes -band [IO.FileAttributes]::ReparsePoint) {
        throw 'BatchPilot data root must be a dedicated directory.'
    }
    if (!(Test-Path -LiteralPath $marker -PathType Leaf)) {
        if ($Action -notin @('Start','Check') -or @(Get-ChildItem -LiteralPath $DataRoot -Force).Count) {
            throw 'BatchPilot requires an empty or previously initialized pilot data root.'
        }
        $null=New-Item -ItemType File -Path $marker
    }
    $pilotPolicy=@{
        topics=@($Topics.Split(',') | ForEach-Object { $_.Trim() } | Where-Object { $_ } | Select-Object -Unique)
        discoveryStrategy=$(if($Action -eq 'Start' -and $DiscoveryStrategy){$DiscoveryStrategy}else{'TOPIC_FIRST'})
        productionMode='DAILY_TARGET'; dailyVideoLimit=$VideoTarget; dailyAttemptLimit=$AttemptBudget; dailyAiRequestLimit=$AiRequestBudget
        schedule=@{enabled=$UseSchedule.IsPresent;start=$ScheduleStart;end=$ScheduleEnd}
        renderPreset='1080P60'; approvalPolicy='EXCEPTION_ONLY'; dailyRerenderLimit=0
    }
    if ($Controlled -or $PSBoundParameters.ContainsKey('DiscoveryBudget')) { $pilotPolicy.dailyDiscoveryLimit=$DiscoveryBudget }
    if (!$pilotPolicy.topics.Count -or $ScheduleStart -eq $ScheduleEnd) { throw 'Invalid pilot topic or schedule.' }
}
$root = (Resolve-Path -LiteralPath $DataRoot).Path
if ([guid]::Parse($BatchId).ToString() -cne $BatchId -or
    [guid]::Parse($ItemId).ToString() -cne $ItemId -or
    [guid]::Parse($SessionId).ToString() -cne $SessionId -or $SourceId -notmatch '^[a-zA-Z0-9_-]+$') {
    throw 'Invalid saved production identifiers.'
}
$batchPath = Join-Path $root "product-jobs/autonomous/$BatchId.json"
$policyPath = Join-Path $root 'automation/policy.json'
$ops = Join-Path $root 'standalone-acceptance'
$statePath = Join-Path $ops 'active.json'
$reportPath = Join-Path $ops 'latest-report.json'
$renderRoot = Join-Path $root "renders/$SessionId"
$api = "http://127.0.0.1:$Port/api/studio/automation"
$utf8 = [System.Text.UTF8Encoding]::new($false,$true)
function Read-Json([string]$Path) { [IO.File]::ReadAllText($Path,$utf8) | ConvertFrom-Json }
function Write-Json([string]$Path, $Value) {
    $tmp = "$Path.$([guid]::NewGuid().ToString('N')).tmp"
    [IO.File]::WriteAllText($tmp, ($Value | ConvertTo-Json -Depth 100), [Text.UTF8Encoding]::new($false))
    if ([IO.File]::Exists($Path)) { [IO.File]::Replace($tmp,$Path,"$Path.previous") } else { [IO.File]::Move($tmp,$Path) }
}
function Get-Owned($State,[int]$ExpectedPort=$Port) {
    if (!$State -or $State.root -ne $root -or [int]$State.port -ne $ExpectedPort) { return $null }
    $p = Get-Process -Id ([int]$State.pid) -ErrorAction SilentlyContinue
    if ($p -and $p.ProcessName -eq 'node' -and $p.StartTime.ToUniversalTime().Ticks.ToString() -eq $State.started) { $p }
}
function Invoke-JsonApi([string]$Uri,[string]$Method,$Body,[int]$TimeoutSec,$RequestEvidence=$null,[switch]$NoRedirect) {
    $params = @{ Uri=$Uri; Method=$Method; Headers=@{Authorization="Bearer $token";Accept='application/json'}; TimeoutSec=$TimeoutSec; UseBasicParsing=$true }
    if($NoRedirect){$params.MaximumRedirection=0}
    if ($null -ne $Body) {
        $params.ContentType='application/json; charset=utf-8'
        $json=$Body | ConvertTo-Json -Depth 12 -Compress
        $params.Body=[System.Text.Encoding]::UTF8.GetBytes($json)
        if ($null -ne $RequestEvidence) {
            $RequestEvidence.topics=($utf8.GetString($params.Body) | ConvertFrom-Json).policy.topics
            $RequestEvidence.byteCount=$params.Body.Length
        }
    }
    $response=Invoke-WebRequest @params
    $json=$utf8.GetString($response.RawContentStream.ToArray()) | ConvertFrom-Json
    if ($null -ne $json.data) { return $json.data }
    $json
}
function Call-Api([string]$Route, [string]$Method = 'GET', $Body = $null, $RequestEvidence = $null, [int]$TimeoutSec = 10) {
    Invoke-JsonApi "$api/$Route" $Method $Body $TimeoutSec $RequestEvidence -NoRedirect
}
function Read-ProductionStatus($State) {
    $delay=1
    do {
        $owner=Get-Owned $State
        if (!$owner) { throw 'BACKEND_EXITED_OR_OWNERSHIP_LOST' }
        try {
            if (!(Test-OwnedLoopbackListener $Port $owner.Id)) { throw 'LOOPBACK_UNAVAILABLE' }
            return Invoke-JsonApi "$api/status" GET $null 20 -NoRedirect
        } catch {
            if (!(Get-Owned $State)) { throw 'BACKEND_EXITED_OR_OWNERSHIP_LOST' }
            Write-Warning "Status temporarily unavailable; backend is still owned. Retrying in $delay seconds."
            Start-Sleep -Seconds $delay
            $delay=[Math]::Min(30,$delay*2)
        }
    } while ($true)
}
function Assert-OrdinalTopics($Expected,$Actual,[string]$Source) {
    if (@($Actual).Count -ne @($Expected).Count) { throw "UTF-8 topic count mismatch in $Source." }
    for ($i=0; $i -lt $Expected.Count; $i++) {
        if (![string]::Equals([string]$Expected[$i],[string]$Actual[$i],'Ordinal')) {
            throw "UTF-8 topic mismatch in $Source at index $i."
        }
    }
}
function Set-VerifiedPilotPolicy($Requested,[int]$Revision) {
    $Requested.keywordPool=@($Requested.topics | ForEach-Object {@{topic=$_;query=$_;enabled=$true}})
    $wire=@{}
    $patched=Call-Api policy PATCH @{requestId=[guid]::NewGuid().ToString();revision=$Revision;policy=$Requested} $wire
    $readBack=Call-Api policy
    $saved=Read-Json $policyPath
    $status=Call-Api status
    if ($patched.mode -ne 'DISABLED' -or $readBack.mode -ne 'DISABLED' -or $saved.mode -ne 'DISABLED' -or
        $status.policy.mode -ne 'DISABLED' -or $status.active -or $patched.revision -ne $readBack.revision -or
        $patched.revision -ne $saved.revision -or $patched.revision -ne $status.policy.revision) {
        throw 'Could not verify the persisted pilot policy with production disabled.'
    }
    Assert-OrdinalTopics $Requested.topics $wire.topics 'UTF-8 request bytes'
    Assert-OrdinalTopics $Requested.topics $patched.topics 'PATCH response'
    Assert-OrdinalTopics $Requested.topics $readBack.topics 'GET policy'
    Assert-OrdinalTopics $Requested.topics $saved.topics 'persisted UTF-8 policy'
    if ($Controlled){Assert-ControlledPolicy $saved}
    if (@($patched.discoveryStrategy,$readBack.discoveryStrategy,$saved.discoveryStrategy,$status.policy.discoveryStrategy |
        Where-Object { $_ -cne $Requested.discoveryStrategy }).Count) { throw 'Persisted discovery strategy mismatch.' }
    if ($Requested.discoveryStrategy -eq 'TOPIC_FIRST') {
        Assert-OrdinalTopics $Requested.topics @($status.discoveryPlan | ForEach-Object { $_.topic }) 'discovery plan'
        if (@($status.discoveryPlan | Where-Object { @($_.keywords).Count -ne 1 }).Count) { throw 'Unexpected initial discovery keyword count.' }
        Assert-OrdinalTopics $Requested.topics @($status.discoveryPlan | ForEach-Object { $_.keywords }) 'discovery keywords'
    }
    @{
        encoding='application/json; charset=utf-8'
        requestedTopics=$Requested.topics; requestTopics=$wire.topics; requestByteCount=$wire.byteCount; patchTopics=$patched.topics; getTopics=$readBack.topics
        persistedTopics=$saved.topics; discoveryPlan=$status.discoveryPlan; revision=$saved.revision
        policySha256=(Get-FileHash -LiteralPath $policyPath -Algorithm SHA256).Hash.ToLowerInvariant()
        mode=$saved.mode; powerShellVersion=$PSVersionTable.PSVersion.ToString()
    }
}
function Request-Drain {
    for ($attempt=0; $attempt -lt 3; $attempt++) {
        $current = Call-Api status
        if ($current.policy.mode -in @('DISABLED','DRAINING')) { return $current }
        try {
            $null=Call-Api stop POST @{ requestId=[guid]::NewGuid().ToString(); revision=$current.policy.revision }
            return (Call-Api status)
        } catch { if ($attempt -eq 2) { throw }; Start-Sleep -Milliseconds 300 }
    }
}
function Test-IdleOwnedStatus($Status) {
    $Status.owned -eq $true -and $Status.active -eq $false -and $Status.heavyWorkerActive -ne $true -and $Status.policy.mode -in @('DISABLED','BLOCKED')
}
function Get-OwnedWorkerChildren([int]$OwnerPid) {
    Get-CimInstance Win32_Process -Filter "ParentProcessId=$OwnerPid" -ErrorAction Stop | Where-Object { $_.Name -ne 'conhost.exe' }
}
function Stop-IdleOwnedRuntime($State,$Status) {
    if (!(Test-IdleOwnedStatus $Status)) { return $false }
    $owner=Get-Owned $State
    if (!$owner) { return $true }
    if (!(Test-OwnedLoopbackListener $Port $owner.Id)) { return $false }
    if (@(Get-OwnedWorkerChildren $owner.Id).Count) {
        try {
            $released=Call-Api 'prepare-shutdown' POST -TimeoutSec 15
            if ($released.status -ne 'WORKERS_RELEASED') { return $false }
        } catch { return $false }
        $Status=Call-Api status -TimeoutSec 5
        if (!(Test-IdleOwnedStatus $Status)) { return $false }
    }
    $owner=Get-Owned $State
    if (!$owner) { return $true }
    if (@(Get-OwnedWorkerChildren $owner.Id).Count -or !(Test-OwnedLoopbackListener $Port $owner.Id)) { return $false }
    try {
        $owner.Kill()
        return $owner.WaitForExit(5000)
    } catch {
        if (!(Get-Owned $State)) { return $true }
        throw
    }
}
function Stop-ProductionRuntime($State) {
    if (!(Get-Owned $State)) { return @{status='ALREADY_STOPPED';api=$null} }
    $deadline=(Get-Date).AddSeconds(45)
    $last=$null
    do {
        $owner=Get-Owned $State
        if (!$owner) { return @{status='STOPPED';api=$null} }
        try {
            if (!(Test-OwnedLoopbackListener $Port $owner.Id)) { throw 'LOOPBACK_UNAVAILABLE' }
            $last=Call-Api status -TimeoutSec 5
            if (!$last.owned) { return @{status='OWNERSHIP_UNVERIFIED';api=$last} }
            if ($last.policy.mode -in @('ENABLED','BLOCKED')) {
                $null=Call-Api stop POST @{requestId=[guid]::NewGuid().ToString();revision=$last.policy.revision} -TimeoutSec 5
                Start-Sleep -Seconds 1
                continue
            }
            if (Stop-IdleOwnedRuntime $State $last) { return @{status='STOPPED';api=$null} }
        } catch {
            $last=$null
        }
        Start-Sleep -Seconds 1
    } while ((Get-Date) -lt $deadline)
    if (!(Get-Owned $State)) { return @{status='STOPPED';api=$null} }
    return @{status=$(if($last){'DRAIN_PENDING'}else{'STOP_STATUS_UNAVAILABLE'});api=$last}
}
function Read-Outcome {
    $batch = Read-Json $batchPath
    $rows = @($batch.results | Where-Object { $_.sessionId -eq $SessionId -and $_.selectedSourceIds[0] -ceq $SourceId })
    if ($batch.id -ne $BatchId -or $rows.Count -ne 1) { throw 'Saved candidate does not match its batch and session.' }
    [pscustomobject]@{ batch=$batch; row=$rows[0] }
}
function Read-VoiceFailure {
    $session=Read-Json (Join-Path $root "$SessionId.json")
    $last=@($session.voiceJobs | Select-Object -Last 1)
    if ($last.Count -eq 1 -and $last[0].status -eq 'ERROR') {
        $job=$last[0]
        $progress=$job.resourceDiagnostics.chunkProgress | Select-Object -Last 1
        [pscustomobject]@{failureCategory=$job.failureCategory; error=$job.error; itemId=$job.itemId;
            failedAt=$job.completedAt; elapsedMs=$job.elapsedMs; completedChunks=$progress.index;
            totalChunks=$progress.total; checkpointReference=$job.checkpointReference}
    }
}
function Get-ValidatedVideo($Outcome,[string]$ExpectedSession=$SessionId,[string]$ExpectedSource=$SourceId,$Inventory=$null) {
    $row = $Outcome.row
    if ($row.status -ne 'COMPLETED' -or $row.artifact.validation -ne 'MACHINE_VALIDATED') { return $null }
    $job = [guid]::Parse([string]$row.renderJobId).ToString()
    $session = [guid]::Parse($ExpectedSession).ToString()
    $folder = Join-Path (Join-Path $root "renders/$session") $job
    $video = Join-Path $folder 'video.mp4'
    $manifest = Read-Json (Join-Path $folder 'manifest.json')
    if ($null -eq $Inventory) { $Inventory=@(Call-Api videos) }
    $matching = @($Inventory | Where-Object { $_.sessionId -eq $session -and $_.rootSourceId -ceq $ExpectedSource })
    $version = @($matching | ForEach-Object { $_.versions } | Where-Object { $_.renderJobId -eq $job })
    $sha = (Get-FileHash -LiteralPath $video -Algorithm SHA256).Hash.ToLowerInvariant()
    if ($manifest.status -ne 'COMPLETED' -or $manifest.preset -ne '1080P60' -or
        $manifest.metrics.executionStrategy -ne 'SPARSE_STATIC' -or $row.artifact.preset -ne '1080P60' -or
        ($Controlled -and ($manifest.publishable -ne $false -or $matching.Count -ne 1 -or $matching[0].reviewStatus -ne 'PENDING')) -or
        $version.Count -ne 1 -or $sha -cne $version[0].sha256 -or $sha -cne $row.artifact.sha256) {
        throw 'The saved MP4 failed standalone acceptance checks.'
    }
    @{ path=$video; renderJobId=$job; sha256=$sha; artifact=$row.artifact; manifest=(Join-Path $folder 'manifest.json') }
}

$scopedRecovery = $RetryEditorialTts -or $RecoverDraftMedia -or $RecoverDraftPronunciation
$priorJob=$null
if ($scopedRecovery) {
    if (@($RetryEditorialTts,$RecoverDraftMedia,$RecoverDraftPronunciation | Where-Object { $_ }).Count -ne 1) { throw 'Choose one saved recovery operation.' }
    $saved=Read-Json (Join-Path $root "product-jobs/autonomous/$ResumeEditorialBatch.json")
    $match=@($saved.results | Where-Object { $_.sessionId -eq $SessionId })
    if ($saved.id -ne $ResumeEditorialBatch -or $match.Count -ne 1) { throw 'Saved candidate identity mismatch.' }
    $priorJob=$match[0].renderJobId
}
function Get-PilotArtifacts($Batches,$Inventory,[switch]$Recovered) {
    $discovered = @($Batches | Where-Object { $_.discoveryRunId -and $_.collected.execution -eq 'LIVE' } | ForEach-Object { $_.collected.discoveredSourceIds })
    $roots=[Collections.Generic.HashSet[string]]::new([StringComparer]::Ordinal)
    $hashes=[Collections.Generic.HashSet[string]]::new([StringComparer]::OrdinalIgnoreCase)
    foreach($batch in $Batches) {
        foreach($row in @($batch.results | Where-Object { $_.status -eq 'COMPLETED' })) {
            $source=$row.selectedSourceIds[0]
            if ($ResumeEditorialBatch) {
                if ($scopedRecovery -and ($row.sessionId -ne $SessionId -or $row.renderJobId -eq $priorJob)) { continue }
                if ($batch.id -ne $ResumeEditorialBatch -or $row.editorialRecovery.outcome -ne 'RENDER_CHECKED') { continue }
            } elseif ($Recovered) {
                if (!$batch.dispatch.recovery -or $batch.dispatch.recovery.sourceUrl -cne $row.sourceUrl) { continue }
            } elseif ($batch.dispatch.recovery -or $source -ceq $SourceId -or $discovered -cnotcontains $source) { continue }
            if ($Controlled -and $control.ids.Contains($source)){throw 'Archived source in controlled inventory.'}
            try {
                $video=Get-ValidatedVideo @{row=$row} $row.sessionId $source $Inventory
                if ($video -and !$roots.Contains($source) -and $hashes.Add($video.sha256)) {
                    $null=$roots.Add($source)
                    $video.sourceId=$source
                    $video.sourceUrl=$row.sourceUrl
                    $video.sessionId=$row.sessionId
                    $video.audioExecution=$row.audioExecution
                    $video.measuredAudioSeconds=$row.measuredSeconds
                    $video.timelineSeconds=$row.timelineSeconds
                    $video.ttsElapsedMs=[long](($row.audioExecution | ForEach-Object { [long]$_.elapsedMs } | Measure-Object -Sum).Sum)
                    $video.renderElapsedMs=$row.artifact.metrics.endToEndMs
                    $video.renderMetrics=$row.artifact.metrics
                    $video
                }
            } catch {
                $final.artifactFailures+=@(@{sourceId=$source;renderJobId=$row.renderJobId;error=$_.Exception.Message})
            }
        }
    }
}

if ($Action -eq 'Monitor') {
    if ((Get-Item -LiteralPath $root).Attributes -band [IO.FileAttributes]::ReparsePoint) { throw 'Monitor data root must be a dedicated directory.' }
    . (Join-Path $PSScriptRoot 'production-monitor.ps1')
    $monitorPort=if($PSBoundParameters.ContainsKey('Port')){$Port}else{0}
    Start-ProductionMonitor $root $statePath $monitorPort $MonitorOnce.IsPresent $MonitorText.IsPresent
    return
}

if ($inventoryAction -or $policyAction -or $Action -in @('Status','Stop')) {
    $state = if (Test-Path -LiteralPath $statePath) { Read-Json $statePath }
    if (($policyAction -or $Action -in @('Status','Stop')) -and $state -and !$PSBoundParameters.ContainsKey('Port') -and $state.port -ge 1024 -and $state.port -le 65535) {
        $Port=[int]$state.port
        $api="http://127.0.0.1:$Port/api/studio/automation"
    }
    $outcome = if (!$BatchPilot) { Read-Outcome }
    $live = $null
    $statusError=$null
    $ownedBackend = Get-Owned $state
    if ($Action -eq 'Stop') {
        if ($state -and $PSBoundParameters.ContainsKey('Port') -and [int]$state.port -ne $Port) {
            throw 'STOP_PORT_DOES_NOT_MATCH_LAUNCHER_STATE'
        }
        if ($ownedBackend) {
            $token = [Net.NetworkCredential]::new('', (ConvertTo-SecureString $state.credential)).Password
        }
        $stopped=Stop-ProductionRuntime $state
        [pscustomobject]@{stopStatus=$stopped.status;backendOwned=[bool](Get-Owned $state);
            runtimeOnline=$(if($stopped.api){$true}elseif(Get-Owned $state){$null}else{$false});api=$stopped.api;dataRoot=$root;logDirectory=$state.logDirectory;report=$reportPath} |
            ConvertTo-Json -Depth 12
        return
    }
    if ($ownedBackend -and (Test-OwnedLoopbackListener $Port $ownedBackend.Id)) {
        $token = [Net.NetworkCredential]::new('', (ConvertTo-SecureString $state.credential)).Password
        if ($Action -eq 'RetryAI') {
            Call-Api 'retry-ai' POST | ConvertTo-Json -Depth 12
            return
        }
        if ($Action -eq 'RejectReview') {
            Call-Api "reviews/$ReviewId/resolve" POST @{
                requestId=[guid]::NewGuid().ToString();revision=$ReviewRevision;decision='REJECT'
            } | ConvertTo-Json -Depth 12
            return
        }
        if ($policyAction) {
            $current=Call-Api policy
            $mutation=@{requestId=[guid]::NewGuid().ToString();revision=$current.revision;policy=$policyPatch}
            if($Action -eq 'Produce'){$mutation.additionalVideos=$AdditionalVideos}
            Call-Api policy PATCH $mutation | ConvertTo-Json -Depth 12
            return
        }
        if ($inventoryAction) {
            if ($Action -eq 'Inventory') { $result=@(Call-Api videos) }
            else {
                $result=Call-Api "videos/$VideoId/$($Action.ToLowerInvariant())" POST @{
                    requestId=[guid]::NewGuid().ToString(); version=$Version
                }
            }
            ConvertTo-Json -InputObject $result -Depth 12
            return
        }
        try { $live = Call-Api status } catch {
            if ($Action -ne 'Status') { throw }
            $statusError='STATUS_TEMPORARILY_UNAVAILABLE'
        }
    }
    if ($Action -eq 'Status' -and $ownedBackend -and !$live) { $statusError='STATUS_TEMPORARILY_UNAVAILABLE' }
    if ($inventoryAction -or $policyAction) { throw 'Inventory and policy commands require the owned backend and the same Windows user and machine that started it.' }
    if ($BatchPilot) {
        $mode=if(Test-Path -LiteralPath $policyPath){(Read-Json $policyPath).mode}else{'DISABLED'}
        [pscustomobject]@{runtimeOnline=($null -ne $live);backendOwned=[bool]$ownedBackend;statusError=$statusError;api=$live;savedPolicy=$mode;dataRoot=$root
            logDirectory=$state.logDirectory;report=$reportPath} | ConvertTo-Json -Depth 12
        return
    }
    [pscustomobject]@{
        runtimeOnline=($null -ne $live); backendOwned=[bool]$ownedBackend; statusError=$statusError; api=$live; savedPolicy=(Read-Json $policyPath).mode
        batchStatus=$outcome.batch.status; stage=$outcome.batch.stage; candidateStatus=$outcome.row.status
        ttsWait=$outcome.batch.ttsWait; timeoutRecovery=$outcome.batch.ttsTimeoutRecovery; admissionContinuation=$outcome.batch.ttsAdmissionContinuation; voiceFailure=(Read-VoiceFailure); renderJobId=$outcome.row.renderJobId; mp4Root=$renderRoot
        logDirectory=$state.logDirectory; report=$reportPath
    } | ConvertTo-Json -Depth 20
    return
}

$null = New-Item -ItemType Directory -Path $ops -Force
$machineLock = [IO.File]::Open((Join-Path $env:TEMP 'tiktok-automation-standalone-production.lock'), 'OpenOrCreate', 'ReadWrite', 'None')
try { $lock = [IO.File]::Open((Join-Path $ops 'launcher.lock'), 'OpenOrCreate', 'ReadWrite', 'None') }
catch { $machineLock.Dispose(); throw }
$worker = $null
$writeReport = $false
$productionMayBeRunning=$false
$shutdownAuthorized=$false
$originalReviewLimit = $null
$final = [ordered]@{ result='ERROR'; startedAt=(Get-Date).ToString('o'); dataRoot=$root; batchId=$BatchId; sessionId=$SessionId; sourceId=$SourceId }
try {
    if (Test-Path -LiteralPath $statePath) {
        $existing=Read-Json $statePath
        if (Get-Owned $existing ([int]$existing.port)) { throw 'An owned backend is already present. Use Status or Stop.' }
    }
    Assert-LoopbackPort $Port
    $outcome = if (!$BatchPilot) { Read-Outcome }
    $policy = if (Test-Path -LiteralPath $policyPath) { Read-Json $policyPath }
    if (!$BatchPilot -and ($policy.mode -notin @('DISABLED','BLOCKED') -or $policy.dailyVideoLimit -ne 1 -or $policy.renderPreset -ne '1080P60')) {
        throw 'Expected the existing one-video 1080P60 policy in DISABLED or BLOCKED mode.'
    }
    $reattach = $BatchPilot -and $policy.mode -in @('ENABLED','DRAINING')
    if ($BatchPilot) {
        if ($reattach -and [string]$policy.collectionScope -cne [string]$ResumeCollections) {
            throw 'An interrupted collection run requires its original -ResumeCollections batch ID.'
        }
        if (($ReprobeBrowser -or $ResumeCollections) -and (($reattach -and !$ResumeCollections) -or $policy.autoPublish -ne $false -or $policy.pilotWindow)) {
            throw 'Scoped checkpoint mode requires an idle, unpublished runtime with its saved daily policy.'
        }
        if ($ResumeCollections -and $policy.mode -eq 'BLOCKED') { throw 'Use Check -ReprobeBrowser before scoped continuation.' }
        if ($Daily -and ($policy.autoPublish -ne $false -or ($policy.discoveryStrategy -eq 'TOPIC_FIRST' -and !$policy.topics.Count))) {
            throw 'Daily requires autoPublish disabled and a topic when using TOPIC_FIRST.'
        }
        if ($Daily -and ($policy.mode -eq 'BLOCKED' -or ($reattach -and $policy.pilotWindow))) {
            throw 'Resolve the existing production blocker or drain the bounded pilot before starting Daily.'
        }
        if ($reattach -and !$Daily -and !$ResumeCollections) {
            if (!$ResumeEditorialBatch -and ($Action -ne 'Start' -or !$policy.pilotWindow -or $pilotPolicy.dailyVideoLimit -ne $policy.dailyVideoLimit -or
                $pilotPolicy.dailyAttemptLimit -ne $policy.dailyAttemptLimit -or $pilotPolicy.dailyAiRequestLimit -ne $policy.dailyAiRequestLimit -or
                $pilotPolicy.schedule.enabled -ne $policy.schedule.enabled -or $ScheduleStart -ne $policy.schedule.start -or
                $ScheduleEnd -ne $policy.schedule.end)) {
                throw 'An interrupted pilot must be resumed with its original configuration.'
            }
            if (!$ResumeEditorialBatch) { Assert-OrdinalTopics $pilotPolicy.topics $policy.topics 'existing pilot configuration' }
        }
        $final.mode=if($Daily){'DAILY'}else{'BATCH_PILOT'}
        if ($ResumeCollections) { $final.savedCollectionBatch=$ResumeCollections; $final.configuration=$policy }
        elseif ($Daily) { $final.configuration=$policy }
        elseif ($ResumeEditorialBatch) { $final.savedEditorialBatch=$ResumeEditorialBatch; $final.configuration=$policy }
        else { $final.configuration=$pilotPolicy }
        $final.Remove('batchId'); $final.Remove('sessionId'); $final.Remove('sourceId')
        $final.artifactFailures=@()
    } elseif ($Action -eq 'Start' -and $ContinueAdmission) {
        $failure=Read-VoiceFailure
        $prior=$outcome.batch.ttsTimeoutRecovery
        if ($outcome.batch.ttsAdmissionContinuation -or $outcome.batch.status -ne 'BLOCKED' -or
            $prior.status -ne 'BLOCKED' -or $prior.blockReason -ne 'RETRY_EXHAUSTED' -or
            $failure.itemId -ne $ItemId -or $failure.error -ne 'RESOURCE_GUARD_STOP: sustained WARM headroom admission denied' -or
            $outcome.row.renderJobId) {
            throw 'The exact saved admission denial is stale, ineligible or already authorized.'
        }
    } elseif ($Action -eq 'Start' -and $RetryTimeout) {
        $failure=Read-VoiceFailure
        if ($outcome.batch.ttsTimeoutRecovery -or $outcome.batch.ttsWait.status -ne 'RESOLVED' -or
            $outcome.batch.ttsWait.retries -ne 1 -or $outcome.row.status -ne 'TTS_FAILED' -or
            $failure.failureCategory -ne 'TIMEOUT' -or $failure.itemId -ne $ItemId -or $outcome.row.renderJobId) {
            throw 'The exact saved timeout is stale, ineligible or already authorized.'
        }
    } elseif ($Action -eq 'Start' -and ($outcome.batch.ttsWait.status -ne 'BLOCKED' -or
        $outcome.batch.ttsWait.blockReason -ne 'ADMISSION_DENIED' -or $outcome.batch.ttsWait.retries -ne 0 -or
        $outcome.row.renderJobId)) { throw 'The exact saved admission checkpoint is not eligible. Use -RetryTimeout for a saved timeout or -ContinueAdmission for the warm admission denial.' }
    $build = Join-Path $backend 'dist/main.js'
    if (!(Test-Path -LiteralPath $build -PathType Leaf)) { throw 'The current backend build is missing.' }
    if (!$RuntimeConfig) { $RuntimeConfig = Join-Path $backend '.studio-data/runtime.local.json' }
    $config = Read-Json $RuntimeConfig
    $allowed = @('STUDIO_PYTHON','STUDIO_KOKORO_SOURCE','STUDIO_KOKORO_MODEL','STUDIO_KOKORO_CONFIG','STUDIO_KOKORO_VOICE_DIR','STUDIO_TTS_DEVICE','STUDIO_KOKORO_BACKEND','STUDIO_KOKORO_ONNX_DIR','STUDIO_KOKORO_CHUNK_LIMIT','STUDIO_KOKORO_THREADS')
    $settings = @{}
    foreach ($property in $config.PSObject.Properties) {
        if ($property.Name -cnotin $allowed -or $property.Value -isnot [string]) { throw 'Invalid local runtime configuration field.' }
        $settings[$property.Name] = $property.Value
    }
    if (!$settings.STUDIO_PYTHON -or !(Test-Path -LiteralPath $settings.STUDIO_PYTHON -PathType Leaf)) { throw 'The configured Python executable is missing.' }
    $token = [guid]::NewGuid().ToString('N') + [guid]::NewGuid().ToString('N')
    $liveEnabled = if ($ResumeEditorialBatch -or $ContinueAdmission -or ($BatchPilot -and $Action -eq 'Check')) {'0'} else {'1'}
    # Saved recovery masks the credential across Windows child-process inheritance.
    if (!$BatchPilot -or $RetryEditorialTts -or $RecoverDraftPronunciation -or $RecoverDraftMedia) { $settings.HUGGINGFACE_API_KEY=' ' }
    $settings += @{
        PORT="$Port"; STUDIO_DATA_ROOT=$root; STUDIO_OPERATOR_ONLY='0'; STUDIO_AUTOMATION_ENABLED='1'
        STUDIO_AUTOMATION_TOKEN=$token; STUDIO_AUTOMATION_DISCORD_ENABLED='0'
        STUDIO_AUTOMATION_EDITORIAL_RESUME_BATCH=$ResumeEditorialBatch
        STUDIO_AUTOMATION_EDITORIAL_TTS_SESSION=$(if($RetryEditorialTts){$SessionId}else{''})
        STUDIO_AUTOMATION_DRAFT_SPEECH_SESSION=$(if($RecoverDraftPronunciation){$SessionId}else{''})
        STUDIO_AUTOMATION_DRAFT_MEDIA_SESSION=$(if($RecoverDraftMedia){$SessionId}else{''})
        STUDIO_AUTOMATION_COLLECTION_BATCH=$(if($ResumeCollections){$ResumeCollections}else{''})
        STUDIO_AUTOMATION_BATCH_PILOT=$(if($BatchPilot -and !$ResumeCollections -and !$ResumeEditorialBatch -and !$Daily){'1'}else{'0'})
        STUDIO_AUTOMATION_PILOT_EXCLUDED_ROOTS=$(if($BatchPilot){$SourceId}else{''})
        HUGGINGFACE_LEDGER_PATH=(Join-Path $root 'ai-inference-ledger.jsonl')
        STUDIO_AUTOMATION_SAVED_BATCH_ID=$(if($ContinueAdmission){$BatchId}else{''})
        STUDIO_PRODUCT_AUTOMATION_LIVE_ENABLED=$liveEnabled
        STUDIO_DATA_QUALITY_LIVE_ENABLED=$(if($ProbeDiscovery){'1'}else{$liveEnabled})
        STUDIO_DATA04_LIVE_ENABLED=$liveEnabled
    }
    if ($Daily -or ($BatchPilot -and !$ResumeEditorialBatch -and !$ResumeCollections)) {
        $settings.STUDIO_DISCOVERY_PROVIDER='THREADS_PUBLIC_BROWSER'
        $final.discoveryProvider=$settings.STUDIO_DISCOVERY_PROVIDER
    }
    if ($Controlled) {
        $settings.STUDIO_AUTOMATION_PILOT_EXCLUDED_ROOTS=$control.ids -join ','
        if($Action -eq 'Check'){$settings.HUGGINGFACE_API_KEY=' '}
        $settings.HUGGINGFACE_REQUEST_BUDGET='60'
        $settings.HUGGINGFACE_TOKEN_BUDGET='122880'
        $settings.HUGGINGFACE_COST_BUDGET_USD='0.50'
        $final.archive=$control.summary
        $final.hostProbe=$hostProbe
        $final.batchPilot=$settings.STUDIO_AUTOMATION_BATCH_PILOT -eq '1'
        $final.excludedRootsSent=@($settings.STUDIO_AUTOMATION_PILOT_EXCLUDED_ROOTS.Split(',')).Count
        if(!$final.batchPilot -or $final.excludedRootsSent -ne $control.ids.Count){throw 'Incomplete controlled exclusion transfer.'}
    }
    $run = Join-Path $ops ('run-' + (Get-Date -Format 'yyyyMMdd-HHmmss') + '-' + [guid]::NewGuid().ToString('N').Substring(0,8))
    $null = New-Item -ItemType Directory -Path $run
    $writeReport = $true
    $savedEnv = @{}
    try {
        foreach ($key in $settings.Keys) {
            $savedEnv[$key] = [Environment]::GetEnvironmentVariable($key, 'Process')
            # Win32/Windows PowerShell may delete an empty environment value.
            [Environment]::SetEnvironmentVariable($key, $settings[$key], 'Process')
        }
        if ($reattach) { $productionMayBeRunning=$true }
        # Fail before spawning an untracked child when an inherited module path
        # prevents Windows PowerShell from loading its security module.
        $protectedToken=ConvertTo-SecureString $token -AsPlainText -Force | ConvertFrom-SecureString
        $worker = Start-Process -FilePath (Get-Command node.exe -ErrorAction Stop).Source -ArgumentList 'dist/main.js' -WorkingDirectory $backend -WindowStyle Hidden -RedirectStandardOutput (Join-Path $run 'backend.stdout.log') -RedirectStandardError (Join-Path $run 'backend.stderr.log') -PassThru
    } finally {
        foreach ($key in $savedEnv.Keys) { [Environment]::SetEnvironmentVariable($key, $savedEnv[$key], 'Process') }
    }
    $state = @{ root=$root; port=$Port; pid=$worker.Id; started=$worker.StartTime.ToUniversalTime().Ticks.ToString(); logDirectory=$run
        credential=$protectedToken }
    Write-Json $statePath $state
    $final.logDirectory=$run
    $current=$null
    $startupDeadline = (Get-Date).AddMinutes(3)
    while ((Get-Date) -lt $startupDeadline) {
        if ($worker.HasExited) {
            $bindFailure = Get-BackendBindFailure $run
            if ($bindFailure) { throw "Backend bind failed for 127.0.0.1:${Port}: $bindFailure after preflight. Recheck the port or select another with -Port." }
            throw 'Backend exited during launch. Inspect backend logs.'
        }
        if (!(Test-OwnedLoopbackListener $Port $worker.Id)) {
            Start-Sleep -Milliseconds 500
            continue
        }
        try { $current=Call-Api status; break } catch { Start-Sleep -Milliseconds 500 }
    }
    if (!$current.owned -or (!$reattach -and ($current.active -or $current.policy.mode -notin @('DISABLED','BLOCKED')))) {
        throw 'Backend ownership or startup status could not be verified.'
    }
    if (!(Test-OwnedLoopbackListener $Port $worker.Id)) {
        throw 'The loopback listener does not belong to the launched backend.'
    }
    $final.initialStatus=$current
    if ($ReprobeBrowser) {
        $proof=Call-Api 'reprobe-browser' POST @{batchId=$BatchId} -TimeoutSec 40
        if ($proof.status -ne 'CLEARED' -or !$proof.handoff.verifiedAt) { throw 'BROWSER_HANDOFF_UNVERIFIED' }
        $final.handoff=$proof.handoff
        if ($current.policy.mode -eq 'BLOCKED') { $current=Request-Drain }
        $current=Call-Api status
        $final.savedContinuations=$current.savedContinuations
        $final.result='BROWSER_HANDOFF_VERIFIED'
        return
    }
    if (($Daily -or $ResumeCollections) -and !$reattach -and $current.policy.discoveryStrategy -eq 'CONTENT_FIRST' -and
        !$current.sourceAccess.authorizedSearch -and !@($current.sourceAccess.authorizedFeeds | Where-Object { $_ }).Count) {
        $final.result='BLOCKED'
        throw 'CONTENT_FIRST_AUTHORIZED_SOURCE_REQUIRED'
    }
    if ($BatchPilot -and !$ReprobeBrowser) {
        $providerStatus=Invoke-JsonApi "http://127.0.0.1:$Port/api/studio/data/ai/status" 'GET' $null 10
        $final.provider=$providerStatus.config
        if (!$final.provider) { throw 'Could not read the configured Hugging Face provider.' }
        if($Controlled -and ($final.provider.requestBudget -ne 60 -or $final.provider.tokenBudget -ne 122880 -or [decimal]$final.provider.costBudgetUsd -ne 0.5)){
            throw 'Unexpected effective HF limits'
        }
        if ($Action -eq 'Start' -and !$ResumeEditorialBatch -and $final.provider.credential -ne 'present') { throw 'Hugging Face credentials are missing from the local backend configuration.' }
    }
    $initialReport = Call-Api report
    if ($ResumeEditorialBatch -or $ResumeCollections) { $final.aiUsageBefore=$initialReport.inference }
    if (!$BatchPilot -and -not @($initialReport.batches | Where-Object { $_.id -eq $BatchId }).Count) { throw 'The saved batch has no visible reservation.' }
    $measure = & $config.STUDIO_PYTHON -B (Join-Path $PSScriptRoot 'kokoro_memory.py') --series
    if ($LASTEXITCODE -ne 0) { throw 'Native headroom probe failed.' }
    $samples=($measure -join "`n") | ConvertFrom-Json
    if ($samples.Count -ne 5 -or @($samples | Where-Object { $null -eq $_.availableMiB -or $null -eq $_.systemCommitAvailableMiB }).Count) {
        throw 'Native headroom probe did not return five valid samples.'
    }
    $final.preStartMemory=$samples
    if ($Controlled) { $final.backendProbe=Measure-ControlledHeadroom $samples }
    $ram=($samples | Measure-Object -Property availableMiB -Minimum).Minimum
    $commit=($samples | Measure-Object -Property systemCommitAvailableMiB -Minimum).Minimum
    Write-Host "Backend ready. Probe minimums are $ram MiB RAM and $commit MiB commit reserve."
    if ($ContinueAdmission -and $ram -lt 1024) {
        $final.memoryAdvisories=@('LOW_MEMORY_WARNING')
        Write-Warning 'LOW_MEMORY_WARNING: cold physical headroom below 1024 MiB. Scheduler checks mandatory floors.'
    }
    Write-Host "Logs: $run"
    if ($Action -eq 'Check') {
        if ($Controlled) {
            $final.unicodeRoundtrip=Set-VerifiedPilotPolicy $pilotPolicy $current.policy.revision
            Assert-ControlledPolicy (Read-Json $policyPath)
        } elseif ($BatchPilot) {
            $fixtures='["kinh nghi\u1ec7m \u0111i l\u00e0m","c\u00f4ng vi\u1ec7c","h\u1ecdc ti\u1ebfng Anh","l\u1eadp tr\u00ecnh"]' | ConvertFrom-Json
            $checkPolicy=$pilotPolicy.Clone()
            $checkPolicy.topics=@($fixtures)
            $final.unicodeRoundtrip=Set-VerifiedPilotPolicy $checkPolicy $current.policy.revision
            if ($ProbeDiscovery) {
                $query=$final.unicodeRoundtrip.discoveryPlan[0].keywords[0]
                $probe=Invoke-JsonApi "http://127.0.0.1:$Port/api/studio/data/content-quality/searches" 'POST' @{
                    liveApproved=$true; requestId=[guid]::NewGuid().ToString();query=$query;limit=10;maxRunMs=60000
                } 120
                Assert-OrdinalTopics @($query) @($probe.request.query) 'discovery request echo'
                $final.discoveryProbe=@{id=$probe.id;query=$probe.request.query;status=$probe.status;execution=$probe.execution
                    discoveredRoots=@($probe.candidates | Where-Object { $_ }).Count; relevantResults=@($probe.results | Where-Object { $_ }).Count
                    accessOutcomes=@($probe.accessAudits | ForEach-Object { $_.outcome }); errors=$probe.errors; elapsedMs=$probe.elapsedMs}
            }
        }
        $final.result='CHECKED_NO_PRODUCTION'
        return
    }
    if ($worker.HasExited) { throw 'Backend exited before starting production.' }
    if ($BatchPilot) {
        if (!$reattach) {
            $current=Read-ProductionStatus $state
            if ($current.policy.mode -eq 'BLOCKED') { $current=Request-Drain }
            $revision=$current.policy.revision
            if (!$ResumeCollections -and !$ResumeEditorialBatch -and !$Daily) {
                $final.unicodeRoundtrip=Set-VerifiedPilotPolicy $pilotPolicy $revision
                $revision=$final.unicodeRoundtrip.revision
                if ($Controlled) {
                    Assert-ControlledPolicy (Read-Json $policyPath)
                    if ($current.active -or $current.usage.newVideos -or $current.usage.attempts -or $current.usage.aiRequests -or $current.usage.discoveryAttempts -or
                        $current.heavyWorkerActive -or $current.aiAvailability -or $current.aiRecovery) {
                        throw 'Controlled run requires an unused local window and healthy provider status.'
                    }
                    $headroom=$final.backendProbe
                    if(!$headroom.hostReady){throw 'Controlled host headroom unavailable after startup.'}
                }
            }
            $productionMayBeRunning=$true
            try {
                $null=Call-Api start POST @{requestId=[guid]::NewGuid().ToString();revision=$revision}
            } catch {
                $httpStatus=if ($_.Exception.Response) { [int]$_.Exception.Response.StatusCode }
                $mediaIneligible=$RecoverDraftMedia -and $httpStatus -eq 409 -and
                    $_.ErrorDetails.Message -match '"message"\s*:\s*"SAVED_EDITORIAL_RECOVERY_INELIGIBLE"'
                if ($mediaIneligible) { $final.stopReason='SAVED_EDITORIAL_RECOVERY_INELIGIBLE' }
                if ($httpStatus -eq 403 -or $mediaIneligible) {
                    # A rejected mutation starts no work. Re-read the owned runtime before closing it.
                    try { $current=Call-Api status } catch { $current=$null }
                    if (Test-IdleOwnedStatus $current) {
                        $productionMayBeRunning=$false
                        $final.result='BLOCKED'
                    }
                }
                throw
            }
        }
        # After measuring scheduler startup overhead, release our own idle
        # launcher pages once. No system policy or worker working set is touched.
        if ($scopedRecovery -and $settings.STUDIO_KOKORO_BACKEND -eq 'onnx' -and
            $env:OS -eq 'Windows_NT') {
            try {
                if (!('OwnedAcceptanceMemory' -as [type])) {
                    Add-Type 'using System;using System.Runtime.InteropServices;public static class OwnedAcceptanceMemory{[DllImport("psapi.dll")]public static extern bool EmptyWorkingSet(IntPtr handle);}'
                }
                [GC]::Collect()
                $final.launcherReleased=[OwnedAcceptanceMemory]::EmptyWorkingSet([Diagnostics.Process]::GetCurrentProcess().Handle)
            } catch { $final.launcherReleased=$false }
        }
        if ($scopedRecovery) {
            $final.sessionId=$SessionId
            $final.batchId=$ResumeEditorialBatch
        }
        $final.startedProductionAt=(Get-Date).ToString('o')
        $deadline=(Get-Date).AddMinutes($MaxRunMinutes)
        do {
            try { $current=Read-ProductionStatus $state } catch {
                if (!$worker.HasExited -or $_.Exception.Message -ne 'BACKEND_EXITED_OR_OWNERSHIP_LOST' -or
                    (Read-Json $policyPath).mode -ne 'DISABLED') { throw }
                $final.stopReason='OPERATOR_STOPPED'
                $current=$null
                break
            }
            if ($Controlled) {
                $controlledReason=Get-ControlledStopReason $current
                if($controlledReason){$final.stopReason=$controlledReason;break}
            }
            if (!$current.active) {
                if ($current.policy.mode -in @('DISABLED','BLOCKED')) {
                    $final.stopReason=if($current.blocker){$current.blocker}else{$current.policy.mode}
                    break
                }
                if (!$Daily -and $current.blocker -in @('VIDEO_TARGET_REACHED','CANDIDATE_BUDGET_EXHAUSTED','AI_BUDGET_EXHAUSTED',
                    'DISCOVERY_EXHAUSTED','INVENTORY_FULL','AI_COST_TRACKING_UNAVAILABLE','AI_REQUEST_BUDGET_EXCEEDED',
                    'AI_TOKEN_BUDGET_EXCEEDED','AI_COST_BUDGET_EXCEEDED')) { $final.stopReason=$current.blocker; break }
            }
            if (!$Daily -and (Get-Date) -ge $deadline) { $final.stopReason='PILOT_TIME_LIMIT'; break }
            Start-Sleep -Seconds 2
        } while ($true)
        if ($Daily) { $final.result=if($current.policy.mode -eq 'BLOCKED'){'DAILY_BLOCKED'}else{'DAILY_STOPPED'} }
        $shutdownAuthorized=$true
        return
    }
    $unresolved = @($initialReport.batches | Where-Object {
        $pending = if ($_.ttsTimeoutRecovery) { $_.ttsTimeoutRecovery } else { $_.ttsWait }
        $pending -and $pending.status -ne 'RESOLVED'
    })
    if (($ContinueAdmission -and ($unresolved.Count -ne 1 -or $unresolved[0].id -ne $BatchId)) -or
        ($RetryTimeout -and $unresolved.Count -ne 0) -or
        (!$ContinueAdmission -and !$RetryTimeout -and ($unresolved.Count -ne 1 -or $unresolved[0].id -ne $BatchId)) -or
        @($initialReport.batches | Where-Object { $_.status -in @('QUEUED','RUNNING') }).Count) {
        throw 'The requested batch must be the only pending production recovery.'
    }
    # An existing open review fills this temporary cap. The scheduler probes
    # the saved TTS wait before its ordinary discovery capacity check.
    if (!$ContinueAdmission -and -not @(Call-Api reviews | Where-Object { $_.status -eq 'OPEN' }).Count) {
        throw 'The saved pilot must have an open review to keep ordinary discovery closed.'
    }
    $current=Call-Api status
    if (!$ContinueAdmission -and $current.policy.maxPendingReviews -ne 1) {
        $originalReviewLimit=$current.policy.maxPendingReviews
        $null=Call-Api policy PATCH @{requestId=[guid]::NewGuid().ToString();revision=$current.policy.revision;policy=@{maxPendingReviews=1}}
    }
    $final.startedProductionAt=(Get-Date).ToString('o')
    $current=Call-Api status
    $final.startRequestId=[guid]::NewGuid().ToString()
    $start=@{requestId=$final.startRequestId;revision=$current.policy.revision}
    if($ContinueAdmission){
        $start.continueTtsAdmission=@{batchId=$BatchId;sessionId=$SessionId;itemId=$ItemId;failedAt=$failure.failedAt}
    }elseif($RetryTimeout){
        $start.retryTtsTimeout=@{batchId=$BatchId;sessionId=$SessionId;itemId=$ItemId;failedAt=$failure.failedAt}
    }else{$start.retryTtsAdmission=$true}
    $productionMayBeRunning=$true
    $null=Call-Api start POST $start
    $draining=$false
    $deadline=(Get-Date).AddHours(8)
    for ($poll=0; ; $poll++) {
        if ($worker.HasExited) { throw 'Backend exited before settling. Saved checkpoints remain on disk.' }
        $outcome=Read-Outcome
        $wait=if($ContinueAdmission){$outcome.batch.ttsAdmissionContinuation}elseif($RetryTimeout){$outcome.batch.ttsTimeoutRecovery}else{$outcome.batch.ttsWait}
        # Drain immediately after the exact saved retry is admitted. The active
        # retry continues while the scheduler stops accepting other work.
        if (!$draining -and ((!$ContinueAdmission -and $wait.status -in @('RETRYING','RESOLVED')) -or (Get-Date) -gt $deadline)) {
            $null=Request-Drain
            $draining=$true
        }
        if ($poll % 5 -eq 0 -or $wait.status -eq 'BLOCKED') {
            $current=Read-ProductionStatus $state
            if (!$current.active -and $current.policy.mode -in @('BLOCKED','DISABLED')) { break }
        }
        Start-Sleep -Milliseconds 400
    }
    $final.video=Get-ValidatedVideo (Read-Outcome)
    $outcome=Read-Outcome
    $wait=if($ContinueAdmission){$outcome.batch.ttsAdmissionContinuation}elseif($RetryTimeout){$outcome.batch.ttsTimeoutRecovery}else{$outcome.batch.ttsWait}
    $final.audioExecution=$outcome.row.audioExecution
    $final.measuredAudioSeconds=$outcome.row.measuredSeconds
    $final.timelineSeconds=$outcome.row.timelineSeconds
    $final.admission=$wait.admission
    $final.productionFailure=if($final.video){$null}elseif($outcome.row.voiceFailure -and (!$ContinueAdmission -or $outcome.row.voiceFailure.error -ne $wait.previousFailure)){$outcome.row.voiceFailure}elseif($wait.status -eq 'BLOCKED'){
        @{failureCategory=$(if($wait.blockReason){$wait.blockReason}else{'UNKNOWN'});evidence=$wait.admission}
    }elseif(!$ContinueAdmission){Read-VoiceFailure}else{$null}
    if(!$final.video){
        $final.productionWarnings=$outcome.row.warnings
        $final.productionFailureCode=$outcome.row.failureCode
        $final.resourceBlocker=$wait.blockReason
    }
    $final.result=if ($final.video) {'PASS'} elseif ($wait.status -eq 'BLOCKED') {'BLOCKED'} elseif ($outcome.row.status -in @('TTS_FAILED','RENDER_FAILED')) {'FAILED'} else {'STOPPED_WITHOUT_MP4'}
    $shutdownAuthorized=$true
} catch {
    $final.error=$_.Exception.Message
    if ($_.ErrorDetails.Message) {
        try {
            $detail=$_.ErrorDetails.Message | ConvertFrom-Json
            $message=if($detail.error.message){$detail.error.message}else{$detail.message}
            if($message){$final.error=($message -join '; ')}
        } catch {}
    }
    throw
} finally {
    try {
        if ($worker -and !$worker.HasExited -and $productionMayBeRunning -and !$shutdownAuthorized) {
            $final.lastObservedStatus=$current
            Write-Warning 'Monitoring ended while the backend may still be producing. Use Status or explicit Stop to manage it.'
        } elseif ($worker -and !$worker.HasExited -and !$productionMayBeRunning -and (Test-IdleOwnedStatus $current)) {
            $final.finalStatus=$current
            $final.backendStopped=Stop-IdleOwnedRuntime $state $current
        } elseif ($worker -and !$worker.HasExited -and $current.owned) {
            if (!($Daily -and $current.policy.mode -eq 'BLOCKED' -and !$current.active)) {
                $null=Request-Drain
                do {
                    $current=Read-ProductionStatus $state
                    if ($current.active -or $current.policy.mode -ne 'DISABLED') { Start-Sleep -Seconds 2 }
                } while (!$worker.HasExited -and ($current.active -or $current.policy.mode -ne 'DISABLED'))
            }
            if (!$worker.HasExited) {
                if ($null -ne $originalReviewLimit -and $current.policy.maxPendingReviews -eq 1) {
                    $null=Call-Api policy PATCH @{requestId=[guid]::NewGuid().ToString();revision=$current.policy.revision;policy=@{maxPendingReviews=$originalReviewLimit}}
                    $current=Call-Api status
                }
                $final.finalStatus=$current
                try {
                    $final.applicationReport=Call-Api report
                    if ($BatchPilot -and $Action -eq 'Start') {
                        $final.inventory=@(Call-Api videos)
                        $final.reviews=@(Call-Api reviews)
                    }
                } catch {
                    $final.reportStatus='STATUS_TEMPORARILY_UNAVAILABLE'
                } finally {
                    $final.backendStopped=Stop-IdleOwnedRuntime $state $current
                }
            }
        } elseif ($worker -and !$worker.HasExited -and (Get-Owned $state)) {
            # The startup never reached authorized readiness. Check for children before ending it.
            if (!@(Get-OwnedWorkerChildren $worker.Id).Count) {
                try { $worker.Kill(); $final.backendStopped=$worker.WaitForExit(5000) }
                catch { if (Get-Owned $state) { throw } }
            } else {
                Write-Warning 'Startup ended with worker cleanup unverified. The owned backend was preserved.'
            }
        }
    } finally {
        try {
            if ($writeReport) {
                $final.finishedAt=(Get-Date).ToString('o')
                if ($BatchPilot -and $Action -eq 'Start' -and !$Daily) {
                    $batches=@($final.applicationReport.batches)
                    if (!$final.applicationReport) {
                        $batches=@(Get-ChildItem -LiteralPath (Join-Path $root 'product-jobs/autonomous') -Filter '*.json' -File -ErrorAction SilentlyContinue |
                            ForEach-Object { Read-Json $_.FullName })
                        $final.inventory=@(Get-ChildItem -LiteralPath (Join-Path $root 'automation/videos') -Filter '*.json' -File -ErrorAction SilentlyContinue |
                            ForEach-Object { Read-Json $_.FullName })
                        $final.reviews=@(Get-ChildItem -LiteralPath (Join-Path $root 'automation/reviews') -Filter '*.json' -File -ErrorAction SilentlyContinue |
                            ForEach-Object { Read-Json $_.FullName })
                    }
                    if ($ResumeEditorialBatch) {
                        $batches=@($batches | Where-Object { $_.id -eq $ResumeEditorialBatch })
                    } elseif ($ResumeCollections) {
                        $batches=@($batches | Where-Object { $_.dispatch.recovery.batchId -eq $ResumeCollections -and $_.dispatch.recovery.continuation })
                    } elseif ($final.startedProductionAt) {
                        $budgetDay=(Read-Json $policyPath).pilotWindow.dayKey
                        $batches=@($batches | Where-Object { $_.dispatch.dayKey -eq $budgetDay })
                    } else { $batches=@() }
                    $final.batches=$batches
                    if ($scopedRecovery) {
                        $targets=@($batches | ForEach-Object { $_.results } | Where-Object { $_.sessionId -eq $SessionId })
                        if ($targets.Count -ne 1) { throw 'Scoped recovery requires exactly one matching result.' }
                        $final.sourceId=$targets[0].selectedSourceIds[0]
                        $final.candidateStatus=$targets[0].status
                        $final.candidateWarnings=$targets[0].warnings
                        $admission=$batches[0].ttsWait
                        if ($admission.sessionId -eq $SessionId -and $admission.status -eq 'BLOCKED') {
                            $final.resourceBlocker=$admission.blockReason
                            $final.candidateAdmission=$admission.admission
                        }
                    }
                    $final.videos=@(Get-PilotArtifacts $batches $final.inventory)
                    if (!$ResumeEditorialBatch) { $final.recoveredVideos=@(Get-PilotArtifacts $batches $final.inventory -Recovered) }
                    $final.inference=$final.applicationReport.inference
                    if (($ResumeEditorialBatch -or $ResumeCollections) -and $null -ne $final.aiUsageBefore.requests -and $null -ne $final.inference.requests) {
                        $final.newAiRequests=$final.inference.requests-$final.aiUsageBefore.requests
                        $final.cachedAssessmentIds=@($batches | ForEach-Object { $_.results } |
                            Where-Object { $_.editorialRecovery -and $_.assessmentId } |
                            ForEach-Object { $_.assessmentId } | Sort-Object -Unique)
                    }
                    $final.freshDiscoveries=@($batches | Where-Object { $_.discoveryRunId -and $_.collected.execution -eq 'LIVE' } |
                        ForEach-Object { $_.collected.discoveredSourceIds } | Where-Object { $_ -and $_ -cne $SourceId } | Sort-Object -CaseSensitive -Unique).Count
                    $final.collectedRoots=[int](($batches | ForEach-Object { [int]$_.collected.collectedRoots } | Measure-Object -Sum).Sum)
                    $final.collectedReplies=[int](($batches | ForEach-Object { [int]$_.collected.collectedReplies } | Measure-Object -Sum).Sum)
                    $final.rejectedCandidates=@($batches | ForEach-Object { $_.results } |
                        Where-Object { $_ -and $_.status -notin @('COMPLETED','WAITING_HUMAN') })
                    $batchIds=@($batches | ForEach-Object { $_.id })
                    $final.waitingForReview=@($final.reviews | Where-Object { $_.batchId -in $batchIds -and $_.status -eq 'OPEN' -and $_.type -ne 'VIDEO_REVIEW' })
                    if ($ResumeCollections) {
                        $final.checkpointOutcomes=@($batches | ForEach-Object {
                            [pscustomobject]@{batchId=$_.id;collectionId=$_.dispatch.recovery.collectionId;
                                verification=$_.sourceRecheck.status;recheckFailure=$_.sourceRecheck.reason
                                batchStatus=$_.status;result=@($_.results | ForEach-Object {$_.status});errors=$_.errors}
                        })
                        $expected=@($batches | ForEach-Object { $_.results } | Where-Object { $_.status -eq 'COMPLETED' }).Count
                        $pending=@($batches | Where-Object { $_.status -in @('QUEUED','RUNNING','BLOCKED') -or $_.sourceRecheck.status -eq 'STARTED' })
                        $final.result=if($final.error){'ERROR'}
                            elseif ($final.artifactFailures.Count -or $final.recoveredVideos.Count -ne $expected){'CHECKPOINT_ARTIFACT_UNVERIFIED'}
                            elseif ($pending.Count -or $final.stopReason -ne 'SAVED_COLLECTIONS_SETTLED'){'CHECKPOINTS_INTERRUPTED'}
                            else{'CHECKPOINTS_SETTLED'}
                    }
                    elseif ($final.stopReason -eq 'SAVED_EDITORIAL_RECOVERY_INELIGIBLE') { $final.result='RECOVERY_INELIGIBLE' }
                    elseif ($scopedRecovery -and $final.resourceBlocker -and !$final.error) { $final.result='TTS_RESOURCE_BLOCKED' }
                    elseif ($ResumeEditorialBatch -and $final.videos.Count) { $final.result='SAVED_DRAFTS_VALIDATED' }
                    elseif ($Controlled -and $final.videos.Count -eq 3 -and !$final.error -and !$final.artifactFailures.Count -and
                        $final.backendStopped -and $final.stopReason -notmatch '^CONTROLLED_' -and !(Get-ControlledStopReason $final.finalStatus) -and
                        (Read-Json $policyPath).mode -eq 'DISABLED') { $final.result='CONTROLLED_DRAFTS_VALIDATED' }
                    elseif (!$Controlled -and $final.videos.Count -ge 3) { $final.result='PASS' }
                    elseif ($final.videos.Count -or $final.recoveredVideos.Count) { $final.result='PARTIAL' }
                    elseif (!$final.error) { $final.result='NO_VALIDATED_VIDEO' }
                } elseif (!$BatchPilot) { $final.savedOutcome=Read-Outcome }
                Write-Json (Join-Path $run 'report.json') $final
                if ($Action -ne 'Check') { Write-Json $reportPath $final }
                Write-Host "Result: $($final.result)"
                if ($final.productionFailure) { Write-Host "Last voice failure: $($final.productionFailure.failureCategory) - $($final.productionFailure.error)" }
                if ($final.resourceBlocker) { Write-Host "Recovery blocker: $($final.resourceBlocker)" }
                Write-Host "Report: $(Join-Path $run 'report.json')"
                if ($final.video) { Write-Host "MP4: $($final.video.path)" }
                foreach($video in @($final.videos | Where-Object { $_ })) { Write-Host "MP4: $($video.path)" }
                foreach($video in @($final.recoveredVideos | Where-Object { $_ })) { Write-Host "Recovered MP4: $($video.path)" }
            }
        } finally { $lock.Dispose(); $machineLock.Dispose() }
    }
}
