// Stage A. All snapshots and raw text stay outside Git. No startup hooks or provider transports.
const fs = require('node:fs');
const path = require('node:path');
const {createHash, randomUUID} = require('node:crypto');
const {performance} = require('node:perf_hooks');
const {once} = require('node:events');
const assert = require('node:assert/strict');
const [command, location, mode='dev', count='100'] = process.argv.slice(2);
const base = '0567049dc27768b8462b53939ac242ceb17f1bf8';
const dir = path.resolve(location || '');
if (!location || !fs.existsSync(path.join(dir,'corpus','automation','policy.json')) ||
    !fs.existsSync(path.join(dir,'corpus','ai-inference-ledger.jsonl')) ||
    fs.realpathSync(dir).toLowerCase().includes('pilot-20261206')) throw Error('Use an isolated benchmark directory');
const root = path.join(dir,'corpus');
const hash = x => createHash('sha256').update(x).digest('hex');
const read = name => JSON.parse(fs.readFileSync(path.join(root,name),'utf8'));
const names = folder => fs.readdirSync(path.join(root,folder)).filter(x=>x.endsWith('.json')).sort();
const list = folder => names(folder).map(x=>read(folder+'/'+x));
const save = (name,data)=>fs.writeFileSync(path.join(dir,name),JSON.stringify(data,null,2)+'\n',{flag:'wx'});
const manifestFile=path.join(dir,'manifest.json');
const sources='data-engine/thread-collections';
const jobs='product-jobs/autonomous';
const digest=()=>Object.fromEntries(fs.readdirSync(root,{recursive:true}).sort()
  .filter(key=>/\.(json|jsonl)$/.test(key)).map(key=>[key.replaceAll('\\','/'),hash(fs.readFileSync(path.join(root,key)))]));
const viDay=at=>new Date(Date.parse(at)+7*3600000).toISOString().slice(0,10);
const exposed=new Set(['Dd_3GXUE-6x','DPby2c6D3iI','C1ru_T_PyHd','DCVdkfxygL8']);
function split() {
  const cards=list(sources).map(r=>{
    const c=r.collection;
    const rows=[c.root,...c.replies];
    return {key:r.id,day:viDay(c.startedAt),post:hash(c.root.id),text:hash(c.root.originalText.normalize('NFC').replace(/\s+/gu,' ').trim()),
      authors:new Set(rows.map(x=>x.author.handle.toLowerCase()).filter(Boolean)),seen:exposed.has(c.root.id),n:c.replies.length};
  }).sort((a,b)=>a.day.localeCompare(b.day)||a.key.localeCompare(b.key));
  const groups={dev:[],eval:[],gap:[],audit:[],overlap:[]}, seen=new Set(), stats={};
  const ids=c=>['post:'+c.post,'text:'+c.text,...[...c.authors].map(a=>'author:'+a)];
  for(const c of cards.filter(x=>x.day<'2026-12-25'||x.seen))ids(c).forEach(id=>seen.add(id));
  for(const c of cards){
    const group=c.seen?'audit':c.day<='2026-12-20'?'dev':c.day<'2026-12-25'?'gap':ids(c).some(i=>seen.has(i))?'overlap':'eval';
    groups[group].push(c.key);
    stats[group]??={collections:0,replies:0};
    stats[group].collections++;stats[group].replies+=c.n;
  }
  return {groups,stats};
}
const pct=(a,p)=>[...a].sort((x,y)=>x-y)[Math.ceil(a.length*p)-1];
async function poll() {
  const {Test}=require('@nestjs/testing');
  const {AutomationService}=require('../dist/studio/automation.service');
  const {AutomationController}=require('../dist/studio/automation.controller');
  const {AutomationStore}=require('../dist/studio/automation.store');
  const {ProductPipelineService}=require('../dist/studio/product-pipeline');
  const {ContentDiscovery}=require('../dist/data-engine/content-discovery');
  const {ConversationEngine}=require('../dist/data-engine/conversation-engine');
  const data={store:new (require('../dist/data-engine/store').DataStore)()};
  const store=new AutomationStore();
  const pipeline=new ProductPipelineService(null,{engine:new ConversationEngine(data,{})},null,null,
    {engine:new ContentDiscovery(data,{authorizedSearch:()=>true}),collectionEnabled:()=>true},store);
  const service=new AutomationService(store,null,pipeline,{hasHeavyWorker:()=>false});
  const status=service.status.bind(service);
  service.status=async()=>status().catch(error=>{console.error(error.stack);throw error});
  const module=await Test.createTestingModule({controllers:[AutomationController],
    providers:[{provide:AutomationService,useValue:service}]}).compile();
  const app=module.createNestApplication({logger:false});
  const token=randomUUID();
  process.env.STUDIO_AUTOMATION_TOKEN=token;
  await app.listen(0,'127.0.0.1');
  const fileReads=fs.promises.readFile;
  let readCount=0;
  fs.promises.readFile=(...args)=>{readCount++;return fileReads(...args)};
  const samples=[];
  try {
    for(let i=0;i<Number(count);i++){
      readCount=0;
      const start=performance.now();
      const response=await fetch((await app.getUrl())+'/api/studio/automation/status',{headers:{authorization:'Bearer '+token},signal:AbortSignal.timeout(90000)});
      const body=await response.json();
      if(!response.ok)throw Error('status '+response.status);
      samples.push({ms:performance.now()-start,reads:readCount,ready:body.savedContinuations,expired:body.savedPendingVerification});
    }
    const times=samples.map(s=>s.ms);
    console.log(JSON.stringify({n:times.length,first:samples[0],last:samples.at(-1),p50:pct(times,.5),p95:pct(times,.95),max:Math.max(...times)}));
    save('http-'+mode+'.json',samples);
  }finally{fs.promises.readFile=fileReads;await app.close()}
}
async function main(){
  for(const k of Object.keys(process.env))if(/^(STUDIO_|AI_|HF_|HUGGINGFACE_|TINYSEARCH_|DISCORD_)/.test(k))delete process.env[k];
  process.env.STUDIO_DATA_ROOT=root;
  if(command==='freeze'){
    assert.equal(require('node:child_process').execFileSync('git',['rev-parse','HEAD'],{encoding:'utf8'}).trim(),base);
    assert.equal(read('automation/policy.json').mode,'DISABLED');
    const manifest={base,version:1,files:digest(),...split()};
    save('manifest.json',manifest);
    console.log(hash(fs.readFileSync(manifestFile)),manifest.stats);
    return;
  }
  const m=JSON.parse(fs.readFileSync(manifestFile));
  assert.equal(m.base,base);
  if(command==='status'){
    assert.ok(/^[a-z0-9-]+$/.test(mode)&&Number.isInteger(+count)&&+count>0&&+count<=500);
    return poll();
  }
  if(command==='lock'){
    assert.equal(mode,'dev');
    assert.deepEqual(digest(),m.files);
    assert.equal(fs.existsSync(path.join(dir,'eval.json')),false);
    const current={inputs:hash(fs.readFileSync(manifestFile)),implementation:signature(),
      compiledReference:baseDigest(),devScores:hash(fs.readFileSync(path.join(dir,'candidate-dev.json'))),
      reference:hash(fs.readFileSync(path.join(dir,'before.json'))),
      blind:hash(fs.readFileSync(path.join(dir,'blind-eval.json'))),
      heldOut:m.groups.eval.length,baseline:base,protocol:'stage-a/1.0',
      primary:'distinct saved sessions, no pronunciation overrides, fixed speed, same source IDs for speech-only',
      secondary:'collection supply proxy; pre-provider eligibility; candidates are not approvals',
      ablations:['base','speech','rank','joint'],closeUtility:3,reserveUtility:5,spareInspection:12,
      safety:'No semantic acceptance without independent adjudication.'};
    save('lock.json',current);
    console.log('Independent evaluation lock',hash(fs.readFileSync(path.join(dir,'lock.json'))));
    return;
  }
  if(command==='grade'){
    assert.ok(['dev','eval'].includes(mode));
    if(mode==='eval')assertFrozen();
    return grade();
  }
  if(command==='ablate'){
    assert.ok(['dev','eval'].includes(mode));
    if(mode==='eval')assertFrozen();
    return ablate(m);
  }
  if(!['verify','pack','baseline','predict'].includes(command))throw Error('Unknown action');
  if(mode!=='dev'&&mode!=='eval')throw Error('Unknown fold');
  if(command==='verify'){assert.deepEqual(digest(),m.files);console.log('Snapshot verified',Object.keys(m.files).length);return}
  if(command==='pack'||command==='baseline')assert.equal(mode,'dev');
  return replay(m);
}
main().catch(e=>{console.error(e);process.exitCode=1});

