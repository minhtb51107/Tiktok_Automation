// Private, fixed, paired evaluation. No scheduler, collection, TTS or publication.
// 'score' never opens provider configuration or sends requests.
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto'),assert=require('node:assert/strict');
const pathOf=name=>path.resolve('.studio-data',name);
const dir=pathOf('intervention-6aef991'), lab=pathOf('stage-a-0567049'), earlier=pathOf('stage-a2'), root=lab+'/corpus';
const sha=x=>crypto.createHash('sha256').update(x).digest('hex');
const bytes=f=>fs.readFileSync(f), read=f=>JSON.parse(bytes(f)), hash=f=>sha(bytes(f));
const save=(k,x)=>fs.writeFileSync(dir+'/'+k+'.json',JSON.stringify(x,null,2)+'\n',{flag:'wx'});
const design=read(dir+'/design.json'), a2=read(earlier+'/comparison.json'), units=read(earlier+'/units.json');
assert.equal(hash(dir+'/design.json'),'ed31c53a7e91c3e3bdfaccfaff0b9263483574f8b3deea4fdc668247080018ca');
assert.equal(hash(lab+'/manifest.json'),design.corpus);
assert.equal(fs.realpathSync(dir),dir);
for(const [name,key] of Object.entries(a2.sha256))assert.equal(hash(earlier+'/'+name+'.json'),key);
for(const [name,key] of Object.entries(read(lab+'/manifest.json').files))assert.equal(hash(root+'/'+name),key);
const jobs=fs.readdirSync(root+'/product-jobs/autonomous').flatMap(f=>read(root+'/product-jobs/autonomous/'+f).results);
const labels=read(earlier+'/agent-key.json').units;
const libraries=[dir+'/baseline',path.resolve('dist')].map(folder=>{
  const speech=require(folder+'/studio/draft-pronunciation');
  const {offlineNormalize}=require(folder+'/studio/offline-normalization');
  const prepare=(originalText,id)=>{
    const spokenText=offlineNormalize({id,revision:0,originalText,spokenText:originalText}).proposedSpokenText;
    return {id,originalText,spokenText};
  };
  return {folder,speech,prepare};
});
const data=design.scope.map(({id,selection,index,split})=>{
  const job=jobs.find(x=>x.sessionId&&sha(x.sessionId)===id);
  assert.equal(sha(JSON.stringify(job.selectedSourceIds)),selection);
  const texts=job.durationPool.filter(s=>job.selectedSourceIds.includes(s.id)).map(s=>s.text);
  assert.equal(texts.length,job.selectedSourceIds.length);
  return {id:'d'+index,index,split,texts};
});
const checks=units.map((u,index)=>({id:'u'+index,index,split:u.stratum,texts:u.texts}));
function plan(sample,arm){
  const {speech:s,prepare}=libraries[arm];
  const items=sample.texts.map((t,i)=>prepare(t,'s'+i));
  const {input,targets,omitted}=arm?s.pronunciationChoiceRequest(items):s.groupedPronunciationRequest(items);
  const system=arm?s.CHOICE_PROMPT:s.GROUPED_PRONUNCIATION_PROMPT;
  const key=sample.id+'-'+arm;
  const saved=!arm&&sample.id.startsWith('u');
  const digest=sha(JSON.stringify([system,input,targets]));
  if(saved)assert.equal(digest,read(earlier+'/protocol.json').calls.find(c=>c.i===sample.index&&c.arm==='C').request);
  return {key,sample,s,items,arm,targets,input,system,digest,saved,omitted};
}
const plans=[...data,...checks].flatMap(d=>[d.index%2,1-d.index%2].map(a=>plan(d,a)));
const calls=plans.filter(p=>p.targets.length&&!p.saved);
const responseFile=p=>p.saved?earlier+'/result-'+p.sample.index+'C.json':dir+'/response-'+p.key+'.json';
function freeze(){
  const files=[__filename,dir+'/design.json',earlier+'/comparison.json',lab+'/manifest.json'];
  for(const {folder} of libraries)for(const name of ['draft-pronunciation','speech-normalizer','spoken-numbers','speech-rules','offline-normalization','product-pipeline'])
    files.push(folder+'/studio/'+name+'.js');
  return {code:sha(JSON.stringify(files.map(hash))),requests:plans.map(p=>[p.key,p.digest,p.targets.length,p.saved]),maxCalls:36,limitUsd:0.02,temperature:0,maxTokens:512};
}
async function invoke(lock){
  const cfgFile=require('dotenv').parse(bytes('.env'));
  const env={...Object.fromEntries(Object.entries(cfgFile).filter(([k])=>/^HUGGINGFACE_(?!LEDGER)/.test(k))),STUDIO_DATA_ROOT:dir};
  const api=require('../dist/data-engine/ai-provider'),cfg=api.huggingFaceConfig(env);
  assert(cfg.model==='Qwen/Qwen3-14B'&&cfg.provider===read(earlier+'/protocol.json').model.provider&&cfg.reasoningMode==='DISABLED');
  assert(cfg.inputUsdPerMillion>0&&cfg.outputUsdPerMillion>0&&cfg.maxTokens>=lock.maxTokens);
  const policy=read(root+'/automation/policy.json');
  assert(policy.mode==='DISABLED'&&calls.length<=lock.maxCalls);
  const seen=new Set(),ledger=[];
  for(const base of [earlier,pathOf('.'),'D:/TikTokAutomationData/production/pilot-20261206']){
    const file=base+'/ai-inference-ledger.jsonl';
    if(!fs.existsSync(file)&&base===pathOf('.'))continue;
    for(const line of bytes(file).toString().split(/\r?\n/).filter(Boolean)){
      const row=JSON.parse(line);
      if(!seen.has(line)){seen.add(line);ledger.push(row);}
    }
  }
  fs.mkdirSync(dir+'/automation');
  save('automation/policy',policy);
  fs.writeFileSync(dir+'/ai-inference-ledger.jsonl',ledger.map(row=>JSON.stringify(row)).join('\n')+'\n',{flag:'wx'});
  const provider=new api.HuggingFaceContentProvider(env);
  const opening=provider.metrics();
  save('opening',opening);
  let count=0,usd=0;
  for(const p of calls){
    const {input,system}=p, used=provider.metrics(),maxTokens=p.arm?320:lock.maxTokens;
    const upper=((Buffer.byteLength(system+JSON.stringify(input))+512)*cfg.inputUsdPerMillion+maxTokens*cfg.outputUsdPerMillion)/1e6;
    assert(!provider.availability()&&used.costTrackingAvailable&&used.requests<Math.min(cfg.requestBudget,policy.dailyAiRequestLimit));
    assert(count<lock.maxCalls&&usd+upper<=lock.limitUsd&&used.reportedCostUsd+upper<=cfg.costBudgetUsd&&used.reservedOutputTokens+maxTokens<=cfg.tokenBudget);
    if(count)await new Promise(resolve=>setTimeout(resolve,1100));
    const response=await provider.completeJson({input,system,maxTokens,temperature:0,invocationKey:'paired:'+p.digest});
    const {content,usage,model,ledgerId,latencyMs:ms}=response;
    save('response-'+p.key,{digest:p.digest,content,usage,model,ledgerId,ms});
    assert(Number.isFinite(usage.estimatedCostUsd)&&usage.estimatedCostUsd<=upper&&model.toLowerCase()===cfg.model.toLowerCase());
    usd+=usage.estimatedCostUsd;
    console.log(++count,p.key,ms,usd.toFixed(7));
  }
  save('closed',provider.metrics());
}

