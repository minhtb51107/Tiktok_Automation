import { afterEach, beforeEach, expect, it, jest } from '@jest/globals';
import { promises as fs } from 'fs';
import * as path from 'path';
import { tmpdir } from 'os';
import { AutomationStore, automationKey } from './automation.store';
import {
  AutomationService,
  productionUsage,
  productionWindow,
  validateAutomationPolicy,
} from './automation.service';
import { AutomationReviewService } from './automation-review.service';
import {
  defaultAutomationPolicy as productionDefaults,
  type ProductionDay,
  type ReviewRequest,
} from './automation.types';
import { ProductPipelineService } from './product-pipeline';
import { keywordOutcome, nextDiscovery } from './automation-discovery';

const defaultAutomationPolicy = () => ({...productionDefaults(), discoveryStrategy:'TOPIC_FIRST' as const});

let root: string;
const keys = [
  'STUDIO_AUTOMATION_BATCH_PILOT',
  'STUDIO_AUTOMATION_EDITORIAL_RESUME_BATCH',
  'STUDIO_AUTOMATION_SAVED_BATCH_ID',
  'STUDIO_AUTOMATION_ENABLED',
  'STUDIO_AUTOMATION_TOKEN',
  'STUDIO_OPERATOR_ONLY',
  'STUDIO_PRODUCT_AUTOMATION_LIVE_ENABLED',
  'STUDIO_DATA_QUALITY_LIVE_ENABLED',
  'STUDIO_DATA04_LIVE_ENABLED',
];
let previous: Record<string, string | undefined>;
beforeEach(async () => {
  root = await fs.mkdtemp(path.join(tmpdir(), 'local-production-'));
  previous = Object.fromEntries(keys.map((key) => [key, process.env[key]]));
  for (const key of keys) process.env[key] = '1';
  delete process.env.STUDIO_AUTOMATION_SAVED_BATCH_ID;
  delete process.env.STUDIO_AUTOMATION_BATCH_PILOT;
  delete process.env.STUDIO_AUTOMATION_EDITORIAL_RESUME_BATCH;
  process.env.STUDIO_AUTOMATION_TOKEN = 'x'.repeat(32);
  process.env.STUDIO_OPERATOR_ONLY = '0';
});
afterEach(async () => {
  for (const [key, value] of Object.entries(previous))
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  await fs.rm(root, { recursive: true, force: true });
});

function store() {
  return Object.assign(new AutomationStore(), { root });
}

it('migrates to exact topics and paces unlimited discovery',()=>{
  const policy={...defaultAutomationPolicy(),topics:['công sở']};
  const now=new Date('2026-12-16T08:00:00+07:00');
  expect(nextDiscovery(policy,[],[],[],now)).toMatchObject({keyword:'công sở'});
  const keywords=[{topic:'công sở',query:'đi làm',enabled:true},{topic:'công sở',query:'đồng nghiệp',enabled:true}];
  const queryPolicy={...policy,keywordPool:keywords,dailyDiscoveryLimit:null,dailyAttemptLimit:null};
  expect(validateAutomationPolicy(queryPolicy)).toEqual(queryPolicy);
  expect(()=>validateAutomationPolicy({...queryPolicy,keywordPool:[{topic:'khác',query:'đi làm',enabled:true}]}))
    .toThrow('INVALID_AUTOMATION_POLICY');
  const saturated={dispatch:{topic:'công sở',discoveryKeyword:'đi làm'},finishedAt:new Date(+now-1000).toISOString(),
    discoveryErrors:['CONVERSATION_NO_NEW_CANDIDATES'],discoveryOutcome:'EMPTY'} as any;
  expect(keywordOutcome(saturated)).toBe('DUPLICATE_SATURATION');
  expect(nextDiscovery(queryPolicy,[saturated],[saturated],[],now)).toMatchObject({blocker:'DISCOVERY_RECOVERY_COOLDOWN'});
  expect(nextDiscovery(queryPolicy,[saturated],[saturated],[],new Date(+now+60000))).toMatchObject({keyword:'đồng nghiệp'});
  expect(nextDiscovery({...queryPolicy,keywordPool:keywords.map(row=>({...row,enabled:false}))},[],[],[],now))
    .toMatchObject({blocker:'NO_ENABLED_DISCOVERY_KEYWORDS'});
});

it('migrates legacy pronunciation expiry without approving or reopening the same obligation',async()=>{
  const db=store(), now=new Date();
  const studio={load:async()=>({revision:2,items:[]})};
  const review=new AutomationReviewService(db,studio as any);
  const batch={id:'batch'} as any;
  const row={sessionId:'draft',sourceUrl:'https://www.threads.com/@author/post/OLD',warnings:['PRONUNCIATION_REVIEW_REQUIRED','25t']} as any;
  const opened=await review.park(batch,row);
  const older={...opened,createdAt:new Date(+now-73*3600000).toISOString(),expiresAt:null};
  await db.put('reviews',opened.id,older);
  await db.put('videos','video',{schemaVersion:'automation-video/1',id:'video',sessionId:'draft',
    currentVersion:1,reviewStatus:'PENDING',versions:[{version:1,sessionRevision:2}]});
  await db.put('reviews','finished',{...older,id:'finished',type:'VIDEO_REVIEW',videoId:'video',videoVersion:1});
  await review.expirePronunciation(now,72);
  expect(await review.park(batch,row)).toMatchObject({id:opened.id,status:'EXPIRED',revision:opened.revision+1});
  expect(await review.review(opened.id)).not.toHaveProperty('resolution');
  expect(await review.review('finished')).toMatchObject({status:'OPEN',expiresAt:null});
  expect(await review.park(batch,{...row,sessionId:'new',sourceUrl:'https://www.threads.com/@author/post/NEW'},undefined,1))
    .toMatchObject({status:'OPEN'});
});

it('RetryAI wakes only the existing scheduler when a provider probe is due',async()=>{
  const db=store();
  await db.savePolicy({...defaultAutomationPolicy(),mode:'ENABLED'});
  const status={code:'AI_PROVIDER_COOLDOWN',nextProbeAt:'2026-12-16T00:10:00+07:00',probeReady:false};
  const startAuto=jest.fn(), schedule=jest.fn();
  const studio={hasHeavyWorker:()=>true};
  const service=new AutomationService(db,new AutomationReviewService(db,studio as any),{
    ai:{provider:{recoveryStatus:()=>status}},startAuto,
  } as any,studio as any);
  Object.assign(service,{owned:true,schedule});
  expect(await service.retryAi()).toMatchObject({status:'WAITING',recovery:status});
  expect(schedule).not.toHaveBeenCalled();
  status.probeReady=true;
  expect(await service.retryAi()).toMatchObject({status:'PROBE_REQUESTED'});
  expect(schedule).toHaveBeenCalledWith(0);
  expect(startAuto).not.toHaveBeenCalled();
  expect((await db.policy()).revision).toBe(0);
});

it('assigns pre- and post-midnight to the same Vietnam overnight window', () => {
  const s = defaultAutomationPolicy().schedule;
  expect(productionWindow(new Date('2026-11-26T16:10:00Z'), s)).toEqual({
    dayKey: '2026-11-26',
    open: true,
  });
  expect(productionWindow(new Date('2026-11-26T23:10:00Z'), s)).toEqual({
    dayKey: '2026-11-26',
    open: true,
  });
  expect(productionWindow(new Date('2026-11-27T00:00:00Z'), s)).toEqual({
    dayKey: '2026-11-27',
    open: false,
  });
});

it('blocks a second data-root owner and releases the OS lock', async () => {
  const first = store(),
    second = store();
  try {
    await first.claim();
    await expect(second.claim()).rejects.toThrow(
      'AUTOMATION_RUNTIME_ALREADY_OWNED',
    );
    await first.release();
    await second.claim();
  } finally {
    await first.release();
    await second.release();
  }
});

