// Run from the backend directory on the private intervention lab, after Nest build.
const fs=require('node:fs'), assert=require('node:assert/strict'),path=require('node:path'),crypto=require('node:crypto');
const sha=s=>crypto.createHash('sha256').update(s).digest('hex');
const lab=path.resolve('.studio-data/intervention-6aef991'),stage=path.resolve('.studio-data/stage-a-0567049'),a2=path.resolve('.studio-data/stage-a2');
const read=file=>JSON.parse(fs.readFileSync(file,'utf8'));
const manifest=read(stage+'/manifest.json');
const speech=require('../dist/studio/draft-pronunciation');
const {offlineNormalize}=require('../dist/studio/offline-normalization');
const {pronunciationAlternative}=require('../dist/studio/product-pipeline');
const {cascadeConversation,classifyReplyPromotion}=require('../dist/data-engine/content-selection');
const {assessedReplyDecision,MAX_DURATION_CANDIDATES}=require('../dist/data-engine/evaluation-router');
const {sourceBlockers}=require('../dist/studio/production-contract');
const normalize=item=>({...item,spokenText:offlineNormalize(item).proposedSpokenText});
const {scope}=read(lab+'/design.json');
const items=read(lab+'/audit-input/alternatives.json');
const jobs=fs.readdirSync(stage+'/corpus/product-jobs/autonomous').map(f=>read(stage+'/corpus/product-jobs/autonomous/'+f));
const rows=jobs.flatMap(j=>j.results);
const historical=read(lab+'/score.json').rows;
// Ablation only. Evaluate the pinned, pre-hardening speech gate with the
// model confirmation removed. Never install this gate in a production runtime.
const architecture=process.argv.includes('--architecture');
const historicalGate={};
if(!architecture){
const prior='849310d999cc8e8e91d223d5067f2993ae6c7e7b';
const {execFileSync}=require('node:child_process');
const ts=require('typescript');
const oldSource=execFileSync('git',['show',prior+':1_nest_backend/src/studio/draft-pronunciation.ts'],{encoding:'utf8'});
const compiled=ts.transpileModule(oldSource+'\nexport { corroborated };',{
  compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}
}).outputText;
const localRequire=require('node:module').createRequire(require.resolve('../dist/studio/draft-pronunciation'));
require('node:vm').runInThisContext('(function(exports,require){'+compiled+'\n})')(historicalGate,localRequire);
}
function project(item){
  let previous;
  if(!architecture){
  const former=historicalGate.groupedPronunciationTargets([item]).filter(t=>t.material).flatMap(t=>{
    const reading=historicalGate.corroborated(t);
    return reading?[{...t,reading,decision:'EXPAND',policyVersion:historicalGate.DRAFT_PRONUNCIATION_VERSION}]:[];
  });
  previous=historicalGate.draftSpeechEligibility(item.spokenText,historicalGate.scopedMachineOverrides(item,former));
  }
  const decisions=speech.corroboratedReadings([item]);
  const overrides=speech.scopedMachineOverrides(item,decisions);
  const before=speech.draftSpeechEligibility(item.spokenText,item.pronunciationOverrides);
  const result=speech.draftSpeechEligibility(item.spokenText,overrides);
  assert.equal(result.literal.length,0);
  return {before:before.eligible,legacy:previous?.eligible,gate:result.eligible,readings:decisions.map(d=>d.reading),held:result.material.map(x=>x.term),warnings:result.input.warnings};
}
const drafts=scope.map(d=>{
  const i=d.index;
  const job=rows.find(t=>t.sessionId&&sha(t.sessionId)===d.id);
  assert.equal(sha(JSON.stringify(job.selectedSourceIds)),d.selection);
  const selection=job.durationPool.filter(x=>job.selectedSourceIds.includes(x.id));
  assert.equal(selection.length,job.selectedSourceIds.length);
  const rows2=selection.map((x,j)=>project(normalize({id:'s'+j,revision:0,spokenText:x.text,originalText:x.text})));
  const session=items[i];
  const selected=session.items.filter(t=>t.selected);
  const verified=!sourceBlockers(session).length&&!selected.some(t=>t.sourceReference.entityType==='COMMENT'&&classifyReplyPromotion(t.displayText)==='ADVERTISEMENT')&&
    selection.every(x=>selected.some(y=>y.displayText.replace(/\s+/gu,' ').trim()===x.text.replace(/\s+/gu,' ').trim()));
  const exact=selected.map(t=>project(normalize({...t,spokenText:t.displayText})));
  const prior=historical.find(x=>x.key==='d'+i+'-1');
  const row={i,screen:d.screen,verified,old:prior.ready,before:rows2.every(x=>x.before),legacy:rows2.every(x=>x.legacy),readings:rows2.flatMap(x=>x.readings),held:rows2.flatMap(x=>x.held),
    numeric:rows2.some(x=>x.warnings.length),selected:rows2.every(x=>x.gate),sessionSpeech:exact.every(x=>x.gate),alternative:false};
  if(verified&&!row.sessionSpeech&&!job.reviewedChoice&&!job.audioExecution?.length&&!job.pronunciationAlternative&&!job.durationCorrection){
    const b=jobs.find(b=>b.results.some(x=>x.sessionId===job.sessionId));
    const col=read(stage+'/corpus/data-engine/thread-collections/'+job.collectionId+'.json').collection;
    const a=read(stage+'/corpus/data-engine/ai-assessments/'+job.assessmentId+'.json').assessment;
    const {root,pool}=cascadeConversation(col,col.completedAt,(b.dispatch?.feedUrl||b.dispatch?.contentFirst)?[]:[b.request.topic],{durationPoolLimit:MAX_DURATION_CANDIDATES});
    assert.equal(a.rootSourceId,root.id);
    const verifiedPool=pool.filter(t=>job.durationPool.some(x=>x.id===t.id)&&a.candidates.some(x=>x.sourceId===t.id&&assessedReplyDecision(x)==='ACCEPT'));
    row.alternative=!!pronunciationAlternative(session,root,verifiedPool,b.request.speed);
  }
  return row;
});
const examples=read(a2+'/units.json');
const groups=examples.map((group,i)=>{
  const projected=group.texts.map((text,j)=>project(normalize({id:'s'+j,spokenText:text,originalText:text,revision:0})));
  return {i,before:projected.every(t=>t.before),legacy:projected.every(t=>t.legacy),ready:projected.every(t=>t.gate)};
});
let count=0,changes=0,passes=0,blocks=0,unresolved=0;
const terms={},strata={};
for(const [group,ids] of Object.entries(manifest.groups))for(const id of ids){
  const p='data-engine/thread-collections/'+id+'.json';
  const file=fs.readFileSync(stage+'/corpus/'+p);
  assert.equal(sha(file),manifest.files[p]);
  const c=JSON.parse(file).collection;
  for(const x of [c.root,...c.replies]){
    const item=normalize({id:x.id,spokenText:x.originalText,originalText:x.originalText,revision:0});
    const g=project(item);
    const stratum=strata[group]??={items:0,passed:0,held:0,nonIdempotent:0};
    stratum.items++;
    stratum.passed+=Number(g.gate);
    stratum.held+=g.held.length;
    stratum.nonIdempotent+=Number(normalize(item).spokenText!==item.spokenText);
    count++;
    if(g.gate)passes++;
    if(g.held.length)blocks++;
    unresolved+=g.held.length;
    changes+=g.readings.length;
    for(const s of g.readings)terms[s]=(terms[s]??0)+1;
  }
}
console.log(JSON.stringify({count,changes,passes,blocks,unresolved,terms,groups,drafts,strata}));
