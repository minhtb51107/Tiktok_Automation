import { spawn } from 'node:child_process';
import * as path from 'node:path';
import { probeNativeBrowserMonitor } from './browser-resource-guard';
import type { BrowserResourceReport } from './browser-resource-policy';

export function interruptedCohort(reports: BrowserResourceReport[]) {
  const ids = new Set<number>();
  let maxGapMs = 0;
  for (const r of reports) {
    if (r.cleanupVerified && r.monitorExited && r.remainingPids?.length===0) continue;
    const gap=r.timing?.maxNativeGapMs;
    const owned=r.ownedPids;
    if (!Number.isFinite(gap) || gap<10000 || !owned?.length ||
        !owned.every(id=>Number.isSafeInteger(id)&&id>0) ||
        !Array.isArray(r.remainingPids) || !r.remainingPids.every(id=>owned.includes(id)) ||
        !(r.monitorExited || r.monitor?.exitCode===0 && r.monitor.exitSignal===null) ||
        !r.timing.cleanupStartedAt || !r.timing.cleanupFinishedAt ||
        !(Date.parse(r.timing.cleanupFinishedAt)-Date.parse(r.timing.cleanupStartedAt)>=10000))
      throw Error('BROWSER_OWNERSHIP_UNVERIFIED');
    maxGapMs=Math.max(maxGapMs,gap);
    for (const id of owned) ids.add(id);
  }
  if(!ids.size)throw Error('BROWSER_INCIDENT_UNVERIFIED');
  return {ownedPids:[...ids],maxGapMs};
}

export async function verifyBrowserHandoff(reports: BrowserResourceReport[]) {
  const evidence=interruptedCohort(reports);
  const python=process.env.STUDIO_PYTHON;
  if(!python || process.platform!=='win32')throw Error('BROWSER_PROCESS_CHECK_UNAVAILABLE');
  const verify = () => new Promise<void>((resolve,reject)=>{
    const child=spawn(python,['-B',path.resolve(__dirname,'../../scripts/browser-cleanup-proof.py')],{
      stdio:['pipe','pipe','ignore'],windowsHide:true,timeout:12000,
      env:{SystemRoot:process.env.SystemRoot,PATH:process.env.PATH,LOCALAPPDATA:process.env.LOCALAPPDATA,
        APPDATA:process.env.APPDATA,USERPROFILE:process.env.USERPROFILE},
    });
    let output='';
    child.stdout.on('data',bytes=>{ output+=bytes.toString(); });
    child.stdin.on('error',()=>{});
    child.once('error',()=>reject(Error('BROWSER_PROCESS_CHECK_UNAVAILABLE')));
    child.once('close',code=>code===0&&output.trim()==='OWNED_TREE_ABSENT'
      ?resolve():reject(Error('BROWSER_WORKERS_UNVERIFIED')));
    child.stdin.end(JSON.stringify(evidence.ownedPids)+'\n');
  });
  const result=await probeNativeBrowserMonitor(verify);
  if(!result.healthy)throw Error('BROWSER_NATIVE_PROBE_FAILED');
  return {...evidence,report:result.report,verifiedAt:new Date().toISOString()};
}