it('reserves before dispatch, reconciles a crash, and drains without new work', async () => {
  const db = store(),
    batches: any[] = [];
  let active = false,
    interrupted = true;
  const start = jest.fn(async (body: any) => {
    if (interrupted) {
      interrupted = false;
      throw Error('STAGED_CRASH');
    }
    const batch = {
      id: 'batch-a',
      dispatchRequestId: body.requestId,
      status: 'RUNNING',
      results: [],
      errors: [],
    };
    batches.push(batch);
    active = true;
    return batch;
  });
  const studio = { hasHeavyWorker: () => false };
  const execution = {
    listAuto: async () => batches,
    hasActiveAuto: () => active,
    productionLiveAuthorized: () => true,
    startAuto: start,
  };
  const fake = () => {
    const service = new AutomationService(
      db,
      new AutomationReviewService(db, studio as any),
      execution as any,
      studio as any,
    );
    Object.assign(service, { owned: true, runtimePreflight: async () => true });
    return service;
  };
  const before = fake(),
    date = new Date('2026-11-26T16:20:00Z');
  await before.tick(date);
  expect(start).not.toHaveBeenCalled();
  const p = await before.configure(
    { requestId: 'configure', revision: 0, policy: { discoveryStrategy:'TOPIC_FIRST', topics: ['công việc'] } },
    'PATCH',
  );
  await before.configure(
    { requestId: 'enable', revision: p.revision },
    'START',
  );
  await expect(before.tick(date)).rejects.toThrow('STAGED_CRASH');
  const ledger = await db.day('2026-11-26', date.toISOString());
  expect(ledger.reservations[0].status).toBe('RESERVED');
  const restarted = fake();
  await restarted.tick(new Date('2026-11-26T23:00:00Z'));
  expect(start).toHaveBeenCalledTimes(2);
  expect(start.mock.calls.map((call) => call[0].requestId)).toEqual([
    ledger.reservations[0].requestId,
    ledger.reservations[0].requestId,
  ]);
  expect(
    (await restarted.configure({ requestId: 'off', revision: 2 }, 'STOP')).mode,
  ).toBe('DRAINING');
  await restarted.tick(date);
  expect((await restarted.policy()).mode).toBe('DRAINING');
  batches[0].status = 'FAILED';
  active = false;
  await restarted.tick(date);
  expect((await restarted.policy()).mode).toBe('DISABLED');
  expect(
    productionUsage(await db.day('2026-11-26', date.toISOString())).attempts,
  ).toBe(0);
  expect(start).toHaveBeenCalledTimes(2);
});

it.each([
  ['CONVERSATION_ACCESS_EMPTY','DISCOVERY_ACCESS_EMPTY_AT_DISCOVERY'],
  ['TINYSEARCH_HTTP_401','DISCOVERY_AUTHENTICATION_FAILURE_AT_DISCOVERY'],
  ['TINYSEARCH_HTTP_429','DISCOVERY_RATE_LIMIT_AT_DISCOVERY'],
  ['TINYSEARCH_QUOTA_EXHAUSTED','DISCOVERY_QUOTA_EXHAUSTED_AT_DISCOVERY'],
])('blocks automatic discovery for %s without rotating keywords', async (code,diagnosis) => {
  const db = store(), date = new Date('2026-11-26T16:20:00Z');
  await db.savePolicy({...defaultAutomationPolicy(),mode:'ENABLED',topics:['công việc','học tiếng Anh']});
  const batches: any[] = [];
  const startAuto = jest.fn(async (input: any) => {
    const batch = {id:'restricted', dispatchRequestId:input.requestId, status:'BLOCKED',
      errors:[code,diagnosis],
      results:[], completedAt:date.toISOString()};
    batches.push(batch);
    return batch;
  });
  const studio = {hasHeavyWorker:()=>false};
  const service = new AutomationService(db,new AutomationReviewService(db,studio as any),{
    listAuto:async()=>batches,hasActiveAuto:()=>false,productionLiveAuthorized:()=>true,startAuto,
  } as any,studio as any);
  Object.assign(service,{owned:true,runtimePreflight:async()=>true});
  await service.tick(date);
  await service.tick(date);
  await service.tick(new Date(date.getTime()+300000));
  expect(startAuto).toHaveBeenCalledTimes(1);
  expect((await service.policy()).mode).toBe('BLOCKED');
  expect((await service.status()).blocker).toBe('ACCESS_OR_REPEATED_SYSTEM_FAILURE');
});

it.each([[true,true],[true,false],[false,false]])(
  'an unresolved browser fault gates three ticks; cleanup %s, probe healthy %s',
  async (cleanupVerified, healthy) => {
    const db = store(),
      date = new Date('2026-11-26T16:20:00Z');
    const policy = {
      ...defaultAutomationPolicy(),
      mode: 'ENABLED' as const,
      topics: ['công việc'],
    };
    await db.savePolicy(policy);
    const fault = {
      failureCode: 'CONVERSATION_RESOURCE_MEASUREMENT_STALE',
      cleanupVerified,
      diagnosticReference: 'a'.repeat(64),
    };
    const batch: any = {
      id: 'failed',
      dispatchRequestId: 'prior-request',
      status: 'BLOCKED',
      completedAt: date.toISOString(),
      errors: [fault.failureCode],
      results: [],
      browserInfrastructure: fault,
      discoveryRunId: fault.diagnosticReference,
    };
    const batches = [batch],
      startAuto = jest.fn(async (input: any) => {
        const dispatched = {
          id: 'one-retry',
          dispatchRequestId: input.requestId,
          status: 'RUNNING',
          results: [],
          errors: [],
        };
        batches.push(dispatched);
        return dispatched;
      });
    const running = false;
    const studio = {
      hasHeavyWorker: () => false,
      withProductionWorker: async (task: () => Promise<unknown>) => task(),
    };
    const execution = {
      hasActiveAuto: () => running,
      productionLiveAuthorized: () => true,
      listAuto: async () => batches,
      startAuto,
    };
    const notify = jest.fn(async () => undefined);
    const service = new AutomationService(
      db,
      { notify } as any,
      execution as any,
      studio as any,
    );
    const probe = jest.fn(async () => ({
      healthy,
      report: { samples: healthy ? 4 : 1 },
    }));
    Object.assign(service, {
      owned: true,
      runtimePreflight: async () => true,
      browserHealthProbe: probe,
    });
    const day = await db.day('2026-11-26', date.toISOString());
    day.reservations.push({
      id: 'old',
      requestId: batch.dispatchRequestId,
      batchId: batch.id,
      candidateKey: null,
      sessionId: null,
      renderJobId: null,
      status: 'RUNNING',
      kind: 'NEW_VIDEO',
      createdAt: date.toISOString(),
      finishedAt: null,
      dispatch: {
        topic: 'công việc',
        attempts: 5,
        capacity: 1,
        aiLimit: 40,
        reviewSlots: 10,
        preset: '1080P60',
        reviewBeforeRender: false,
        policyRevision: 0,
      },
    });
    day.reservations.push({
      id: 'historical',
      requestId: 'legacy',
      batchId: 'legacy',
      candidateKey: 'candidate',
      sessionId: null,
      renderJobId: null,
      status: 'FAILED',
      kind: 'NEW_VIDEO',
      createdAt: date.toISOString(),
      finishedAt: date.toISOString(),
      aiLedgerIds: ['old-ai'],
    });
    await db.put('days', day.dayKey, day);
    for (const ms of [0, 15000, 30000])
      await service.tick(new Date(+date + ms));
    expect(startAuto).not.toHaveBeenCalled();
    expect(probe).not.toHaveBeenCalled();
    expect(
      productionUsage(await db.day(day.dayKey, date.toISOString())),
    ).toMatchObject({ attempts: 1, aiRequests: 1 });
    await service.tick(new Date(+date + 61000));
    expect(probe).toHaveBeenCalledTimes(cleanupVerified ? 1 : 0);
    if (cleanupVerified && healthy) {
      expect(startAuto).toHaveBeenCalledTimes(1);
      Object.assign(batches[1], {
        status: 'BLOCKED',
        completedAt: new Date(+date + 62000).toISOString(),
        browserInfrastructure: {
          ...fault,
          diagnosticReference: 'b'.repeat(64),
        },
        errors: [fault.failureCode],
      });
      await service.tick(new Date(+date + 63000));
      expect(startAuto).toHaveBeenCalledTimes(1);
      expect(probe).toHaveBeenCalledTimes(1);
    } else expect(startAuto).not.toHaveBeenCalled();
    expect((await service.policy()).mode).toBe('BLOCKED');
    expect(notify).toHaveBeenCalled();
  },
);

it('retains persisted limits and fails closed on corrupt policy', async () => {
  const db = store();
  await db.savePolicy({ ...defaultAutomationPolicy(), dailyVideoLimit: 1 });
  expect((await store().policy()).dailyVideoLimit).toBe(1);
  await fs.writeFile(path.join(root, 'policy.json'), '{ broken');
  await expect(store().policy()).rejects.toThrow('AUTOMATION_CORRUPT_STATE');
});

it('uses explicit request identity across days and prevents concurrent batch IDs', async () => {
  const pipeline = new ProductPipelineService(
    { hasHeavyWorker: () => false } as any,
    null,
    null,
    null,
    {engine:{providerId:'THREADS_PUBLIC_BROWSER'}} as any,
  );
  Object.assign(pipeline, {
    root,
    scheduleAuto: (id: string) => (pipeline as any).autoRunning.add(id),
  });
  const input = { topic: 'công việc', confirmLive: true, requestId: 'day-1' };
  const dispatch = {
    preset: '1080P60' as const,
    aiRequestLimit: 10,
    reviewBeforeRender: false,
    dayKey: '2026-11-26',
  };
  const a = await pipeline.startAuto(input, dispatch);
  expect(a.discoveryProvider).toBe('THREADS_PUBLIC_BROWSER');
  expect((await pipeline.startAuto(input, dispatch)).id).toBe(a.id);
  await expect(
    pipeline.startAuto({ ...input, topic: 'concert' }, dispatch),
  ).rejects.toThrow('AUTOMATION_REQUEST_ID_CONFLICT');
  await expect(
    pipeline.startAuto({ ...input, requestId: 'day-2' }, dispatch),
  ).rejects.toThrow('RESOURCE_BLOCKED');
  (pipeline as any).autoRunning.clear();
  expect(
    (
      await pipeline.startAuto(
        { ...input, requestId: 'day-2' },
        { ...dispatch, dayKey: '2026-11-27' },
      )
    ).id,
  ).not.toBe(a.id);
});