function baseDigest(){
  const files=['studio','data-engine'].flatMap(folder=>fs.readdirSync(path.join(dir,'dist-base',folder))
    .filter(f=>f.endsWith('.js')).sort().map(f=>folder+'/'+f));
  return hash(JSON.stringify(files.map(f=>[f,hash(fs.readFileSync(path.join(dir,'dist-base',f)))])));
}
function signature(){
  const entries=['src/studio','src/data-engine','dist/studio','dist/data-engine'].flatMap(folder=>
    fs.readdirSync(folder).sort().filter(x=>!/spec\.ts$/.test(x)&&/\.(js|ts)$/.test(x)).map(x=>folder+'/'+x));
  return hash(JSON.stringify([__filename.split(path.sep).pop(),hash(fs.readFileSync(__filename)),
    ...entries.map(key=>[key,hash(fs.readFileSync(key))])]));
}
function assertFrozen(){
  const privateFile=name=>fs.readFileSync(path.join(dir,name));
  const lock=JSON.parse(privateFile('lock.json'));
  assert.equal(hash(privateFile('lock.json')),count);
  assert.equal(lock.implementation,signature());
  assert.equal(lock.compiledReference,baseDigest());
  assert.equal(lock.devScores,hash(privateFile('candidate-dev.json')));
  assert.equal(lock.reference,hash(privateFile('before.json')));
  assert.equal(lock.inputs,hash(fs.readFileSync(manifestFile)));
  assert.equal(lock.blind,hash(privateFile('blind-eval.json')));
  assert.deepEqual(digest(),JSON.parse(fs.readFileSync(manifestFile)).files);
}

