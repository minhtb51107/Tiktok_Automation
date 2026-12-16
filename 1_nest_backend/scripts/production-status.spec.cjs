const assert=require('node:assert/strict'),path=require('node:path'),http=require('node:http');
const {execFile}=require('node:child_process'),{promisify}=require('node:util');
const env={...process.env}; delete env.PSModulePath;
const script=path.join(__dirname,'production-acceptance.ps1');
const calls=[];
const server=http.createServer((req,res)=>{
 calls.push(req.method+' '+req.url);
 if(calls.length===2){res.writeHead(503).end();return;}
 const send=()=>res.writeHead(200,{'content-type':'application/json; charset=utf-8'}).end('{"owned":true,"sequence":'+calls.length+'}');
 if(calls.length===1)setTimeout(send,11000); else send();
});
server.listen(0,'127.0.0.1',async()=>{
 try{
 const ps=[
  '$ErrorActionPreference="Stop"; $token="fixture"; $utf8=[Text.Encoding]::UTF8',
  '$ast=[Management.Automation.Language.Parser]::ParseFile($env:STATUS_SOURCE,[ref]$null,[ref]$null)',
  'foreach($name in "Invoke-JsonApi","Read-ProductionStatus","Test-OwnedLoopbackListener","Get-Owned"){ $def=$ast.Find({param($n) $n -is [Management.Automation.Language.FunctionDefinitionAst] -and $n.Name -eq $name},$true); . ([scriptblock]::Create($def.Extent.Text)) }',
  '$Port='+server.address().port+'; $root="fixture"; $api="http://127.0.0.1:$Port"; $p=Get-Process -Id '+process.pid+'; $s=@{root=$root;port=$Port;pid=$p.Id;started=$p.StartTime.ToUniversalTime().Ticks.ToString()}',
  '$first=Read-ProductionStatus $s; $second=Read-ProductionStatus $s; if($first.sequence -ne 1 -or $second.sequence -ne 3){throw "invalid response"}',
  'try { Read-ProductionStatus @{root=$root;port=$Port;pid=2147483647;started=$s.started}; throw "missing exit" } catch { if($_.Exception.Message -ne "BACKEND_EXITED_OR_OWNERSHIP_LOST"){throw} }',
  '"PASS: 11-second GET, HTTP 503 recovery, alive process, confirmed missing PID"'
 ].join('; ');
 const {stdout}=await promisify(execFile)('powershell.exe',['-NoProfile','-EncodedCommand',Buffer.from(ps,'utf16le').toString('base64')],{env:{...env,STATUS_SOURCE:script},timeout:45000});
 assert.deepEqual(calls,['GET /status','GET /status','GET /status']);
 assert(stdout.includes('PASS'));
 console.log(stdout.trim());
 }catch(e){console.error(e.message);process.exitCode=1;}finally{server.close();}
});
