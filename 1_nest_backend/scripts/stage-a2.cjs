// Offline snapshots only. Responses and source text must never leave the private lab except
// for the bounded, explicit 'invoke' action. No scheduler, browser, or writer against the pilot.
const fs=require('fs'),path=require('path'),assert=require('assert/strict'),crypto=require('crypto');
const [action,location,work,ticket]=process.argv.slice(2);
const lab=path.resolve(location),out=path.resolve(work),root=path.join(lab,'corpus');
assert(!fs.realpathSync(out).toLowerCase().includes('pilot-'));
assert.equal(fs.realpathSync(out),path.join(path.dirname(fs.realpathSync(lab)),'stage-a2'));
assert(!fs.existsSync(path.join(out,'automation','owner.lock')));
const sha=x=>crypto.createHash('sha256').update(x).digest('hex');
const bytes=f=>fs.readFileSync(f);
const file=name=>path.join(out,name+'.json');
const read=f=>JSON.parse(bytes(f)),get=k=>read(path.join(lab,k+'.json'));
const save=(k,v)=>fs.writeFileSync(file(k),JSON.stringify(v,null,2)+'\n',{flag:'wx'});
const rules=read(path.join(root,'automation/policy.json'));
assert.equal(rules.mode,'DISABLED');
const folds=get('manifest').groups,base=path.join(lab,'dist-base'),prior=path.join(out,'dist-a'),fix=path.resolve('dist');
const load=(folder,name)=>require(path.join(folder,'studio',name));
const gates=[base,prior,fix].map(dir=>{
  const speech=load(dir,'draft-pronunciation'),normalize=load(dir,'offline-normalization').offlineNormalize;
  return {speech,prepare:(text,id='s')=>{
    const spokenText=normalize({id,revision:0,originalText:text,spokenText:text}).proposedSpokenText;
    const gate=speech.draftSpeechEligibility(spokenText);
    return {item:{id,spokenText,originalText:text},gate};
  }};
});
const [A,D,C]=gates;
const list=split=>folds[split].map(id=>read(path.join(root,'data-engine/thread-collections',id+'.json')).collection);
function scan(split){
  const stats=gates.map(()=>({n:0,eligible:0,unstable:0,invalid:0,targets:0,warnings:0,number:0,bytes:0,extra:0}));
  const edits=[],rows=[];
  for(const c of list(split)){
    for(const item of [c.root,...c.replies]){
      const t=item.originalText;
      const values=gates.map(({speech,prepare},i)=>{
        const a=stats[i],{item,gate}=prepare(t),p=speech.groupedPronunciationRequest([item]);
        const x=gate.input;
        a.n++;a.eligible+=+gate.eligible;a.invalid+=+!x.valid;
        a.unstable+=+x.warnings.some(s=>s.includes('NOT_IDEMPOTENT'));
        a.warnings+=x.warnings.length;
        a.number+=+x.warnings.some(s=>s.startsWith('REVIEW_NUMBER_CONTEXT'));
        a.targets+=p.targets.length;
        if(p.targets.length)a.bytes+=Buffer.byteLength(JSON.stringify(p.input));
        if(x.valid&&speech.draftSpeechEligibility(x.spokenText).input.spokenText!==x.spokenText)a.extra++;
        return {text:x.spokenText,ok:gate.eligible,warnings:x.warnings};
      });
      const changed=i=>values[i].text!==values[0].text||values[i].ok!==values[0].ok;
      if(changed(1)||changed(2))edits.push({id:sha(item.id),source:t,values});
      rows.push({changed:changed(2),delta:values[2].text!==values[1].text,loss:values[0].ok&&!values[2].ok});
    }
  }
  const drafts=get('before').drafts.filter(r=>r.split===split),jobs=fs.readdirSync(path.join(root,'product-jobs/autonomous'))
    .flatMap(f=>read(path.join(root,'product-jobs/autonomous',f)).results);
  const fixed=gates.map(({speech,prepare})=>{
    const scores=drafts.map(d=>{
      const row=jobs.find(j=>j.sessionId&&sha(j.sessionId)===d.id);
      const set=row.durationPool.filter(x=>row.selectedSourceIds.includes(x.id));
      assert.equal(set.length,row.selectedSourceIds.length);
      const items=set.map(x=>prepare(x.text,x.id));
      const p=speech.groupedPronunciationRequest(items.map(x=>x.item));
      return {ready:items.every(x=>x.gate.eligible),request:!!p.targets.length,targets:p.targets.length,
        bytes:p.targets.length?Buffer.byteLength(JSON.stringify(p.input)):0};
    });
    return Object.fromEntries(['ready','request','targets','bytes'].map(k=>[k,scores.reduce((s,a)=>s+Number(a[k]),0)]));
  });
  return {summary:{split,stats,changed:rows.filter(x=>x.changed).length,delta:rows.filter(x=>x.delta).length,
    lost:rows.filter(x=>x.loss).length,n:drafts.length,fixed},edits};
}

