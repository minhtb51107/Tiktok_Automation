# Execute the actual report functions without starting a backend or a worker.
param([Parameter(Mandatory)][string]$DataRoot)
$ErrorActionPreference='Stop'
$root=(Resolve-Path -LiteralPath $DataRoot).Path
$utf8=[Text.UTF8Encoding]::new($false,$true)
$tokens=$null
$errors=$null
$tree=[System.Management.Automation.Language.Parser]::ParseFile(
  (Join-Path $PSScriptRoot 'production-acceptance.ps1'),[ref]$tokens,[ref]$errors)
if($errors.Count){throw "PowerShell parser failed"}
foreach($name in @('Read-Json','Get-ValidatedVideo','Get-PilotArtifacts')) {
    $fn=$tree.Find({param($it) $it -is [System.Management.Automation.Language.FunctionDefinitionAst] -and $it.Name -eq $name},$true)
    if(!$fn){throw "Missing $name"}
    . ([scriptblock]::Create($fn.Extent.Text))
}
$scopedRecovery=$true
$priorJob=$null
$final=@{artifactFailures=@()}
$catalog=@(Get-ChildItem "$root/automation/videos/*.json" | ForEach-Object { Read-Json $_.FullName })
$found=0
foreach($file in Get-ChildItem "$root/product-jobs/autonomous/*.json") {
    $batch=Read-Json $file.FullName
    $ResumeEditorialBatch=$batch.id
    foreach($ok in @($batch.results | Where-Object {$_.status -eq 'COMPLETED' -and $_.editorialRecovery.outcome -eq 'RENDER_CHECKED'})){
        if(!(Test-Path -LiteralPath (Join-Path $root "renders/$($ok.sessionId)/$($ok.renderJobId)/video.mp4"))) { continue }
        $priorJob=$null
        $SessionId=$ok.sessionId
        $positive=@(Get-PilotArtifacts @($batch) $catalog)
        if($positive.Count -ne 1 -or $positive[0].renderJobId -ne $ok.renderJobId){throw 'Target must be counted exactly once'}
        $priorJob=$ok.renderJobId
        if(@(Get-PilotArtifacts @($batch) $catalog).Count){throw 'Stale artifact counted'}
        $priorJob=$null
        $SessionId=[guid]::NewGuid().ToString()
        if(@(Get-PilotArtifacts @($batch) $catalog).Count){throw 'Sibling artifact counted'}
        $found++
    }
}
if(!$found -or $final.artifactFailures.Count){throw 'Real inventory fixture unavailable or invalid'}
"Scope checks passed for $found real artifacts."