function interval(k,n){
  if(!n)return null;
  const z=1.96,r=k/n,d=1+z*z/n,mid=(r+z*z/(2*n))/d,half=z*Math.sqrt(r*(1-r)/n+z*z/(4*n*n))/d;
  return [k,n,...[r,mid-half,mid+half].map(x=>+(100*x).toFixed(2))];
}
function replay(m){
  const speech=require('../dist/studio/draft-pronunciation');
  const {offlineNormalize}=require('../dist/studio/offline-normalization');
  const {cascadeConversation}=require('../dist/data-engine/content-selection');
  const {durationPlans,assessedReplyDecision}=require('../dist/data-engine/evaluation-router');
  const optimized=require('../dist/studio/product-pipeline').rankNarratablePlans;
  if(!optimized)assert.equal(require('node:child_process').execFileSync('git',['rev-parse','HEAD'],{encoding:'utf8'}).trim(),base);
  if(mode==='eval'){
    assert.ok(optimized);
    assertFrozen();
  }
  const jobsFlat=list(jobs).flatMap(j=>j.results.map(o=>({...o,speed:j.request.speed,batch:j.id})));
  const assessed=list('data-engine/ai-assessments').map(s=>s.assessment);
  const engine=new Map();
  const draftFor=t=>{
    if(engine.has(t))return engine.get(t);
    const spokenText=offlineNormalize({id:'s',revision:0,originalText:t,spokenText:t}).proposedSpokenText;
    const st=speech.draftSpeechEligibility(spokenText);
    const value={eligible:st.eligible,input:st.input,material:st.material};
    engine.set(t,value);return value;
  };
  const freeze=command==='baseline',development=command==='pack';
  if(freeze||development)assert.ok(!optimized&&mode==='dev','Export with the baseline engines only');
  else assert.ok(optimized,'Build the candidate before scoring');
  const write=freeze?'before':mode==='dev'?'candidate-dev':mode;
  const observations=[],drafts=[],sets=[],prompts=[],cases=[],costs=[];
  const days=fs.readFileSync(path.join(root,'ai-inference-ledger.jsonl'),'utf8').trim().split(/\r?\n/).map(x=>JSON.parse(x));
  const usage=new Map(days.filter(e=>e.usage).map(e=>[e.ledgerId,e.usage]));
  const keep=new Set();
  for(const split of freeze||development?Object.keys(m.groups):[mode]){
    for(const key of m.groups[split]){
      const r=read(sources+'/'+key+'.json'),c=r.collection;
      const sourcesHere=[c.root,...c.replies];
      const rows=jobsFlat.filter(h=>h.collectionId===key);
      const thread=hash(c.root.id);
      const order=x=>hash(m.base+key+x);
      const cascade=cascadeConversation(c,c.completedAt,[],{durationPoolLimit:12});
      const speed=rows[0]?.speed||1.3;
      const feasible=durationPlans(cascade.root,cascade.pool,speed,true).length>0;
      const n=c.root.originalText.trim().split(/\s+/u).length;
      const replies=c.root.engagement.replies;
      const collectionMs=Date.parse(c.completedAt)-Date.parse(c.startedAt);
      const before=performance.now();
      for(const [i,row] of sourcesHere.entries()){
        const {eligible,input,material}=draftFor(row.originalText);
        const id=hash(key+':'+row.id);
        observations.push({split,key,id,root:i===0,eligible,warnings:input.warnings.length,blocks:material.length});
        if(development){
          for(const span of [...material,...input.warnings.filter(w=>w.startsWith('REVIEW_NUMBER_CONTEXT:')).flatMap(w=>w.split(': ')[1].split(', ').map(token=>({term:token,start:input.inputText.indexOf(token)})))]){
            cases.push({split,key,id,reviewId:order(row.id+':'+span.start),target:span.term,start:span.start,context:input.inputText,root:c.root.originalText,
              parent:sourcesHere.find(t=>t.id===row.parentId)?.originalText??null});
          }
        }
      }
      const cpuMs=performance.now()-before;
      const entries=assessed.filter(a=>a.collectionId===key);
      const ok=entries.sort((x,y)=>y.candidates.length-x.candidates.length)[0];
      const supply=c.acquisition?.supply?.feasible;
      const exactZero=replies===0&&c.root.engagementFields.replyCount?.status==='AVAILABLE'&&c.root.engagementFields.replyCount.approximate===false;
      const skipped=false; // Discovery uses a two-capture gate in ablate(), not a count-only gate.
      sets.push({split,key,thread,n,replies,exactZero,feasible,supply,collectionMs,cpuMs,skipped,
        verified:c.replies.length,observed:c.observedReplyCount,
        editorial:ok?.candidates.some(x=>assessedReplyDecision(x)==='ACCEPT')??false,assessed:!!ok,
        invoked:[...new Set(rows.flatMap(z=>z.aiLedgerIds||[]))].length});
      const decide=(tree,pool,v,full)=>{
        const plans=durationPlans(tree,pool,v,true);
        return optimized&&full?optimized(plans,tree,pool):plans;
      };
      const clean=plan=>plan&&[cascade.root,...cascade.pool.filter(x=>plan.ids.includes(x.id))].every(y=>draftFor(y.text).eligible);
      if(feasible){
        const plans=decide(cascade.root,cascade.pool,speed,true);
        const scope=optimized?require('../dist/studio/product-pipeline').assessmentScope(plans,new Set(),durationPlans(cascade.root,cascade.pool,speed,true)):new Set();
        if(!optimized)for(const z of plans.slice(0,3)){
          const ids=new Set([...scope,...z.ids]);
          if(ids.size<=8)for(const id of ids)scope.add(id);
        }
        const validated=new Set(entries.flatMap(entry=>entry.candidates.map(c=>c.sourceId)));
        const lead=plans.find(p=>p.ids.every(id=>scope.has(id)));
        const ranked=[...lead.ids,...[...scope].filter(id=>!lead.ids.includes(id))];
        const rankSet=ranked.map(id=>hash(key+':'+id));
        costs.push({split,key,scope:scope.size,first:clean(lead),spares:scope.size-lead.ids.length,
          unseenInCache:[...scope].filter(id=>!validated.has(id)).length,rank:rankSet});
        if(development)prompts.push({split,key,root:c.root.originalText,
          rows:cascade.pool.map(row=>({id:hash(key+':'+row.id),text:row.text,
            parent:sourcesHere.find(x=>x.id===row.parentId)?.originalText??null})).sort((a,b)=>a.id.localeCompare(b.id))});
      }
      for(const record of rows.filter(r=>r.durationPool&&r.sessionId)){
        if(keep.has(record.sessionId))continue;
        keep.add(record.sessionId);
        const projection=record.durationPool,rootRow=projection[0],pool=projection.slice(1);
        const plan=decide(rootRow,pool,record.speed,!record.reviewedChoice)
          .find(x=>x.ids.length===record.selectedSourceIds.length-1&&x.ids.every(id=>record.selectedSourceIds.includes(id)));
        const proposed=optimized&&!record.reviewedChoice?decide(rootRow,pool,record.speed,true)[0]:plan;
        const selected=proposed?[rootRow,...proposed.ids.map(id=>pool.find(x=>x.id===id))]:
          projection.filter(x=>record.selectedSourceIds.includes(x.id));
        const input=selected.map(s=>({id:s.id,spokenText:draftFor(s.text).input.inputText,originalText:s.text}));
        const unresolved=selected.filter(o=>!draftFor(o.text).eligible);
        const group=speech.groupedPronunciationRequest(input);
        const history=record.aiLedgerIds.map(id=>usage.get(id)).filter(Boolean);
        const attempt=record.pronunciation?.protocolAttempts?.at(-1);
        const call=usage.get(attempt?.ledgerId);
        const ledger=[...new Set(record.aiLedgerIds)];
        drafts.push({key,split,id:hash(record.sessionId),thread,baselineSelected:!!plan,
          changed:!!proposed&&proposed.ids.some(id=>!record.selectedSourceIds.includes(id)),
          expected:proposed?.expectedSeconds??plan?.expectedSeconds,
          eligible:!unresolved.length,request:!!group.targets.length,targets:group.targets.length,
          invalid:unresolved.length,ledger,providerTokens:history.reduce((sum,h)=>sum+h.totalTokens,0),
          pronTokens:call?.totalTokens??0,pronCost:call?.estimatedCostUsd??0,call:!!call,
          actual:record.timelineSeconds,seconds:record.measuredSeconds,
          issues:unresolved.flatMap(e=>draftFor(e.text).material.map(v=>hash(v.term).slice(0,10)))});
      }
    }
  }
  if(development) {
    const order=arr=>arr.sort((a,b)=>a.reviewId.localeCompare(b.reviewId));
    for(const [split,number,size] of [['dev',180,25],['eval',120,15]]){
      const items=order(cases.filter(x=>x.split===split)),buckets=new Map();
      for(const row of items){
        const name=/\d/.test(row.target)?'number':row.target.toLowerCase();
        if(!buckets.has(name))buckets.set(name,[]);
        buckets.get(name).push(row);
      }
      const sample=[];
      while(sample.length<number&&items.length>sample.length)for(const rows of buckets.values())if(rows.length&&sample.length<number)sample.push(rows.shift());
      save('blind-'+split+'.json',{speech:sample.map(x=>({...x,decision:null,readings:[],severity:null})),
        editorial:prompts.filter(r=>r.split===split).sort((a,b)=>a.key.localeCompare(b.key)).slice(0,size).map(t=>({...t,rows:t.rows.map(z=>({...z,grade:null}))}))});
    }
    return;
  }
  const output={observations,drafts,sets,costs};
  if(!freeze) {
    const previous=JSON.parse(fs.readFileSync(path.join(dir,'before.json')));
    for(const list of Object.keys(output))assert.deepEqual(output[list].map(y=>y.id||y.key),previous[list].filter(y=>y.split===mode).map(y=>y.id||y.key));
  }
  save(write+'.json',output);
  for(const split of freeze?['dev']:[mode]){
    const stats={};
    for(const [k,items] of Object.entries(output)){
      const rows=items.filter(x=>x.split===split);
      stats[k]={n:rows.length};
      for(const field of ['eligible','first','feasible','assessed','request','baselineSelected','changed','skipped','call'])if(rows.some(x=>field in x))
        stats[k][field]=interval(rows.filter(x=>x[field]).length,rows.length);
      for(const field of ['scope','spares','invoked','targets','pronTokens','blocks','unseenInCache','warnings','pronCost'])if(rows.some(x=>field in x))
        stats[k][field]=+rows.reduce((n,x)=>n+x[field],0).toFixed(7);
    }
    console.log(split,JSON.stringify(stats));
  }
}

