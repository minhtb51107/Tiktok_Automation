// Post-lock diagnostics. No inference, no production filesystem, no change to
// the candidate or pre-registered score. Hypothetical readings are counts only.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const crypto=require('node:crypto'), sha=x=>crypto.createHash('sha256').update(x).digest('hex');
const lab='.studio-data/stage-a-0567049',dir='.studio-data/intervention-6aef991',a2='.studio-data/stage-a2';
const read=f=>JSON.parse(fs.readFileSync(f));
const locked=read(dir+'/locked.json'), scored=read(dir+'/score.json');
assert.equal(sha(fs.readFileSync(dir+'/locked.json')),'31cae412420d660b48c22c6ef1cc0d3478d089c548177ad90af96fe96d58d71d');
for(const [key,h] of scored.hashes)assert.equal(sha(fs.readFileSync(dir+'/response-'+key+'.json')),h);
const snapshot=dir+'/audit-input/projections.json';
assert.equal(sha(fs.readFileSync(snapshot)),'1fc712a785dcdf2e34a7dff65012d5d2c19922d54e02139e950f6aa35133b61b');
const docs=read(snapshot);
const {sourceBlockers}=require('../dist/studio/production-contract');
const {classifyReplyPromotion}=require('../dist/data-engine/content-selection');
const libraries=[dir+'/baseline','dist'].map(folder=>{
  const resolve=name=>require(path.resolve(folder,'studio',name));
  const speech=resolve('draft-pronunciation'),{offlineNormalize}=resolve('offline-normalization');
  return {speech,prepare:(originalText,id)=>({id,originalText,
    spokenText:offlineNormalize({id,revision:0,originalText,spokenText:originalText}).proposedSpokenText})};
});
const rows=fs.readdirSync(lab+'/corpus/product-jobs/autonomous').flatMap(f=>read(lab+'/corpus/product-jobs/autonomous/'+f).results);
const design=read(dir+'/design.json'), examples=read(a2+'/units.json');
const groups=[design.scope.map(d=>{
  const row=rows.find(j=>j.sessionId&&sha(j.sessionId)===d.id);
  return row.durationPool.filter(x=>row.selectedSourceIds.includes(x.id)).map(x=>x.text);
}),examples.map(x=>x.texts)];
const compact=s=>s.normalize('NFC').replace(/\s+/gu,' ').trim();
const source=docs.map((s,i)=>{
  const items=s.items;
  const failures=sourceBlockers(s);
  const ads=items.filter(x=>x.sourceReference.entityType==='COMMENT'&&classifyReplyPromotion(x.displayText)==='ADVERTISEMENT').length;
  const mismatch=groups[0][i].filter(t=>!items.some(x=>compact(x.displayText)===compact(t))).length;
  return {i,ads,mismatch,source:failures.length,screen:design.scope[i].screen};
});
const diagnostics=groups.map((samples,k)=>{
  const cells=samples.map((texts,i)=>{
    const id=(k?'u':'d')+i;
    const {prepare,speech:s}=libraries[1];
    const items=texts.map((t,j)=>prepare(t,'s'+j));
    const {input,targets}=s.pronunciationChoiceRequest(items);
    const key=id+'-1';
    assert.equal(sha(JSON.stringify([s.CHOICE_PROMPT,input,targets])),locked.requests.find(x=>x[0]===key)[1]);
    const test=decisions=>items.every(item=>s.draftSpeechEligibility(item.spokenText,s.scopedMachineOverrides(item,decisions)).eligible);
    const fixed=n=>s.validatePronunciationChoices(JSON.stringify(Object.fromEntries(targets.map((t,j)=>['q'+(j+1),n(t,j)]))),targets).accepted;
    let first=[],unique=[];
    if(targets.length){
      first=fixed(()=>1);
      for(let n=1;n<=Math.max(...Object.values(input.questions).map(q=>q.choices.length));n++)
        unique.push(...fixed((t,j)=>input.questions['q'+(j+1)].choices.length>=n?n:0));
      assert.equal(unique.length,targets.length);
    }
    const [b,c]=[0,1].map(arm=>scored.rows.find(x=>x.key===id+'-'+arm));
    return {i,base:b.ready,offline:c.offline,after:c.ready,first:+test(first),unique:+test(unique),
      numeric:c.numeric,material:c.unresolved,targets:c.targets,accepted:c.accepted,
      before:b.called,afterCalls:c.called,oldHits:b.semanticHits,hits:c.semanticHits};
  });
  const stats=xs=>Object.fromEntries(Object.keys(cells[0]).slice(1).map(key=>[key,xs.reduce((n,x)=>n+x[key],0)]));
  const out={all:stats(cells),cells};
  if(!k){
    const filter=x=>{const p=source[x.i];return !p.ads&&!p.source&&!p.mismatch;};
    out.screened=stats(cells.filter(filter));
    out.screenedNeverSubmitted=stats(cells.filter(x=>filter(x)&&source[x.i].screen));
  }else out.splits=Object.fromEntries(['gap','control','regression'].map(split=>[split,stats(cells.filter(c=>examples[c.i].stratum===split))]));
  return out;
});
const corpus={items:0,baseline:0,candidate:0,gains:0,losses:0,changed:0,unstable:[0,0],byRule:{}};
for(const id of Object.values(read(lab+'/manifest.json').groups).flat()){
  const c=read(lab+'/corpus/data-engine/thread-collections/'+id+'.json').collection;
  for(const item of [c.root,...c.replies]){
    const [a,b]=libraries.map(({speech,prepare},i)=>{
      const g=speech.draftSpeechEligibility(prepare(item.originalText,'s').spokenText);
      if(g.input.warnings.some(x=>x.includes('NOT_IDEMPOTENT')))corpus.unstable[i]++;
      return g;
    });
    corpus.items++;
    corpus.baseline+=+a.eligible;corpus.candidate+=+b.eligible;
    corpus.gains+=+(!a.eligible&&b.eligible);corpus.losses+=+(a.eligible&&!b.eligible);
    corpus.changed+=+(a.input.spokenText!==b.input.spokenText);
    for(const ch of b.input.changes)if(!a.input.changes.some(old=>old.start===ch.start&&old.after===ch.after))
      corpus.byRule[ch.ruleId]=(corpus.byRule[ch.ruleId]??0)+1;
  }
}
// Can the unchanged one-shot replacement path actually find a verified
// plan? No mutations and no approval. Preserve saved order and contexts.
const archived=dir+'/audit-input/alternatives.json';
assert.equal(sha(fs.readFileSync(archived)),'bc102b8d4fe4542ddae47094ebc7d178580a046ccacf474589eb9a3ea357b98a');
const sessions=read(archived);
const batches=fs.readdirSync(lab+'/corpus/product-jobs/autonomous').map(f=>read(lab+'/corpus/product-jobs/autonomous/'+f));
const {cascadeConversation}=require('../dist/data-engine/content-selection');
const {assessedReplyDecision,MAX_DURATION_CANDIDATES}=require('../dist/data-engine/evaluation-router');
const alternatives=[dir+'/baseline','dist'].map((folder,arm)=>{
  const {pronunciationAlternative}=require(path.resolve(folder,'studio/product-pipeline'));
  const eligible=[],available=[];
  for(const p of source){
    const i=p.i, d=design.scope[i], cell=scored.rows.find(r=>r.key==='d'+i+'-'+arm);
    if(!p.screen||p.source||p.ads||p.mismatch||cell.ready||cell.accepted)continue;
    const row=rows.find(r=>r.sessionId&&sha(r.sessionId)===d.id);
    if(row.reviewedChoice||row.audioExecution?.length||row.pronunciationAlternative||row.durationCorrection)continue;
    eligible.push(i);
    const b=batches.find(b=>b.results.some(r=>r.sessionId===row.sessionId));
    const c=read(lab+'/corpus/data-engine/thread-collections/'+row.collectionId+'.json').collection;
    const a=read(lab+'/corpus/data-engine/ai-assessments/'+row.assessmentId+'.json').assessment;
    const {root,pool}=cascadeConversation(c,c.completedAt,(b.dispatch?.feedUrl||b.dispatch?.contentFirst)?[]:[b.request.topic],{durationPoolLimit:MAX_DURATION_CANDIDATES});
    if(a.collectionId!==row.collectionId||a.rootSourceId!==root.id)continue;
    const replies=pool.filter(t=>row.durationPool.some(v=>v.id===t.id)&&
      a.candidates.some(v=>v.sourceId===t.id&&assessedReplyDecision(v)==='ACCEPT'));
    const projection={...sessions[i],items:sessions[i].items.map(x=>({...x,pronunciationOverrides:{}}))};
    const ids=pronunciationAlternative(projection,root,replies,b.request.speed);
    if(ids)available.push({i,count:ids.length});
  }
  return {arm,eligible,available};
});

