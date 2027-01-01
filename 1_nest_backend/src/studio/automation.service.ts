import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  OnModuleDestroy,
  OnModuleInit,
  StreamableFile,
} from '@nestjs/common';
import { createReadStream, promises as fs } from 'fs';
import { randomUUID } from 'crypto';
import { freemem } from 'os';
import { AutomationStore, automationKey } from './automation.store';
import {
  AutomationReviewService,
  automationRequestId,
  countOpenExceptionReviews,
  sourceId,
} from './automation-review.service';
import {
  defaultAutomationPolicy,
  isWaitingInInventory,
  type AutomationPolicy,
  type ProductionDay,
  type ProductionReservation,
  type ProducedVideo,
  type ReviewRequest,
} from './automation.types';
import {
  ProductPipelineService,
  activeTtsRecovery,
  automaticAiLedgerIds,
  seriousDraftDurationStatus,
  type AutonomousProductBatch,
  type AutonomousVideoResult,
} from './product-pipeline';
import { StudioService } from './studio.service';
import { canonicalPost } from '../data-engine/conversation-identity';
import { isAiAvailabilityFailure } from '../data-engine/ai-provider';
import { validateDraftArtifact } from './production-artifact';
import { isOperatorRenderPreset } from './render.types';
import { assertRenderable } from './production-contract';
import { productionPowerStatus } from './production-power';
import { probeNativeBrowserMonitor } from '../data-engine/browser-resource-guard';
import { isBrowserInfrastructureFailure } from '../data-engine/browser-resource-policy';
import type { AutomationInfrastructureRecovery } from './automation.types';
import {productionLocalClock, productionWindow} from './automation-window';
export {productionWindow} from './automation-window';
import { CONTENT_FIRST_QUERIES, freshDiscovery, keywordPool, keywordPerformance, nextDiscovery } from './automation-discovery';
const active = (r: ProductionReservation) =>
  r.status === 'RESERVED' || r.status === 'RUNNING';
const terminal = (b: AutonomousProductBatch) =>
  !['QUEUED', 'RUNNING'].includes(b.status);
const clock = /^(?:[01]\d|2[0-3]):[0-5]\d$/;

function batchPilotWindow(now: Date, schedule: AutomationPolicy['schedule']) {
  const window = productionWindow(now, schedule);
  const localClock = productionLocalClock(now);
  const nextDay = schedule.enabled && schedule.start<schedule.end && localClock.hour+':'+localClock.minute>=schedule.end;
  const dayKey = nextDay ? productionWindow(new Date(now.getTime()+86400000),schedule).dayKey : window.dayKey;
  const end = schedule.enabled ? schedule.end : '00:00';
  const overnight = !schedule.enabled || schedule.start>schedule.end;
  return {dayKey,endsAt:new Date(Date.parse(dayKey+'T'+end+':00+07:00')+(overnight?86400000:0)).toISOString()};
}

export function validateAutomationPolicy(value: AutomationPolicy) {
  const ranges: Record<string, number> = {
    dailyVideoLimit: 100,
    dailyAttemptLimit: 100,
    dailyDiscoveryLimit: 100,
    dailyRerenderLimit: 100,
    dailyAiRequestLimit: 1000,
    maxPendingVideos: 100,
    maxPendingReviews: 100,
  };
  if (
    value?.schemaVersion !== 'automation-policy/1' ||
    !Number.isSafeInteger(value.revision) ||
    value.revision < 0 ||
    !['DISABLED', 'ENABLED', 'DRAINING', 'BLOCKED'].includes(value.mode) ||
    !['INVENTORY','DAILY_TARGET'].includes(value.productionMode) ||
    !['CONTENT_FIRST','TOPIC_FIRST'].includes(value.discoveryStrategy) ||
    value.timezone !== 'Asia/Ho_Chi_Minh' ||
    typeof value.schedule?.enabled !== 'boolean' ||
    !clock.test(value.schedule.start) ||
    !clock.test(value.schedule.end) ||
    value.schedule.start === value.schedule.end ||
    !Array.isArray(value.topics) ||
    value.topics.length > 30 ||
    value.topics.some(
      (t) => typeof t !== 'string' || !t.trim() || t.length > 120,
    ) ||
    new Set(value.topics).size !== value.topics.length ||
    Object.entries(ranges).some(
      ([k, max]) =>
        (value[k]===null && ['dailyAttemptLimit','dailyDiscoveryLimit'].includes(k)) ? false :
        !Number.isSafeInteger(value[k]) ||
        value[k] < (k === 'dailyRerenderLimit' ? 0 : 1) ||
        value[k] > max,
    ) ||
    (value.keywordPool!==undefined && (!Array.isArray(value.keywordPool) || value.keywordPool.length>150 ||
      value.keywordPool.some(row=>!row || !value.topics.includes(row.topic) || typeof row.query!=='string' ||
        !row.query.trim() || row.query!==row.query.trim() || row.query.length>120 || typeof row.enabled!=='boolean') ||
      new Set(value.keywordPool.map(row=>JSON.stringify([row.topic,row.query.toLocaleLowerCase('vi').normalize('NFC')]))).size!==value.keywordPool.length)) ||
    (value.pronunciationReviewTtlHours!==undefined && (!Number.isInteger(value.pronunciationReviewTtlHours) ||
      value.pronunciationReviewTtlHours<1 || value.pronunciationReviewTtlHours>720)) ||
    !isOperatorRenderPreset(value.renderPreset) ||
    !['EXCEPTION_ONLY', 'REVIEW_BEFORE_RENDER'].includes(
      value.approvalPolicy,
    ) ||
    value.maxConcurrentHeavyWorkers !== 1 ||
    value.autoPublish !== false ||
    (value.pilotWindow!==undefined && (!/^\d{4}-\d{2}-\d{2}$/.test(value.pilotWindow?.dayKey) ||
      !Number.isFinite(Date.parse(value.pilotWindow?.endsAt))))
  )
    throw new BadRequestException('INVALID_AUTOMATION_POLICY');
  return value;
}

function dailyTarget(policy: AutomationPolicy) {
  return policy.productionMode==='DAILY_TARGET' || policy.pilotWindow ? policy.dailyVideoLimit : null;
}

export function productionUsage(day: ProductionDay) {
  const rows = day.reservations;
  const candidates = rows.filter((r) => !r.dispatch),
    batches = rows.filter((r) => r.dispatch);
  return {
    newVideos: candidates.filter(
      (r) => r.kind === 'NEW_VIDEO' && r.status === 'COMPLETED',
    ).length,
    waiting: candidates.filter(
      (r) => r.kind === 'NEW_VIDEO' && r.status === 'WAITING_HUMAN',
    ).length,
    attempts:
      candidates.filter((row) => !row.cachedRecovery && !row.chargedContinuation).length +
      batches.reduce((n,r)=>{
        if(active(r)||r.dispatch?.recovery?.cacheOnly||r.dispatch?.recovery?.continuation) return n;
        const evaluated=candidates.filter(c=>c.batchId===r.batchId&&c.kind==='NEW_VIDEO'&&!c.cachedRecovery&&!c.chargedContinuation).length;
        const acquisitions=r.acquisitionAttempts??0;
        // Old ledgers lack acquisition evidence and keep their original accounting.
        return n+Math.max(0,acquisitions-evaluated,(r.acquisitionAttempts===undefined&&!r.infrastructureFailure&&!evaluated)?1:0);
      },0),
    discoveryAttempts: batches.filter(freshDiscovery).length,
    rerenders: candidates.filter((r) => r.kind === 'RERENDER').length,
    aiRequests: new Set(candidates.flatMap(row=>row.aiLedgerIds??[])).size,
  };
}

@Injectable()
export class AutomationService implements OnModuleInit, OnModuleDestroy {
  private timeout: ReturnType<typeof setTimeout>;
  private owned = false;
  private stopped = false;
  private running: Promise<void>;
  private blocker: string | null = null;
  private discoveryRetryAt: string | null = null;
  constructor(
    readonly store: AutomationStore,
    readonly review: AutomationReviewService,
    readonly pipeline: ProductPipelineService,
    readonly studio: StudioService,
  ) {}

  private configured() {
    return (
      process.env.STUDIO_AUTOMATION_ENABLED === '1' &&
      process.env.STUDIO_OPERATOR_ONLY !== '1' &&
      (process.env.STUDIO_AUTOMATION_TOKEN?.length ?? 0) >= 32
    );
  }
  async onModuleInit() {
    await this.store.claim();
    this.owned = true;
    if (this.configured()) this.schedule(0);
  }
  async onModuleDestroy() {
    this.stopped = true;
    clearTimeout(this.timeout);
    await this.running?.catch(() => undefined);
    await this.revisionWorker?.catch(() => undefined);
    await this.store.release();
  }
  private schedule(delay = 15000) {
    if (this.stopped || !this.owned) return;
    this.timeout = setTimeout(() => {
      this.running = this.tick()
        .catch((error) => {
          this.blocker = (error as Error).message.slice(0, 150);
        })
        .finally(() => {
          this.running = undefined;
          this.schedule();
        });
    }, delay);
    this.timeout.unref();
  }
  private requireOwner() {
    if (!this.owned || !this.configured())
      throw new ForbiddenException('AUTHORIZATION_REQUIRED');
  }
  async policy() {
    const stored=await this.store.policy();
    return validateAutomationPolicy({
      ...stored,
      ...(stored.productionMode===undefined ? {productionMode:stored.pilotWindow?'DAILY_TARGET':'INVENTORY'} : {}),
      discoveryStrategy: stored.discoveryStrategy ?? (stored.pilotWindow?'TOPIC_FIRST':'CONTENT_FIRST'),
      ...(stored.dailyDiscoveryLimit===undefined ? {dailyDiscoveryLimit:defaultAutomationPolicy().dailyDiscoveryLimit} : {}),
    });
  }

  private authorizedContentFeeds() {
    return this.pipeline.authorizedContentFeeds?.() ?? [];
  }

  private authorizedContentSearch() {
    return this.pipeline.authorizedContentSearch?.() === true;
  }