// Run each arm on exactly the archived, editorial-approved pool. Never invent
// judgments for deferred candidates. A request is demand, not a paid invoice.
function ablate(m) {
  const pct=(a,p)=>[...a].sort((x,y)=>x-y)[Math.max(0,Math.ceil(a.length*p)-1)]??0;
  const {rankNarratablePlans,assessmentScope}=require('../dist/studio/product-pipeline');
  const {durationPlans}=require('../dist/data-engine/evaluation-router');
  const {cascadeConversation}=require('../dist/data-engine/content-selection');
  const {lowDiscussionCard,lowDiscussionRoot}=require('../dist/data-engine/conversation-supply');
  const reports=list('data-engine/content-quality-runs');
  const rows=list(jobs).flatMap(job=>job.results.map(r=>({...r,speed:job.request.speed})));
  const baseline=JSON.parse(fs.readFileSync(path.join(dir,'before.json')));
  const optimized=JSON.parse(fs.readFileSync(path.join(dir,mode==='dev'?'candidate-dev.json':mode+'.json')));
  const ledger=fs.readFileSync(path.join(root,'ai-inference-ledger.jsonl'),'utf8').trim().split(/\r?\n/).map(x=>JSON.parse(x));
  const usage=new Map(ledger.filter(v=>v.usage).map(z=>[z.ledgerId,z.usage]));
  const actual=keys=>{
    const ids=[...new Set(keys.filter(Boolean))],calls=ids.map(i=>usage.get(i)).filter(Boolean);
    return {ids:ids.length,metered:calls.length,tokens:calls.reduce((t,u)=>t+u.totalTokens,0),
      usd:+calls.reduce((t,u)=>t+u.estimatedCostUsd,0).toFixed(8)};
  };
  const normalizers=['base','current'].map((kind)=>{
    const resolve=kind==='base'?require('node:module').createRequire(path.join(dir,'dist-base','stage.cjs')):require;
    const lib=kind==='base'?'./studio/':'../dist/studio/';
    const speech=resolve(lib+'draft-pronunciation');
    const {offlineNormalize}=resolve(lib+'offline-normalization');
    const cache=new Map();
    const normalize=t=>{
      if(!cache.has(t)){
        const spoken=offlineNormalize({id:'s',revision:0,originalText:t,spokenText:t}).proposedSpokenText;
        cache.set(t,speech.draftSpeechEligibility(spoken));
      }
      return cache.get(t);
    };
    return (items)=>{
      const states=items.map(row=>normalize(row.text));
      const blocked=states.filter(s=>!s.eligible);
      const input=items.map((s,i)=>({id:s.id,spokenText:states[i].input.inputText,originalText:s.text}));
      const protocol=speech.groupedPronunciationRequest(input);
      return {ok:!blocked.length,blocked:blocked.length,warnings:states.reduce((n,s)=>n+s.input.warnings.length,0),
        material:states.reduce((n,s)=>n+s.material.length,0),request:!!protocol.targets.length,targets:protocol.targets.length,
        utf8:protocol.targets.length?Buffer.byteLength(JSON.stringify(protocol.input)):0};
    };
  });
  const result=[],sourcesLog=[],scopeLog=[],times=[],editorialIds=new Set(),draftIds=new Set(),phonIds=new Set();
  const indexed=new Map();
  for(const job of rows)if(job.sessionId)indexed.set(hash(job.sessionId),job);
  for(const ref of baseline.drafts.filter(s=>s.split===mode)){
    const row=indexed.get(ref.id),projection=row.durationPool,tree=projection[0],pool=projection.slice(1);
    const current=optimized.drafts.find(z=>z.id===ref.id);
    const actualSelection=projection.filter(x=>row.selectedSourceIds.includes(x.id));
    const options=durationPlans(tree,pool,row.speed,true);
    const proposed=row.reviewedChoice?null:rankNarratablePlans(options,tree,pool)[0];
    const selected=proposed?[tree,...proposed.ids.map(id=>pool.find(y=>y.id===id))]:actualSelection;
    const cell=(arm,set,ver)=>({arm,...normalizers[ver](set)});
    const arms=[cell('base',actualSelection,0),cell('speech',actualSelection,1),
      cell('rank',selected,0),cell('joint',selected,1)];
    assert.equal(arms[0].ok,ref.eligible);
    assert.equal(arms[3].ok,current.eligible);
    assert.equal(arms[0].targets,ref.targets);
    assert.equal(arms[3].targets,current.targets);
    const attempts=row.pronunciation?.protocolAttempts??[];
    const pronunciation=attempts.map(e=>e.ledgerId).filter(Boolean);
    const models=ledger.filter(z=>pronunciation.includes(z.ledgerId)&&z.sanitizedModelOutput).map(entry=>{
      try{
        const r=JSON.parse(entry.sanitizedModelOutput);
        if(!Array.isArray(r?.resolutions)||r.schemaVersion!=='pronunciation-resolution/2')return 'contract';
        const shape=r.resolutions.every(z=>z&&Object.keys(z).sort().join(',')==='decision,evidenceIds,reading,ref,term'&&
          ['EXPAND','KEEP_REGISTER','REVIEW'].includes(z.decision)&&Array.isArray(z.evidenceIds));
        return shape?'wire-shape':'row-mismatch';
      }catch{return 'not-strict-json'}
    });
    pronunciation.forEach(id=>phonIds.add(id));
    result.push({key:ref.key,id:ref.id,arms,verifiedPlan:!!proposed,actual:ref.actual,expected:ref.expected,
      models,submitted:pronunciation.length,hadSpare:pool.length>row.selectedSourceIds.length-1,
      changed:current.changed,minutesElapsed:row.elapsedMs??null,
      requestIds:pronunciation,wasEligible:row.status==='COMPLETED'});
    draftIds.add(ref.key);
  }
  for(const row of baseline.sets.filter(x=>x.split===mode)) {
    const key=row.key,c=read(sources+'/'+key+'.json').collection;
    const a=reports.find(run=>run.collections.some(y=>y.root.url===c.root.url&&y.startedAt===c.startedAt));
    const position=a?.urls.indexOf(c.root.url)??-1;
    const pick=url=>a?.candidates.find(r=>r.url===url);
    const card=pick(c.root.url);
    const later=position>=0&&a.urls.slice(position+1).some(url=>pick(url)?.post?.engagement?.replies>=24);
    const confirmed=c.root.engagementFields?.replyCount?.approximate===false &&
      c.root.engagementFields.replyCount.status==='AVAILABLE';
    const actualGate=a?.request.contentFirst&&a?.request.collectionBudget?.adaptiveNarrationSpeed;
    const defer=!!(later&&card&&lowDiscussionCard(card)&&confirmed&&lowDiscussionRoot(c.root.originalText,row.replies));
    const rowsHere=rows.filter(x=>x.collectionId===key);
    const pass=rowsHere.some(x=>x.durationFeasible===true);
    const audits=(a?.accessAudits??[]).filter(x=>x.url===c.root.url);
    const full=audits.filter(x=>x.stage!=='EXACT_ROOT');
    const seconds=full.reduce((n,x)=>n+x.elapsedMs,0)/1000;
    const compute=()=>cascadeConversation(c,c.completedAt,[],{durationPoolLimit:12});
    const tree=compute(),speed=rowsHere[0]?.speed??1.3;
    const plans=durationPlans(tree.root,tree.pool,speed,true);
    if(plans.length){
      const baselineScope=new Set();
      for(const plan of plans.slice(0,3)){
        if(new Set([...baselineScope,...plan.ids]).size<=8)plan.ids.forEach(id=>baselineScope.add(id));
      }
      const order=rankNarratablePlans(plans,tree.root,tree.pool);
      const scope=assessmentScope(order,new Set(),plans);
      assert.ok(scope.size<=baselineScope.size);
      const admitted=order.filter(p=>p.ids.every(id=>scope.has(id)));
      const loss=plans[0].utility-admitted[0].utility;
      const backups=(plans,selected)=>plans.filter(z=>z.ids.every(id=>selected.has(id)));
      const safety=(plan,version)=>normalizers[version]([tree.root,...tree.pool.filter(rep=>plan.ids.includes(rep.id))]).ok;
      const pools=[backups(plans,baselineScope),backups(order,scope)];
      scopeLog.push({key,baselineScope:baselineScope.size,scope:scope.size,loss,
        protected:plans[0].mixedCount===admitted[0].mixedCount,
        reserve:pools.map((plans,i)=>plans.slice(1).some(p=>!plans[0].ids.every(id=>p.ids.includes(id))&&safety(p,1))),
        ready:[safety(plans[0],0),safety(plans[0],1),safety(admitted[0],0),safety(admitted[0],1)],
        cleanBackup:pools.map(plans=>plans.some(p=>safety(p,1)))});
    }
    sourcesLog.push({key,matched:!!a,observed:row.observed,verified:row.verified,pass,
      feasible:row.feasible,baselineFeasible:row.supply,assessed:row.assessed,editorial:row.editorial,
      historicalDraft:draftIds.has(key),mp4:rowsHere.some(x=>x.artifact?.validation==='MACHINE_VALIDATED'),
      historicTts:rowsHere.some(x=>x.audioExecution?.length),seconds,visits:full.length,
      naive:row.n<=12 && (row.replies==null||row.replies<25),defer,observedGate:!!actualGate&&defer,
      candidate:confirmed&&lowDiscussionRoot(c.root.originalText,row.replies),shortRich:row.n<=12&&row.replies>=24,
      // Never use observed replies, supply after enrichment or historical outcomes as admission features.
      verifiedLoss:defer&&(row.feasible||pass||row.supply===true||draftIds.has(key))});
    for(const id of new Set(rowsHere.flatMap(row=>row.aiLedgerIds??[])))editorialIds.add(id);
  }
  const projected=(x,i)=>x.arms[i].ok;
  const sum=(rows,fn)=>rows.reduce((a,b)=>a+Number(fn(b)),0);
  const ratio=(rows,fn)=>interval(sum(rows,fn),rows.length);
  const rounded=x=>+x.toFixed(3);
  const metrics={};
  for(const [i,arm] of ['base','speech','rank','joint'].entries()){
    const positive=result.filter(o=>projected(o,i)&&!projected(o,0)).length;
    const negative=result.filter(o=>!projected(o,i)&&projected(o,0)).length;
    const n=positive+negative;
    let coefficient=1,total=1;
    for(let k=1;k<=Math.min(positive,negative);k++){coefficient*= (n+1-k)/k;total+=coefficient}
    const retained=result.filter(k=>k.arms[i].request).flatMap(k=>k.requestIds);
    metrics[arm]={ready:ratio(result,x=>projected(x,i)),positive,negative,pairedTwoSided:Math.min(1,2*total/2**n),
      warned:sum(result,x=>x.arms[i].warnings>0),material:sum(result,x=>x.arms[i].material),
      request:sum(result,x=>x.arms[i].request),targets:sum(result,x=>x.arms[i].targets),
      bytes:sum(result,x=>x.arms[i].utf8),feasibleFirst:ratio(scopeLog,x=>x.ready[i]),
      // Invoice proxy: remove only the recorded pronunciation calls for which this arm has no targets.
      scenario:actual([...editorialIds].filter(id=>!phonIds.has(id)||retained.includes(id)))};
  }
  const speechPairs=optimized.observations.map((y,i)=>[baseline.observations.find(x=>x.id===y.id),y]);
  const take=(field)=>speechPairs.reduce((acc,pair)=>acc+Math.max(0,pair[0][field]-pair[1][field]),0);
  const complete=sourcesLog.filter(y=>y.matched);
  const thin=complete.filter(y=>y.defer);
  const review=JSON.parse(fs.readFileSync(path.join(dir,'blind-'+mode+'.json')));
  const part=(obj,predicate)=>obj.filter(predicate).length;
  const historical=actual([...editorialIds]);
  const available=result.filter(x=>x.actual&&x.expected&&!x.changed);
  const old=baseline.sets.filter(t=>t.split===mode);
  const order=rows=>({ms:+sum(rows,x=>x.cpuMs).toFixed(2),p95:rounded(pct(rows.map(x=>x.cpuMs),.95))});
  const summary={mode,draft:metrics,reference:[review.speech.length,review.editorial.length,sum(review.editorial,u=>u.rows.length)],
    conversion:{drafts:ratio(sourcesLog,r=>r.historicalDraft),tts:ratio(sourcesLog,r=>r.historicTts),mp4:ratio(sourcesLog,r=>r.mp4),
      acquired:complete.length,feasible:ratio(sourcesLog,r=>r.feasible),editorialAccepted:ratio(sourcesLog,r=>r.editorial)},
    history:historical,pronunciation:actual([...phonIds]),wire:result.flatMap(k=>k.models).reduce((s,t)=>({...s,[t]:(s[t]||0)+1}),{}),
    speech:{before:ratio(speechPairs,p=>p[0].eligible),after:ratio(speechPairs,p=>p[1].eligible),
      gain:sum(speechPairs,p=>!p[0].eligible&&p[1].eligible),lost:sum(speechPairs,p=>p[0].eligible&&!p[1].eligible),
      netMaterial:sum(speechPairs,p=>p[1].blocks-p[0].blocks),materialFixed:take('blocks'),
      warningsRemoved:take('warnings'),warningDelta:sum(speechPairs,p=>p[1].warnings-p[0].warnings),
      beforeTime:order(old),afterTime:order(optimized.sets)},
    selection:{n:scopeLog.length,baseReplies:sum(scopeLog,u=>u.baselineScope),selected:sum(scopeLog,u=>u.scope),
      worstMatch:Math.min(...scopeLog.map(x=>-x.loss)),exceeded:part(scopeLog,x=>x.scope>x.baselineScope||!x.protected),
      reserves:[0,1].map(i=>part(scopeLog,x=>x.reserve[i])),backupCoverage:[0,1].map(i=>part(scopeLog,x=>x.cleanBackup[i])),
      ndcg:null,promotionLeak:null},
    calibration:{n:available.length,mae:available.length?sum(available,x=>Math.abs(x.expected-x.actual))/available.length:null},
    acquisition:{matched:complete.length,lowOnly:part(complete,x=>x.candidate),truncatedRuleSkipped:part(complete,x=>x.naive),
      truncatedFeasible:part(complete,x=>x.naive&&x.feasible),historicalPolicyDeferrals:part(complete,x=>x.observedGate),
      simulation:thin.length,loss:ratio(complete.filter(x=>x.feasible),x=>x.defer),risk:ratio(thin,x=>x.feasible),
      richPreserved:part(complete,x=>x.shortRich&&!x.defer),msAtRisk:Math.round(1000*sum(thin,x=>x.seconds)),
      totalMs:Math.round(1000*sum(complete,x=>x.seconds)),visits:sum(complete,x=>x.visits),
      fullAtRisk:sum(thin,x=>x.visits),actuallyVerified:sum(complete,x=>x.verified),observed:sum(complete,x=>x.observed||0)}};
  const verified=result.filter(row=>row.verifiedPlan);
  summary.paired={
    verifiedOnly:[0,1,2,3].map(i=>ratio(verified,row=>row.arms[i].ok)),
    changed:part(result,row=>row.changed),individualPlan:ratio(result,row=>row.verifiedPlan),
    additionalRequests:part(result,row=>row.arms[3].request&&!row.arms[0].request),
    blockedNoTarget:part(result,row=>!row.arms[3].request&&!row.arms[3].ok),
    retainedPhoneticHistory:actual(result.filter(row=>row.arms[3].request).flatMap(row=>row.requestIds)),
  };
  save('ablation-'+(mode==='dev'?'candidate-dev':mode)+'.json',{summary,result,scopeLog,sourcesLog});
  console.log(JSON.stringify(summary));
}