it('rejects stale numbered responses before attempting a source mutation', async () => {
  const db = store(),
    studio = { load: async () => ({ revision: 9 }), mutate: jest.fn() };
  const service = new AutomationReviewService(db, studio as any);
  const review: ReviewRequest = {
    schemaVersion: 'automation-review/1',
    id: 'review',
    shortId: 'review',
    revision: 1,
    type: 'SELECT_REPLIES',
    batchId: 'batch',
    sessionId: 'session',
    sourceRevision: 8,
    options: [{ number: 1, preview: 'fixture', sourceId: 'old-reply' }],
    status: 'OPEN',
    createdAt: new Date().toISOString(),
    expiresAt: null,
  };
  await db.put('reviews', 'review', review);
  await expect(
    service.resolve('review', {
      requestId: 'discord-123',
      revision: 1,
      decision: 'SELECT',
      numbers: [1],
    }),
  ).rejects.toThrow('STALE_REVIEW');
  expect(studio.mutate).not.toHaveBeenCalled();
});
import {
  AutomationDiscordAdapter,
  authorizedAutomationMessage,
} from './automation-discord';

it('rejects unauthorized Discord authors and deduplicates accepted message IDs', async () => {
  const db = store(),
    configure = jest.fn(async () => ({ mode: 'ENABLED', dailyVideoLimit: 3 }));
  const api = { policy: async () => defaultAutomationPolicy(), configure };
  const adapter = new AutomationDiscordAdapter(api as any, db);
  const policy = { user: 'user', guild: 'guild', channel: 'channel' };
  Object.assign(adapter, { policy });
  const reply = jest.fn(async () => null),
    message = {
      id: 'command-1',
      content: '!auto on',
      author: { id: 'other' },
      guildId: 'guild',
      channelId: 'channel',
      reply,
    };
  expect(authorizedAutomationMessage(message, policy)).toBe(false);
  await adapter.message(message as any);
  expect(configure).not.toHaveBeenCalled();
  message.author.id = 'user';
  await Promise.all([
    adapter.message(message as any),
    adapter.message(message as any),
  ]);
  expect(configure).toHaveBeenCalledTimes(1);
  expect(reply).toHaveBeenCalledTimes(1);
});

it('reattaches to a submitted render without submitting another job', async () => {
  const render = { jobId: 'render-a' },
    submit = jest.fn();
  const jobs = { findRequest: async () => render, submit };
  const pipeline = new ProductPipelineService(
    { jobs } as any,
    null,
    null,
    null,
  );
  expect(
    await pipeline.renderPreparedDraft(
      { id: 'session' } as any,
      '1080P60',
      'same-request',
    ),
  ).toBe(render);
  expect(submit).not.toHaveBeenCalled();
});

it('enforces the independent daily rerender cap before editing any session', async () => {
  const db = store(),
    policy = {
      ...defaultAutomationPolicy(),
      mode: 'ENABLED' as const,
      schedule: { ...defaultAutomationPolicy().schedule, enabled: false },
      dailyRerenderLimit: 0,
    };
  await db.savePolicy(policy);
  const studio = { load: jest.fn() };
  const review = { video: async () => ({ id: 'v' }) };
  const pipeline = { productionLiveAuthorized: () => true };
  const service = new AutomationService(
    db,
    review as any,
    pipeline as any,
    studio as any,
  );
  Object.assign(service, { owned: true });
  await expect(
    service.revise('v', {
      requestId: 'rerender',
      sourceId: 'reply',
      version: 1,
    }),
  ).rejects.toThrow('DAILY_LIMIT_REACHED');
  expect(studio.load).not.toHaveBeenCalled();
});
import { createHash } from 'crypto';
import { prepareTtsInput } from './speech-normalizer';
import { currentNarration } from './production-contract';

it.each([true, false])(
  'keeps the old MP4 and WAVs through a revision with valid probe %s',
  async (validProbe) => {
    const db = store(),
      player = defaultAutomationPolicy();
    const policy = {
      ...player,
      mode: 'ENABLED' as const,
      schedule: { ...player.schedule, enabled: false },
    };
    await db.savePolicy(policy);
    const sessionId = '11111111-1111-4111-8111-111111111111',
      url = 'https://www.threads.com/@root/post/ROOT';
    const items = ['ROOT', 'KEEP', 'REMOVE'].map((id, order) => {
      const text = [
          'Câu chuyện từ tác giả',
          'Trải nghiệm làm nghề',
          'Góc nhìn thứ ba',
        ][order],
        sourceUrl = order ? 'https://www.threads.com/@reply/post/' + id : url;
      const ttsInputHash = prepareTtsInput(text).ttsInputHash;
      return {
        id,
        order,
        selected: true,
        displayText: text,
        originalText: text,
        spokenText: text,
        sourceId: id,
        sourceReference: {
          entityId: id,
          entityType: order ? 'COMMENT' : 'POST',
        },
        sourceUrl,
        rawExtraction: {
          url: sourceUrl,
          text,
          handle: order ? 'reply' : 'root',
        },
        author: { handle: order ? 'reply' : 'root' },
        automaticNormalization: { ttsInputHash, ambiguousTerms: [] },
        observationEvidence: { level: 'PARENT_VERIFIED', targetUrl: url },
        voiceSettings: { voice: 'my_yen', speed: 1.3 },
      };
    });
    const voiceAssets = items.map((x) => ({
      id: 'wav-' + x.id,
      itemId: x.id,
      durationMs: 30500,
      durationEvidence: 'FFPROBE',
      status: 'GENERATED',
      voice: 'my_yen',
      speed: 1.3,
      ttsInputHash: x.automaticNormalization.ttsInputHash,
      textHash: createHash('sha256').update(x.spokenText).digest('hex'),
    }));
    const session: any = {
      id: sessionId,
      revision: 1,
      title: 'fixture',
      items,
      voiceAssets,
      project: { style: 'SERIOUS' },
    };
    const oldFile = path.join(root, 'old.mp4'),
      newFile = path.join(root, 'new.mp4');
    await fs.writeFile(oldFile, 'old-artifact');
    await fs.writeFile(newFile, 'new-artifact');
    const rootSha = createHash('sha256').update('old-artifact').digest('hex');
    const manifest = (jobId: string) => ({
      sessionId,
      jobId,
      revision: jobId === 'old' ? 1 : 3,
      mode: 'DRAFT',
      preset: '1080P60',
      width: 1080,
      height: 1920,
      fps: 60,
      totalFrames: 3660,
      frameRange: [0, 3659],
      expectedDurationSeconds: 61,
      metrics: {},
      probe: {
        format: { duration: '61' },
        streams: [
          {
            codec_type: 'video',
            codec_name: 'h264',
            width: 1080,
            height: 1920,
            avg_frame_rate: jobId === 'old' || validProbe ? '60/1' : '30/1',
            nb_read_frames: '3660',
            duration: '61',
          },
          { codec_type: 'audio', codec_name: 'aac', duration: '61' },
        ],
      },
    });
    const prepare = jest.fn(async () => {
      session.revision++;
    });
    const studio = {
      load: async () => session,
      hasHeavyWorker: () => false,
      withProductionWorker: async (work) => work(),
      mutate: async (_id: string, body: any) => {
        for (const x of items)
          x.selected = body.items.find((y) => y.id === x.id).selected;
        session.revision++;
        return session;
      },
      preparePreview: prepare,
      preview: async () => ({
        request: {
          inputProps: {
            audioAssets: [],
            mediaAssets: [],
            timeline: {
              totalFrames: 1830,
              fps: 30,
              scenes: items
                .filter((i) => i.selected)
                .map((i) => ({
                  audioDurationMs: 30500,
                  subtitles: [],
                  scene: {
                    id: i.id,
                    displayText: i.displayText,
                    narrationText: i.spokenText,
                    sourceReferences: [i.sourceReference],
                    styleProperties: { style: 'SERIOUS' },
                    audioAssetId: 'wav-' + i.id,
                    subtitles: [],
                  },
                })),
            },
          },
        },
      }),
      renders: {
        load: async (_id, jobId) => manifest(jobId),
        output: async (_id, jobId) => (jobId === 'old' ? oldFile : newFile),
      },
      jobs: {
        findRequest: async () => null,
        load: async () => ({ jobId: 'new', status: 'SUCCEEDED' }),
      },
    };
    const pipeline = {
      productionLiveAuthorized: () => true,
      hasActiveAuto: () => false,
      listAuto: async () => [],
      renderPreparedDraft: async () => ({ jobId: 'new', inputRevision: 3 }),
      waitStudioJob: async () => ({ status: 'SUCCEEDED' }),
    };
    const review = new AutomationReviewService(db, studio as any),
      service = new AutomationService(
        db,
        review,
        pipeline as any,
        studio as any,
      );
    Object.assign(service, { owned: true });
    await db.put('videos', 'video', {
      schemaVersion: 'automation-video/1',
      id: 'video',
      shortId: 'video',
      rootSourceId: 'ROOT',
      sessionId,
      currentVersion: 1,
      reviewStatus: 'APPROVED',
      createdAt: new Date().toISOString(),
      versions: [
        {
          version: 1,
          renderJobId: 'old',
          sessionRevision: 1,
          selectedSourceIds: ['ROOT', 'KEEP', 'REMOVE'],
          durationMs: 61000,
          preset: '1080P60',
          sha256: rootSha,
        },
      ],
    });
    await service.revise('video', {
      requestId: 'drop-one',
      version: 1,
      sourceId: 'REMOVE',
    });
    await service.tick();
    await (service as any).revisionWorker;
    const result = await review.video('video');
    expect(result.currentVersion).toBe(validProbe ? 2 : 1);
    expect(result.reviewStatus).toBe(validProbe ? 'PENDING' : 'APPROVED');
    expect(prepare).toHaveBeenCalledTimes(1);
    expect(currentNarration(session, items[1] as any)?.id).toBe('wav-KEEP');
    expect(session.voiceAssets).toBe(voiceAssets);
    const old = await service.artifact('video', 1);
    for await (const chunk of old.getStream())
      expect(chunk.toString()).toBe('old-artifact');
    if (validProbe) {
      const pending = (await service.reviews()).find(
        (row) => row.videoId === 'video' && row.videoVersion === 2,
      );
      const input = {
        requestId: 'approve-version-two',
        revision: pending.revision,
        decision: 'APPROVE',
      };
      const resolved = await service.resolve(pending.id, input);
      expect(resolved.status).toBe('RESOLVED');
      expect(await service.resolve(pending.id, input)).toEqual(resolved);
      expect((await review.video('video')).reviewStatus).toBe('APPROVED');
      expect(await db.list('feedback')).toEqual(expect.arrayContaining([
        expect.objectContaining({action:'REMOVE_REPLY',sourceId:'REMOVE',videoId:'video',videoVersion:1}),
        expect.objectContaining({action:'APPROVE_VIDEO',rootSourceId:'ROOT',sourceId:null,videoId:'video',videoVersion:2}),
      ]));
      expect(await db.list('feedback')).toHaveLength(2);
      await service.archive('video',{requestId:'export-version-two',version:2});
      const archivedOld=await service.artifact('video',1);
      const preserved:string[]=[];
      for await(const chunk of archivedOld.getStream())preserved.push(chunk.toString());
      expect(preserved.join('')).toBe('old-artifact');
      expect((await review.video('video')).versions).toEqual(result.versions);
      expect(await db.list('feedback')).toHaveLength(2);
    }
  },
);