  async prepareRuntimeShutdown() {
    this.requireOwner();
    return this.store.serialize(async () => {
      const policy = await this.policy();
      if (!['DISABLED','BLOCKED'].includes(policy.mode) ||
          this.pipeline.hasActiveAuto() || this.studio.hasHeavyWorker())
        throw new ConflictException('RUNTIME_NOT_IDLE');
      await this.studio.withControlledCollection(async () => undefined);
      return { status: 'WORKERS_RELEASED' };
    });
  }

  async retryAi() {
    this.requireOwner();
    const policy=await this.policy();
    if(policy.mode!=='ENABLED') throw new ConflictException('AUTOMATION_NOT_ENABLED');
    const recovery=this.pipeline.ai?.provider?.recoveryStatus?.() ?? null;
    if(!recovery)return {status:'NO_RETRY_PENDING',recovery};
    if(!recovery.probeReady)return {status:'WAITING',recovery};
    // Wake the existing scheduler. The next eligible real inference is the
    // probe and must still pass the normal runtime and provider admissions.
    if(!this.running){
      clearTimeout(this.timeout);
      this.schedule(0);
    }
    return {status:'PROBE_REQUESTED',recovery};
  }

  configure(body: any, action: 'PATCH' | 'START' | 'STOP') {
    this.requireOwner();
    return this.store.serialize(async () => {
      const policy = await this.policy(),
        requestId = automationRequestId(body?.requestId);
      const timeout = action==='START'?body?.retryTtsTimeout:undefined;
      const continuation=action==='START'?body?.continueTtsAdmission:undefined;
      const savedOnly=process.env.STUDIO_AUTOMATION_SAVED_BATCH_ID;
      const editorialBatch=process.env.STUDIO_AUTOMATION_EDITORIAL_RESUME_BATCH;
      const recovery=continuation??timeout;
      if((timeout!==undefined||continuation!==undefined)&&(!recovery||typeof recovery!=='object'||body.retryTtsAdmission===true||
         (timeout!==undefined&&continuation!==undefined)||Object.keys(recovery).length!==4||
         !['batchId','sessionId','itemId'].every(key=>typeof recovery[key]==='string'&&/^[a-f0-9-]{36}$/.test(recovery[key]))||
         typeof recovery.failedAt!=='string'||!Number.isFinite(Date.parse(recovery.failedAt))))
        throw new BadRequestException(continuation!==undefined?'INVALID_TTS_ADMISSION_CONTINUATION':'INVALID_TTS_TIMEOUT_RECOVERY');
      const patch = action === 'PATCH' ? body?.policy : undefined,
        additional = action === 'PATCH' ? body?.additionalVideos : undefined,
        digest = recovery ? automationKey(action,body.revision,continuation?'continueTtsAdmission':'retryTtsTimeout',recovery) : body?.retryTtsAdmission===true&&action==='START'
          ? automationKey(action,body?.revision,patch,'retryTtsAdmission')
          : additional===undefined ? automationKey(action, body?.revision, patch)
            : automationKey(action,body?.revision,patch,additional);
      if (policy.requestId === requestId) {
        if (policy.mutationKey !== digest)
          throw new ConflictException('AUTOMATION_REQUEST_ID_CONFLICT');
        return policy;
      }
      if(action==='START'&&process.env.STUDIO_AUTOMATION_COLLECTION_BATCH) {
        const scoped=process.env.STUDIO_AUTOMATION_COLLECTION_BATCH;
        if(policy.mode!=='DISABLED'||policy.autoPublish||policy.pilotWindow||this.pipeline.hasActiveAuto()||this.studio.hasHeavyWorker())
          throw new ConflictException('RECOVERY_REQUIRES_DISABLED_RUNTIME');
        const infra=await this.store.get<AutomationInfrastructureRecovery>('infrastructure','browser');
        if(infra?.status!=='CLEARED'||!await this.hasBrowserProof(scoped)||!this.pipeline.productionLiveAuthorized())
          throw new ConflictException('VERIFIED_BROWSER_HANDOFF_REQUIRED');
      }
      if (body?.revision !== policy.revision)
        throw new ConflictException('STALE_REVISION');
      const mutable = new Set([
        'schedule',
        'topics',
        'dailyVideoLimit',
        'productionMode',
        'discoveryStrategy',
        'dailyAttemptLimit',
        'dailyDiscoveryLimit',
        'keywordPool',
        'pronunciationReviewTtlHours',
        'dailyRerenderLimit',
        'dailyAiRequestLimit',
        'maxPendingVideos',
        'maxPendingReviews',
        'renderPreset',
        'approvalPolicy',
      ]);
      if (
        action === 'PATCH' &&
        (!patch ||
          typeof patch !== 'object' ||
          Array.isArray(patch) ||
          Object.keys(patch).some((k) => !mutable.has(k)))
      )
        throw new BadRequestException('INVALID_AUTOMATION_POLICY');
      if (patch?.schedule && policy.mode !== 'DISABLED')
        throw new ConflictException('AUTOMATION_MUST_BE_DISABLED');
      if(additional!==undefined && (!Number.isSafeInteger(additional)||additional<1||additional>100))
        throw new BadRequestException('INVALID_ADDITIONAL_VIDEO_TARGET');
      if(additional!==undefined && (policy.mode!=='ENABLED'||policy.pilotWindow||savedOnly||editorialBatch||
        process.env.STUDIO_AUTOMATION_BATCH_PILOT==='1'||
        !this.pipeline.productionLiveAuthorized()))
        throw new ConflictException('ADDITIONAL_PRODUCTION_REQUIRES_ENABLED_DAILY_RUNTIME');
      if (
        action === 'START' &&
        (editorialBatch ? !!recovery||body.retryTtsAdmission===true : savedOnly ? continuation?.batchId!==savedOnly :
          !!continuation||!this.pipeline.productionLiveAuthorized() || (policy.discoveryStrategy==='TOPIC_FIRST'&&!policy.topics.length))
      )
        throw new ForbiddenException('AUTHORIZATION_REQUIRED');
      if(action==='START'&&!editorialBatch&&!savedOnly&&policy.discoveryStrategy==='CONTENT_FIRST'&&!this.authorizedContentFeeds().length&&!this.authorizedContentSearch())
        throw new ForbiddenException('CONTENT_FIRST_AUTHORIZED_SOURCE_REQUIRED');
      let deferredBatch:string|undefined;
      let resume: {batch:string;session:string}|undefined;
      if(action==='START'&&editorialBatch){
        const saved=(await this.pipeline.listAuto()).find(batch=>batch.id===editorialBatch);
        const days=await this.store.list<ProductionDay>('days');
        const reviews=await this.reviews();
        const day=days.find(day=>day.dayKey===saved?.dispatch?.dayKey&&day.reservations.some(slot=>slot.batchId===editorialBatch&&slot.dispatch));
        const retrySession=process.env.STUDIO_AUTOMATION_EDITORIAL_TTS_SESSION;
        const mediaSession=process.env.STUDIO_AUTOMATION_DRAFT_MEDIA_SESSION;
        const speechSession=process.env.STUDIO_AUTOMATION_DRAFT_SPEECH_SESSION;
        const recoverySession=mediaSession||speechSession;
        const budget=!!day&&productionUsage(day).newVideos<Math.min(3,policy.dailyVideoLimit)&&
          (await this.videos()).filter(isWaitingInInventory).length<policy.maxPendingVideos;
        // A scoped manual start may rearm one admission-only wait. The prior
        // synthesis stop and the single retry remain charged to this row.
        const wait=saved?.ttsWait;
        if(saved&&retrySession&&budget&&this.pipeline.interruptedEditorialCheckpoint(saved,retrySession)){
          resume={batch:saved.id,session:retrySession};
        }
        if(saved&&retrySession&&budget&&this.pipeline.interruptedAdmission(saved,retrySession))
          deferredBatch=saved.id;
        if(retrySession&&wait?.sessionId===retrySession&&wait.status==='BLOCKED'&&
           wait.blockReason==='ADMISSION_DENIED'&&!wait.retries&&!wait.previousProbes&&
           saved.results.some(row=>row.sessionId===retrySession&&row.sourceUrl===wait.sourceUrl&&
             row.status==='TTS_FAILED'&&row.checkpoint==='DRAFT'&&!row.renderJobId&&row.editorialRecovery?.outcome==='FAILED')){
          deferredBatch=saved.id;
        }
        const allowed=saved&&day&&(retrySession?
          productionUsage(day).newVideos<Math.min(3,policy.dailyVideoLimit)&&
          (!!resume||!!deferredBatch||!!this.pipeline.savedEditorialTtsCandidate(saved)||saved.ttsWait?.sessionId===retrySession&&saved.ttsWait.status==='WAITING'):
          recoverySession?budget&&saved.results.some(row=>row.sessionId===recoverySession&&
            (row.editorialRecovery?.outcome==='QUEUED'&&(mediaSession?row.editorialRecovery.mediaRecovery:row.editorialRecovery.speechRecovery)||
              (mediaSession?this.pipeline.savedMediaRecoveryCandidate(saved,row):this.pipeline.savedSpeechRecoveryCandidate(saved,row))))&&
            !reviews.some(review=>review.sessionId===recoverySession&&review.resolution?.decision==='REJECT'):
          saved.results.some(row=>row.editorialRecovery?.outcome==='QUEUED'||
            (row.status==='WAITING_HUMAN'&&row.warnings[0]==='PRONUNCIATION_REVIEW_REQUIRED'&&
              (!row.editorialRecovery||reviews.some(review=>this.savedHumanReading(review,editorialBatch,row))))));
        if(!allowed)
          throw new ConflictException('SAVED_EDITORIAL_RECOVERY_INELIGIBLE');
      }
      if (action === 'START' && policy.mode === 'DRAINING')
        throw new ConflictException('AUTOMATION_DRAINING');
      const mode =
        action === 'START'
          ? 'ENABLED'
          : action === 'STOP'
            ? this.pipeline.hasActiveAuto() || this.studio.hasHeavyWorker()
              ? 'DRAINING'
              : 'DISABLED'
            : policy.mode;
      const next = {
        ...policy,
        ...patch,
        ...(patch?.dailyVideoLimit!==undefined&&patch.productionMode===undefined ? {productionMode:'DAILY_TARGET'} : {}),
        mode,
        ...(action==='START'?{collectionScope:process.env.STUDIO_AUTOMATION_COLLECTION_BATCH||undefined}:
          mode==='DISABLED'?{collectionScope:undefined}:{}),
        revision: policy.revision + 1,
        requestId,
        mutationKey: digest,
        ...(action==='START' ? {pilotWindow:process.env.STUDIO_AUTOMATION_BATCH_PILOT==='1'
          ? batchPilotWindow(new Date(),policy.schedule) : undefined} : {}),
      } as AutomationPolicy;
      validateAutomationPolicy(next);
      if(additional!==undefined){
        if(next.productionMode==='DAILY_TARGET'){
          const now=new Date(), window=productionWindow(now,next.schedule);
          const usage=productionUsage(await this.store.day(window.dayKey,now.toISOString()));
          next.dailyVideoLimit=Math.max(next.dailyVideoLimit,usage.newVideos)+additional;
        }else{
          const occupied=(await this.videos()).filter(isWaitingInInventory).length;
          next.maxPendingVideos=Math.max(next.maxPendingVideos,occupied)+additional;
        }
        validateAutomationPolicy(next);
      }
      if(recovery){
        if(!['DISABLED','BLOCKED'].includes(policy.mode))throw new ConflictException('TTS_RECOVERY_REQUIRES_IDLE_POLICY');
        const dayReservations=(await this.store.list<ProductionDay>('days')).flatMap(day=>day.reservations);
        if(!dayReservations.some(row=>row.batchId===recovery.batchId&&row.dispatch?.recovery?.cacheOnly))
          throw new ConflictException('TTS_RECOVERY_RESERVATION_UNVERIFIED');
        if(continuation)await this.pipeline.authorizeTtsAdmissionContinuation(continuation,requestId);
        else await this.pipeline.authorizeTtsTimeoutRecovery(timeout,requestId);
      }
      if(resume){
        const wait=await this.pipeline.resumeEditorialCheckpoint(resume.batch,resume.session);
        if(wait?.status!=='WAITING')throw new ConflictException('SAVED_EDITORIAL_RECOVERY_INELIGIBLE');
      }
      if(deferredBatch){
        const wait=await this.pipeline.rearmTtsAdmission(deferredBatch);
        if(wait?.status!=='WAITING')throw new ConflictException('SAVED_EDITORIAL_RECOVERY_INELIGIBLE');
      }
      if(action==='START' && body.retryTtsAdmission===true){
        const batches=await this.pipeline.listAuto();
        for(const batch of batches.filter(batch=>batch.ttsWait?.blockReason==='ADMISSION_DENIED'))
          await this.pipeline.rearmTtsAdmission(batch.id);
      }
      await this.store.savePolicy(next);
      return next;
    });
  }
  // Diagnostics only. The scheduler always re-plans against the durable checkpoints.
  // Never retain source bodies or reuse a plan across a write, day or 24h boundary.
  private continuationView?: {
    key:string;
    epoch:ProductPipelineService['checkpointEpoch'];
    from:number;
    until:number;
    counts:Promise<{ready:number;pending:number}>;
  };