// Replay only the production resolver, with the exact provider input and recorded
// response. Atomic batch saves and reloads are real. The Studio mutation is a
// projection in memory, so this is not voice admission or a scheduler run.
async function checkpoints(){
  const scratch=fs.mkdtempSync(path.resolve(dir,'resolver-'));
  const summary=[];
  for(const [arm,{speech,prepare}] of libraries.entries()){
    const {ProductPipelineService}=require(path.resolve(arm?'dist':dir+'/baseline','studio/product-pipeline'));
    let requests=0,ready=0;
    for(const [i,texts] of groups[0].entries()){
      const key='d'+i+'-'+arm;
      const expected=scored.rows.find(r=>r.key===key);
      const batch={id:crypto.randomUUID(),results:[{}],errors:[],stage:'NORMALIZING',status:'RUNNING',dispatch:{aiRequestLimit:1}};
      const items=texts.map((t,j)=>({...prepare(t,'s'+j),selected:true,displayText:t}));
      const session={id:crypto.randomUUID(),revision:1,items};
      const provider={config:()=>read(a2+'/protocol.json').model,completeJson:async req=>{
        const evidence=read(dir+'/response-'+key+'.json');
        const request=arm?speech.pronunciationChoiceRequest(items):speech.groupedPronunciationRequest(items);
        assert.equal(sha(JSON.stringify([req.system,req.input,request.targets])),evidence.digest);
        await req.beforeInvocation(evidence.ledgerId);
        requests++;
        return evidence;
      }};
      const studio={mutate:async(id,patch)=>{
        assert.equal(id,session.id);
        assert.equal(patch.revision,1);
        return {...session,items:items.map((x,j)=>({...x,...patch.items[j]}))};
      }};
      const open=()=>Object.assign(new ProductPipelineService(studio,null,{provider},null),{root:scratch});
      const pipeline=open();
      await pipeline.saveAuto(batch);
      const count=requests;
      for(let restart=0;restart<2;restart++){
        const service=restart?open():pipeline;
        const job=await service.getAuto(batch.id,false);
        const projected=await service.resolveDraftPronunciation(job,job.results[0],session);
        const gates=projected.items.map((x,j)=>{
          assert.equal(x.originalText,texts[j]);
          assert.equal(x.displayText,texts[j]);
          return speech.draftSpeechEligibility(x.spokenText,x.pronunciationOverrides);
        });
        const pass=Number(gates.every(g=>g.eligible));
        assert.equal(pass,expected.ready);
        assert.equal(requests-count,expected.called);
        if(!restart)ready+=pass;
      }
    }
    summary.push({arm,requests,ready,restarts:groups[0].length});
  }
  return summary;
}
checkpoints().then(resolver=>console.log(JSON.stringify({corpus,source,diagnostics,alternatives,resolver})));