it('runs only an authorized saved continuation with LIVE disabled and drains after it settles',async()=>{
  const db=store();
  const batchId='97ce64ca-8ee6-4cde-92e1-741130c97587';
  process.env.STUDIO_AUTOMATION_SAVED_BATCH_ID=batchId;
  const batch:any={id:batchId,status:'BLOCKED',results:[],errors:[],dispatch:{recovery:{cacheOnly:true}},
    ttsTimeoutRecovery:{status:'BLOCKED',retries:1}};
  const decision={batchId,sessionId:'578a7376-0afc-41be-b032-3b593643d77b',itemId:'18ff2031-b1c4-4b4d-a72e-3605179b4c99',failedAt:'2026-11-28T05:06:23.221Z'};
  const now=new Date('2026-11-28T05:20:00Z');
  const day={...await db.day('2026-11-28',now.toISOString()),reservations:[{
    id:'old',requestId:'old-production',status:'FAILED',kind:'NEW_VIDEO',batchId,
    candidateKey:'candidate',sessionId:decision.sessionId,renderJobId:null,createdAt:now.toISOString(),finishedAt:now.toISOString(),
    dispatch:{recovery:{cacheOnly:true}},
  }]};
  await db.put('days',day.dayKey,day);
  const authorize=jest.fn(async(_decision:typeof decision,requestId:string)=>{
    batch.ttsAdmissionContinuation={status:'WAITING',requestId};
  });
  const collect=jest.fn();
  const probe=jest.fn(async()=>batch.ttsAdmissionContinuation);
  const studio={hasHeavyWorker:()=>false};
  const service=new AutomationService(db,new AutomationReviewService(db,studio as any),{
    hasActiveAuto:()=>false,listAuto:async()=>[batch],productionLiveAuthorized:()=>false,
    authorizeTtsAdmissionContinuation:authorize,probeTtsResourceWait:probe,startAuto:collect,
  } as any,studio as any);
  Object.assign(service,{owned:true});
  await expect(service.configure({requestId:'plain-start',revision:0},'START')).rejects.toThrow('AUTHORIZATION_REQUIRED');
  const body={requestId:'saved-start',revision:0,continueTtsAdmission:decision};
  await service.configure(body,'START');
  await service.configure(body,'START');
  expect(authorize).toHaveBeenCalledTimes(1);
  await service.tick(now);
  expect(probe).toHaveBeenCalledTimes(1);
  expect((await service.status()).policy.mode).toBe('ENABLED');
  batch.ttsAdmissionContinuation.status='RESOLVED';
  await service.tick(now);
  expect((await service.status()).policy.mode).toBe('DISABLED');
  expect(collect).not.toHaveBeenCalled();
  expect((await db.day(day.dayKey,now.toISOString())).reservations).toHaveLength(1);
});

it('charges attempted collections that did not reach evaluation against the next batch budget', () => {
  const day={reservations:[
    {batchId:'fresh-a',dispatch:{},status:'COMPLETED',acquisitionAttempts:10},
    {batchId:'fresh-a',kind:'NEW_VIDEO',status:'COMPLETED',aiLedgerIds:['request-a']},
    {batchId:'fresh-a',kind:'NEW_VIDEO',status:'WAITING_HUMAN'},
    {batchId:'fresh-b',dispatch:{},status:'FAILED',acquisitionAttempts:5},
  ]} as ProductionDay;
  expect(productionUsage(day)).toMatchObject({attempts:15,newVideos:1,waiting:1,aiRequests:1});
});

it('restarts during provider cooldown and finishes a charged capture with exhausted acquisition budget',async()=>{
  const db=store(), now=new Date('2026-12-15T00:05:00+07:00');
  const policy={...defaultAutomationPolicy(),mode:'ENABLED' as const,topics:['kinh nghiệm đi làm'],
    dailyAttemptLimit:15,schedule:{enabled:false,start:'23:00',end:'07:00'}};
  await db.savePolicy(policy);
  const day=await db.day(productionWindow(now,policy.schedule).dayKey,now.toISOString());
  const sourceUrl='https://www.threads.com/@fixture/post/SAVED';
  const prior={id:'guarded-batch',dispatchRequestId:'prior',status:'BLOCKED',createdAt:now.toISOString(),
    completedAt:now.toISOString(),request:{topic:policy.topics[0]},dispatch:{},
    discoveryRunId:'a'.repeat(64),browserInfrastructure:{failureCode:'CONVERSATION_RESOURCE_GUARD_STOP_PHYSICAL',
      cleanupVerified:true,diagnosticReference:'a'.repeat(64)},
    collected:{attemptedRootIds:Array.from({length:15},(_,i)=>i?'FIXTURE'+i:'SAVED')},
    errors:['CONVERSATION_RESOURCE_GUARD_STOP_PHYSICAL'],
    results:[{sourceUrl,collectionId:'saved-collection',status:'PENDING_EDITORIAL',warnings:[]}]};
  day.reservations.push({id:'reserved',requestId:'prior',batchId:prior.id,status:'RUNNING',
    kind:'NEW_VIDEO',createdAt:now.toISOString(),finishedAt:null,candidateKey:null,renderJobId:null,sessionId:null,
    dispatch:{topic:policy.topics[0],capacity:1,attempts:15,aiLimit:10,reviewSlots:10,preset:'1080P60',reviewBeforeRender:false,policyRevision:0}});
  await db.put('days',day.dayKey,day);
  const output=path.join(root,'artifact-fixture.mp4'), payload='synthetic artifact identity';
  await fs.writeFile(output,payload);
  const sha256=createHash('sha256').update(payload).digest('hex');
  const manifest={sessionId:'session',jobId:'render',revision:3,preset:'1080P60',mode:'DRAFT',width:1080,
    height:1920,fps:60,totalFrames:4200,frameRange:[0,4199],expectedDurationSeconds:70,completedAt:now.toISOString(),
    probe:{format:{duration:'70'}, streams:[
      {codec_type:'video',codec_name:'h264',width:1080,height:1920,avg_frame_rate:'60/1',nb_read_frames:'4200',duration:'70'},
      {codec_type:'audio',codec_name:'aac',duration:'70'},
    ]}};
  const studio={hasHeavyWorker:()=>false,withProductionWorker:async task=>task(),
    load:async()=>({revision:manifest.revision,items:[]}),
    renders:{load:async()=>manifest,output:async()=>output}};
  const batches:any[]=[prior];
  let cooldown=true;
  const dispatch=jest.fn(async(body:any,config:any)=>{
    const batch={id:'continued-batch',dispatchRequestId:body.requestId,status:'COMPLETED',
      createdAt:now.toISOString(),completedAt:now.toISOString(),dispatch:config,errors:[],
      results:[{...prior.results[0],status:'COMPLETED',sessionId:'session',renderJobId:'render',selectedSourceIds:['SAVED'],
        artifact:{preset:'1080P60',sha256},aiLedgerIds:['charged-ai']}]};
    batches.push(batch);
    return batch;
  });
  const probe=jest.fn(async()=>({healthy:true,report:{samples:4}}));
  const restart=()=>{
    const service=new AutomationService(store(),new AutomationReviewService(store(),studio as any),{
    listAuto:async()=>batches,hasActiveAuto:()=>false,productionLiveAuthorized:()=>true,startAuto:dispatch,
    aiAvailability:()=>cooldown?{code:'AI_PROVIDER_COOLDOWN',nextProbeAt:new Date(+now+120000).toISOString()}:null,
    savedAssessmentCandidate:async batch=>batch===prior?
      {batchId:prior.id,collectionId:'saved-collection',sourceUrl,continuation:true}:null,
    } as any,studio as any);
    Object.assign(service,{owned:true,runtimePreflight:async()=>true,browserHealthProbe:probe});
    return service;
  };
  await restart().tick(now);
  await restart().tick(new Date(+now+61000));
  expect(probe).toHaveBeenCalledTimes(1);
  expect(dispatch).not.toHaveBeenCalled();
  let usage=productionUsage(await db.day(day.dayKey,now.toISOString()));
  expect(usage).toMatchObject({attempts:15,discoveryAttempts:1,newVideos:0,aiRequests:0});
  cooldown=false;
  await restart().tick(new Date(+now+121000));
  expect(dispatch).toHaveBeenCalledTimes(1);
  expect(dispatch.mock.calls[0][1].recovery).toMatchObject({collectionId:'saved-collection',continuation:true});
  const service=restart();
  await service.tick(new Date(+now+136000));
  await service.tick(new Date(+now+150000));
  expect(dispatch).toHaveBeenCalledTimes(1);
  usage=productionUsage(await db.day(day.dayKey,now.toISOString()));
  expect(usage).toMatchObject({attempts:15,discoveryAttempts:1,newVideos:1,aiRequests:1});
  expect(await service.videos()).toMatchObject([{rootSourceId:'SAVED',reviewStatus:'PENDING',versions:[{sha256}]}]);
});