  private async continuationCounts(day:ProductionDay,aiLimit:number,attempts:number):Promise<{ready:number;pending:number}> {
    const key = automationKey('continuations',day.dayKey,aiLimit,Number.isFinite(attempts)?attempts:null,
      this.store.dayRevision,process.env.STUDIO_AUTOMATION_COLLECTION_BATCH??'',
      this.authorizedContentSearch(),this.authorizedContentFeeds());
    const epoch=this.pipeline.checkpointEpoch;
    const time=Date.now();
    const prior=this.continuationView;
    if (prior?.key===key && prior.epoch===epoch && time>=prior.from && time<prior.until)
      return prior.counts;

    const calculate=async()=>{
      const ready:string[]=[],pending:string[]=[];
      const records=await this.store.list<ProductionDay>('days');
      if(records.some(d=>d.reservations.some(slot=>slot.status==='RESERVED'&&!slot.dispatch)))
        await this.nextSavedAssessment(day,records,await this.pipeline.listAuto(false),new Date(),
          aiLimit,attempts,ready,pending,deadline=>{view.until=Math.min(view.until,deadline+1);});
      return {ready:ready.length,pending:pending.length};
    };
    // If an atomic commit overlaps the scan, discard the mixed snapshot for all waiters.
    const revision=this.store.dayRevision;
    const view=this.continuationView={key,epoch,from:time,until:time+60000,
      counts:calculate().then(result=>{
        if(epoch!==this.pipeline.checkpointEpoch || revision!==this.store.dayRevision)
          return this.continuationCounts(day,aiLimit,attempts);
        return result;
      })};
    try { return await view.counts; }
    catch(error) {
      if(this.continuationView===view)this.continuationView=undefined;
      throw error;
    }
  }

  async status() {
    const policy = await this.policy(),
      window = productionWindow(new Date(), policy.schedule);
    const scoped=process.env.STUDIO_AUTOMATION_EDITORIAL_RESUME_BATCH;
    const saved=scoped?(await this.pipeline.listAuto()).find(batch=>batch.id===scoped):null;
    const day = await this.store.day(saved?.dispatch?.dayKey??policy.pilotWindow?.dayKey??window.dayKey, new Date().toISOString());
    const { newVideos, waiting, attempts, discoveryAttempts, rerenders, aiRequests } =
      productionUsage(day);
    const capacity = await this.capacity(policy, newVideos);
    const infrastructure=await this.store.get<AutomationInfrastructureRecovery>('infrastructure','browser');
    const blocked=!!infrastructure&&['BLOCKED','PROBING','COOLDOWN'].includes(infrastructure.status);
    const continuations=!blocked && capacity.videoSlots>0 && capacity.remainingDailyVideos!==0 &&
      this.pipeline.listAuto && this.pipeline.savedAssessmentCandidate && this.store.list ?
      await this.continuationCounts(day,
        this.pipeline.aiBudgetBlocker?.(window.dayKey)||this.pipeline.aiAvailability?.()?0:policy.dailyAiRequestLimit-aiRequests,
        (policy.dailyAttemptLimit??Infinity)-attempts) : {ready:0,pending:0};
    return {
      policy,
      window,
      owned: this.owned,
      infrastructure,
      productionPower: productionPowerStatus(),
      savedContinuations: continuations.ready,
      savedPendingVerification: continuations.pending,
      browserRecoveryAction: blocked?'VERIFY_OWNED_TREE_AND_NATIVE_MONITOR':null,
      active: this.pipeline.hasActiveAuto(),
      heavyWorkerActive: this.studio.hasHeavyWorker(),
      aiAvailability: this.pipeline.aiAvailability?.() ?? null,
      aiRecovery: this.pipeline.ai?.provider?.recoveryStatus?.() ?? null,
      blocker: blocked?infrastructure.failureCode:this.blocker,
      capacity,
      productionTarget: {mode:dailyTarget(policy)===null?'INVENTORY':'DAILY_TARGET',dailyLimit:dailyTarget(policy),
        remainingVideos:Math.min(capacity.videoSlots,capacity.remainingDailyVideos??Infinity)},
      discoveryRetryAt:this.discoveryRetryAt,
      usage: { newVideos, waiting, attempts, discoveryAttempts, discoveryLimit:policy.dailyDiscoveryLimit, rerenders, aiRequests,
        deferredExceptionReviews: day.reservations.filter(row=>row.error==='EXCEPTION_REVIEW_CAPACITY').length },
      sourceAccess: { authorizedFeeds: this.authorizedContentFeeds(), authorizedSearch: this.authorizedContentSearch() },
      discoveryPlan: (policy.discoveryStrategy==='TOPIC_FIRST'?policy.topics:[]).map(topic=>({topic,keywords:keywordPool(policy)
        .filter(row=>row.enabled&&row.topic===topic).map(row=>row.query)})),
    };
  }
  private async capacity(policy: AutomationPolicy, completedToday: number) {
    const videos = await this.videos();
    const target=dailyTarget(policy);
    const reviews = await this.reviews();
    const inventoryUsed=videos.filter(isWaitingInInventory).length;
    return {
      inventoryUsed,
      videoSlots: Math.max(0, policy.maxPendingVideos - inventoryUsed),
      exceptionReviewSlots: Math.max(0, policy.maxPendingReviews - countOpenExceptionReviews(reviews, videos, policy.pronunciationReviewTtlHours)),
      remainingDailyVideos: target===null?null:Math.max(0,target-completedToday),
    };
  }
  async report() {
    const days = await this.store.list<ProductionDay>('days');
    const batchIds = new Set(
      days.flatMap((day) =>
        day.reservations
          .filter((row) => row.dispatch && row.batchId)
          .map((row) => row.batchId),
      ),
    );
    const batches = (await this.pipeline.listAuto()).filter((batch) =>
      batchIds.has(batch.id),
    );
    const status=await this.status();
    const scoped=process.env.STUDIO_AUTOMATION_EDITORIAL_RESUME_BATCH;
    const pilotDay=batches.find(batch=>batch.id===scoped)?.dispatch?.dayKey??status.policy.pilotWindow?.dayKey;
    const usageBatches=pilotDay?batches.filter(batch=>batch.dispatch?.dayKey===pilotDay):batches;
    return {
      ...status,
      keywordPerformance: keywordPerformance(days.flatMap(day=>day.reservations),batches),
      days,
      batches,
      inference: this.pipeline.ai?.evaluator?.requestSummary?.(usageBatches.flatMap(batch=>automaticAiLedgerIds(batch)))??null,
      editorialFeedback: await this.store.list('feedback'),
      editorialTelemetry: batches
        .filter((batch) => batch.collected)
        .map((batch) => {
          const routes = batch.results.flatMap(
            (row) => row.editorial?.routes ?? [],
          );
          const completedVideos = batch.results.filter(
            (row) => row.status === 'COMPLETED' && row.artifact,
          ).length;
          const cost = batch.inference?.estimatedCostUsd;
          return {
            batchId: batch.id,
            ...batch.collected,
            hardRejections: routes.filter(
              (row) => row.evidence.hardBlockers.length,
            ).length,
            heuristicDecisions: routes.filter((row) =>
              row.reasons.includes('EXACT_TOPIC_AND_CORROBORATING_CONTEXT'),
            ).length,
            llmEscalations: routes.filter(
              (row) =>
                row.providerRequired || row.reasons.includes('LLM_FALLBACK'),
            ).length,
            cacheHits: routes.filter((row) =>
              row.reasons.includes('EXACT_VALIDATED_CACHE'),
            ).length,
            inference: batch.inference ?? null,
            evaluationLatencyMs: batch.results.reduce(
              (n, row) => n + (row.editorial?.latencyMs ?? 0),
              0,
            ),
            humanReviewRequests: batch.results.filter(
              (row) => row.status === 'WAITING_HUMAN',
            ).length,
            completedVideos,
            ...(completedVideos && cost != null
              ? { estimatedCostPerCompletedVideo: cost / completedVideos }
              : {}),
          };
        }),
    };
  }
  async videos() {
    return this.store.list<ProducedVideo>('videos');
  }
  async reviews() {
    return this.store.list<ReviewRequest>('reviews');
  }

