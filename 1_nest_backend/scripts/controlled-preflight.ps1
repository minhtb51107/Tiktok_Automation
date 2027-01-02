$ErrorActionPreference='Stop'
$controlledRoot='D:\TikTokAutomationData\production\controlled-20270102'
$controlledConfig=Join-Path $PSScriptRoot '..\.studio-data\controlled-20270102\onnx.local.json'

function Get-ControlledArchive([string]$Root) {
    # Case-sensitive shortcodes. No source body, assessment, video or ledger
    # is copied into the isolated production directory.
    $excluded=[Collections.Generic.HashSet[string]]::new([StringComparer]::Ordinal)
    $used=[Collections.Generic.HashSet[string]]::new([StringComparer]::Ordinal)
    $totals=@{archives=0;videos=0;collections=0}
    $day=[TimeZoneInfo]::ConvertTimeBySystemTimeZoneId([DateTime]::UtcNow,'SE Asia Standard Time').ToString('yyyy-MM-dd')
    $archiveFolders=@(Get-ChildItem -Directory -LiteralPath (Split-Path $Root) -Force |
        Where-Object { $_.FullName -ne $Root })
    $archiveFolders+=@(Get-Item -LiteralPath (Join-Path $PSScriptRoot '..\.studio-data') -Force)
    foreach($directory in $archiveFolders){
        if($directory.Attributes -band [IO.FileAttributes]::ReparsePoint){throw 'Cannot establish historical deduplication through a junction.'}
        $totals.archives++
        $base=$directory.FullName
        $ledger=Join-Path $base 'ai-inference-ledger.jsonl'
        if(Test-Path -LiteralPath $ledger){
            foreach($line in [io.file]::ReadLines($ledger,[text.encoding]::UTF8)){
                if(!$line.Trim()){continue}
                $event=ConvertFrom-Json -InputObject $line
                if($event.status -eq 'PENDING' -and ($event.productionDayKey -eq $day -or
                    [TimeZoneInfo]::ConvertTimeBySystemTimeZoneId(([DateTimeOffset]$event.at).UtcDateTime,'SE Asia Standard Time').ToString('yyyy-MM-dd') -eq $day)){
                    throw 'External AI usage on this production day requires budget reconciliation.'
                }
            }
        }
        foreach($entry in @('automation/videos','data-engine/thread-collections','product-jobs/autonomous')){
            $folder=Join-Path $base $entry
            if(!(Test-Path -LiteralPath $folder)){continue}
            foreach($file in Get-ChildItem -LiteralPath $folder -File -Filter '*.json'){
                $record=[IO.File]::ReadAllText($file.FullName,[Text.Encoding]::UTF8)|ConvertFrom-Json
                if($entry -eq 'automation/videos'){
                    $id=$record.rootSourceId
                    $totals.videos++
                    if(!$id){throw 'Unidentified archived inventory root'}
                    $null=$used.Add($id)
                }elseif($entry -eq 'data-engine/thread-collections'){
                    $totals.collections++
                    $id=$record.collection.root.id
                    if(!$id){throw 'Unidentified archived conversation'}
                }else{
                    foreach($known in @($record.collected.attemptedRootIds)+@($record.collected.discoveredSourceIds)+@($record.collected.collectedSourceIds)){
                        if($known -and $known -cmatch '^[A-Za-z0-9_-]{1,64}$'){$null=$excluded.Add($known)}
                    }
                    foreach($row in $record.results){
                        if($row.sourceUrl -cmatch '/post/([a-zA-Z0-9_-]{1,64})(?:[/?#]|$)'){$null=$excluded.Add($Matches[1])}
                    }
                    continue
                }
                if($id -cnotmatch '^[a-zA-Z0-9_-]{1,64}$'){throw 'Invalid archive identity'}
                $null=$excluded.Add($id)
            }
        }
    }
    if(!$used.Count -or !$totals.collections -or $excluded.Count -gt 950){throw 'Unverified historical coverage or discovery exclusion overflow'}
    $totals.distinctRendered=$used.Count
    $totals.excluded=$excluded.Count
    @{ids=$excluded;summary=$totals;day=$day}
}

function Test-ControlledHeadroom($Config) {
    $samples=(& $Config.STUDIO_PYTHON -B (Join-Path $PSScriptRoot 'kokoro_memory.py') --series | Out-String)|ConvertFrom-Json
    if($LASTEXITCODE){throw 'Cannot measure host admission.'}
    Measure-ControlledHeadroom $samples
}

function Measure-ControlledHeadroom($Samples) {
    if(@($samples).Count -ne 5 -or @($samples | Where-Object {
        $null -eq $_.availableMiB -or $null -eq $_.systemCommitAvailableMiB
    }).Count){throw 'Incomplete admission series.'}
    $physical=($samples|Measure-Object -Property availableMiB -Minimum).Minimum
    $commit=($samples|Measure-Object -Property systemCommitAvailableMiB -Minimum).Minimum
    [pscustomobject]@{freeMiB=$physical;reserveMiB=$commit;hostReady=($physical -ge 1300 -and $commit -ge 1792)}
}