function grade(p){
  const {items,s,targets,sample,arm}=p;
  const draft=sample.id.startsWith('d');
  const row={key:p.key,split:sample.split,arm,n:1,called:+!!targets.length,targets:targets.length,
    shape:0,full:0,malformed:0,accepted:0,correct:0,wrong:0,reference:0,semanticHits:0,denied:0,
    offline:0,ready:0,numeric:0,unresolved:0,usd:0,tokens:0,ms:0};
  const pre=items.map(x=>s.draftSpeechEligibility(x.spokenText));
  row.offline=+pre.every(e=>e.eligible);
  const baseline=plans.find(q=>q.sample===sample&&!q.arm);
  const references=draft?baseline.targets.map((t,i)=>({term:t.term,label:design.labels[sample.index][i],t})):
    labels.filter(k=>k.i===sample.index).map(k=>({term:k.excerpt.match(/\[([^\]]+)\]/u)[1],label:k.label,excerpt:k.excerpt}));
  assert(references.every(k=>k.label));
  row.reference=references.filter(k=>k.label!=='?').length;
  let decisions=[];
  if(targets.length){
    const res=read(responseFile(p));
    if(!p.saved)assert.equal(p.digest,res.digest);
    row.tokens=res.usage.totalTokens;row.usd=res.usage.estimatedCostUsd;row.ms=res.ms;
    let json;
    try{json=JSON.parse(res.content);}catch{row.malformed=1;}
    try{
      const result=arm?s.validatePronunciationChoices(res.content,targets):s.validateGroupedPronunciation(res.content,targets);
      const complete=arm||Array.isArray(json?.resolutions)&&json.resolutions.length===targets.length&&
        targets.every(t=>json.resolutions.some(z=>z.ref===t.ref&&z.term===t.term));
      row.shape=+!!(json&&complete&&!result.rejected.some(t=>t.reason==='DECISION_SCHEMA_INVALID'));
      row.denied=result.rejected.length;
      row.full=+(row.shape&&!row.denied);
      decisions=result.accepted;
    }catch(e){if(!/^AI_PRONUNCIATION_/.test(e.message))throw e;}
  }
  const final=items.map(item=>s.draftSpeechEligibility(item.spokenText,s.scopedMachineOverrides(item,decisions)));
  row.ready=+final.every(g=>g.eligible);
  row.numeric=+final.some(g=>g.input.warnings.some(w=>w.startsWith('REVIEW_NUMBER')));
  row.unresolved=final.reduce((n,g)=>n+g.material.length,0);
  const marked=new Set();
  for(const reading of decisions.filter(d=>d.decision==='EXPAND')){
    const i=items.findIndex(item=>item.id===reading.itemId);
    const t=targets.find(v=>v.occurrenceId===reading.occurrenceId);
    const k=references.find(k=>k.term===t.term&&(draft?k.t.occurrenceId===t.occurrenceId:
      k.excerpt===t.text.slice(Math.max(0,t.start-53),t.start)+'['+t.term+']'+t.text.slice(t.end,t.end+52)));
    assert(k&&!marked.has(k));
    marked.add(k);
    if(!final[i].input.changes.some(x=>x.start===reading.start&&x.after===reading.reading))continue;
    row.accepted++;
    if(k.label===reading.reading){row.correct++;row.semanticHits++;}else row.wrong++;
  }
  for(const k of references.filter(x=>x.label!=='?'&&!marked.has(x))){
    const edits=pre.flatMap(g=>g.input.changes.filter(c=>c.before===k.term));
    if(edits.length===1&&edits[0].after===k.label)row.semanticHits++;
  }
  return row;
}
function score(){
  const rows=plans.map(grade);
  const table=[];
  for(const cohort of ['d','u'])for(const arm of [0,1]){
    const sub=rows.filter(x=>x.key.startsWith(cohort)&&x.arm===arm);
    const totals={cohort,arm};
    for(const key of Object.keys(sub[0]))if(!['key','arm','split'].includes(key))
      totals[key]=+sub.reduce((n,r)=>n+r[key],0).toFixed(8);
    const times=sub.filter(x=>x.called).map(x=>x.ms).sort((a,b)=>a-b);
    totals.p95=times[Math.ceil(.95*times.length)-1]??null;
    table.push(totals);
  }
  return {table,rows,hashes:calls.map(p=>[p.key,hash(responseFile(p))])};
}
async function main(){
  const action=process.argv[2],lock=freeze();
  if(action==='lock'){
    assert(calls.length<=lock.maxCalls);
    for(const p of calls)assert(!/(?:@|https?:|www\.|\d[\d .-]{7,}\d)/iu.test(JSON.stringify(p.input)),p.key);
    save('locked',lock);
    console.log(hash(dir+'/locked.json'),calls.length);
    return;
  }
  assert.deepEqual(lock,read(dir+'/locked.json'));
  if(action==='invoke'){
    assert.equal(process.argv[3],hash(dir+'/locked.json'));
    return invoke(lock);
  }
  assert.equal(action,'score');
  console.log(JSON.stringify(score()));
}
main().catch(e=>{console.error(/^AI_[A-Z_]+$/.test(e.message)?e.message:e.code||'CHECK_FAILED',
  e.stack?.split('\n').find(s=>s.includes('intervention.cjs:'))?.match(/:\d+:\d+/)?.[0]);process.exitCode=1;});