  private async saveDay(day: ProductionDay, now: Date) {
    day.updatedAt = now.toISOString();
    await this.store.put('days', day.dayKey, day);
  }
  private async saveVideo(
    batch: AutonomousProductBatch,
    row: AutonomousVideoResult,
  ) {
    const root = canonicalPost(row.sourceUrl),
      artifact = row.artifact;
    if (!root || !artifact || !row.sessionId || !row.renderJobId)
      throw Error('AUTOMATION_INVALID_ARTIFACT');
    const id = automationKey('video', root.id);
    const old = await this.store.get<ProducedVideo>('videos', id);
    if (old) {
      if (!old.versions.some((v) => v.renderJobId === row.renderJobId))
        throw Error('AUTOMATION_DUPLICATE_VIDEO');
      return old;
    }
    const manifest = await this.studio.renders.load(
      row.sessionId,
      row.renderJobId,
    );
    const checked = await validateDraftArtifact(
      this.studio,
      row.sessionId,
      row.renderJobId,
      artifact.preset,
      manifest.revision,
    );
    if (artifact.sha256 !== checked.sha256)
      throw Error('ARTIFACT_HASH_CHANGED');
    const video: ProducedVideo = {
      schemaVersion: 'automation-video/1',
      id,
      shortId: id.slice(0, 12),
      rootSourceId: row.selectedSourceIds[0],
      sessionId: row.sessionId,
      currentVersion: 1,
      reviewStatus: 'PENDING',
      createdAt: batch.completedAt ?? new Date().toISOString(),
      versions: [
        {
          version: 1,
          sessionRevision: manifest.revision,
          evaluationVersion: row.editorial?.version,
          renderJobId: row.renderJobId,
          selectedSourceIds: row.selectedSourceIds,
          preset: checked.preset,
          durationMs: Math.round(checked.durationSeconds * 1000),
          sha256: checked.sha256,
          createdAt: manifest.completedAt,
        },
      ],
    };
    await this.store.put('videos', id, video);
    return video;
  }

  private savedHumanReading(review:ReviewRequest,batchId:string,row:AutonomousVideoResult) {
    return row.editorialRecovery?.outcome==='REVIEW_REQUIRED'&&review.batchId===batchId&&review.sessionId===row.sessionId&&
      review.type==='PRONUNCIATION'&&review.status==='RESOLVED'&&review.resolution?.decision==='PRONUNCIATION'&&
      review.resolution.requestId!==row.editorialRecovery.humanRequestId;
  }

  private async reconcile(
    day: ProductionDay,
    batches: AutonomousProductBatch[],
    now: Date,
    canRun: boolean,
    editorialBatch?: string,
  ) {
    if (!Array.isArray(day.reservations))
      throw Error('AUTOMATION_CORRUPT_STATE');
    const notices: { id: string; text: string }[] = [];
    const policy = await this.policy();
    const enabledQueries=keywordPool(policy).filter(row=>row.enabled);
    let dirty = false;
    for (const slot of day.reservations.filter((row) => row.dispatch&&(!editorialBatch||row.batchId===editorialBatch))) {
      const scope = process.env.STUDIO_AUTOMATION_COLLECTION_BATCH;
      if (scope && (!slot.dispatch.recovery?.continuation || slot.dispatch.recovery.batchId !== scope)) continue;
      const batch = batches.find(
        (b) => b.id === slot.batchId || b.dispatchRequestId === slot.requestId,
      );
      if (scope && batch && (batch.dispatchRequestId!==slot.requestId ||
          batch.dispatch?.recovery?.collectionId!==slot.dispatch.recovery.collectionId ||
          batch.dispatch?.recovery?.batchId!==scope)) throw Error('SAVED_COLLECTION_SCOPE_MISMATCH');
      if (!batch) {
        if (slot.batchId) throw Error('AUTOMATION_BATCH_MISSING');
        const configured=slot.dispatch.feedUrl?this.authorizedContentFeeds().includes(slot.dispatch.feedUrl):slot.dispatch.contentFirst?this.authorizedContentSearch()&&CONTENT_FIRST_QUERIES.includes(slot.dispatch.discoveryKeyword):enabledQueries.some(row=>
          row.topic===slot.dispatch.topic&&row.query===(slot.dispatch.discoveryKeyword??slot.dispatch.topic));
        if(slot.status==='RESERVED'&&freshDiscovery(slot)&&!configured){
          slot.status='CANCELLED';
          slot.finishedAt=now.toISOString();
          slot.acquisitionAttempts=0;
          slot.error='DISCOVERY_KEYWORD_DISABLED';
          dirty=true;
          continue;
        }
        if (
          slot.status === 'RESERVED' &&
          canRun &&
          !this.pipeline.hasActiveAuto() &&
          !this.studio.hasHeavyWorker()
        ) {
          const started = await this.dispatch(day, slot);
          slot.batchId = started.id;
          slot.status = 'RUNNING';
          dirty = true;
        }
        continue;
      }
      if (!terminal(batch)) {
        if (slot.batchId !== batch.id || slot.status !== 'RUNNING') {
          slot.batchId = batch.id;
          slot.status = 'RUNNING';
          slot.finishedAt = null;
          dirty = true;
        }
        if (
          !this.pipeline.hasActiveAuto() &&
          canRun &&
          !this.studio.hasHeavyWorker()
        ) {
          if (batch.cancelRequested) {
            await this.pipeline.finalizeInterruptedCancellation(batch.id);
          } else if ((batch.restartAttempts ?? 0) < 1)
            await this.pipeline.resumeAuto(batch.id, true);
          else {
            this.blocker = 'AUTOMATION_ATTEMPT_LIMIT';
          }
        }
        continue;
      }
      if (slot.status === 'RUNNING' || slot.status === 'RESERVED' ||
          (activeTtsRecovery(batch)?.status === 'RESOLVED' && slot.finishedAt !== batch.completedAt)) {
        slot.batchId = batch.id;
        slot.status =
          batch.status === 'BLOCKED' || batch.status === 'FAILED'
            ? 'FAILED'
            : batch.status === 'CANCELLED'
              ? 'CANCELLED'
              : 'COMPLETED';
        slot.finishedAt = batch.completedAt;
        if (batch.browserInfrastructure) slot.infrastructureFailure = true;
        if(batch.collected?.attemptedRootIds || slot.dispatch.discoveryKeyword || slot.dispatch.feedUrl)
          slot.acquisitionAttempts=batch.collected?.attemptedRootIds?.length??0;
        if(freshDiscovery(slot)){
          slot.discoveryErrors=batch.errors;
          slot.discoveryOutcome=batch.collected?.attemptedRootIds?.length?'RESULTS':
            (batch.errors.length===0&&batch.collected || batch.errors.some(error=>
              /^DISCOVERY_(?:NO_RESULTS|NO_NEW_CANDIDATES)_AT_DISCOVERY$/u.test(error)))?'EMPTY':'FAILED';
        }
        slot.error = [
          ...batch.errors,
          ...batch.results.flatMap((r) => r.warnings),
        ].find((e) => isAiAvailabilityFailure(e) || /ACCESS|LOGIN|CAPTCHA|429|TINYSEARCH_(?:QUOTA_EXHAUSTED|HTTP_40[13])|AI_.*BUDGET|RESOURCE/.test(e));
        dirty = true;
      }
      if (slot.batchId !== batch.id) throw Error('AUTOMATION_BATCH_MISMATCH');
      for (const row of batch.results) {
        const mediaMode=editorialBatch&&process.env.STUDIO_AUTOMATION_DRAFT_MEDIA_SESSION;
        const speechMode=editorialBatch&&process.env.STUDIO_AUTOMATION_DRAFT_SPEECH_SESSION;
        if((mediaMode||speechMode)&&canRun&&(mediaMode?this.pipeline.savedMediaRecoveryCandidate(batch,row):this.pipeline.savedSpeechRecoveryCandidate(batch,row))&&
          !this.pipeline.hasActiveAuto()&&!this.studio.hasHeavyWorker()&&
          productionUsage(day).newVideos<Math.min(3,policy.dailyVideoLimit)&&
          (await this.videos()).filter(isWaitingInInventory).length<policy.maxPendingVideos&&
          !(await this.reviews()).some(review=>review.sessionId===row.sessionId&&review.resolution?.decision==='REJECT')){
          await this.pipeline.resumeReviewed(batch.id,row.sourceUrl,false,undefined,{aiBatchLimit:0,reviewId:null,
            ...(mediaMode?{mediaRecovery:true}:{speechRecovery:true})});
          continue;
        }
        const candidate = canonicalPost(row.sourceUrl)?.id;
        if (!candidate) continue;
        const id = automationKey('candidate', slot.id, candidate);
        const old = day.reservations.find((x) => x.id === id);
        const status =
          row.status === 'COMPLETED'
            ? 'COMPLETED'
            : row.status === 'WAITING_HUMAN'
              ? 'WAITING_HUMAN'
              : row.status === 'PENDING_EDITORIAL' ? 'RESERVED' : 'FAILED';
        let review: ReviewRequest;
        if (status === 'COMPLETED') {
          const video = await this.saveVideo(batch, row);
          await this.review.closeDraftReviews(batch, row);
          review = await this.review.park(batch, row, video);
        } else if (status === 'WAITING_HUMAN') {
          review = await this.review.park(batch, row, undefined, policy.maxPendingReviews, policy.pronunciationReviewTtlHours);
          const canResume=!process.env.STUDIO_AUTOMATION_COLLECTION_BATCH && canRun && !!review && productionUsage(day).newVideos < (editorialBatch?Math.min(3,policy.dailyVideoLimit):dailyTarget(policy)??Infinity) &&
            (await this.videos()).filter(isWaitingInInventory).length < policy.maxPendingVideos &&
            !this.pipeline.hasActiveAuto() && !this.studio.hasHeavyWorker();
          const newReading=editorialBatch&&review&&this.savedHumanReading(review,batch.id,row);
          if(editorialBatch&&!mediaMode&&!speechMode&&canResume&&review.type==='PRONUNCIATION'&&
            (review.status==='OPEN'&&!row.editorialRecovery ||
              newReading&&(await this.studio.load(row.sessionId)).revision===review.sourceRevision+1)){
            // Original ledger limits remain authoritative. Account for other
            // batches and any request reserved before an interrupted commit.
            const other=new Set([
              ...day.reservations.filter(slot=>!slot.dispatch&&slot.batchId!==batch.id).flatMap(slot=>slot.aiLedgerIds??[]),
              ...batches.filter(other=>other.id!==batch.id&&other.dispatch?.dayKey===day.dayKey)
                .flatMap(other=>automaticAiLedgerIds(other)),
            ]).size;
            const aiBatchLimit=Math.min(batch.dispatch.aiRequestLimit,Math.max(0,policy.dailyAiRequestLimit-other));
            await this.pipeline.resumeReviewed(batch.id,row.sourceUrl,false,undefined,{
              aiBatchLimit,reviewId:review.id,...(newReading?{humanRequestId:review.resolution.requestId}:{})});
          } else if(!editorialBatch&&canResume&&review.status==='OPEN'&&await this.review.recheckPronunciation(review)){
            await this.pipeline.resumeReviewed(batch.id,row.sourceUrl,false);
            await this.review.closeDraftReviews(batch, row);
            review.status='CANCELLED';
          } else if (
            !editorialBatch && canResume && review.status === 'RESOLVED' &&
            ['APPROVE','SELECT','PRONUNCIATION'].includes(review.resolution?.decision)
          ) {
            const approved = review.resolution?.decision === 'APPROVE';
            if (
              !approved ||
              (await this.studio.load(row.sessionId)).revision ===
                review.sourceRevision
            )
              await this.pipeline.resumeReviewed(
                batch.id,
                row.sourceUrl,
                approved,
                review.resolution?.decision === 'SELECT' &&
                  (review.type === 'SELECT_ROOT' ||
                    review.type === 'SELECT_REPLIES')
                  ? {
                      type: review.type,
                      selectedSourceIds: review.resolution.selectedSourceIds,
                    }
                  : undefined,
              );
          }
        } else if (row.sessionId) await this.review.closeDraftReviews(batch, row);
        if (review?.status === 'OPEN')
          notices.push({
            id: review.id,
            text: 'Review ' + review.shortId + ' · ' + review.type,
          });
        const aiLedgerIds=[...new Set([...old?.aiLedgerIds??[],...automaticAiLedgerIds(batch,row.sourceUrl)])];
        const next: ProductionReservation = {
          id,
          requestId: slot.requestId,
          candidateKey: candidate,
          batchId: batch.id,
          sessionId: row.sessionId,
          renderJobId: row.renderJobId,
          kind: 'NEW_VIDEO',
          status:
            review?.resolution?.decision === 'REJECT' &&
            status === 'WAITING_HUMAN'
              ? 'CANCELLED'
              : status,
          createdAt: old?.createdAt ?? slot.createdAt,
          finishedAt: batch.completedAt,
          ...(aiLedgerIds.length?{aiLedgerIds}:{}),
          ...(status === 'WAITING_HUMAN' && !review ? { error: 'EXCEPTION_REVIEW_CAPACITY' } : {}),
          ...(slot.dispatch?.recovery?.cacheOnly
            ? { cachedRecovery: true }
            : {}),
          ...(slot.dispatch?.recovery?.continuation ? { chargedContinuation: true } : {}),
        };
        if (JSON.stringify(old) !== JSON.stringify(next)) {
          if (old) day.reservations[day.reservations.indexOf(old)] = next;
          else day.reservations.push(next);
          dirty = true;
        }
      }
      notices.push({
        id: batch.id,
        text: 'Production batch ' + batch.id.slice(0, 8) + ' · ' + batch.status,
      });
    }
    if (dirty) await this.saveDay(day, now);
    for (const notice of notices)
      await this.review.notify(notice.id, notice.text);
  }