// Use the unmodified reference request builder with the corrected speech dependencies.
function speechOnly(){
  const file=path.join(base,'studio/draft-pronunciation.js');
  const resolve=require('module').createRequire(file),exports={};
  const modules=new Set(['./speech-normalizer','./speech-rules','./spoken-numbers']);
  new Function('exports','require',fs.readFileSync(file,'utf8'))(exports,
    k=>modules.has(k)?load(fix,k.slice(2)):resolve(k));
  return {...C,speech:exports};
}
const engines={A,B:speechOnly(),C};
const traps=[
 'Mai phải nộp hs bản cứng để ứng tuyển.',
 'Các hs cấp ba đang làm bài tập môn Toán.',
 'Máy mới mua vẫn còn bh chính hãng hai năm.',
 'Công ty đóng bh cho người lao động mỗi tháng.',
 'Làm sao bh đây?',
 'Sinh viên hỏi trg em có tuyển ngành này không?',
 'Tôi đi trg sân, chờ bạn.',
 'Đợi 1 tuần r. Sao v được? B+ Clm Cmn nhưng kh cứ bảo mệt.',
];
const filter=t=>t.length<=460&&!/\b[A-Z][a-z]+[._][a-z]+\b/u.test(t)&&!/(?:@|https?:|www\.|[0-9][0-9 .-]{6,}[0-9]|(?:\p{Lu}\p{Ll}+\s+){2}\p{Lu}\p{Ll}+|[\p{L}\d_.-]+\.(?:vn|com|net)\b)/u.test(t);
function make(unit,arm){
  const {prepare,speech}=engines[arm];
  const items=unit.texts.map((s,i)=>prepare(s,'s'+i));
  const request=speech.groupedPronunciationRequest(items.map(x=>x.item));
  return {...request,system:speech.GROUPED_PRONUNCIATION_PROMPT,items};
}
function sample(){
  const sets=get('before').sets,ids=new Set(),seen=new Set(),units=[];
  function add(c,stratum){
    const digest=sha(c.root.id);
    if(ids.has(digest))return;
    const replies=c.replies.filter(x=>x.parentId===c.root.id);
    if(!filter(c.root.originalText))return;
    const ordered=[c.root,...replies.filter(r=>filter(r.originalText))];
    const chosen=[];
    for(const row of ordered){
      if(!row.originalText||row.originalText.length>480||seen.has(sha(row.originalText)))continue;
      const u={stratum,texts:[...chosen,row.originalText]},p=make(u,'A');
      if(!p.targets.length&&row!==c.root)continue;
      if(p.targets.length>3||Buffer.byteLength(JSON.stringify(p.input))>2000)continue;
      if(row!==c.root&&!A.prepare(row.originalText).gate.material.length)continue;
      chosen.push(row.originalText);
      if(p.targets.length>=2||chosen.length===3)break;
    }
    if(!chosen.length||chosen[0]!==c.root.originalText)return;
    ids.add(digest);chosen.forEach(t=>seen.add(sha(t)));
    units.push({stratum,texts:chosen});
  }
  const byHash=xs=>xs.sort((x,y)=>sha(x.root.id).localeCompare(sha(y.root.id)));
  const gap=byHash(list('gap')).sort((a,b)=>{
    const score=c=>Number(sets.some(z=>z.thread===sha(c.root.id)&&z.feasible))*1e4+Math.min(1000,c.replies.length*10+c.root.originalText.length);
    return score(b)-score(a);
  });
  for(const row of gap)if(units.length<10)add(row,'gap');
  assert.equal(units.length,10);
  for(const text of traps)units.push({stratum:'control',texts:[text]});
  const draftRoots=new Set(get('before').drafts.filter(d=>['audit','eval'].includes(d.split)).map(d=>d.thread));
  const regression=byHash([...list('audit'),...list('eval')]).sort((x,y)=>Number(draftRoots.has(sha(y.root.id)))-Number(draftRoots.has(sha(x.root.id))));
  for(const row of regression)if(units.length<24)add(row,'regression');
  assert.equal(units.length,24);
  return units;
}


