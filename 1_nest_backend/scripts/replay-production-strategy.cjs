// Read-only Phase 1 replay. Run npm run build first and pass a recorded data root.
const fs = require('node:fs');
const path = require('node:path');
const { createHash } = require('node:crypto');
const { keywordPerformance, keywordPool, freshDiscovery } = require('../dist/studio/automation-discovery');
const { PRE_SYNTHESIS_TOKENS_PER_MINUTE } = require('../dist/data-engine/evaluation-router');
const { pronunciationAlternative } = require('../dist/studio/product-pipeline');

if (!process.argv[2]) throw Error('Pass a recorded STUDIO_DATA_ROOT');
const root = path.resolve(process.argv[2]);
const read = file => JSON.parse(fs.readFileSync(path.join(root, file), 'utf8'));
const records = folder => fs.readdirSync(path.join(root, folder))
  .filter(name => name.endsWith('.json')).map(name => read(path.join(folder, name)));
const batches = records('product-jobs/autonomous');
const days = records('automation/days');
const reservations = days.flatMap(day => day.reservations);
const policy = read('automation/policy.json');

function wavSeconds(buffer) {
  if (buffer.toString('ascii', 0, 4) !== 'RIFF' || buffer.toString('ascii', 8, 12) !== 'WAVE') return null;
  let rate, data;
  for (let i = 12; i + 8 <= buffer.length;) {
    const length = buffer.readUInt32LE(i + 4);
    if (i + 8 + length > buffer.length) return null;
    const kind = buffer.toString('ascii', i, i + 4);
    if (kind === 'fmt ' && length >= 16) rate = buffer.readUInt32LE(i + 16);
    if (kind === 'data') data = length;
    i += 8 + length + length % 2;
  }
  return rate && data ? data / rate : null;
}

const assets = [];
const seen = new Set();
let checked = 0;
const measuredDrafts = [];
for (const name of fs.readdirSync(path.join(root, 'audio'))) {
  if (!/^[a-f0-9-]{36}$/u.test(name)||!fs.existsSync(path.join(root,name+'.json'))) continue;
  const session = read(name + '.json');
  checked += session.voiceAssets?.length ?? 0;
  const measured = new Map();
  const byItem = new Map(session.items.map(item=>[item.id,item]));
  for (const asset of session.voiceAssets??[]) {
    const item=byItem.get(asset.itemId);
    if (!item || asset.voice!=='my_yen' || !asset.speed || asset.durationEvidence!=='FFPROBE' ||
      item.revision!==asset.itemRevision || item.spokenText!==asset.spokenText ||
      createHash('sha256').update(asset.spokenText).digest('hex')!==asset.textHash) continue;
    const file = path.resolve(root, asset.filePath);
    if (!file.startsWith(path.join(root,'audio',session.id,'assets') + path.sep) || !fs.existsSync(file)) continue;
    const seconds = wavSeconds(fs.readFileSync(file));
    if (!seconds || Math.abs(seconds - asset.durationMs / 1000) > 0.05) continue;
    measured.set(item.sourceReference.entityId, seconds);
    if (seen.has(file)) continue;
    seen.add(file);
    const words = (item.displayText.match(/[\p{L}\p{N}]+/gu) ?? []).length;
    if (words) assets.push({session:session.id, words, speed:asset.speed, seconds});
  }
  const selection = session.items.filter(item=>item.selected);
  if (!selection.length || selection.some(item=>!measured.has(item.sourceReference.entityId))) continue;
  const seconds = session.project.timeline?.totalFrames / session.project.timeline?.fps;
  if (Number.isFinite(seconds)) measuredDrafts.push({
    session:session.id, seconds,
    words:selection.reduce((n,item)=>n+(item.displayText.match(/[\p{L}\p{N}]+/gu)??[]).length,0),
    speed:selection[0].voiceSettings.speed,
  });
}