  private dispatch(day: ProductionDay, slot: ProductionReservation) {
    const d = slot.dispatch;
    return this.pipeline.startAuto(
      {
        confirmLive: true,
        requestId: slot.requestId,
        topic: d.topic,
        targetVideos: d.capacity,
        maxCandidates: 30,
        maxEnrich: d.attempts,
      },
      {
        preset: d.preset,
        dayKey: day.dayKey,
        aiRequestLimit: d.aiLimit,
        reviewBeforeRender: d.reviewBeforeRender,
        reviewSlots: d.reviewSlots,
        ...(d.discoveryKeyword ? { discoveryKeyword: d.discoveryKeyword } : {}),
        ...(d.feedUrl ? { feedUrl: d.feedUrl } : {}),
        ...(d.contentFirst ? { contentFirst: true } : {}),
        ...(d.excludedRootIds?.length ? { excludedRootIds: d.excludedRootIds } : {}),
        ...(d.recovery ? { recovery: d.recovery } : {}),
      },
    );
  }

  private async hasBrowserProof(batchId: string) {
    const batch=await this.pipeline.getAuto(batchId);
    const reference=batch.browserInfrastructure?.diagnosticReference;
    if(!reference || !terminal(batch))return false;
    const proof=await this.store.get<AutomationInfrastructureRecovery>(
      'infrastructure',automationKey('verified-browser',batchId,reference));
    return proof?.status==='CLEARED' && proof.batchId===batchId && proof.diagnosticReference===reference &&
      !!proof.handoff?.verifiedAt && proof.probe?.cleanupVerified && proof.probe.monitorExited;
  }

  async reprobeBrowser(batchId: string) {
    this.requireOwner();
    return this.store.serialize(async () => {
      const policy=await this.policy();
      const state=await this.store.get<AutomationInfrastructureRecovery>('infrastructure','browser');
      if(!state||state.batchId!==batchId||!['BLOCKED','DISABLED'].includes(policy.mode)||
         this.pipeline.hasActiveAuto()||this.studio.hasHeavyWorker())
        throw new ConflictException('BROWSER_PROBE_REQUIRES_IDLE_INCIDENT');
      const batch=await this.pipeline.getAuto(batchId);
      if(!terminal(batch)||batch.browserInfrastructure?.diagnosticReference!==state.diagnosticReference||
        !(await this.store.list<ProductionDay>('days')).some(day=>day.reservations.some(slot=>
          slot.batchId===batchId&&slot.dispatch&&slot.requestId===batch.dispatchRequestId)))
        throw new ConflictException('BROWSER_INCIDENT_MISMATCH');
      if(state.status==='CLEARED'&&state.handoff && await this.hasBrowserProof(batchId))return state;
      await this.verifyHandoff(batch,state);
      if(state.status!=='CLEARED')throw new ConflictException(state.lastProbeFailure);
      this.blocker=null;
      return state;
    });
  }

  private async verifyHandoff(batch:AutonomousProductBatch,state:AutomationInfrastructureRecovery) {
    state.status='PROBING';
    state.nextProbeAt=null;
    state.recoveryAttempts=1;
    await this.store.put('infrastructure','browser',state);
    try {
      const {report,...handoff}=await this.studio.withProductionWorker(()=>this.pipeline.inspectInterruptedBrowser(batch));
      state.handoff=handoff;
      state.probe=report;
      state.status='CLEARED';
      delete state.lastProbeFailure;
      const key=automationKey('verified-browser',batch.id,state.diagnosticReference);
      await this.store.put('infrastructure',key,{...state,id:key});
    } catch (error) {
      state.status='BLOCKED';
      state.lastProbeFailure=/^BROWSER_[A-Z_]+$/.test((error as Error).message)?(error as Error).message:'BROWSER_REPROBE_UNVERIFIED';
    }
    await this.store.put('infrastructure','browser',state);
  }

  private browserHealthProbe() {
    return probeNativeBrowserMonitor();
  }

