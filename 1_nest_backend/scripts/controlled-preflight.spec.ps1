# Windows PowerShell 5.1, offline only. No backend, browser, inference or production mutations.
$ErrorActionPreference='Stop'
. (Join-Path $PSScriptRoot 'controlled-preflight.ps1')
$errors=$null
$tree=[Management.Automation.Language.Parser]::ParseFile(
    (Join-Path $PSScriptRoot 'production-acceptance.ps1'),[ref]$null,[ref]$errors)
if($errors.Count){throw 'Invalid launcher syntax'}
foreach($name in 'Get-Owned','Test-IdleOwnedStatus','Stop-IdleOwnedRuntime'){
    $fn=$tree.Find({param($node) $node -is [Management.Automation.Language.FunctionDefinitionAst] -and $node.Name -eq $name},$true)
    if(!$fn){throw "Missing $name"}
    . ([scriptblock]::Create($fn.Extent.Text))
}
function Expect-Blocked([scriptblock]$Operation){
    try { & $Operation } catch { return }
    throw 'Expected preflight to refuse unsafe state.'
}
function Sample($ram,$commit){[pscustomobject]@{availableMiB=$ram;systemCommitAvailableMiB=$commit}}
$series=@(1..5|ForEach-Object {Sample 1300 1792})
if(!(Measure-ControlledHeadroom $series).hostReady){throw 'Valid headroom blocked'}
# Exercise the two real admission decisions in isolation. Never execute launcher Start.
$guards=$tree.FindAll({param($node)
    $node -is [Management.Automation.Language.IfStatementAst] -and
    $node.Clauses[0].Item1.Extent.Text -match '(hostProbe|headroom)\.hostReady'
},$true)
if($guards.Count -ne 2){throw 'Expected a host gate before backend launch and before AUTO.'}
function Test-AdmissionPath($Probe,$Verb){
    $hostProbe=$Probe
    $headroom=$Probe
    $Action=$Verb
    foreach($guard in $guards){
        $expression=$guard.Clauses[0].Item1.Extent.Text
        if(& ([scriptblock]::Create($expression))){$guard.Extent.StartLineNumber}
    }
}
if(@(Test-AdmissionPath (Measure-ControlledHeadroom $series) 'Start').Count){throw 'Valid admission refused'}
foreach($bad in @((Sample 1299 2000),(Sample 1800 1791))){
    $series[2]=$bad
    if((Measure-ControlledHeadroom $series).hostReady){throw 'One low sample must prevent admission'}
    $denied=Measure-ControlledHeadroom $series
    if(@(Test-AdmissionPath $denied 'Start').Count -ne 2){throw 'Start must be blocked at both guards'}
    if(@(Test-AdmissionPath $denied 'Check').Count -ne 1){throw 'Offline status preflight should remain accessible'}
}
Expect-Blocked {Measure-ControlledHeadroom $series[0..3]}
$series[2]=@{}
Expect-Blocked {Measure-ControlledHeadroom $series}
$ok=@{policy=@{mode='DISABLED'};owned=$true;active=$false;heavyWorkerActive=$false}
if(!(Test-IdleOwnedStatus $ok) -or (Get-ControlledStopReason $ok)){throw 'Idle owner not recognized'}
foreach($block in @(@{aiAvailability=@{code='AI_RATE_LIMITED'}},@{infrastructure=@{status='PROBING'}},@{blocker='RESOURCE_GUARD_STOP'})){
    if(!(Get-ControlledStopReason $block)){throw 'Missing controlled stop reason'}
}
$root=$controlledRoot
$port=57374
$state=@{root=$root;port=$port;pid=$PID;started='0'}
if((Get-Owned $state) -or (Get-Owned @{root='foreign';port=$port}) -or (Get-Owned $state 57375)){throw 'Adopted foreign runtime'}
# Replace process lookups only in the cleanup unit test. Never address a real PID.
function Get-Process { [pscustomobject]@{Id=99;ProcessName='node';StartTime=[datetime]::UtcNow} }
if(Get-Owned $state){throw 'Recycled Node PID must not be treated as owned'}
function Get-Owned { @{Id=0} }
function Test-OwnedLoopbackListener { $false }
if(Stop-IdleOwnedRuntime $state $ok){throw 'Unverified owner cleanup'}
function Test-OwnedLoopbackListener { $true }
function Get-OwnedWorkerChildren { 'child' }
function Call-Api { @{status='CLEANUP_PENDING'} }
if(Stop-IdleOwnedRuntime $state $ok){throw 'Unverified worker cleanup'}
foreach($change in @(@{owned=$false},@{active=$true},@{heavyWorkerActive=$true},@{policy=@{mode='ENABLED'}})){
    $busy=$ok.Clone()
    foreach($key in $change.Keys){$busy[$key]=$change[$key]}
    if(Test-IdleOwnedStatus $busy){throw 'Unsafe cleanup permitted'}
}
# Check video identity before inspecting any MP4 or requesting a heavy worker.
$Controlled=$true
$control=@{ids=[Collections.Generic.HashSet[string]]::new([StringComparer]::Ordinal)}
$null=$control.ids.Add('Rendered')
$SourceId='Seed'
$batch=@{discoveryRunId='offline';collected=@{execution='LIVE';discoveredSourceIds=@('Rendered','rendered')};
    results=@(@{status='COMPLETED';selectedSourceIds=@('Rendered')})}
$artifacts=$tree.Find({param($node)
    $node -is [Management.Automation.Language.FunctionDefinitionAst] -and $node.Name -eq 'Get-PilotArtifacts'
},$true)
. ([scriptblock]::Create($artifacts.Extent.Text))
function Get-ValidatedVideo { @{sha256='fixture'} }
Expect-Blocked {Get-PilotArtifacts @($batch) @()}
$batch.results[0].selectedSourceIds=@('rendered')
if(@(Get-PilotArtifacts @($batch) @()).Count -ne 1){throw 'Case-distinct source incorrectly excluded'}
# Checkpoint and ledger files must prevent a fresh run, even with no inventory.
$fixture=Join-Path ([IO.Path]::GetTempPath()) ([guid]::NewGuid().ToString())
$work=Join-Path $fixture 'product-jobs/autonomous'
$record=Join-Path $work 'fixture.json'
$ledger=Join-Path $fixture 'ai-inference-ledger.jsonl'
try {
    $null=New-Item -Type Directory -Path $work -Force
    Assert-ControlledEmpty $fixture
    [IO.File]::WriteAllText($record,'{}')
    Expect-Blocked {Assert-ControlledEmpty $fixture}
    if([IO.File]::ReadAllText($record) -ne '{}'){throw 'Checkpoint changed'}
    [IO.File]::Delete($record)
    [IO.File]::WriteAllText($ledger,'{"status":"PENDING"}')
    Expect-Blocked {Assert-ControlledEmpty $fixture}
    if([IO.File]::ReadAllText($ledger) -ne '{"status":"PENDING"}'){throw 'Ledger changed'}
}finally{
    [IO.File]::Delete($record)
    [IO.File]::Delete($ledger)
    foreach($dir in @($work,(Split-Path $work),$fixture)){
        if([IO.Directory]::Exists($dir)){[IO.Directory]::Delete($dir)}
    }
}
'Admission, controlled stops, ownership and cleanup guards passed.'