it('pins the pilot budget and drains at its persisted window end instead of dispatching on a new day',async()=>{
  const db=store();
  process.env.STUDIO_AUTOMATION_BATCH_PILOT='1';
  const dispatch=jest.fn();
  const studio={hasHeavyWorker:()=>false};
  const service=new AutomationService(db,new AutomationReviewService(db,studio as any),{
    listAuto:async()=>[],hasActiveAuto:()=>false,productionLiveAuthorized:()=>true,startAuto:dispatch,
  } as any,studio as any);
  Object.assign(service,{owned:true,runtimePreflight:async()=>true});
  await service.configure({requestId:'pilot-config',revision:0,policy:{discoveryStrategy:'TOPIC_FIRST',topics:['kinh nghiệm đi làm'],
    schedule:{enabled:false,start:'23:00',end:'07:00'},dailyVideoLimit:3,dailyAttemptLimit:15,dailyAiRequestLimit:120}},'PATCH');
  const policy=await service.configure({requestId:'pilot-start',revision:1},'START');
  expect(policy.pilotWindow.dayKey).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  const end=new Date(policy.pilotWindow.endsAt);
  await service.tick(end);
  expect(dispatch).not.toHaveBeenCalled();
  expect(await service.status()).toMatchObject({policy:{mode:'DISABLED',pilotWindow:policy.pilotWindow},blocker:'PILOT_WINDOW_ENDED'});
});

it.each(['EMPTY','UNKNOWN'] as const)('bounds %s discovery independently of candidate work', async outcome => {
  const db=store();
  const date=new Date('2026-11-26T16:20:00.000Z');
  const topic='kinh nghiệm đi làm';
  const errors=outcome==='EMPTY' ? ['CONVERSATION_NO_RESULTS','DISCOVERY_NO_RESULTS_AT_DISCOVERY'] :
    ['CONVERSATION_NO_PUBLIC_CANDIDATES','DISCOVERY_UNKNOWN_AT_DISCOVERY'];
  const batches:any[]=[];
  let moment=date;
  const dispatch=jest.fn(async (body:any, config:any)=>{
    const batch={id:'batch-'+(batches.length+1),dispatchRequestId:body.requestId,status:'FAILED',errors,
      results:[],collected:{attemptedRootIds:[]},completedAt:moment.toISOString()};
    batches.push(batch);
    return batch;
  });
  const studio={hasHeavyWorker:()=>false};
  const service=new AutomationService(db,new AutomationReviewService(db,studio as any),{
    listAuto:async()=>batches,hasActiveAuto:()=>false,productionLiveAuthorized:()=>true,startAuto:dispatch,
  } as any,studio as any);
  Object.assign(service,{owned:true,runtimePreflight:async()=>true});
  await service.configure({requestId:'configure',revision:0,policy:{discoveryStrategy:'TOPIC_FIRST',topics:[topic],keywordPool:
    [topic,'chia sẻ '+topic,topic+' thực tế'].map(query=>({topic,query,enabled:true}))}},'PATCH');
  await service.configure({requestId:'enable',revision:1},'START');
  const tick=async(offset:number)=>{moment=new Date(+date+offset);await service.tick(moment);};
  await tick(0);
  await tick(15000);
  if(outcome==='UNKNOWN'){
    expect(dispatch).toHaveBeenCalledTimes(2);
    await tick(30000);
    await tick(45000);
    expect((await service.status()).blocker).toBe('DISCOVERY_RECOVERY_COOLDOWN');
    expect((await service.status()).discoveryRetryAt).toBe(new Date(+date+15*60000).toISOString());
  }else{
    await tick(30000);
    await tick(45000);
  }
  const queries=dispatch.mock.calls.map(([,config])=>config.discoveryKeyword);
  expect(queries).toEqual([topic,'chia sẻ '+topic,topic+' thực tế']);
  expect(dispatch.mock.calls.every(([body])=>body.topic===topic)).toBe(true);
  const state=await db.day('2026-11-26',date.toISOString());
  expect(productionUsage(state)).toMatchObject({attempts:0,discoveryAttempts:queries.length,aiRequests:0});
  expect(state.reservations[0].discoveryErrors).toEqual(errors);
  expect((await service.status()).blocker).toBe('DISCOVERY_RECOVERY_COOLDOWN');
  if(outcome==='EMPTY'){
    const revision=(await service.policy()).revision;
    await service.configure({requestId:'increase-discovery',revision,policy:{dailyDiscoveryLimit:4}},'PATCH');
    await tick(16*60000);
    await tick(17*60000);
    expect(dispatch).toHaveBeenCalledTimes(4);
    expect(productionUsage(await db.day('2026-11-26',date.toISOString())).discoveryAttempts).toBe(4);
    expect((await service.status()).blocker).toBe('DISCOVERY_EXHAUSTED');
  }else{
    await tick(15*60000+1000);
    expect(dispatch.mock.calls[3][1].discoveryKeyword).toBe(topic);
    await tick(15*60000+2000);
    expect((await service.policy()).mode).toBe('ENABLED');
  }
});

it('requires exact item scope before saving a reviewed reading shared by two contexts', async()=>{
  const db=store(), id='review-pronunciation';
  const session={id:'draft',revision:4,title:'Draft',items:[
    {id:'one',selected:true,spokenText:'Cần vs thêm.',displayText:'Cần vs thêm.',sourceReference:{entityId:'one'}},
    {id:'two',selected:true,spokenText:'Cần vs tiếp.',displayText:'Cần vs tiếp.',sourceReference:{entityId:'two'}},
  ]};
  const mutate=jest.fn(async(_session:string,_patch:any)=>session);
  const review=new AutomationReviewService(db,{load:async()=>session,mutate} as any);
  await db.put('reviews',id,{schemaVersion:'automation-review/1',id,shortId:id,revision:1,type:'PRONUNCIATION',
    sessionId:session.id,sourceRevision:session.revision,status:'OPEN',options:[],ambiguousTerms:['vs']});
  const body={requestId:'context-reading',revision:1,decision:'PRONUNCIATION'};
  await expect(review.resolve(id,{...body,readings:[{term:'vs',reading:'với'}]})).rejects.toThrow('PRONUNCIATION_REQUIRES_EXACT_ITEM');
  expect(mutate).not.toHaveBeenCalled();
  const resolved=await review.resolve(id,{...body,readings:[{term:'vs',reading:'với',itemId:'two'}]});
  expect(mutate.mock.calls[0][1].items.map(item=>item.pronunciationOverrides)).toEqual([{}, {vs:'với'}]);
  expect(resolved.resolution.pronunciationEvidence).toEqual([expect.objectContaining({
    schemaVersion:'pronunciation-review/1',provenance:'AUTHORIZED_REVIEW',itemId:'two',sourceRevision:4,
    normalizationVersion:expect.any(String),contextHash:expect.stringMatching(/^[a-f0-9]{64}$/),term:'vs',reading:'với',
  })]);
});