  private async monitorRecovery(
    days: ProductionDay[],
    batches: AutonomousProductBatch[],
    now: Date,
    canProbe: boolean,
  ) {
    let state = await this.store.get<AutomationInfrastructureRecovery>(
      'infrastructure',
      'browser',
    );
    const admitted = new Set(
      days.flatMap((day) =>
        day.reservations
          .filter((slot) => slot.dispatch)
          .map((slot) => slot.requestId),
      ),
    );
    const latest = batches
      .filter(
        (batch) =>
          admitted.has(batch.dispatchRequestId) &&
          terminal(batch) &&
          (batch.browserInfrastructure || batch.discoveryRunId&&batch.collected?.collectedRoots>0) &&
          (!batch.dispatch?.recovery || !!batch.sourceRecheck && !!batch.browserInfrastructure),
      )
      .sort((a, b) => Date.parse(b.completedAt) - Date.parse(a.completedAt))[0];
    const fault = latest?.browserInfrastructure;
    const save = () => this.store.put('infrastructure', 'browser', state);
    if (
      fault &&
      latest.id !== state?.batchId &&
      (!state ||
        Date.parse(latest.completedAt) >= Date.parse(state.lastFailureAt))
    ) {
      const previous = state?.status === 'CLEARED' ? null : state;
      const blocked =
        !fault.cleanupVerified || Boolean(previous?.recoveryAttempts);
      state = {
        schemaVersion: 'automation-infrastructure/1',
        id: 'browser',
        failureCode: fault.failureCode,
        consecutiveFailures: (previous?.consecutiveFailures ?? 0) + 1,
        lastFailureAt: latest.completedAt,
        nextProbeAt: blocked
          ? null
          : new Date(
              Math.max(Date.parse(latest.completedAt) + 60000, now.getTime()),
            ).toISOString(),
        recoveryAttempts: previous?.recoveryAttempts ?? 0,
        diagnosticReference: fault.diagnosticReference,
        batchId: latest.id,
        status: blocked ? 'BLOCKED' : 'COOLDOWN',
      };
      await save();
    } else if (
      latest &&
      !fault &&
      state?.status === 'RETRY_ADMITTED' &&
      Date.parse(latest.completedAt) > Date.parse(state.lastFailureAt)
    ) {
      state.status = 'CLEARED';
      await save();
    }
    if (!state || ['CLEARED', 'RETRY_ADMITTED'].includes(state.status))
      return state;
    if (state.status === 'PROBING') {
      state.status = 'BLOCKED';
      state.nextProbeAt = null;
      await save();
    }
    if (
      state.status === 'COOLDOWN' &&
      canProbe &&
      Date.parse(state.nextProbeAt) <= now.getTime() &&
      !this.pipeline.hasActiveAuto() &&
      !this.studio.hasHeavyWorker()
    ) {
      state.status = 'PROBING';
      state.recoveryAttempts++;
      state.nextProbeAt = null;
      await save(); // A crash during a probe cannot grant a second attempt.
      const probe = await this.studio.withProductionWorker(() =>
        this.browserHealthProbe(),
      );
      state.probe = probe.report;
      state.status = probe.healthy ? 'RETRY_ADMITTED' : 'BLOCKED';
      await save();
    }
    if (state.status==='BLOCKED' && canProbe && !state.recoveryAttempts &&
        state.failureCode==='CONVERSATION_BROWSER_CLEANUP_UNVERIFIED' &&
        latest?.id===state.batchId && !this.pipeline.hasActiveAuto() && !this.studio.hasHeavyWorker()) {
      await this.verifyHandoff(latest,state);
      if((state.status as string)==='CLEARED'){this.blocker=null;return state;}
    }
    if (state.status === 'BLOCKED') {
      this.blocker = state.failureCode;
      const policy = await this.policy();
      if (policy.mode === 'ENABLED')
        await this.store.savePolicy({
          ...policy,
          mode: 'BLOCKED',
          revision: policy.revision + 1,
        });
      await this.review.notify(
        automationKey('browser-infrastructure', state.diagnosticReference),
        'Browser infrastructure blocked · ' +
          state.failureCode +
          ' · ' +
          state.diagnosticReference,
      );
    } else if (state.status === 'COOLDOWN') this.blocker = state.failureCode;
    return state;
  }

