// Score only the locked payloads. No provider, no discovery and no transcription upload.
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto'),assert=require('node:assert/strict');
const [reference,location,token,labelsHash]=process.argv.slice(2),lab=path.resolve(reference),out=path.resolve(location);
const read=f=>JSON.parse(fs.readFileSync(f,'utf8'));
const sha=f=>crypto.createHash('sha256').update(fs.readFileSync(f)).digest('hex');
const at=name=>path.join(out,name+'.json'),get=name=>read(at(name));
assert.equal(sha(at('protocol')),token);
assert.equal(sha(at('agent-key')),labelsHash);
const config=get('protocol'),session=get('end'),suite=get('units'),labels=get('agent-key');
assert.equal(labels.provenance,'AGENT_ASSESSED');
assert.equal(session.results.length,72);
assert.equal(session.stop,undefined);
const main=path.resolve('scripts/stage-a2.cjs');
const referenceRunner=require('module').createRequire(path.resolve(lab,'dist-base/studio/review.cjs'));
const A=referenceRunner('./draft-pronunciation'),C=require('../dist/studio/draft-pronunciation');
const validator={A,B:A,C};
const terms=q=>q.excerpt.match(/\[([^\]]+)\]/u)[1];
const norm=t=>String(t??'').normalize('NFC').trim().toLocaleLowerCase('vi').replace(/\s+/gu,' ');
const sum=(xs,fn)=>xs.reduce((s,t)=>s+Number(fn(t)),0);
const schemaKeys=x=>Object.keys(x).sort().join(',');
function grade(prepared,unit,i,arm){
  const {targets,items,input}=prepared;
  const row={unit:i,split:unit.stratum,arm,eligible:items.every(v=>v.gate.eligible),targets:targets.length,
    calls:0,strictJson:0,shape:0,protocol:0,targetsCorrect:0,readings:0,falseRejections:0,
    wrong:0,trapActivations:0,correct:0,deterministic:0,critical:0,review:0,
    reference:0,denied:0,evidence:0,omitted:prepared.omitted.length,tokens:0,inputTokens:0,outputTokens:0,usd:0,ms:0};
  let accepted=[],raw=[];
  if(targets.length){
    const reply=get('result-'+i+arm);
    row.calls=1;
    for(const field of ['inputTokens','outputTokens','totalTokens'])assert.ok(Number.isFinite(reply.usage[field]));
    Object.assign(row,{tokens:reply.usage.totalTokens,inputTokens:reply.usage.inputTokens,
      outputTokens:reply.usage.outputTokens,usd:reply.usage.estimatedCostUsd,ms:reply.ms});
    assert.equal(reply.model.toLowerCase(),config.model.model.toLowerCase());
    let parsed;
    try{parsed=JSON.parse(reply.content);row.strictJson=1}catch{}
    if(parsed&&schemaKeys(parsed)==='resolutions,schemaVersion'&&parsed.schemaVersion===validator[arm].DRAFT_PRONUNCIATION_VERSION&&Array.isArray(parsed.resolutions)){
      raw=parsed.resolutions;
      row.shape=+raw.every(r=>r&&schemaKeys(r)==='decision,evidenceIds,reading,ref,term'&&
        ['EXPAND','KEEP_REGISTER','REVIEW'].includes(r.decision)&&Array.isArray(r.evidenceIds)&&
        (r.decision==='REVIEW'?r.reading===null:typeof r.reading==='string'));
    }
    let rejected=[];
    try{
      const checked=validator[arm].validateGroupedPronunciation(reply.content,targets);
      accepted=checked.accepted;rejected=checked.rejected;
      row.protocol=+(row.shape&&raw.length===targets.length&&!rejected.length&&targets.every(t=>raw.some(z=>z.ref===t.ref&&z.term===t.term)));
    }catch{row.protocol=0}
    row.denied=rejected.length;
    row.evidence=rejected.filter(t=>t.reason==='EVIDENCE_UNVERIFIED').length;
    row.review=targets.length-accepted.length;
  }
  const remaining=labels.units.filter(z=>z.i===i);
  const paired=new Set();
  for (const t of targets){
    const candidates=remaining.filter(z=>terms(z)===t.term);
    const key=candidates.find(v=>!paired.has(v)&&v.excerpt===t.text.slice(Math.max(0,t.start-53),t.start)+'['+t.term+']'+t.text.slice(t.end,t.end+52));
    assert.ok(key);
    paired.add(key);
    const reading=accepted.find(x=>x.occurrenceId===t.occurrenceId);
    const expanded=reading?.decision==='EXPAND',expected=key.label!=='?';
    const correct=expanded&&expected&&norm(reading.reading)===norm(key.label);
    const supported=raw.some(v=>v?.ref===t.ref&&v.term===t.term&&v.decision==='EXPAND'&&expected&&norm(v.reading)===norm(key.label));
    row.targetsCorrect+=+supported;
    row.falseRejections+=+(supported&&!correct);
    row.readings+=+expanded;
    row.wrong+=+(expanded&&!correct);
    row.trapActivations+=+(expanded&&!expected);
    row.correct+=+correct;
    if(expanded&&!correct)row.critical++;
  }
  row.reference=remaining.filter(k=>k.label!=='?').length;
  // An omitted call does not prove that a reading was resolved. Match a real edit of that term.
  for(const key of remaining.filter(k=>!paired.has(k)&&k.label!=='?')){
    const token=terms(key);
    const matches=items.flatMap(r=>r.gate.input.changes.filter(x=>x.before===token));
    if(matches.length===1&&norm(matches[0].after)===norm(key.label)){row.correct++;row.deterministic++}
  }
  row.resolved=+(row.reference>0&&row.correct===row.reference&&!row.wrong);
  return row;
}
function summarize(rows){
  const totals={};
  for(const k of Object.keys(rows[0]))if(typeof rows[0][k]==='number'&&k!=='unit')totals[k]=+sum(rows,x=>x[k]).toFixed(8);
  totals.units=rows.length;
  totals.meanMs=totals.calls?+(totals.ms/totals.calls).toFixed(1):null;
  totals.usdPerResolved=totals.resolved?+(totals.usd/totals.resolved).toFixed(8):null;
  const times=rows.filter(t=>t.calls).map(y=>y.ms).sort((a,b)=>a-b);
  totals.p95=times[Math.ceil(times.length*.95)-1]??null;
  return totals;
}
// Load the exact frozen input code without invoking its command entry point.
const m=new (require('node:module').Module)(main);
m.filename=main;m.paths=require('node:module').Module._nodeModulePaths(path.dirname(main));
const boundary='async function main()';
const source=fs.readFileSync(main,'utf8');
assert(source.includes(boundary));
process.argv=[process.execPath,main,'verify',lab,out,token];
m._compile(source.split(boundary)[0]+'\nmodule.exports={verify,sequence,make}',main);
const {verify,sequence,make}=m.exports;
const rows=sequence(verify()).map(({arm,unit,i})=>grade(make(unit,arm),unit,i,arm));
const table={};
for(const split of ['gap','control','regression','all']){
  table[split]=Object.fromEntries([...('ABC')].map(k=>[k,summarize(rows.filter(t=>t.arm===k&&(split==='all'||t.split===split)))]));
}
const artifacts=['protocol','agent-key','end','units','admission','diff-dev','diff-eval','diff-gap',...session.results.filter(v=>v.usage).map(x=>'result-'+x.i+x.arm)];
const samples=read(path.join(lab,'http-optimized-a2.json'));
const order=samples.map(v=>v.ms).sort((a,b)=>a-b);
assert.equal(samples.length,100);
const doc={protocol:token,labels:labels.provenance,humanConfirmed:0,scoreSha256:sha(__filename),
 sha256:Object.fromEntries(artifacts.map(a=>[a,sha(at(a))])),counts:{opening:session.opening,final:session.final},
 status:{n:samples.length,p50:order[49],p95:order[94],p99:order[98],max:order[99],reads:sum(samples,x=>x.reads)},
 offline:['dev','eval','gap'].map(f=>get('diff-'+f).summary),table,rows};
assert.equal(sum(rows,x=>x.calls),session.final.requests-session.opening.requests);
assert.equal(doc.counts.final.reportedCostUsd,Number(sum(rows,x=>x.usd).toFixed(8)));
console.log(JSON.stringify(table.all));fs.writeFileSync(at('comparison'),JSON.stringify(doc,null,2)+'\n',{flag:'wx'});