it('can reject an obsolete pronunciation review and leave another draft actionable',async()=>{
  const db=store();
  const review=new AutomationReviewService(db,{load:async()=>({revision:2,items:[]})} as any);
  const batch={id:'batch'} as any;
  const candidate=(id:string)=>({sessionId:id,sourceUrl:'https://www.threads.com/@author/post/'+id,
    warnings:['PRONUNCIATION_REVIEW_REQUIRED','vs']}) as any;
  const old=await review.park(batch,candidate('OLD'));
  await db.put('reviews',old.id,{...old,sourceRevision:1});
  const rejected=await review.resolve(old.id,{requestId:'reject-stale',revision:old.revision,decision:'REJECT'});
  expect(rejected).toMatchObject({status:'RESOLVED',resolution:{decision:'REJECT'}});
  expect((await review.park(batch,candidate('OLD')))?.id).toBe(old.id);
  expect(await review.park(batch,candidate('NEW'),undefined,1)).toMatchObject({status:'OPEN'});
  expect((await db.list<ReviewRequest>('reviews')).filter(row=>row.status==='OPEN')).toHaveLength(1);
});

it('rechecks an old pronunciation exception only for its original revision and current context', async()=>{
  const db=store();
  const make=(spokenText:string,revision:number)=>({revision,items:[{
    id:'one',selected:true,originalText:spokenText,spokenText,revision,
  }]});
  let snapshot=make('Mở VS Code.',4);
  const review=new AutomationReviewService(db,{load:async()=>snapshot} as any);
  const row={sourceRevision:4,sessionId:'draft',type:'PRONUNCIATION',status:'OPEN'} as ReviewRequest;
  expect(await review.recheckPronunciation(row)).toBe(true);
  snapshot=make('Cần vs thêm.',4);
  expect(await review.recheckPronunciation(row)).toBe(false);
  snapshot=make('Mở VS Code.',5);
  expect(await review.recheckPronunciation(row)).toBe(false);
});

it('admits saved pronunciation review in its historical window without a new discovery reservation', async()=>{
  const db=store(), oldDay='2026-11-28', batchId='old-batch', now=new Date('2026-12-05T04:00:00Z');
  process.env.STUDIO_AUTOMATION_EDITORIAL_RESUME_BATCH=batchId;
  const row={sourceUrl:'https://www.threads.com/@author/post/TEST',sessionId:'draft',collectionId:'collection',assessmentId:'ai',
    status:'WAITING_HUMAN',warnings:['PRONUNCIATION_REVIEW_REQUIRED','vs'],aiLedgerIds:['paid-old']};
  const batch={id:batchId,status:'PARTIAL',dispatch:{dayKey:oldDay,aiRequestLimit:15},results:[row]};
  const reservations=[{id:'slot',batchId,status:'COMPLETED',kind:'NEW_VIDEO',
    dispatch:{aiLimit:15},requestId:'old-request',finishedAt:'2026-11-28T04:00:00Z'},
    {id:'other',batchId:'different',kind:'NEW_VIDEO',status:'FAILED',aiLedgerIds:['old-other']}];
  await db.put('days',oldDay,{schemaVersion:'production-day/1',dayKey:oldDay,reservations});
  let active=false;
  const startAuto=jest.fn(),resume=jest.fn(async(_id:string,_url:string,_approved:boolean,_choice:unknown,_auth:unknown)=>{active=true;});
  const studio={hasHeavyWorker:()=>false,load:async()=>({revision:4,items:[]})};
  const pipeline={listAuto:async()=>[batch],productionLiveAuthorized:()=>false,hasActiveAuto:()=>active,startAuto,resumeReviewed:resume};
  const service=new AutomationService(db,new AutomationReviewService(db,studio as any),pipeline as any,studio as any);
  Object.assign(service,{owned:true});
  await service.configure({requestId:'start-saved-review',revision:0},'START');
  await service.tick(now);
  expect(resume).toHaveBeenCalledTimes(1);
  expect(resume.mock.calls[0]).toEqual([batchId,row.sourceUrl,false,undefined,
    expect.objectContaining({aiBatchLimit:15,reviewId:expect.any(String)})]);
  expect(startAuto).not.toHaveBeenCalled();
  expect((await db.list<ProductionDay>('days')).map(day=>day.dayKey)).toEqual([oldDay]);
});

it('supersedes stale revisions even when pronunciation terms are unchanged and preserves historical decisions',async()=>{
  const db=store();
  const session={revision:4,items:[]};
  const make=()=>new AutomationReviewService(db,{load:async()=>session} as any);
  const batch={id:'batch'} as any;
  const candidate={sessionId:'draft',sourceUrl:'https://www.threads.com/@author/post/TEST',warnings:['PRONUNCIATION_REVIEW_REQUIRED','vs']} as any;
  const before=await make().park(batch,candidate);
  session.revision++;
  const after=await make().park(batch,candidate);
  expect(after).toMatchObject({status:'OPEN',sourceRevision:5,ambiguousTerms:['vs']});
  expect(after.id).not.toBe(before.id);
  expect(await make().review(before.id)).toMatchObject({status:'CANCELLED',revision:2,lifecycle:{
    source:'MACHINE_RECONCILIATION',reason:'SUPERSEDED',replacementReviewId:after.id,
  }});
  await expect(make().resolve(before.id,{requestId:'stale',revision:1,decision:'REJECT'})).rejects.toThrow('STALE_REVIEW');
  expect(await make().park(batch,candidate)).toEqual(after);
  candidate.warnings=['PRONUNCIATION_REVIEW_REQUIRED','cv'];
  const changed=await make().park(batch,candidate);
  expect(changed).toMatchObject({status:'OPEN',sourceRevision:5,ambiguousTerms:['cv']});
  expect((await make().review(after.id)).lifecycle?.replacementReviewId).toBe(changed.id);
  const decision=await make().resolve(changed.id,{requestId:'real',revision:1,decision:'REJECT'});
  expect(await make().park(batch,candidate)).toEqual(decision);
  expect(await db.list('reviews')).toHaveLength(3);
});

it('does not make replacement review admission depend on reconciliation order',async()=>{
  const db=store();
  const sessions=new Map([['first',{revision:1,items:[]}],['second',{revision:1,items:[]}]]);
  const review=new AutomationReviewService(db,{load:async(id:string)=>sessions.get(id)} as any);
  const batch={id:'batch'} as any;
  const row=(id:string)=>({sessionId:id,sourceUrl:'https://www.threads.com/@author/post/'+id,
    warnings:['PRONUNCIATION_REVIEW_REQUIRED','vs']}) as any;
  await review.park(batch,row('first'));
  await review.park(batch,row('second'));
  sessions.get('first').revision++;
  sessions.get('second').revision++;
  const first=await review.park(batch,row('first'),undefined,1);
  const second=await review.park(batch,row('second'),undefined,1);
  expect(first).toMatchObject({status:'OPEN',sourceRevision:2});
  expect(second).toBeUndefined();
  expect((await db.list<ReviewRequest>('reviews')).filter(r=>r.status==='OPEN')).toEqual([first]);
});