/**
 * Run only after two independent passes and adjudication. Neither output
 * nor readings suggested by the system are copied into the reviewer sheets.
 */
function grade(){
  const open=name=>JSON.parse(fs.readFileSync(path.join(dir,name+'.json'),'utf8'));
  const packet=open('blind-'+mode);
  const judges=['a','b','adjudicated'].map(name=>open('labels-'+mode+'-'+name));
  const a=judges[0],b=judges[1],gold=judges[2];
  assert.equal(new Set(judges.map(j=>j.reviewer)).size,3);
  const sameKeys=(rows,key)=>rows.map(t=>t[key]).sort();
  for(const j of judges){
    assert.equal(j.human,true);
    assert.ok(j.reviewer?.trim() && j.guide==='vi-review/1');
    assert.deepEqual(sameKeys(packet.speech,'reviewId'),sameKeys(j.speech,'reviewId'));
    assert.deepEqual(sameKeys(packet.editorial,'key'),sameKeys(j.editorial,'key'));
    for(const row of j.speech) {
      assert.ok(['EXPAND','KEEP_REGISTER','AMBIGUOUS','NO_CONTEXT'].includes(row.decision));
      assert.ok(Array.isArray(row.readings)&&row.readings.every(t=>typeof t==='string'&&t.trim()));
      assert.equal(!!row.readings.length,['EXPAND','KEEP_REGISTER'].includes(row.decision));
      assert.ok(['CRITICAL','MINOR'].includes(row.severity));
    }
    for(const thread of j.editorial){
      const sample=packet.editorial.find(t=>t.key===thread.key);
      assert.deepEqual(sameKeys(sample.rows,'id'),sameKeys(thread.rows,'id'));
      for(const row of thread.rows)assert.ok([0,1,2].includes(row.grade)&&typeof row.promo==='boolean');
    }
  }
  const agreement=(pairs,loss)=>{
    const empirical=pairs.reduce((n,p)=>n+loss(...p),0)/pairs.length;
    const independent=pairs.reduce((n,[x])=>n+pairs.reduce((s,[,y])=>s+loss(x,y),0),0)/(pairs.length**2);
    return independent? +(1-empirical/independent).toFixed(5):null;
  };
  const speechK=agreement(a.speech.map(x=>[x.decision,b.speech.find(y=>y.reviewId===x.reviewId).decision]),
    (x,y)=>+(x!==y));
  const norm=t=>t.trim().replace(/\s+/gu,' ').normalize('NFC').toLocaleLowerCase('vi');
  const shared=a.speech.flatMap(x=>{
    const y=b.speech.find(row=>row.reviewId===x.reviewId);
    return x.readings.length&&y.readings.length?[x.readings.some(r=>y.readings.map(norm).includes(norm(r)))]:[];
  });
  const editorPairs=a.editorial.flatMap(x=>x.rows.map(row=>[row.grade,b.editorial.find(y=>y.key===x.key).rows.find(c=>c.id===row.id).grade]));
  const editK=agreement(editorPairs,(x,y)=>(x-y)**2/4);
  const scores={};
  for(const kind of ['base','current']){
    const resolve=kind==='base'?require('node:module').createRequire(path.join(dir,'dist-base','stage.cjs')):require;
    const speech=resolve((kind==='base'?'./studio/':'../dist/studio/')+'draft-pronunciation');
    const spanRows=packet.speech.map(x=>{
      const label=gold.speech.find(t=>t.reviewId===x.reviewId);
      const source=x.context;
      assert.ok(x.start>=0&&source.slice(x.start,x.start+x.target.length)===x.target);
      const engine=speech.draftSpeechEligibility(source);
      const span=engine.input.changes.find(r=>r.start<=x.start&&r.end>=x.start+x.target.length);
      // An annotated fragment inside a longer rewritten interval requires
      // an explicit span-level reading (or abstention); never match substrings.
      const exact=span?.start===x.start&&span.end===x.start+x.target.length;
      const expanded=exact?norm(span.after):null;
      const literal=engine.literal.some(t=>t.start===x.start&&t.term===x.target);
      const spoken=expanded||literal&&norm(x.target)||null;
      const match=spoken!==null&&label.readings.map(norm).includes(spoken);
      return {resolved:!!spoken,correct:match,unsafe:!!spoken&&!match&&label.severity==='CRITICAL',
        ambiguous:!label.readings.length,larger:!!span&&!exact};
    });
    const plans=JSON.parse(fs.readFileSync(path.join(dir,kind==='base'?'before.json':mode==='dev'?'candidate-dev.json':mode+'.json'))).costs;
    const edit=gold.editorial.map(group=>{
      const plan=plans.find(r=>r.key===group.key);
      assert.ok(plan&&plan.rank.every(id=>group.rows.some(x=>x.id===id)));
      const points=plan.rank.slice(0,8).map(id=>group.rows.find(x=>id===x.id));
      const dcg=rows=>rows.slice(0,8).reduce((s,r,i)=>s+(2**r.grade-1)/Math.log2(i+2),0);
      const ideal=dcg([...group.rows].sort((x,y)=>y.grade-x.grade));
      return {ndcg:ideal?dcg(points)/ideal:null,n:points.length,
        useful:points.filter(x=>x.grade>0).length,promotion:points.filter(x=>x.promo).length};
    });
    const ranked=edit.filter(r=>r.ndcg!==null);
    const rate=(rows,fn)=>interval(rows.filter(fn).length,rows.length);
    scores[kind]={measured:spanRows.length,largerNeedsReview:spanRows.filter(x=>x.larger).length,
      semantic:rate(spanRows.filter(x=>x.resolved),x=>x.correct),
      critical:rate(spanRows.filter(x=>x.resolved),x=>x.unsafe),
      correctCoverage:rate(spanRows.filter(x=>!x.ambiguous),x=>x.correct),
      falseActivation:rate(spanRows.filter(x=>x.ambiguous),x=>x.resolved),
      ndcgThreads:ranked.length,ndcg8:ranked.length?ranked.reduce((s,y)=>s+y.ndcg,0)/ranked.length:null,
      promotions:interval(edit.reduce((s,x)=>s+x.promotion,0),edit.reduce((s,x)=>s+x.n,0)),
      useful:interval(edit.reduce((s,x)=>s+x.useful,0),edit.reduce((s,x)=>s+x.n,0))};
  }
  const summary={scores,agreement:{speechK,editK,sharedReadings:interval(shared.filter(Boolean).length,shared.length)},
    semanticRelease:null,ndcgRelease:null,requiresIndependentAudit:true};
  save('human-metrics-'+mode+'.json',summary);
  console.log(JSON.stringify(summary));
}