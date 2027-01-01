// Read-only local artifact verification. Run one decoder at a time.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {execFileSync}=require('node:child_process'),crypto=require('node:crypto');

const {draftSpeechEligibility}=require('../dist/studio/draft-pronunciation');
const json=f=>JSON.parse(fs.readFileSync(f,'utf8'));
const files=d=>fs.existsSync(d)?fs.readdirSync(d).filter(n=>n.endsWith('.json')).map(f=>json(path.join(d,f))):[];
const sha=file=>crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
const runner=(bin,args)=>execFileSync(bin,['-v','error',...args],{stdio:['ignore','pipe','pipe'],maxBuffer:1024*1024*15,windowsHide:true});
const rate=8000;
const samples=f=>((buf)=>new Int16Array(buf.buffer,buf.byteOffset,buf.length/2))(runner('ffmpeg',['-threads','1','-i',f,'-vn','-ac','1','-ar',String(rate),'-f','s16le','-']));
function inventory(root){
  const dir=path.join(root,'renders');
  if(!fs.existsSync(dir))return [];
  const rows=[];
  for(const s of fs.readdirSync(dir,{withFileTypes:true}).filter(x=>x.isDirectory())){
    const file=path.join(root,s.name+'.json');
    if(!fs.existsSync(file))continue;
    const session=json(file);
    for(const task of fs.readdirSync(path.join(dir,s.name))){
      const folder=path.join(dir,s.name,task), artifact=path.join(folder,'video.mp4');
      if(!fs.existsSync(artifact)||!fs.existsSync(path.join(folder,'manifest.json')))continue;
      const m=json(path.join(folder,'manifest.json'));
      if(m.status!=='COMPLETED')continue;
      const snap=path.join(folder,'snapshot.json');
      const items=fs.existsSync(snap)?json(snap).props.timeline?.scenes:null;
      const selected=session.items.find(x=>x.selected&&x.sourceReference?.entityType==='POST');
      const source=items?.[0]?.scene?.sourceReferences?.[0]?.url??selected?.sourceUrl;
      rows.push({session:s.name,job:task,source:source?.match(/\/post\/([A-Za-z0-9_-]+)/u)?.[1],time:m.completedAt});
    }
  }
  return rows;
}
function matchPcm(signal,asset,offset){
  // Measured waveform similarity over voiced samples. AAC and music may differ.
  let best=-1,lag=0;
  for(let shift=-400;shift<=400;shift++){
    let ab=0,aa=0,bb=0;
    for(let i=0;i<asset.length;i+=16){
      const x=asset[i],y=signal[i+offset+shift]??0;
      aa+=x*x;bb+=y*y;ab+=x*y;
    }
    const similarity=ab/Math.sqrt(aa*bb);
    if(similarity>best){best=similarity;lag=shift;}
  }
  return {correlation:+best.toFixed(4),offsetMs:1000*lag/rate};
}
function qa(root,sessionId,jobId){
  const folder=path.join(root,'renders',sessionId,jobId), video=path.join(folder,'video.mp4');
  const session=json(path.join(root,sessionId+'.json')),m=json(path.join(folder,'manifest.json'));
  assert.equal(m.sessionId,sessionId);
  const inventory=files(path.join(root,'automation','videos')).find(v=>v.sessionId===sessionId);
  const registered=inventory.versions.find(v=>v.renderJobId===jobId);
  const probe=JSON.parse(runner('ffprobe',['-show_entries','stream=width,height,codec_name,avg_frame_rate,duration,nb_frames,sample_rate,channels','-of','json',video]));
  const digest=sha(video);
  assert.equal(digest,registered.sha256);
  const track=samples(video);
  const jsonTimeline=json(path.join(folder,'snapshot.json')).props.timeline;
  const scenes=jsonTimeline.scenes.map(scene=>{
    const voice=session.voiceAssets.find(v=>v.id===scene.scene.audioAssetId);
    const gate=draftSpeechEligibility(voice.spokenText,session.items.find(i=>i.id===voice.itemId).pronunciationOverrides);
    const wav=samples(path.join(root,voice.filePath));
    return {order:scene.audioStartFrame,ms:voice.durationMs,hashMatches:voice.ttsInputHash===gate.input.ttsInputHash&&voice.ttsInputText===gate.input.spokenText,
      blocked:gate.material.map(t=>t.term),...matchPcm(track,wav,Math.round(scene.audioStartFrame*rate/jsonTimeline.fps))};
  });
  return {sessionId,jobId,video,sha256:digest,publishable:m.publishable,strategy:m.metrics.executionStrategy,source:inventory.rootSourceId,probe:probe.streams,scenes};
}
function cohort(root){
  const rows=files(path.join(root,'product-jobs','autonomous')).flatMap(b=>b.results);
  return ['b448','e15b','4cfe','702b','225b','c0f9'].map(key=>{
    const row=rows.find(r=>r.sessionId?.startsWith(key));
    const session=json(path.join(root,row.sessionId+'.json'));
    const last=session.voiceJobs.at(-1),diag=last.resourceDiagnostics;
    const admission=diag?.admission;
    return {key,status:row.status,source:row.selectedSourceIds[0],session:row.sessionId,job:row.renderJobId,
      voice:session.voiceAssets?.length??0,selected:session.items.filter(i=>i.selected).length,
      failure:last.failureCategory,phase:admission?.phase,elapsed:last.elapsedMs,
      available:admission?.minimumAvailableMiB,commit:admission?.minimumCommitReserveMiB,
      minRam:diag?.samples.length?Math.min(...diag.samples.map(t=>t.availableMiB)):null,
      peak:diag?.samples.length?Math.max(...diag.samples.map(t=>t.peakRssMiB)):null,
      completed:row.audioExecution?.map(t=>t.outcome),checkpoint:last.checkpointReference};
  });
}
if(require.main===module){
  const [original,resume,...others]=process.argv.slice(2).map(d=>path.resolve(d));
  const prior=others.flatMap(root=>inventory(root).map(r=>({...r,root:path.basename(root)})));
  const completed=cohort(original).filter(c=>c.status==='COMPLETED');
  const output=completed.map(x=>qa(original,x.session,x.job));
  for(const c of cohort(resume).filter(c=>c.status==='COMPLETED'&&!completed.some(x=>x.job===c.job)))output.push(qa(resume,c.session,c.job));
  console.log(JSON.stringify({prior,initial:cohort(original),recovery:cohort(resume),output},null,2));
}
module.exports={qa,inventory};