it('reserves video slots at a full exception queue, then reconciles three completed versions and a deferred candidate',async()=>{
  const db=store();
  const moment=new Date(), stamp=moment.toISOString();
  const dayKey=productionWindow(moment,{enabled:false,start:'23:00',end:'07:00'}).dayKey;
  let heavy=false;
  const studio={hasHeavyWorker:()=>heavy,load:async()=>({revision:1,items:[]})};
  const review=new AutomationReviewService(db,studio as any);
  const batches:any[]=[];
  const startAuto=jest.fn(async(body:any,dispatch:any)=>{
    const batch={id:'fresh',dispatchRequestId:body.requestId,dispatch,status:'RUNNING',results:[],errors:[]};
    batches.push(batch);
    return batch;
  });
  const pipeline={listAuto:async()=>batches,hasActiveAuto:()=>false,productionLiveAuthorized:()=>true,startAuto};
  const service=new AutomationService(db,review,pipeline as any,studio as any);
  Object.assign(service,{owned:true,runtimePreflight:async()=>true});
  await db.savePolicy({...defaultAutomationPolicy(),mode:'ENABLED',schedule:{enabled:false,start:'23:00',end:'07:00'},
    topics:['kinh nghiệm'],productionMode:'DAILY_TARGET',maxPendingReviews:10,maxPendingVideos:10});
  for(let i=0;i<10;i++){
    await review.park({id:'older'} as any,{sessionId:'pending-'+i,
      sourceUrl:'https://www.threads.com/@author/post/PENDING'+i,warnings:['REVIEW_BEFORE_RENDER']} as any);
  }
  await service.tick(moment);
  expect(startAuto).toHaveBeenCalledWith(expect.objectContaining({targetVideos:3}),expect.objectContaining({reviewSlots:0}));
  const batch=batches[0];
  batch.status='COMPLETED';batch.completedAt=stamp;
  batch.results=[{sourceUrl:'https://www.threads.com/@author/post/WAIT',sessionId:'deferred',status:'WAITING_HUMAN',
    warnings:['PRONUNCIATION_REVIEW_REQUIRED','vs'],reviewDeferral:'EXCEPTION_REVIEW_CAPACITY',aiLedgerIds:['paid']}];
  for(let i=0;i<3;i++){
    const sessionId='produced-'+i, renderJobId='render-'+i, rootId='VIDEO'+i, id=automationKey('video',rootId);
    // Stand in for machine-validated video artifacts. Reconciliation still
    // creates their actual version-linked review records and reservations.
    await db.put('videos',id,{schemaVersion:'automation-video/1',id,shortId:id.slice(0,12),sessionId,rootSourceId:rootId,
      currentVersion:1,reviewStatus:'PENDING',versions:[{version:1,sessionRevision:1,renderJobId,selectedSourceIds:[rootId]}]});
    batch.results.push({sourceUrl:'https://www.threads.com/@author/post/'+rootId,sessionId,renderJobId,
      status:'COMPLETED',warnings:[],artifact:{sha256:'simulated'}});
  }
  await service.tick(moment);
  const restarted=new AutomationService(db,new AutomationReviewService(db,studio as any),pipeline as any,studio as any);
  Object.assign(restarted,{owned:true,runtimePreflight:async()=>true});
  await restarted.tick(moment);
  const day=await db.day(dayKey,stamp);
  expect(productionUsage(day)).toMatchObject({newVideos:3,waiting:1,aiRequests:1});
  expect(day.reservations.find(row=>row.sessionId==='deferred')).toMatchObject({error:'EXCEPTION_REVIEW_CAPACITY',status:'WAITING_HUMAN'});
  expect((await restarted.reviews()).filter(row=>row.status==='OPEN')).toHaveLength(13);
  expect((await restarted.status()).capacity).toEqual({inventoryUsed:3,videoSlots:7,exceptionReviewSlots:0,remainingDailyVideos:0});
  expect((await restarted.status()).blocker).toBe('VIDEO_TARGET_REACHED');
  expect(startAuto).toHaveBeenCalledTimes(1);
  for(let i=0;i<7;i++){
    const id='historical-'+i;
    await db.put('videos',id,{schemaVersion:'automation-video/1',id,currentVersion:1,reviewStatus:'APPROVED',versions:[{version:1}]});
  }
  await restarted.tick(new Date(+moment+86400000));
  expect((await restarted.status()).blocker).toBe('INVENTORY_FULL');
  expect(startAuto).toHaveBeenCalledTimes(1);
  const archiveId=automationKey('video','VIDEO0');
  const exportCompleted={requestId:'export-completed',version:1};
  await expect(restarted.archive(archiveId,exportCompleted)).rejects.toThrow('APPROVED_VIDEO_REQUIRED');
  await restarted.decide(archiveId,{requestId:'approved-for-export',version:1},'APPROVED');
  await expect(restarted.archive(archiveId,{...exportCompleted,version:2})).rejects.toThrow('STALE_REVISION');
  const beforeArchive=await review.video(archiveId);
  const archived=await restarted.archive(archiveId,exportCompleted);
  expect(archived).toMatchObject({...beforeArchive,archive:{requestId:'export-completed',version:1}});
  expect(await restarted.archive(archiveId,exportCompleted)).toEqual(archived);
  await expect(restarted.decide(archiveId,{requestId:'new-reject',version:1},'REJECTED')).rejects.toThrow('VIDEO_ARCHIVED');
  const replacement=new AutomationService(db,new AutomationReviewService(db,studio as any),pipeline as any,studio as any);
  Object.assign(replacement,{owned:true,runtimePreflight:async()=>true});
  expect(await replacement.review.video(archiveId)).toEqual(archived);
  expect((await replacement.status()).capacity.videoSlots).toBe(1);
  expect(productionUsage(await db.day(dayKey,stamp))).toMatchObject({newVideos:3,aiRequests:1});
  expect(await db.list('feedback')).toHaveLength(1);
  const tomorrow=new Date(+moment+86400000);
  heavy=true;
  await replacement.tick(tomorrow);
  expect(startAuto).toHaveBeenCalledTimes(1);
  heavy=false;
  await replacement.tick(tomorrow);
  expect(startAuto).toHaveBeenCalledTimes(2);
  expect(startAuto.mock.calls[1][0]).toMatchObject({targetVideos:1});
  expect(startAuto.mock.calls[1][1]).toMatchObject({dayKey:productionWindow(tomorrow,{enabled:false,start:'23:00',end:'07:00'}).dayKey});
  expect((await replacement.policy()).autoPublish).toBe(false);
});

it('fills 8 free slots across batches, refills released slots and accepts live target changes',async()=>{
  const db=store(), now=new Date(), schedule={enabled:false,start:'23:00',end:'07:00'};
  const stamp=now.toISOString(), dayKey=productionWindow(now,schedule).dayKey;
  const {productionMode,dailyDiscoveryLimit,...legacy}=defaultAutomationPolicy();
  await db.savePolicy({...legacy,mode:'ENABLED',topics:['công việc'],schedule,dailyAttemptLimit:50} as any);
  const saveFixtureVideo=async(rootSourceId:string, reviewStatus='PENDING')=>{
    const id=automationKey('video',rootSourceId), sessionId='session-'+rootSourceId, renderJobId='render-'+rootSourceId;
    await db.put('videos',id,{schemaVersion:'automation-video/1',id,shortId:id.slice(0,12),sessionId,rootSourceId,
      currentVersion:1,reviewStatus,versions:[{version:1,sessionRevision:1,renderJobId,selectedSourceIds:[rootSourceId]}]});
    return {id,sessionId,renderJobId};
  };
  const first=await saveFixtureVideo('OLD1'), second=await saveFixtureVideo('OLD2');
  const studio={hasHeavyWorker:()=>false,load:async()=>({revision:1,items:[]})};
  let unavailable=false, next=0;
  const batches:any[]=[];
  const startAuto=jest.fn(async (body:any,dispatch:any)=>{
    const results=[];
    for(let i=0;i<body.targetVideos;i++){
      const rootId='NEW'+next++, saved=await saveFixtureVideo(rootId);
      results.push({...saved,sourceUrl:'https://www.threads.com/@author/post/'+rootId,status:'COMPLETED',warnings:[],
        artifact:{sha256:'fixture'}});
    }
    const batch={id:'batch-'+batches.length,dispatchRequestId:body.requestId,dispatch,status:'COMPLETED',completedAt:stamp,
      errors:[],results,collected:{attemptedRootIds:results.map(row=>row.sourceUrl.split('/').pop())}};
    batches.push(batch);
    return batch;
  });
  const pipeline={listAuto:async()=>batches,hasActiveAuto:()=>false,productionLiveAuthorized:()=>true,startAuto,
    savedAssessmentCandidate:async()=>null,aiAvailability:()=>unavailable?{code:'AI_PROVIDER_QUOTA_EXHAUSTED',nextProbeAt:null}:null};
  const restart=()=>{
    const service=new AutomationService(store(),new AutomationReviewService(store(),studio as any),pipeline as any,studio as any);
    Object.assign(service,{owned:true,runtimePreflight:async()=>true});
    return service;
  };
  const service=restart();
  expect((await db.policy()).productionMode).toBeUndefined();
  expect((await service.status()).productionTarget).toEqual({mode:'INVENTORY',dailyLimit:null,remainingVideos:8});
  for(let i=0;i<4;i++)await service.tick(now);
  expect(startAuto.mock.calls.map(([body])=>body.targetVideos)).toEqual([3,3,2]);
  expect((await service.status()).blocker).toBe('INVENTORY_FULL');
  await service.decide(first.id,{requestId:'approve',version:1},'APPROVED');
  await service.archive(first.id,{requestId:'archive',version:1});
  await service.tick(now);
  await service.decide(second.id,{requestId:'reject',version:1},'REJECTED');
  await service.tick(now);
  expect(startAuto.mock.calls.map(([body])=>body.targetVideos)).toEqual([3,3,2,1,1]);
  await service.configure({requestId:'raise-capacity',revision:0,policy:{maxPendingVideos:12,dailyDiscoveryLimit:9}},'PATCH');
  await service.tick(now);
  await service.tick(now);
  expect(startAuto.mock.calls[5][0].targetVideos).toBe(2);
  expect(productionUsage(await db.day(dayKey,stamp))).toMatchObject({attempts:12,newVideos:12,discoveryAttempts:6});
  await service.configure({requestId:'daily-target',revision:1,policy:{maxPendingVideos:20,dailyVideoLimit:12}},'PATCH');
  await service.tick(now);
  expect((await service.status()).blocker).toBe('VIDEO_TARGET_REACHED');
  const request={requestId:'produce-more',revision:2,policy:{dailyAttemptLimit:60},additionalVideos:2};
  expect(await service.configure(request,'PATCH')).toMatchObject({productionMode:'DAILY_TARGET',dailyVideoLimit:14});
  const restarted=restart();
  expect(await restarted.configure(request,'PATCH')).toMatchObject({dailyVideoLimit:14,revision:3});
  unavailable=true;
  await restarted.tick(now);
  expect(startAuto).toHaveBeenCalledTimes(6);
  expect((await restarted.status()).blocker).toBe('AI_PROVIDER_QUOTA_EXHAUSTED');
  unavailable=false;
  await restarted.tick(now);
  await restarted.tick(now);
  expect(startAuto.mock.calls[6][0].targetVideos).toBe(2);
  expect(productionUsage(await db.day(dayKey,stamp))).toMatchObject({attempts:14,newVideos:14,discoveryAttempts:7});
  expect((await restarted.status()).blocker).toBe('VIDEO_TARGET_REACHED');
});

