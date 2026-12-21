import { CONTENT_FIRST_LABEL, type AutomationPolicy, type ProductionReservation } from './automation.types';
import type { AutonomousProductBatch } from './product-pipeline';

export const CONTENT_FIRST_QUERIES = ['chuyện vui','kể chuyện','mẹo hay','đời sống','tâm sự','chuyện phố','đi làm','học hỏi'];

export const freshDiscovery = (row: ProductionReservation) => row.dispatch && !row.dispatch.recovery;
export const keywordPool = (policy: AutomationPolicy) => policy.keywordPool ??
  policy.topics.map(topic => ({topic,query:topic,enabled:true}));
const key = (topic:string, query:string) => JSON.stringify([topic,query]);
const queryFor = (row: ProductionReservation) => row.dispatch.feedUrl ?? row.dispatch.discoveryKeyword ?? row.dispatch.topic;
const minutes = (n:number) => n * 60_000;

export function keywordOutcome(row: ProductionReservation) {
  const codes = (row.discoveryErrors ?? [row.error]).filter(Boolean);
  if(codes.some(code=>/ACCESS|LOGIN|CAPTCHA|AUTHENTICATION|HTTP_(?:401|403|429)|QUOTA_EXHAUSTED|RATE_LIMIT/.test(code)))return 'ACCESS_RESTRICTED';
  if(row.infrastructureFailure || codes.some(code=>/RESOURCE|TIMEOUT|NETWORK|BROWSER/.test(code)))return 'TEMPORARY_INFRASTRUCTURE';
  if(codes.some(code=>/NO_NEW_CANDIDATES/.test(code)))return 'DUPLICATE_SATURATION';
  if(codes.some(code=>/PARSER_FAILURE|EXACT_ROOT_BODY_UNVERIFIED|MALFORMED_RESPONSE/.test(code)))return 'PARSER_FAILURE';
  if(codes.includes('CONVERSATION_NO_PUBLIC_CANDIDATES')&&codes.includes('DISCOVERY_UNKNOWN_AT_DISCOVERY'))
    return 'UNCONFIRMED_EMPTY';
  if(row.discoveryOutcome==='EMPTY')return 'EMPTY';
  return row.discoveryOutcome ?? 'UNKNOWN';
}

export function keywordPerformance(reservations: ProductionReservation[], batches: AutonomousProductBatch[]) {
  const byId = new Map(batches.map(batch=>[batch.id,batch]));
  const rows = new Map<string,ReturnType<typeof newMetrics>>();
  const originByCollection = new Map<string,ReturnType<typeof newMetrics>>();
  const newMetrics = (topic:string, query:string) => ({
    topic,query,searchAttempts:0,roots:new Set<string>(),duplicates:new Set<string>(),
    duplicateCoverage:0,collections:new Set<string>(),verifiedCollections:0,capturedSearches:0,
    feasible:new Set<string>(),accepted:new Set<string>(),videos:new Set<string>(),
    failureCategories:{} as Record<string,number>,processingMs:0,
  });
  for(const reservation of reservations.filter(row=>freshDiscovery(row)&&row.error!=='DISCOVERY_KEYWORD_DISABLED')){
    const topic=reservation.dispatch.topic, query=queryFor(reservation), metricKey=key(topic,query);
    const metric=rows.get(metricKey)??newMetrics(topic,query);
    rows.set(metricKey,metric);
    metric.searchAttempts++;
    if(reservation.finishedAt){
      const outcome=keywordOutcome(reservation);
      if(outcome!=='RESULTS')metric.failureCategories[outcome]=(metric.failureCategories[outcome]??0)+1;
      metric.processingMs+=Math.max(0,Date.parse(reservation.finishedAt)-Date.parse(reservation.createdAt))||0;
    }
    const batch=byId.get(reservation.batchId);
    for(const id of batch?.collected?.discoveredSourceIds??[])metric.roots.add(id);
    if(batch?.collected?.duplicateSourceIds){
      metric.duplicateCoverage++;
      for(const id of batch.collected.duplicateSourceIds)metric.duplicates.add(id);
    }
    for(const id of batch?.collected?.collectedSourceIds??[])metric.collections.add(id);
    metric.verifiedCollections+=batch?.collected?.collectedRoots??0;
    if(batch?.collected?.collectedRoots>0)metric.capturedSearches++;
    for(const row of batch?.results??[]){
      if(row.collectionId && !originByCollection.has(row.collectionId))originByCollection.set(row.collectionId,metric);
    }
  }
  for(const batch of batches){
    for(const row of batch.results??[]){
      const collectionId=row.collectionId??batch.dispatch?.recovery?.collectionId;
      const metric=originByCollection.get(collectionId);
      if(!metric)continue;
      if(row.durationFeasible||row.selectedSourceIds?.length)metric.feasible.add(collectionId);
      if(row.assessmentId&&row.selectedSourceIds?.length)metric.accepted.add(collectionId);
      if(row.status==='COMPLETED'&&row.artifact?.validation==='MACHINE_VALIDATED')metric.videos.add(collectionId);
    }
  }
  return [...rows.values()].map(({roots,duplicates,collections,feasible,accepted,videos,...metric})=>({
    ...metric,uniqueRoots:roots.size,duplicateRoots:metric.duplicateCoverage?duplicates.size:null,
    uniqueVerifiedCollections:collections.size,durationFeasible:feasible.size,editorialAccepted:accepted.size,finishedVideos:videos.size,
  }));
}