const summary = values => ({
  meanAbsoluteSeconds: values.length ? values.reduce((s,n)=>s+Math.abs(n),0)/values.length:null,
  meanSignedSeconds: values.length ? values.reduce((s,n)=>s+n,0)/values.length:null,
});
const effectiveRate = values => values.reduce((s,row)=>s+row.words/row.speed,0)*60 / values.reduce((s,row)=>s+row.seconds,0);
const pace = PRE_SYNTHESIS_TOKENS_PER_MINUTE ?? 225;
const estimate = row => row.words*60/(pace*row.speed);
const legacyExpected = row => row.words*30/row.speed*(1/160+1/220);
const validated = reservations.filter(freshDiscovery);
const matches = new Set(keywordPool(policy).filter(row=>row.enabled).map(row=>JSON.stringify([row.topic,row.query])));
const planned = validated.filter(row=>matches.has(JSON.stringify([row.dispatch.topic,row.dispatch.discoveryKeyword??row.dispatch.topic])));
const metrics = keywordPerformance(reservations,batches);
const eligibleYield = rows => {
  const ids = new Set(rows.map(row=>row.batchId));
  const eligible = new Set(batches.filter(batch=>ids.has(batch.id)).flatMap(batch=>batch.results??[])
    .filter(row=>row.durationFeasible||row.selectedSourceIds?.length).map(row=>row.sourceUrl));
  return {discoveryAttempts:rows.length,eligible:eligible.size,perAttempt:rows.length?eligible.size/rows.length:null};
};
const selected = batches.flatMap(batch=>batch.results??[]);
const ledger = fs.readFileSync(path.join(root, 'ai-inference-ledger.jsonl'),'utf8').trim().split(/\r?\n/u)
  .flatMap(line=>{try{return [JSON.parse(line)];}catch{return [];}});
const ledgerIds = new Set(selected.flatMap(row=>row.aiLedgerIds??[]));
const charged = ledger.filter(row=>row.status==='PENDING' && ledgerIds.has(row.ledgerId)).length;
const accepted = new Set(selected.filter(row=>row.assessmentId&&row.selectedSourceIds?.length).map(row=>row.sourceUrl)).size;
const outcomes = {};
for (const row of selected) {
  const reason = row.failureCode ?? row.warnings?.[0]?.split(':')[0] ?? row.status;
  outcomes[reason] = (outcomes[reason] ?? 0) + 1;
}
const cutoff=process.argv[3]?Date.parse(process.argv[3]):Date.now();
if(!Number.isFinite(cutoff))throw Error('Invalid review replay timestamp');
const openReviews=records('automation/reviews').filter(row=>row.status==='OPEN');
const pronunciation=openReviews.filter(row=>row.type==='PRONUNCIATION'&&!row.videoId);
const alternatives=[];
for(const batch of batches){
  for(const row of batch.results??[]){
    if(row.status!=='WAITING_HUMAN'||row.warnings?.[0]!=='PRONUNCIATION_REVIEW_REQUIRED'||
      !row.sessionId||!row.durationPool?.length||!fs.existsSync(path.join(root,row.sessionId+'.json')))continue;
    const [original,...replies]=row.durationPool;
    if(pronunciationAlternative(read(row.sessionId+'.json'),original,replies,batch.request.speed))
      alternatives.push(row.selectedSourceIds[0]);
  }
}
console.log(JSON.stringify({
  historical:eligibleYield(validated), exactConfiguredQueryReplay:eligibleYield(planned), metrics,
  editorialAccepted:accepted, aiRequestsLinked:charged, aiRequestsPerAccepted:accepted?charged/accepted:null, outcomes,
  pronunciationAlternatives:[...new Set(alternatives)],
  reviews:{at:new Date(cutoff).toISOString(),openPronunciation:pronunciation.length,
    afterTtl:pronunciation.filter(row=>Date.parse(row.expiresAt??'')>cutoff ||
      !row.expiresAt&&Date.parse(row.createdAt)+(policy.pronunciationReviewTtlHours??72)*3600000>cutoff).length,
    openFinishedVideoReviews:openReviews.filter(row=>row.videoId).length},
    audio:{checkedAssetRecords:checked, exactValidWavs:assets.length, sessions:new Set(assets.map(row=>row.session)).size,
    fittedRate:effectiveRate(assets), appliedRate:pace,
    legacyExpected:summary(assets.map(row=>legacyExpected(row)-row.seconds)),
    calibrated:summary(assets.map(row=>estimate(row)-row.seconds)),
    previous225:summary(assets.map(row=>row.words*60/(225*row.speed)-row.seconds)),
    leaveOneSessionOut:summary(assets.flatMap(row=>{
      const training=assets.filter(other=>other.session!==row.session);
      return training.length?[row.words*60/(effectiveRate(training)*row.speed)-row.seconds]:[];
    })),
    measuredDrafts, previousFalseRejections:measuredDrafts.filter(row=>row.seconds>=60&&row.seconds<=90&&row.words*60/(225*row.speed)<60).length,
    calibratedFalseRejections:measuredDrafts.filter(row=>row.seconds>=60&&row.seconds<=90&&estimate(row)<60).length,
  },
},null,2));