it('defaults to content-first and starts a feed dispatch without predefined topics', async () => {
  const db=store(), studio={hasHeavyWorker:()=>false};
  const feed='https://www.threads.com/@authorized';
  let feeds:string[]=[];
  const startAuto=jest.fn(async (_request: any, _dispatch: any)=>({id:'feed-batch'}));
  const pipeline={listAuto:async()=>[],hasActiveAuto:()=>false,productionLiveAuthorized:()=>true,
    authorizedContentFeeds:()=>feeds,startAuto};
  const service=new AutomationService(db,new AutomationReviewService(db,studio as any),pipeline as any,studio as any);
  Object.assign(service,{owned:true,runtimePreflight:async()=>true,schedule:jest.fn()});
  await db.savePolicy({...productionDefaults(),topics:[],schedule:{enabled:false,start:'23:00',end:'07:00'}});
  await expect(service.configure({requestId:'without-feed',revision:0},'START')).rejects.toThrow('CONTENT_FIRST_AUTHORIZED_SOURCE_REQUIRED');
  expect(startAuto).not.toHaveBeenCalled();
  feeds=[feed];
  const archived={schemaVersion:'automation-video/1',id:'archived',rootSourceId:'ARCHIVED',reviewStatus:'APPROVED',
    versions:[{version:1}],currentVersion:1,
    archive:{version:1,requestId:'archive',at:'2026-12-16T01:00:00Z'}};
  await db.put('videos','archived',archived);
  await service.configure({requestId:'with-feed',revision:0},'START');
  await service.tick(new Date('2026-12-16T04:00:00Z'));
  expect(startAuto).toHaveBeenCalledTimes(1);
  expect(startAuto).toHaveBeenCalledWith(expect.objectContaining({confirmLive:true}),
    expect.objectContaining({feedUrl:feed,excludedRootIds:['ARCHIVED'],reviewBeforeRender:false}));
  const days=await db.list<ProductionDay>('days');
  expect(days[0].reservations[0].dispatch).toMatchObject({feedUrl:feed,excludedRootIds:['ARCHIVED']});
  expect(await service.status()).toMatchObject({policy:{discoveryStrategy:'CONTENT_FIRST',topics:[]},discoveryPlan:[]});
});

it('preserves source-specific cooldowns and does not retry the same restricted content feed', () => {
  const policy=productionDefaults(), now=new Date('2026-12-16T09:00:00+07:00');
  const first='https://www.threads.com/@authorized', second='https://www.threads.com/@other';
  const restricted={dispatch:{topic:'Khám phá Threads',feedUrl:first},finishedAt:new Date(+now-600_000).toISOString(),
    discoveryErrors:['CONVERSATION_ACCESS_BLOCKED_FEED_LOGIN']} as ProductionDay['reservations'][number];
  expect(nextDiscovery(policy,[restricted],[restricted],[],now,[first,second])).toMatchObject({keyword:second});
  expect(nextDiscovery(policy,[restricted],[restricted],[],now,[first])).toEqual({blocker:'CONTENT_FIRST_FEED_ACCESS_RESTRICTED'});
  const limited={...restricted,discoveryErrors:['CONVERSATION_HTTP_429']};
  expect(nextDiscovery(policy,[limited],[limited],[],now,[first,second]))
    .toEqual({blocker:'DISCOVERY_RECOVERY_COOLDOWN',nextProbeAt:new Date(+now+20*60_000).toISOString()});
  expect(nextDiscovery(policy,[limited],[limited],[],new Date(+now+20*60_000),[first,second])).toHaveProperty('keyword');
});

it('releases warm runtime workers only after owned automation has drained',async()=>{
  const db=store();
  let active=false, heavy=false;
  const release=jest.fn(async (next:()=>Promise<void>)=>next());
  const studio={hasHeavyWorker:()=>heavy,withControlledCollection:release};
  const pipeline={hasActiveAuto:()=>active};
  const service=new AutomationService(db,null,pipeline as any,studio as any);
  Object.assign(service,{owned:true});
  await db.savePolicy({...productionDefaults(),mode:'ENABLED'});
  await expect(service.prepareRuntimeShutdown()).rejects.toThrow('RUNTIME_NOT_IDLE');
  await db.savePolicy(productionDefaults());
  active=true;
  await expect(service.prepareRuntimeShutdown()).rejects.toThrow('RUNTIME_NOT_IDLE');
  active=false;
  heavy=true;
  await expect(service.prepareRuntimeShutdown()).rejects.toThrow('RUNTIME_NOT_IDLE');
  expect(release).not.toHaveBeenCalled();
  heavy=false;
  await expect(service.prepareRuntimeShutdown()).resolves.toEqual({status:'WORKERS_RELEASED'});
  expect(release).toHaveBeenCalledTimes(1);
  expect((await db.policy()).mode).toBe('DISABLED');
});

it('selects a short content-first discovery query only from an authorized search source',()=>{
  const policy={...productionDefaults(),topics:[]};
  const now=new Date('2026-12-17T09:00:00+07:00');
  expect(nextDiscovery(policy,[],[],[],now,[],false)).toMatchObject({blocker:'CONTENT_FIRST_AUTHORIZED_SOURCE_REQUIRED'});
  expect(nextDiscovery(policy,[],[],[],now,[],true)).toMatchObject({topic:'Khám phá Threads',keyword:'chuyện vui'});
  const restricted={dispatch:{topic:'Khám phá Threads',contentFirst:true,discoveryKeyword:'chuyện vui'},
    finishedAt:now.toISOString(),discoveryErrors:['CONVERSATION_ACCESS_BLOCKED']} as ProductionDay['reservations'][number];
  expect(nextDiscovery(policy,[restricted],[restricted],[],now,[],true)).toMatchObject({blocker:'CONTENT_FIRST_FEED_ACCESS_RESTRICTED'});
  const feed='https://www.threads.com/@authorized';
  expect(nextDiscovery(policy,[restricted],[restricted],[],now,[feed],true)).toMatchObject({keyword:feed});
});

it('prefers another keyword when repeated collection does not produce editorially eligible conversations',()=>{
  const now=new Date('2026-12-20T01:00:00+07:00');
  const policy={...productionDefaults(),dailyDiscoveryLimit:100};
  const topic='Khám phá Threads', query='chuyện vui';
  const reservations=Array.from({length:2},(_,i)=>({
    batchId:'low-'+i,dispatch:{topic,discoveryKeyword:query,contentFirst:true},finishedAt:new Date(+now-(i+1)*600_000).toISOString(),
    discoveryOutcome:'RESULTS',
  })) as unknown as ProductionDay['reservations'];
  const batches=reservations.map((slot,i)=>({id:slot.batchId,results:[],
    collected:{collectedRoots:3,collectedSourceIds:['a','b','c'].map(id=>id+i)}})) as any;
  expect(nextDiscovery(policy,reservations,reservations,batches,now,[],true)).toMatchObject({keyword:'kể chuyện'});
});

it('parks repeated ambiguous empty searches without treating them as access denials',()=>{
  const now=new Date('2026-12-21T02:10:00+07:00');
  const policy={...productionDefaults(),discoveryStrategy:'TOPIC_FIRST' as const,topics:['topic'],
    keywordPool:[{topic:'topic',query:'chuyện vui',enabled:true}]};
  const history=[8,4].map((minutes,i)=>({
    id:String(i),dispatch:{topic:'topic',discoveryKeyword:'chuyện vui'},
    discoveryOutcome:'FAILED',discoveryErrors:['CONVERSATION_NO_PUBLIC_CANDIDATES','DISCOVERY_UNKNOWN_AT_DISCOVERY'],
    finishedAt:new Date(+now-minutes*60_000).toISOString(),
  })) as unknown as ProductionDay['reservations'];
  expect(keywordOutcome(history[1])).toBe('UNCONFIRMED_EMPTY');
  expect(nextDiscovery(policy,history,history,[],now)).toEqual({
    blocker:'DISCOVERY_RECOVERY_COOLDOWN',nextProbeAt:new Date(+now+26*60_000).toISOString(),
  });
  const alternate={...policy,keywordPool:[...policy.keywordPool,{topic:'topic',query:'kể chuyện',enabled:true}]};
  expect(nextDiscovery(alternate,history,history,[],now)).toMatchObject({keyword:'kể chuyện'});
});