function digest(){
  const code=[__filename,path.resolve('scripts/stage-a.cjs'),path.join(lab,'manifest.json'),path.join(lab,'before.json')];
  for (const baseDir of [base,prior,fix])for(const sub of ['studio','data-engine']){
    const folder=path.join(baseDir,sub);
    for(const name of fs.readdirSync(folder).sort())if(name.endsWith('.js'))code.push(path.join(folder,name));
  }
  return sha(JSON.stringify(code.map(f=>sha(bytes(f)))));
}
function budgetEnv(){
  const cfg=require('dotenv').parse(bytes('.env'));
  // Only HF credentials/settings. Never inherit ledger location or Studio production paths.
  return {...Object.fromEntries(Object.entries(cfg).filter(([name])=>/^HUGGINGFACE_(?!LEDGER)/.test(name))),STUDIO_DATA_ROOT:out};
}
function localProvider(){
  const api=require(path.join(fix,'data-engine/ai-provider'));
  const env=budgetEnv(),cfg=api.huggingFaceConfig(env);
  assert.equal(cfg.model,'Qwen/Qwen3-14B');
  assert(cfg.inputUsdPerMillion>0&&cfg.outputUsdPerMillion>0);
  return {provider:new api.HuggingFaceContentProvider(env),cfg};
}
const sequence=units=>units.flatMap((unit,i)=>[0,1,2].map(j=>({unit,i,arm:'ABC'[(j+i)%3]})));
function protocol(units){
  const {provider}=localProvider();
  const calls=sequence(units).map(({unit,i,arm})=>{
    const p=make(unit,arm);
    return {i,arm,n:p.targets.length,omitted:p.omitted.length,
      request:sha(JSON.stringify([p.system,p.input,p.targets]))};
  });
  return {code:digest(),inputs:sha(JSON.stringify(units)),model:provider.config(),calls,
    gates:'schema>=95%, 0 malformed, accepted>=98%, no critical, gap +20pp, traps false rejection and unsafe controls 0, lower overall false rejection',
    protocol:'stage-a2/1',maxRequests:72,maxUsd:0.05,temperature:0,maxTokens:512,minInterval:1000};
}
function verify(){
  const units=read(file('units')),frozen=read(file('protocol'));
  assert.equal(sha(bytes(file('protocol'))),ticket);
  assert.deepEqual(protocol(units),frozen);
  return units;
}
async function invoke(units){
  const {provider,cfg}=localProvider();
  const local=path.resolve('.studio-data/ai-inference-ledger.jsonl');
  const ledger=path.join(out,'ai-inference-ledger.jsonl');
  const scheduler=path.join(out,'automation');
  fs.mkdirSync(scheduler,{recursive:true});
  fs.copyFileSync(path.join(root,'automation/policy.json'),path.join(scheduler,'policy.json'),fs.constants.COPYFILE_EXCL);
  // Read-only budget evidence. Never reset the day's reservations, including pending calls.
  fs.writeFileSync(ledger,Buffer.concat([bytes(path.join(root,'ai-inference-ledger.jsonl')),Buffer.from('\n'),
    fs.existsSync(local)?bytes(local):Buffer.alloc(0)]),{flag:'wx'});
  const opening=provider.metrics(),limit=Math.min(72,rules.dailyAiRequestLimit-opening.requests,cfg.requestBudget-opening.requests);
  const maxTokens=Math.min(cfg.maxTokens,512);
  assert.equal(maxTokens,512);
  assert(opening.costTrackingAvailable&&limit>0);
  const session={opening,limit,results:[]};
  save('admission',session);
  let cost=0,count=0;
  for(const {unit,i,arm} of sequence(units)){
    const p=make(unit,arm),row={i,arm,expected:p.targets.length};
    if(!p.targets.length) { session.results.push({...row,skip:'OFFLINE'});continue; }
    const input=p.input,system=p.system;
    const bound=((Buffer.byteLength(system+JSON.stringify(input))+512)*cfg.inputUsdPerMillion+
      maxTokens*cfg.outputUsdPerMillion)/1e6;
    const usage=provider.metrics();
    if(count>=limit||!usage.costTrackingAvailable||usage.requests>=limit+opening.requests||
       cost+bound>0.05||usage.reportedCostUsd+bound>cfg.costBudgetUsd||
       usage.reservedOutputTokens+maxTokens>cfg.tokenBudget){session.stop='CAP';break;}
    if(count)await new Promise(resolve=>setTimeout(resolve,1000));
    try{
      const result=await provider.completeJson({input,system,maxTokens,temperature:0,invocationKey:'A2:'+ticket+':'+i+arm});
      count++;
      const u=result.usage;
      assert(u&&Number.isFinite(u.estimatedCostUsd)&&Number.isFinite(u.totalTokens));
      cost+=u.estimatedCostUsd;
      save('result-'+i+arm,{...row,content:result.content,usage:u,ms:result.latencyMs,model:result.model});
      session.results.push({...row,ms:result.latencyMs,usage:u});
      console.log(i,arm,count,cost.toFixed(7));
      if(cost>0.05||u.estimatedCostUsd>bound){session.stop='COST';break}
    }catch(err){
      session.stop=/^AI_[A-Z_]+$/.test(err.message)?err.message:'UNMETERED_OR_FAILED';
      console.log(session.stop);break;
    }
  }
  session.final=provider.metrics();
  save('end',session);
  console.log(JSON.stringify({opening,final:session.final,stop:session.stop||'END'}));
}
async function main(){
  if(action==='check'){
    const summary=scan('dev');
    console.log(JSON.stringify(summary.summary));
    return;
  }
  if(action==='freeze'){
    const units=sample(),v=protocol(units);
    save('units',units);save('protocol',v);
    console.log(sha(bytes(file('protocol'))),v.calls.filter(x=>x.n).length);
    return;
  }
  const units=verify();
  if(action==='invoke')return invoke(units);
  if(action==='scan'){
    for(const split of ['dev','eval','gap']){
      const v=scan(split);
      save('diff-'+split,v);console.log(JSON.stringify(v.summary));
    }
    return;
  }
  if(action==='blind'){
    // Strip arm and occurrence identifiers before agent review.
    const forms=[];
    for(const {i,unit,arm} of sequence(units)){
      const q=make(unit,arm);
      for(const t of q.targets){
        const local=t.text.slice(Math.max(0,t.start-53),t.start)+'['+t.term+']'+t.text.slice(t.end,t.end+52);
        forms.push({i,excerpt:local});
      }
    }
    save('questions',[...new Map(forms.map(v=>[JSON.stringify(v),v])).values()]);
    return;
  }
  throw Error('Unknown command');
}
main().catch(e=>{console.error(e.name,String(e.code||'CHECK_FAILED'),e.stack?.split('\n').find(x=>x.includes('stage-a2.cjs:'))?.match(/:\d+:\d+/)?.[0]);process.exitCode=1});
