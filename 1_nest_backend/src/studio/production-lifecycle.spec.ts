import { describe, expect, it, jest } from '@jest/globals';
import { interruptedCohort } from '../data-engine/browser-handoff';
import { batchSupplyReady } from '../data-engine/content-discovery';
import { ProductPipelineService } from './product-pipeline';
import { snapshotHash } from './render-policy';
import { AutomationService } from './automation.service';
import { productionPowerStatus, withProductionPower } from './production-power';
import { ConversationEngine } from '../data-engine/conversation-engine';
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';
import { existsSync } from 'node:fs';

const interruption=()=>({ownedPids:[12,17],remainingPids:[12],cleanupVerified:false,
  monitorExited:false,monitor:{exitCode:0,exitSignal:null},
  timing:{maxNativeGapMs:2049223,cleanupStartedAt:'2026-12-25T18:25:54Z',cleanupFinishedAt:'2026-12-25T19:00:05Z'}} as any);

describe('Unattended production lifecycle',()=>{
  it('distinguishes a confirmed monitor exit across a long cleanup gap from a live or unknown monitor',()=>{
    expect(interruptedCohort([interruption()]).ownedPids).toEqual([12,17]);
    for(const patch of [{ownedPids:[]},{remainingPids:[99]},{monitor:{}},{timing:{}},
      {timing:{...interruption().timing,maxNativeGapMs:500}}])
      expect(()=>interruptedCohort([{...interruption(),...patch}])).toThrow('BROWSER_OWNERSHIP_UNVERIFIED');
  });
  it('leaves interrupted probes blocked after restart and journals successful readmission independently',async()=>{
    const state:any={batchId:'incident',status:'BLOCKED',diagnosticReference:'a'.repeat(64)};
    const batch={id:'incident',status:'BLOCKED',browserInfrastructure:{diagnosticReference:state.diagnosticReference},dispatchRequestId:'original'};
    const durable=new Map<string,any>([['browser',state]]);
    const store:any={serialize:async task=>task(),get:async(_,id)=>structuredClone(durable.get(id)),
      put:async(_,id,value)=>durable.set(id,structuredClone(value)),
      list:async()=>[{reservations:[{batchId:'incident',dispatch:{},requestId:'original'}]}]};
    const observe=jest.fn<()=>Promise<any>>().mockRejectedValueOnce(Error('BROWSER_WORKERS_UNVERIFIED'))
      .mockResolvedValue({report:{cleanupVerified:true,monitorExited:true},verifiedAt:'2026-12-26T00:00:00Z',ownedPids:[12]});
    const restart=()=>{
      const service=new AutomationService(store,null,
      {getAuto:async()=>batch,hasActiveAuto:()=>false,inspectInterruptedBrowser:observe} as any,
      {hasHeavyWorker:()=>false,withProductionWorker:async fn=>fn()} as any);
      Object.assign(service,{requireOwner:()=>undefined,policy:async()=>({mode:'BLOCKED'})});
      return service;
    };
    await expect(restart().reprobeBrowser('other')).rejects.toThrow('BROWSER_PROBE_REQUIRES_IDLE_INCIDENT');
    await expect(restart().reprobeBrowser('incident')).rejects.toThrow('BROWSER_WORKERS_UNVERIFIED');
    expect(durable.get('browser').status).toBe('BLOCKED');
    expect(durable.size).toBe(1);
    const cleared=await restart().reprobeBrowser('incident');
    expect(cleared.status).toBe('CLEARED');
    expect(await restart().reprobeBrowser('incident')).toEqual(cleared);
    expect(observe).toHaveBeenCalledTimes(2);
    expect(durable.size).toBe(2);
    expect(await (restart() as any).hasBrowserProof('incident')).toBe(true);
    batch.browserInfrastructure.diagnosticReference='b'.repeat(64);
    expect(await (restart() as any).hasBrowserProof('incident')).toBe(false);
  });
  it('keeps looking with no feasible source; hands off earlier as measured cost rises',()=>{
    const row=(id:string,feasible:boolean)=>({root:{id},acquisition:{supply:{feasible}}} as any);
    expect(batchSupplyReady([row('a',false)],1,120000,200000)).toBe(false);
    expect(batchSupplyReady([row('a',true),row('a',true)],1,20000,200000)).toBe(false);
    expect(batchSupplyReady([row('a',true),row('b',true)],1,20000,200000)).toBe(true);
    expect(batchSupplyReady([row('a',true)],3,120000,200000)).toBe(true);
    expect(batchSupplyReady([row('a',true)],3,45000,65000)).toBe(true);
  });
  it('requires the original author, text and parent graph on an exact saved-source check',()=>{
    const engine=new ConversationEngine({} as any,{execution:'LIVE'} as any);
    const input={root:{id:'ORIGINAL',url:'https://www.threads.com/@one/post/ORIGINAL',
      originalText:'Gốc',author:{handle:'one'},provenance:{observedAt:'2026-12-25T19:00:00Z'}},
      replies:[{id:'RESPONSE',url:'https://www.threads.com/@two/post/RESPONSE',parentId:'ORIGINAL',
        rootId:'ORIGINAL',author:{handle:'two'},originalText:'Bình luận',provenance:{observedAt:'2026-12-25T19:00:00Z'}}]} as any;
    const candidate=structuredClone(input), now=Date.parse('2026-12-27T18:00:00Z');
    Object.assign(engine,{validateCollection:jest.fn()}); // Exercise the extra comparison on already verified projections.
    const verify=(live)=>engine.verifySavedConversation(input,live,now);
    expect(()=>verify(candidate)).toThrow('SAVED_ROOT_CHANGED_OR_EXPIRED');
    for(const row of [candidate.root,...candidate.replies])row.provenance.observedAt=new Date(now-2000).toISOString();
    expect(()=>verify(candidate)).not.toThrow();
    for (const changed of [{originalText:'Nội dung khác'},{parentId:'OTHER'},{author:{handle:'other'}},
      {provenance:{observedAt:new Date(now+1).toISOString()}}]) {
      expect(()=>verify({...candidate,replies:[{...candidate.replies[0],...changed}]})).toThrow('SAVED_REPLY_NOT_RECONFIRMED');
    }
    expect(()=>verify({...candidate,replies:[]})).toThrow('SAVED_REPLY_NOT_RECONFIRMED');
    expect(input.root.provenance.observedAt).toBe('2026-12-25T19:00:00Z');
  });

  it('seals an interrupted source recheck without reacquiring or starting another worker',async()=>{
    const check={status:'STARTED',collectionId:'c',inputHash:'a'.repeat(64),audits:[]};
    const job:any={status:'RUNNING',dispatch:{recovery:{collectionId:'c'}},restartAttempts:1,
      sourceRecheck:check,errors:[]};
    const writes:any[]=[];
    const pipeline:any=Object.create(ProductPipelineService.prototype);
    pipeline.serializeAuto=async fn=>fn();
    pipeline.getAuto=async()=>job;
    pipeline.autoRunning=new Set();
    pipeline.saveAuto=async value=>writes.push(structuredClone(value));
    pipeline.scheduleAuto=jest.fn();
    await pipeline.resumeAuto('saved',true);
    expect(writes).toHaveLength(1);
    expect(writes[0]).toMatchObject({status:'BLOCKED',restartAttempts:1,
      sourceRecheck:{status:'FAILED',reason:'SAVED_SOURCE_RECHECK_INTERRUPTED'},
      browserInfrastructure:{cleanupVerified:false,diagnosticReference:snapshotHash(check)}});
    await expect(pipeline.inspectInterruptedBrowser(job)).rejects.toThrow('BROWSER_AUDIT_INCOMPLETE');
    await pipeline.resumeAuto('saved',true);
    expect(writes).toHaveLength(1);
    expect(pipeline.scheduleAuto).not.toHaveBeenCalled();
  });
  it('keeps a saved permalink cleanup failure visible even when the original batch has been cleared',async()=>{
    const probe:any={status:'CLEARED',batchId:'original',lastFailureAt:'2026-12-25T00:00:00Z'};
    const store:any={get:async()=>probe,put:async()=>undefined};
    const engine:any=new AutomationService(store,{notify:async()=>{}} as any,{} as any,{} as any);
    engine.policy=async()=>({mode:'DISABLED'});
    const check={status:'FAILED',collectionId:'c',audits:[]};
    const batch:any={id:'child',dispatchRequestId:'retry',status:'BLOCKED',completedAt:'2026-12-26T00:00:00Z',
      sourceRecheck:check,dispatch:{recovery:{collectionId:'c',batchId:'original',continuation:true}},
      browserInfrastructure:{cleanupVerified:false,diagnosticReference:snapshotHash(check),
        failureCode:'CONVERSATION_BROWSER_CLEANUP_UNVERIFIED'}};
    const current=await engine.monitorRecovery([{reservations:[{dispatch:{},requestId:'retry'}]}],[batch],new Date(),false);
    expect(current).toMatchObject({status:'BLOCKED',batchId:'child'});
    const inspect=()=>ProductPipelineService.prototype.inspectInterruptedBrowser.call({},batch);
    await expect(inspect()).rejects.toThrow('BROWSER_AUDIT_INCOMPLETE');
    check.audits.push({resources:interruption()});
    await expect(inspect()).rejects.toThrow('BROWSER_AUDIT_INCOMPLETE'); // changed after hash
  });
  it('resumes only the charged collection scope and never another interrupted reservation',async()=>{
    const previous=process.env.STUDIO_AUTOMATION_COLLECTION_BATCH;
    process.env.STUDIO_AUTOMATION_COLLECTION_BATCH='incident';
    const resumeAuto=jest.fn<()=>Promise<any>>();
    try {
      const service:any=new AutomationService({put:async()=>{}} as any,null,
        {hasActiveAuto:()=>false,resumeAuto} as any,{hasHeavyWorker:()=>false} as any);
      service.policy=async()=>({topics:[]});
      const slots=['other','incident'].map(id=>({batchId:id,requestId:'dispatch-'+id,status:'RUNNING',
        dispatch:{recovery:{continuation:true,batchId:id,collectionId:'collection-'+id}}}));
      await service.reconcile({reservations:slots},slots.map(row=>({id:row.batchId,status:'RUNNING',
        dispatchRequestId:row.requestId,dispatch:row.dispatch})),new Date(),true);
      expect(resumeAuto.mock.calls).toEqual([['incident',true]]);
    }finally{
      if(previous===undefined)delete process.env.STUDIO_AUTOMATION_COLLECTION_BATCH;
      else process.env.STUDIO_AUTOMATION_COLLECTION_BATCH=previous;
    }
  });

  const native=process.platform==='win32' && !!process.env.STUDIO_PYTHON && existsSync(process.env.STUDIO_PYTHON) ? it : it.skip;
  native('holds the actual Windows request, renews after a simulated time gap and releases on failure',async()=>{
    const before=Date.now;
    let pid:number;
    await expect(withProductionPower(async()=>{
      const status=productionPowerStatus();
      expect(status.state).toBe('HELD');
      pid=status.pid;
      expect(pid).toBeGreaterThan(0);
      expect(process.kill(pid,0)).toBe(true);
      await expect(withProductionPower(async()=>false,true)).rejects.toThrow('POWER_OWNER_BUSY');
      const now=jest.spyOn(Date,'now').mockImplementation(()=>before()+2049000);
      try {
        for(let i=0;i<40&&!productionPowerStatus().renewals;i++)await new Promise(r=>setTimeout(r,200));
        expect(productionPowerStatus().renewals).toBe(1);
        expect(productionPowerStatus().maximumGapMs).toBeGreaterThan(2000000);
      }finally{now.mockRestore();}
      throw Error('SIMULATED_WORKER_FAILURE');
    },true)).rejects.toThrow('SIMULATED_WORKER_FAILURE');
    expect(productionPowerStatus().state).toBe('IDLE');
    expect(()=>process.kill(pid,0)).toThrow();
  },25000);

  native('fails closed on a currently running PID and leaves its owner untouched',()=>{
    const run=spawnSync(process.env.STUDIO_PYTHON,['-B',join(process.cwd(),'scripts/browser-cleanup-proof.py')],
      {input:JSON.stringify([process.pid])+'\n',encoding:'utf8',timeout:15000});
    expect(run.status).toBe(1);
    expect(process.kill(process.pid,0)).toBe(true);
  });
  it('does not activate the power owner on disabled runtimes',async()=>{
    expect(await withProductionPower(async()=>42,false)).toEqual(42);
  });
});