  private async nextSavedAssessment(
    day: ProductionDay,
    days: ProductionDay[],
    batches: AutonomousProductBatch[],
    now: Date,
    aiLimit: number,
    attempts: number,
    ready?:string[],
    pendingVerification?:string[],
    expires?:(timestamp:number)=>void,
  ) {
    const considered = new Set(batches.flatMap(batch => batch.results
      .filter(row => row.sessionId || row.renderJobId)
      .map(row => canonicalPost(row.sourceUrl)?.id)));
    const pending: Array<{batch:AutonomousProductBatch;row:AutonomousProductBatch['results'][number];key:string}>=[];
    for (const batch of batches
      .slice()
      .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt))) {
      if (process.env.STUDIO_AUTOMATION_COLLECTION_BATCH && batch.id!==process.env.STUDIO_AUTOMATION_COLLECTION_BATCH) continue;
      if (!terminal(batch) || (batch.dispatch?.feedUrl&&!this.authorizedContentFeeds().includes(batch.dispatch.feedUrl)) ||
        (batch.dispatch?.contentFirst&&!batch.dispatch.feedUrl&&!this.authorizedContentSearch())) continue;
      for (const row of batch.results) {
        const key = canonicalPost(row.sourceUrl)?.id;
        if (!key || considered.has(key)) continue;
        considered.add(key);
        pending.push({batch,row,key});
      }
    }
    const history=days.flatMap(record=>record.reservations);
    pending.sort((a,b)=>Number(b.row.durationFeasible===true||b.row.collectionSupply?.feasible===true)-
      Number(a.row.durationFeasible===true||a.row.collectionSupply?.feasible===true));
    for(const {batch,row,key} of pending){
        const recoveries=history.filter(slot=>slot.dispatch?.recovery?.collectionId===row.collectionId)
          .sort((a,b)=>Date.parse(b.createdAt)-Date.parse(a.createdAt));
        const latestRecovery=recoveries[0];
        const availabilityFailure=row.warnings.some(isAiAvailabilityFailure);
        if (
          !row.collectionId ||
          (latestRecovery && !(latestRecovery.batchId===batch.id && (availabilityFailure||
            recoveries.length<2&&(row.failureCode==='AI_PROVIDER_FAILED'||row.warnings.includes('AI_COST_TRACKING_UNAVAILABLE'))))) ||
          day.reservations.some(
            (slot) =>
              slot.candidateKey === key && slot.error === 'EXCEPTION_REVIEW_CAPACITY',
          )
        )
          continue;
        const recovery = await this.pipeline.savedAssessmentCandidate(
          batch,
          row,
          now.getTime(),
          !!pendingVerification || !!process.env.STUDIO_AUTOMATION_COLLECTION_BATCH,
        );
        if (recovery?.continuation && !days.some(record => record.reservations.some(slot =>
          slot.batchId===batch.id && slot.candidateKey===key && !slot.dispatch))) continue;
        if(process.env.STUDIO_AUTOMATION_COLLECTION_BATCH && !recovery?.continuation) continue;
        if (recovery && (recovery.cacheOnly || aiLimit > 0 && (recovery.continuation || attempts > 0))) {
          if (ready) {
            if (recovery.requiresFreshEvidence) pendingVerification?.push(row.collectionId);
            else {
              ready.push(row.collectionId);
              if(recovery.expiresAt)expires?.(recovery.expiresAt);
            }
            continue;
          }
          return { recovery, topic: batch.request.topic, keyword: batch.dispatch?.discoveryKeyword, feedUrl: batch.dispatch?.feedUrl, contentFirst: batch.dispatch?.contentFirst };
        }
    }
    return null;
  }

  async tick(now = new Date()) {
    this.requireOwner();
    return this.store.serialize(async () => {
      let policy = await this.policy();
      this.discoveryRetryAt=null;
      const window = productionWindow(now, policy.schedule);
      const days = await this.store.list<ProductionDay>('days');
      const batches = await this.pipeline.listAuto();
      const scope=process.env.STUDIO_AUTOMATION_COLLECTION_BATCH;
      const aiAvailability = this.pipeline.aiAvailability?.(now);
      const savedOnly=process.env.STUDIO_AUTOMATION_SAVED_BATCH_ID;
      const editorialBatch=process.env.STUDIO_AUTOMATION_EDITORIAL_RESUME_BATCH;
      const savedBatch=savedOnly?batches.find(batch=>batch.id===savedOnly):undefined;
      const continuation=savedBatch?.ttsAdmissionContinuation;
      const pilotEnded=!!policy.pilotWindow && now.getTime()>=Date.parse(policy.pilotWindow.endsAt);
      const pilotCanDispatch=!policy.pilotWindow||(!pilotEnded&&policy.pilotWindow.dayKey===window.dayKey);
      if (policy.mode==='ENABLED' && policy.collectionScope!== (process.env.STUDIO_AUTOMATION_COLLECTION_BATCH||undefined)) {
        this.blocker='SAVED_COLLECTION_SCOPE_MISMATCH';
        if(!this.pipeline.hasActiveAuto())await this.store.savePolicy({...policy,mode:'BLOCKED',revision:policy.revision+1});
        return;
      }
      const canRecover = policy.mode==='ENABLED' && (editorialBatch ? true : savedOnly ?
        !!continuation && continuation.requestId===policy.requestId :
        this.pipeline.productionLiveAuthorized() && window.open && pilotCanDispatch);
      const infrastructure = savedOnly||editorialBatch?null:await this.monitorRecovery(
        days,
        batches,
        now,
        canRecover,
      );
      if(scope && policy.mode==='ENABLED' &&
         (infrastructure?.status==='BLOCKED'||!infrastructure||!await this.hasBrowserProof(scope))) {
        this.blocker=infrastructure?.status==='BLOCKED'?infrastructure.failureCode:'VERIFIED_BROWSER_HANDOFF_REQUIRED';
        await this.store.savePolicy({...policy,mode:'BLOCKED',revision:policy.revision+1});
        return;
      }
      const infrastructureReady =
        !infrastructure ||
        ['CLEARED', 'RETRY_ADMITTED'].includes(infrastructure.status);
      const editorialTts=editorialBatch&&process.env.STUDIO_AUTOMATION_EDITORIAL_TTS_SESSION;
      const ttsRecoveries=batches.filter(batch=>!process.env.STUDIO_AUTOMATION_COLLECTION_BATCH&&(editorialBatch?
        editorialTts&&batch.id===editorialBatch:
        !savedOnly||batch.id===savedOnly&&!!continuation)&&days.some(day=>day.reservations.some(slot=>slot.batchId===batch.id&&slot.dispatch)));
      let ttsWait=ttsRecoveries.find(batch=>{const wait=activeTtsRecovery(batch);return wait&&wait.status!=='RESOLVED';});
      if(editorialTts&&!ttsWait&&canRecover&&!this.pipeline.hasActiveAuto()&&!this.studio.hasHeavyWorker()){
        const batch=ttsRecoveries.find(batch=>this.pipeline.savedEditorialTtsCandidate(batch));
        if(batch){
          try {
            batch.ttsWait=await this.pipeline.adoptTtsResourceWait(batch.id);
            if(batch.ttsWait)ttsWait=batch;
          } catch(error) {
            const code=(error as Error).message;
            this.blocker=/^TTS_[A-Z0-9_]+$/.test(code)?code:'TTS_RECOVERY_CHECK_FAILED';
            await this.store.savePolicy({...policy,mode:'BLOCKED',revision:policy.revision+1});
            return;
          }
        }
      }
      if(!process.env.STUDIO_AUTOMATION_COLLECTION_BATCH&&!savedOnly&&!editorialBatch&&!ttsWait&&canRecover&&infrastructureReady&&!this.pipeline.hasActiveAuto()&&!this.studio.hasHeavyWorker()){
        for(const batch of ttsRecoveries){
          if(!batch.dispatch?.recovery?.cacheOnly||batch.status!=='FAILED'||batch.ttsWait)continue;
          const adopted=await this.pipeline.adoptTtsResourceWait(batch.id);
          if(adopted){batch.ttsWait=adopted;ttsWait=batch;break;}
        }
      }
      if(ttsWait&&canRecover&&infrastructureReady){
        const wait=await this.pipeline.probeTtsResourceWait(ttsWait.id,now.getTime());
        this.blocker=wait?.status==='BLOCKED'?'TTS_RESOURCE_BLOCKED':'TTS_RESOURCE_WAIT';
        if(wait?.status==='BLOCKED'){
          await this.store.savePolicy({...policy,mode:'BLOCKED',revision:policy.revision+1});
          await this.review.notify(automationKey('tts-resource',ttsWait.id),'TTS resource blocked · '+ttsWait.id);
        }
      }
      if(policy.mode==='ENABLED')await this.review.expirePronunciation?.(now,policy.pronunciationReviewTtlHours??72);
      for (const day of days)
        await this.reconcile(
          day,
          batches,
          now,
          !savedOnly && !editorialTts && canRecover && infrastructureReady && !ttsWait && !aiAvailability && (!!editorialBatch||day.dayKey===window.dayKey),
          editorialBatch,
        );
      if (
        policy.mode === 'DRAINING' &&
        !this.pipeline.hasActiveAuto() &&
        !this.studio.hasHeavyWorker()
      ) {
        await this.store.savePolicy({
          ...policy,
          mode: 'DISABLED',
          revision: policy.revision + 1,
        });
        return;
      }
      if(editorialBatch){
        if(policy.mode==='ENABLED'&&!ttsWait&&!this.pipeline.hasActiveAuto()&&!this.studio.hasHeavyWorker()){
          this.blocker='SAVED_EDITORIAL_RECOVERY_SETTLED';
          await this.store.savePolicy({...policy,mode:'DISABLED',revision:policy.revision+1});
        }
        return;
      }
      if(pilotEnded&&policy.mode==='ENABLED'){
        this.blocker='PILOT_WINDOW_ENDED';
        await this.store.savePolicy({...policy,mode:this.pipeline.hasActiveAuto()||this.studio.hasHeavyWorker()?'DRAINING':'DISABLED',
          revision:policy.revision+1});
        return;
      }
      if(savedOnly){
        if(policy.mode==='ENABLED'&&!ttsWait&&!this.pipeline.hasActiveAuto()&&!this.studio.hasHeavyWorker())
          await this.store.savePolicy({...policy,mode:'DISABLED',revision:policy.revision+1});
        return;
      }
      if (
        !canRecover ||
        !infrastructureReady ||
        !!ttsWait ||
        this.pipeline.hasActiveAuto() ||
        this.studio.hasHeavyWorker()
      ){
        if(policy.mode==='ENABLED'&&!window.open&&!this.pipeline.hasActiveAuto()&&infrastructureReady&&!ttsWait)
          this.blocker='OUTSIDE_SCHEDULE';
        return;
      }
      const day =
        days.find((x) => x.dayKey === window.dayKey) ??
        (await this.store.day(window.dayKey, now.toISOString()));
      const usage = productionUsage(day);
      const pendingEdit = day.reservations.find(
        (x) => x.kind === 'RERENDER' && active(x),
      );
      if (pendingEdit && !process.env.STUDIO_AUTOMATION_COLLECTION_BATCH) {
        await this.launchRevision(day.dayKey, pendingEdit.id);
        return;
      }
      if (day.reservations.some((x) => x.dispatch && active(x))) return;
      const failures = day.reservations
        .filter(
          (r) => r.dispatch && !r.infrastructureFailure && !isBrowserInfrastructureFailure(r.error ?? '') &&
            !isAiAvailabilityFailure(r.error ?? ''),
        )
        .slice(-3);
      if (
        failures.some((row) => /ACCESS|LOGIN|CAPTCHA|TINYSEARCH_(?:QUOTA_EXHAUSTED|HTTP_(?:401|403|429))/.test(row.error ?? '')) ||
        (failures.length === 3 &&
          failures.every((row) => row.status === 'FAILED' && row.error && row.discoveryOutcome!=='FAILED'))
      ) {
        this.blocker = 'ACCESS_OR_REPEATED_SYSTEM_FAILURE';
        await this.store.savePolicy({
          ...policy,
          mode: 'BLOCKED',
          revision: policy.revision + 1,
        });
        return;
      }
      if (
        failures.some(
          (r) =>
            /429/.test(r.error ?? '') &&
            Date.parse(r.finishedAt ?? '') + 60 * 60_000 > now.getTime(),
        )
      ) {
        this.blocker = 'SOURCE_COOLDOWN';
        return;
      }
      const slots = await this.capacity(policy, usage.newVideos);
      const capacity = Math.min(3, slots.remainingDailyVideos??Infinity, slots.videoSlots);
      const attempts = Math.min(10, (policy.dailyAttemptLimit??Infinity) - usage.attempts);
      const providerBlocker=this.pipeline.aiBudgetBlocker?.(window.dayKey)??aiAvailability?.code;
      const aiLimit = providerBlocker ? 0 : policy.dailyAiRequestLimit - usage.aiRequests;
      if (slots.remainingDailyVideos===0) {
        this.blocker = 'VIDEO_TARGET_REACHED';
        return;
      }
      if (capacity <= 0) {
        this.blocker = 'INVENTORY_FULL';
        return;
      }
      const saved = await this.nextSavedAssessment(
        day,
        days,
        batches,
        now,
        aiLimit,
        attempts,
      );
      if(!saved && scope){
        this.blocker=providerBlocker??(aiLimit<=0?'AI_BUDGET_EXHAUSTED':'SAVED_COLLECTIONS_SETTLED');
        await this.store.savePolicy({...policy,mode:'DISABLED',collectionScope:undefined,revision:policy.revision+1});
        return;
      }
      if ((aiLimit <= 0 || attempts <= 0) && !saved) {
        this.blocker = providerBlocker ?? (attempts <= 0 ? 'CANDIDATE_BUDGET_EXHAUSTED' : 'AI_BUDGET_EXHAUSTED');
        return;
      }
      const discovery=saved?null:nextDiscovery(policy,day.reservations,
        [...days.filter(record=>record.dayKey!==day.dayKey),day].flatMap(record=>record.reservations),batches,now,this.authorizedContentFeeds(),this.authorizedContentSearch());
      if(discovery?.blocker){
        this.blocker=discovery.blocker;
        this.discoveryRetryAt='nextProbeAt' in discovery?discovery.nextProbeAt:null;
        return;
      }
      if (!(await this.runtimePreflight())) {
        this.blocker = 'RESOURCE_BLOCKED';
        return;
      }
      const topic = saved?.topic ?? discovery.topic;
      const contentFirst = saved ? !!(saved.contentFirst||saved.feedUrl) : policy.discoveryStrategy==='CONTENT_FIRST';
      const feedUrl = saved ? saved.feedUrl : contentFirst&&this.authorizedContentFeeds().includes(discovery.keyword) ? discovery.keyword : undefined;
      const excludedRootIds = contentFirst&&!saved ? (await this.videos()).map(video=>video.rootSourceId)
        .filter(id=>/^[a-zA-Z0-9_-]{1,64}$/.test(id)).slice(-1000) : [];
      const id = randomUUID(),
        slot: ProductionReservation = {
          id,
          requestId: 'auto-' + window.dayKey + '-' + id,
          kind: 'NEW_VIDEO',
          status: 'RESERVED',
          createdAt: now.toISOString(),
          finishedAt: null,
          candidateKey: null,
          batchId: null,
          sessionId: null,
          renderJobId: null,
          dispatch: {
            topic,
            capacity: saved ? 1 : capacity,
            attempts: saved ? 1 : attempts,
            ...(saved ? { recovery: saved.recovery, ...(saved.keyword ? {discoveryKeyword:saved.keyword} : {}) }
              : feedUrl ? {} : { discoveryKeyword: discovery.keyword }),
            ...(feedUrl ? {feedUrl} : {}),
            ...(contentFirst ? {contentFirst:true} : {}),
            ...(excludedRootIds.length ? {excludedRootIds} : {}),
            aiLimit: saved?.recovery.cacheOnly ? 0 : aiLimit,
            reviewSlots: slots.exceptionReviewSlots,
            preset: policy.renderPreset,
            reviewBeforeRender:
              !contentFirst && policy.approvalPolicy === 'REVIEW_BEFORE_RENDER',
            policyRevision: policy.revision,
          },
        };
      day.reservations.push(slot);
      await this.saveDay(day, now);
      const batch = await this.dispatch(day, slot);
      slot.batchId = batch.id;
      slot.status = 'RUNNING';
      await this.saveDay(day, now);
      this.blocker = null;
    });
  }

  private async runtimePreflight() {
    if (freemem() < 256 * 1024 ** 2) return false;
    const disk = await fs.statfs(this.store.root);
    return (
      disk.bavail * disk.bsize >= 3 * 1024 ** 3 &&
      (await this.studio.withProductionWorker(() =>
        this.studio.productionRuntimeReady(),
      ))
    );
  }

  decide(video: string, body: any, status: 'APPROVED' | 'REJECTED') {
    this.requireOwner();
    return this.store.serialize(() => this.review.decide(video, body, status));
  }
  archive(key:string, body:{requestId:string;version:number}) {
    this.requireOwner();
    return this.store.serialize(async()=>{
      const requestId=automationRequestId(body?.requestId);
      const video=await this.review.video(key);
      if(video.currentVersion!==body?.version)throw new ConflictException('STALE_REVISION');
      if(video.archive)return video;
      if(video.reviewStatus!=='APPROVED'||video.decision?.status!=='APPROVED'||video.decision.version!==video.currentVersion)
        throw new ConflictException('APPROVED_VIDEO_REQUIRED');
      const days=await this.store.list<ProductionDay>('days');
      if(days.some(day=>day.reservations.some(slot=>slot.edit?.videoId===video.id&&active(slot))))
        throw new ConflictException('VIDEO_REVISION_ACTIVE');
      video.archive={version:video.currentVersion,requestId,at:new Date().toISOString()};
      await this.store.put('videos',video.id,video);
      return video;
    });
  }
  resolve(id: string, body: any) {
    this.requireOwner();
    return this.store.serialize(async () => this.review.resolve(id, body, (await this.policy()).pronunciationReviewTtlHours??72));
  }

  revise(key: string, body: any) {
    this.requireOwner();
    return this.store.serialize(async () => {
      const requestId = automationRequestId(body?.requestId),
        video = await this.review.video(key),
        policy = await this.policy();
      const now = new Date(),
        window = productionWindow(now, policy.schedule);
      const existing = (await this.store.list<ProductionDay>('days'))
        .flatMap((d) => d.reservations)
        .find((r) => r.kind === 'RERENDER' && r.requestId === requestId);
      if (existing) {
        if (
          existing.edit?.videoId !== video.id ||
          existing.edit.sourceId !== body.sourceId ||
          existing.edit.version !== body.version
        )
          throw new ConflictException('AUTOMATION_REQUEST_ID_CONFLICT');
        return existing;
      }
      if (video.archive) throw new ConflictException('VIDEO_ARCHIVED');
      if (
        policy.mode !== 'ENABLED' ||
        !this.pipeline.productionLiveAuthorized()
      )
        throw new ForbiddenException('AUTOMATION_DISABLED');
      const day = await this.store.day(window.dayKey, now.toISOString()),
        usage = productionUsage(day);
      if (
        usage.rerenders >= policy.dailyRerenderLimit ||
        usage.attempts >= (policy.dailyAttemptLimit??Infinity)
      )
        throw new ConflictException('DAILY_LIMIT_REACHED');
      if (
        this.studio.hasHeavyWorker() ||
        this.pipeline.hasActiveAuto() ||
        day.reservations.some(active)
      )
        throw new ConflictException('RESOURCE_BLOCKED');
      const session = await this.studio.load(video.sessionId),
        version = video.versions.find(
          (v) => v.version === video.currentVersion,
        );
      if (
        !version ||
        video.currentVersion !== body.version ||
        version.sessionRevision !== session.revision
      )
        throw new ConflictException('STALE_REVISION');
      if (
        !session.items.some(
          (i) =>
            i.selected &&
            i.sourceReference.entityType === 'COMMENT' &&
            sourceId(i) === body.sourceId,
        )
      )
        throw new BadRequestException('SELECTED_REPLY_REQUIRED');
      const row: ProductionReservation = {
        id: randomUUID(),
        requestId,
        kind: 'RERENDER',
        status: 'RESERVED',
        candidateKey: video.rootSourceId,
        batchId: null,
        sessionId: session.id,
        renderJobId: null,
        createdAt: now.toISOString(),
        finishedAt: null,
        edit: {
          videoId: video.id,
          version: video.currentVersion,
          sourceId: body.sourceId,
          sourceRevision: session.revision,
          preset: version.preset,
        },
      };
      await this.review.recordFeedback(requestId, {
        action: 'REMOVE_REPLY',
        rootSourceId: video.rootSourceId,
        sourceId: body.sourceId,
        videoId: video.id,
        videoVersion: version.version,
        reasonCode: null,
        evaluationVersion: version.evaluationVersion ?? 'legacy',
        featureSnapshotRef: video.id + ':' + version.version,
      });
      day.reservations.push(row);
      await this.saveDay(day, now);
      return row;
    });
  }

  private revisionWorker?: Promise<void>;
  private async launchRevision(dayKey: string, id: string) {
    if (this.revisionWorker) return;
    this.revisionWorker = this.studio
      .withProductionWorker(async () => {
        const day = await this.store.day(dayKey, new Date().toISOString()),
          row = day.reservations.find((r) => r.id === id);
        if (!row?.edit || !active(row)) return;
        const save = () =>
          this.store.serialize(async () => {
            const fresh = await this.store.day(
              dayKey,
              new Date().toISOString(),
            );
            fresh.reservations[
              fresh.reservations.findIndex((r) => r.id === id)
            ] = row;
            await this.saveDay(fresh, new Date());
          });
        try {
          const e = row.edit,
            video = await this.review.video(e.videoId);
          const previous = video.versions.find((v) => v.version === e.version);
          if (!previous) throw Error('STALE_REVISION');
          const recorded = video.versions.find(
            (v) => v.renderJobId === row.renderJobId,
          );
          if (recorded) {
            row.status = 'COMPLETED';
            return;
          }
          if (video.currentVersion !== e.version) throw Error('STALE_REVISION');
          row.status = 'RUNNING';
          await save();
          let session = await this.studio.load(video.sessionId);
          const selected = previous.selectedSourceIds.filter(
            (x) => x !== e.sourceId,
          );
          const expected = [...selected].sort();
          const current = () =>
            session.items
              .filter((i) => i.selected)
              .map((i) => sourceId(i))
              .sort();
          if (session.revision === e.sourceRevision) {
            session = await this.studio.mutate(session.id, {
              revision: session.revision,
              title: session.title,
              items: session.items.map((i) => ({
                id: i.id,
                selected: i.selected && sourceId(i) !== e.sourceId,
                displayText: i.displayText,
                spokenText: i.spokenText,
              })),
            });
          }
          if (JSON.stringify(current()) !== JSON.stringify(expected))
            throw Error('STALE_REVISION');
          const requestId = 'auto-revise-' + row.id;
          const existing = row.renderJobId
            ? await this.studio.jobs.load(row.renderJobId)
            : await this.studio.jobs.findRequest(
                session.id,
                'operator:automation-render',
                requestId,
              );
          if (!existing && !e.preparedRevision) {
            if (
              ![e.sourceRevision + 1, e.sourceRevision + 2].includes(
                session.revision,
              )
            )
              throw Error('STALE_REVISION');
            if (session.revision === e.sourceRevision + 1)
              await this.studio.preparePreview(
                session.id,
                session.revision,
                true,
              );
            session = await this.studio.load(session.id);
            e.preparedRevision = session.revision;
            await save();
          }
          if (!existing && session.revision !== e.preparedRevision)
            throw Error('STALE_REVISION');
          const props = (await this.studio.preview(session.id)).request
            .inputProps;
          assertRenderable(session, props);
          const seconds = props.timeline.totalFrames / props.timeline.fps;
          if (
            ['TOO_SHORT', 'TOO_LONG'].includes(
              seriousDraftDurationStatus(seconds),
            )
          )
            throw Error('DURATION_REVIEW_REQUIRED:' + seconds);
          const submitted =
            existing ??
            (await this.pipeline.renderPreparedDraft(
              session,
              e.preset,
              requestId,
            ));
          row.renderJobId = submitted.jobId;
          await save();
          const done = await this.pipeline.waitStudioJob(
            submitted.jobId,
            Date.now() + 45 * 60_000,
          );
          if (done.status !== 'SUCCEEDED')
            throw Error(done.error || done.status);
          const artifact = await validateDraftArtifact(
            this.studio,
            session.id,
            submitted.jobId,
            e.preset,
            submitted.inputRevision,
          );
          if (
            ['TOO_SHORT', 'TOO_LONG'].includes(
              seriousDraftDurationStatus(artifact.durationSeconds),
            )
          )
            throw Error('DURATION_REVIEW_REQUIRED:' + artifact.durationSeconds);
          await this.store.serialize(async () => {
            const latest = await this.review.video(video.id);
            if (latest.currentVersion !== e.version)
              throw Error('STALE_REVISION');
            latest.currentVersion++;
            latest.reviewStatus = 'PENDING';
            delete latest.decision;
            latest.versions.push({
              version: latest.currentVersion,
              evaluationVersion: previous.evaluationVersion,
              sessionRevision: session.revision,
              renderJobId: submitted.jobId,
              selectedSourceIds: selected,
              preset: e.preset,
              durationMs: Math.round(artifact.durationSeconds * 1000),
              sha256: artifact.sha256,
              createdAt: new Date().toISOString(),
            });
            await this.store.put('videos', latest.id, latest);
            await this.review.parkVersion(latest);
            await this.review.notify(
              row.id,
              'New video version ' +
                latest.shortId +
                ' v' +
                latest.currentVersion,
            );
          });
          row.status = 'COMPLETED';
        } catch (error) {
          row.status = 'FAILED';
          row.error = (error as Error).message.slice(0, 160);
        } finally {
          row.finishedAt = new Date().toISOString();
          await save();
        }
      })
      .catch((error) => {
        this.blocker = (error as Error).message.slice(0, 150);
      })
      .finally(() => {
        this.revisionWorker = undefined;
      });
  }

  async artifact(id: string, version: number) {
    const row = await this.review.video(id),
      entry = row.versions.find((v) => v.version === version);
    if (!entry) throw new BadRequestException('STALE_REVISION');
    const check = await validateDraftArtifact(
      this.studio,
      row.sessionId,
      entry.renderJobId,
      entry.preset,
      entry.sessionRevision,
    );
    if (check.sha256 !== entry.sha256)
      throw new ConflictException('ARTIFACT_HASH_CHANGED');
    return new StreamableFile(
      createReadStream(
        await this.studio.renders.output(row.sessionId, entry.renderJobId),
      ),
      { type: 'video/mp4', disposition: 'attachment; filename="draft.mp4"' },
    );
  }
}