function Assert-ControlledPolicy($Policy) {
    if($Policy.mode -ne 'DISABLED' -or $Policy.autoPublish -ne $false -or
       $Policy.maxConcurrentHeavyWorkers -ne 1 -or $Policy.renderPreset -ne '1080P60' -or
       $Policy.approvalPolicy -ne 'EXCEPTION_ONLY' -or $Policy.dailyRerenderLimit -ne 0 -or
       $Policy.productionMode -ne 'DAILY_TARGET' -or $Policy.dailyVideoLimit -ne 3 -or
       $Policy.dailyAttemptLimit -ne 15 -or $Policy.dailyDiscoveryLimit -ne 15 -or
       $Policy.dailyAiRequestLimit -ne 60 -or $Policy.schedule.enabled -ne $false -or
       $Policy.discoveryStrategy -ne 'TOPIC_FIRST' -or $Policy.maxPendingVideos -ne 10){
        throw 'CONTROLLED_POLICY_NOT_VERIFIED'
    }
}

function Get-ControlledStopReason($Status) {
    if(($Status.aiRecovery -and !$Status.aiRecovery.probeReady) -or $Status.aiAvailability -or $Status.blocker -match '(?:429|AI_RATE_LIMITED|^AI_PROVIDER_)'){return 'CONTROLLED_AI_COOLDOWN'}
    if($Status.infrastructure.status -in @('BLOCKED','NEEDS_PROBE','COOLDOWN','PROBING','VERIFYING','CLEANUP_PENDING')){return 'CONTROLLED_INFRASTRUCTURE_STOP'}
    if($Status.blocker -match 'CLEANUP_UNVERIFIED|RESOURCE_GUARD_STOP|ACCESS_DENIED|ACCESS_BLOCKED|LOGIN_REQUIRED|CAPTCHA'){return 'CONTROLLED_GUARD_STOP'}
}

function Assert-ControlledAssets($Cfg){
    if ($Cfg.STUDIO_KOKORO_BACKEND -cne 'onnx' -or $Cfg.STUDIO_KOKORO_THREADS -cne '1' -or
        $Cfg.STUDIO_KOKORO_CHUNK_LIMIT -cne '145' -or $Cfg.STUDIO_TTS_DEVICE -cne 'cpu') { throw 'Wrong controlled ONNX profile.' }
    $graph=$Cfg.STUDIO_KOKORO_ONNX_DIR
    $identity=[IO.File]::ReadAllText("$graph/identity.json")|ConvertFrom-Json
    if($identity.sampleRate -ne 24000 -or $identity.voice -notmatch '^[a-z0-9_]+$'){throw 'Invalid graph identity'}
    $files=@{
        model="$graph/voice.onnx"; weights="$graph/weights.bin"; array="$graph/$($identity.voice).npy"
        source=$Cfg.STUDIO_KOKORO_MODEL;config=$Cfg.STUDIO_KOKORO_CONFIG;pack=(Join-Path $Cfg.STUDIO_KOKORO_VOICE_DIR "$($identity.voice).pt")
    }
    foreach($key in $files.Keys){
        if ((Get-FileHash -LiteralPath $files[$key] -Algorithm SHA256).Hash -ne $identity.$key){throw "Runtime identity mismatch: $key"}
    }
    $adapter=[IO.File]::ReadAllText((Join-Path $PSScriptRoot 'kokoro_onnx.py'))
    if(!$adapter.Contains("enable_cpu_mem_arena=cfg.get('arena',False)")){throw 'Unverified arena profile'}
    $profileSource=[IO.File]::ReadAllText((Join-Path $PSScriptRoot '../src/studio/tts-resource-policy.ts'))
    if(!$profileSource.Contains('stopMiB:256,commitStopMiB:512') -or !$profileSource.Contains("stopMiB+(phase==='COLD'?544:512)")){
        throw 'Unexpected resource policy'
    }
}

function Assert-ControlledEmpty([string]$Root) {
    foreach($name in 'automation/days','automation/videos','automation/reviews','product-jobs/autonomous','data-engine/thread-collections','renders','audio'){
        $base=Join-Path $Root $name
        if((Test-Path -LiteralPath $base) -and @(Get-ChildItem -LiteralPath $base -Force).Count){
            throw 'Fresh-run root already contains work. Preserve and inspect the checkpoint.'
        }
    }
    $ledger=Join-Path $Root 'ai-inference-ledger.jsonl'
    if((Test-Path -LiteralPath $ledger) -and (Get-Item -LiteralPath $ledger).Length){throw 'Historical usage present. Do not reset.'}
}
