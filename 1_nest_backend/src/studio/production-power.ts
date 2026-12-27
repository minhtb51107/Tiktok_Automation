import { spawn } from 'node:child_process';
import * as path from 'node:path';

type PowerStatus = {
  state: 'IDLE'|'ACQUIRING'|'HELD'|'RELEASING'|'FAILED'|'UNSUPPORTED';
  pid?: number;
  acquiredAt?: string;
  releasedAt?: string;
  gapAt?: string;
  renewedAt?: string;
  renewals?: number;
  maximumGapMs?: number;
};
let current: PowerStatus = {state:'IDLE'};
export function productionPowerStatus() { return {...current}; }

// The helper owns the kernel handle. It sees EOF if the backend dies.
export async function withProductionPower<T>(work:()=>Promise<T>, enabled = process.env.STUDIO_AUTOMATION_ENABLED==='1') {
  if (!enabled) return work();
  if (process.platform!=='win32') {
    current={state:'UNSUPPORTED'};
    return work();
  }
  if (!['IDLE','FAILED'].includes(current.state)) throw Error('POWER_OWNER_BUSY');
  const executable=process.env.STUDIO_PYTHON;
  if (!executable) throw Error('POWER_RUNTIME_UNAVAILABLE');
  const helper=spawn(executable,['-B',path.resolve(__dirname,'../../scripts/production-power.py')],{
    windowsHide:true,stdio:['pipe','pipe','ignore'],
    env:{SystemRoot:process.env.SystemRoot,PATH:process.env.PATH,TEMP:process.env.TEMP},
  });
  current={state:'ACQUIRING',pid:helper.pid};
  const lease=current;
  let released=false, ready=false;
  const exit=new Promise<number|null>(resolve=>helper.once('close',resolve));
  helper.stdin.on('error',()=>{});
  const held=new Promise<void>((resolve,reject)=>{
    const timer=setTimeout(()=>reject(Error('POWER_REQUEST_TIMEOUT')),10000);
    const fail=()=>{clearTimeout(timer);lease.state='FAILED';reject(Error('POWER_REQUEST_FAILED'));};
    helper.once('error',fail);
    helper.once('close',()=>{if(!released)fail();});
    let line='';
    helper.stdout.on('data',chunk=>{
      line+=chunk.toString();
      const records=line.split(/\r?\n/);
      line=records.pop()!;
      for(const record of records) {
        if(record==='HELD'){
          clearTimeout(timer);
          if (ready) {
            lease.renewals=(lease.renewals??0)+1;
            lease.renewedAt=new Date().toISOString();
            console.info('PRODUCTION_POWER_RENEWED',helper.pid);
          }
          ready=true;
          released=false;
          if (lease.state!=='RELEASING') lease.state='HELD';
          lease.acquiredAt=new Date().toISOString();
          resolve();
        } else if(record==='RELEASED') released=true;
      }
    });
  });
  let last=Date.now();
  const timer=setInterval(()=>{
    const now=Date.now(),gap=now-last;
    if (gap>=10000) {
      lease.gapAt=new Date(now).toISOString();
      lease.maximumGapMs=Math.max(lease.maximumGapMs??0,gap);
      if(lease.state==='HELD' && helper.stdin.writable){
        lease.state='ACQUIRING';
        helper.stdin.write('R');
      }
    }
    last=now;
  },2000);
  try {
    await held;
    console.info('PRODUCTION_POWER_HELD',helper.pid);
    return await work();
  } finally {
    clearInterval(timer);
    lease.state='RELEASING';
    helper.stdin.end();
    const expired=setTimeout(()=>helper.kill(),5000);
    const code=await exit;
    clearTimeout(expired);
    lease.releasedAt=new Date().toISOString();
    lease.state=code===0&&released&&ready?'IDLE':'FAILED';
    console.info(lease.state==='IDLE'?'PRODUCTION_POWER_RELEASED':'PRODUCTION_POWER_FAILED',helper.pid);
    if(ready&&lease.state==='FAILED')throw Error('POWER_RELEASE_UNVERIFIED');
  }
}
