// Read-only inspection. Run on a stopped, isolated root after the launcher exits.
const fs=require('fs'),path=require('path'),crypto=require('crypto'),assert=require('assert/strict');
const {execFileSync}=require('child_process');
const {qa,inventory}=require('./release-verify.cjs');
const only=process.env.KOKORO_VERIFY_INDEX;
const [lab,root,...archives]=process.argv.slice(2).map(x=>path.resolve(x));
assert(lab&&root&&archives.length);
const json=p=>JSON.parse(fs.readFileSync(p,'utf8').replace(/^\uFEFF/,''));
const hash=p=>crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex');
assert(fs.existsSync(path.join(root,'.standalone-batch-pilot-v1')));
assert(['DISABLED','BLOCKED'].includes(json(path.join(root,'automation/policy.json')).mode));
const pin=json(path.join(lab,'locked.json'));
assert.deepEqual(pin.locked.map(x=>x.i),[12,20,15]);
assert.equal(new Set(pin.locked.map(x=>x.source)).size,pin.locked.length);
const old=archives.flatMap(inventory);
function memory(n){
  const file=path.join(lab,(process.env.KOKORO_TRACE_PREFIX||'captured')+'-'+n+'.jsonl');
  if(!fs.existsSync(file))return null;
  const rows=fs.readFileSync(file,'utf8').trim().split(/\r?\n/u).map(s=>JSON.parse(s));
  const tts=rows.filter(m=>m.workers.some(p=>p.name==='python.exe'&&p.private>75));
  const high=field=>Math.max(0,...rows.map(v=>v[field]));
  const pick=type=>Math.max(0,...rows.map(x=>x.workers.filter(p=>p.name===type).reduce((n,p)=>n+p.rss,0)));
  return {samples:rows.length,firstFree:rows[0].availableMiB,minFree:Math.min(...rows.map(s=>s.availableMiB)),
    maxTreeRss:high('treeRss'),maxTreePrivate:high('treePrivate'),minTreeFreeDuringTts:tts.length?Math.min(...tts.map(t=>t.availableMiB)):null,
    maxOtherApprox:high('nonTreeUsedApprox'),node:pick('node.exe'),python:pick('python.exe'),launcher:pick('powershell.exe'),
    peakOfTree:rows.reduce((a,b)=>a.treeRss>b.treeRss?a:b)};
}
const results=pin.locked.filter(k=>!only||String(k.i)===only).map(k=>{
  const batch=json(path.join(root,'product-jobs/autonomous',k.batch+'.json'));
  const rows=batch.results.filter(r=>r.sessionId===k.session);
  assert.equal(rows.length,1);
  const row=rows[0],s=json(path.join(root,k.session+'.json'));
  assert.equal(row.selectedSourceIds[0],k.source);
  const chunks=path.join(root,'audio',k.session,'chunks');
  const checks=fs.existsSync(chunks)?fs.readdirSync(chunks).filter(id=>/^[a-f0-9]{64}$/.test(id)).map(id=>{
    const dir=path.join(chunks,id);
    const m=json(path.join(dir,'manifest.json'));
    assert.equal(m.synthesisKey,id);
    const done=m.chunks.filter(x=>x.status==='COMPLETED');
    for(const c of done){
      assert.equal(c.relativePath,String(c.index).padStart(3,'0')+'.wav');
      assert.equal(hash(path.join(dir,c.relativePath)),c.sha256);
    }
    return {id,backend:m.backend||'pytorch-legacy',input:m.inputHash,complete:done.length,total:m.chunks.length,
      rows:done.map(c=>[c.index,c.sha256,c.diagnostics?.reused])};
  }):[];
  const record={i:k.i,source:k.source,unique:!old.some(r=>r.source===k.source||r.session===k.session),
    status:row.status,reason:row.warnings?.[0],duration:row.timelineSeconds,probe:batch.ttsWait?.sessionId===k.session?batch.ttsWait.status:null,
    jobs:s.voiceJobs?.map(t=>[t.status,t.elapsedMs,t.failureCategory]),render:row.renderJobId,
    audio:s.voiceAssets?.map(asset=>{
      const detail=asset.synthesisMetrics;
      return {sha:hash(path.join(root,asset.filePath)),ms:asset.durationMs,backend:detail?.backend,hash:asset.ttsInputHash,
        actual:asset.synthesisPerformed,loads:detail?.modelLoads,reused:detail?.reusedChunks,generated:detail?.synthesizedChunks,
        seconds:detail?.elapsedMs/1000,torch:detail?.torchImported,transformers:detail?.transformersImported,
        words:detail?.chunkSamples?.flatMap(t=>t.words??[]).length,progress:detail?.chunkSamples?.map(t=>t.reused===true)};
    }),checks,memory:memory(k.i)};
  if(row.status==='COMPLETED'&&row.renderJobId){
    const video=qa(root,k.session,row.renderJobId);
    assert.equal(video.source,k.source);
    assert(!old.some(o=>o.job===row.renderJobId));
    const v=video.probe.find(t=>t.codec_name==='h264'), audio=video.probe.find(t=>t.codec_name==='aac');
    const seconds=Number(v.duration);
    assert(v.width===1080&&v.height===1920&&v.avg_frame_rate==='60/1'&&seconds>=60&&seconds<=90);
    assert(Math.abs(seconds*60-Number(v.nb_frames))<0.01&&Math.abs(seconds-Number(audio.duration))<.1);
    assert.equal(audio.channels,2);
    assert.equal(audio.sample_rate,'48000');
    assert.equal(video.strategy,'SPARSE_STATIC');
    assert.equal(video.publishable,false);
    execFileSync('ffmpeg',['-v','error','-xerror','-threads','1','-i',video.video,'-f','null','-'],{timeout:360000});
    record.video=video;
  }
  return record;
});
assert(results.length);
console.log(JSON.stringify({lock:hash(path.join(lab,'locked.json')),results,inspected:results.length,denominator:pin.locked.length,
  technical:results.filter(t=>t.video).length,novel:results.filter(t=>t.video&&t.unique).length},null,2));