export function nextDiscovery(policy: AutomationPolicy, today: ProductionReservation[], history: ProductionReservation[],
  batches: AutonomousProductBatch[], now: Date, authorizedFeeds: string[] = [], authorizedSearch = false) {
  const fresh=today.filter(freshDiscovery);
  if(policy.dailyDiscoveryLimit!==null&&fresh.length>=policy.dailyDiscoveryLimit)return {blocker:'DISCOVERY_EXHAUSTED'} as const;
  const contentFirst=policy.discoveryStrategy==='CONTENT_FIRST';
  const queries=contentFirst ? [...authorizedFeeds,...(authorizedSearch?CONTENT_FIRST_QUERIES:[])].map(query=>({topic:CONTENT_FIRST_LABEL,query})) : keywordPool(policy).filter(row=>row.enabled);
  if(!queries.length)return {blocker:contentFirst?'CONTENT_FIRST_AUTHORIZED_SOURCE_REQUIRED':'NO_ENABLED_DISCOVERY_KEYWORDS'} as const;
  const past=history.filter(row=>freshDiscovery(row)&&row.error!=='DISCOVERY_KEYWORD_DISABLED'&&row.finishedAt&&Date.parse(row.finishedAt)<=now.getTime())
    .sort((a,b)=>Date.parse(a.finishedAt)-Date.parse(b.finishedAt));
  const stats=new Map(keywordPerformance(past,batches).map(row=>[key(row.topic,row.query),row]));
  const last=past[past.length-1];
  const rateLimited = (row: ProductionReservation) =>
    (row.discoveryErrors??[]).some(code=>/HTTP_429|DISCOVERY_RATE_LIMIT/.test(code));
  const lastBroadSearch=contentFirst?past.filter(row=>row.dispatch.contentFirst&&!row.dispatch.feedUrl).slice(-1)[0]:undefined;
  const broadSearchBlocked=lastBroadSearch&&keywordOutcome(lastBroadSearch)==='ACCESS_RESTRICTED'&&!rateLimited(lastBroadSearch);
  const lastFeed=contentFirst?past.filter(row=>row.dispatch.feedUrl||row.dispatch.contentFirst).slice(-1)[0]:undefined;
  if(lastFeed&&rateLimited(lastFeed)){
    const retryAt=Date.parse(lastFeed.finishedAt)+minutes(30);
    if(retryAt>now.getTime())return {blocker:'DISCOVERY_RECOVERY_COOLDOWN',nextProbeAt:new Date(retryAt).toISOString()} as const;
  }
  const pacing=(policy.dailyAttemptLimit===null||policy.dailyDiscoveryLimit===null)&&last
    ?Date.parse(last.finishedAt)+minutes(1):0;
  let earliest=Infinity;
  const choices:Array<{topic:string;keyword:string;n:number;score:number;lastAt:string;saturated:boolean}>=[];
  for(const row of queries){
    if(broadSearchBlocked&&CONTENT_FIRST_QUERIES.includes(row.query))continue;
    const id=key(row.topic,row.query);
    const attempts=past.filter(slot=>key(slot.dispatch.topic,queryFor(slot))===id);
    const recent=attempts[attempts.length-1];
    const outcome=recent?keywordOutcome(recent):'RESULTS';
    if(contentFirst&&outcome==='ACCESS_RESTRICTED'&&!rateLimited(recent))continue;
    const empty=(value:string)=>['EMPTY','DUPLICATE_SATURATION','UNCONFIRMED_EMPTY'].includes(value);
    let failures=0;
    for(let i=attempts.length-1;i>=0&&(empty(outcome)?empty(keywordOutcome(attempts[i])):keywordOutcome(attempts[i])===outcome);i--)failures++;
    const delay=outcome==='RESULTS'?0:
      empty(outcome)?minutes(Math.min(90,15*2**Math.min(3,Math.max(0,failures-1)))):
      minutes(Math.min(30,2**Math.min(5,Math.max(0,failures-1))));
    const due=Math.max(pacing,recent?Date.parse(recent.finishedAt)+delay:0);
    earliest=Math.min(earliest,due);
    if(due>now.getTime())continue;
    const metric=stats.get(id);
    // Prioritize learning something new after repeated searches that consume
    // collection budget but fail the editorial funnel.
    const lowConversion=!!metric&&metric.capturedSearches>=2&&
      metric.uniqueVerifiedCollections>=6&&metric.editorialAccepted/metric.uniqueVerifiedCollections<0.15;
    const n=attempts.length;
    const score=metric?(metric.finishedVideos*12+metric.editorialAccepted*4+metric.durationFeasible*2+
      Math.min(metric.uniqueVerifiedCollections,metric.durationFeasible*2)+Math.min(metric.uniqueRoots,10)*0.1)/(n+2):0;
    choices.push({topic:row.topic,keyword:row.query,n,score,lastAt:recent?.finishedAt??'',
      saturated:lowConversion||empty(outcome)});
  }
  // Every fourth fresh opportunity explores the least tried eligible query.
  const explore=past.length%4===0;
  choices.sort((a,b)=>Number(a.saturated)-Number(b.saturated)||
    (explore?a.n-b.n:b.score-a.score)||a.lastAt.localeCompare(b.lastAt)||a.n-b.n);
  if(choices[0])return {topic:choices[0].topic,keyword:choices[0].keyword,blocker:undefined};
  if(!Number.isFinite(earliest))return {blocker:'CONTENT_FIRST_FEED_ACCESS_RESTRICTED'} as const;
  return {blocker:'DISCOVERY_RECOVERY_COOLDOWN',nextProbeAt:new Date(earliest).toISOString()} as const;
}
