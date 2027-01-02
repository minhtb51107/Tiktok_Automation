import { prepareTtsInput } from './speech-normalizer';
import { automaticRenderRequestId, autonomousDiscoveryErrors, autonomousProductRequest, classifyDiscoveredTopic, measuredMp4Duration, partitionAutomaticResumeResults, ProductPipelineService, productStageSnapshot, resumableAutomaticVoiceResult, seriousDraftDurationStatus } from './product-pipeline';
import { describe, expect, it, jest } from '@jest/globals';
import { mkdtemp, writeFile, rm } from 'fs/promises';
import * as os from 'os';
import * as path from 'path';
import { hash } from '../data-engine/rules';
import { StudioJobs } from './progress';

const session = (overrides: any = {}) => ({
  id: '00000000-0000-4000-8000-000000000001',
  title: 'Product flow',
  revision: 1,
  updatedAt: '2026-11-14T00:00:00.000Z',
  status: 'READY',
  errors: [],
  project: {
    contractVersion: '1.0',
    id: '00000000-0000-4000-8000-000000000001',
    style: 'SERIOUS',
    title: 'Product flow',
    sources: [],
    posts: [],
    comments: [],
    candidates: [],
    storyboard: [],
    audioAssets: [],
    mediaAssets: [],
    publishing: {
      title: '',
      caption: '',
      hashtags: [],
      language: 'vi',
      manualApprovalRequired: true,
    },
  },
  items: [],
  ...overrides,
});

describe('product pipeline snapshot', () => {
  it.each([
    [59.99, 'TOO_SHORT'],
    [60, 'PASS_BELOW_PREFERRED'],
    [65, 'PASS_PREFERRED'],
    [90, 'PASS_PREFERRED'],
    [90.001, 'TOO_LONG'],
  ] as const)('applies the SERIOUS DRAFT duration boundary at %s seconds', (seconds, expected) => {
    expect(seriousDraftDurationStatus(seconds)).toBe(expected);
  });

  it('uses the MP4 FFprobe duration as authoritative render duration', () => {
    expect(measuredMp4Duration({ probe: { format: { duration: '60.000000' } } })).toBe(60);
    expect(measuredMp4Duration({ probe: { format: { duration: '59.990000' } } })).toBe(59.99);
    expect(measuredMp4Duration({ probe: {} })).toBeNull();
  });

  it('bounds an autonomous SERIOUS DRAFT batch without widening production authority', () => {
    expect(autonomousProductRequest({ topic: 'công việc', targetVideos: 3 })).toMatchObject({
      style: 'SERIOUS', targetVideos: 3, maxCandidates: 30, maxEnrich: 10,
      voice: 'my_yen', speed: 1.3, keywords: ['công việc'], keywordExpansion: 'OFF',
    });
    expect(autonomousProductRequest({topic:'drama ca sĩ X',keywords:['ca sĩ X lên tiếng'],keywordExpansion:'EXPLICIT'}).keywords).toEqual(['drama ca sĩ X','ca sĩ X lên tiếng']);
    expect(autonomousProductRequest({topic:'review công ty Y'}).keywords).not.toEqual(expect.arrayContaining(['đi làm','công sở','nghề nghiệp']));
    expect(() => autonomousProductRequest({ topic: 'công việc', targetVideos: 4 })).toThrow('Invalid autonomous DRAFT request');
    expect(() => autonomousProductRequest({ topic: 'công việc', style: 'FUNNY' })).toThrow('Invalid autonomous DRAFT request');
  });

  it('preserves failed live discovery evidence instead of reporting an empty failure', () => {
    expect(autonomousDiscoveryErrors({
      status: 'PARTIAL', collections: [], errors: ['CONVERSATION_NAVIGATION_FAILED'],
      diagnosis: { stage: 'DISCOVERY', outcome: 'UNKNOWN' },
    })).toEqual(['CONVERSATION_NAVIGATION_FAILED', 'DISCOVERY_UNKNOWN_AT_DISCOVERY']);
  });
  it('re-evaluates only side-effect-free policy results on explicit resume', () => {
    const base = {
      sourceUrl: 'https://www.threads.com/@root/post/ROOT',
      collectionId: null,
      assessmentId: null,
      sessionId: null,
      renderJobId: null,
      selectedSourceIds: [],
      estimatedSeconds: null,
      measuredSeconds: null,
      timelineSeconds: null,
      warnings: [],
    } as any;
    const result = partitionAutomaticResumeResults([
      { ...base, status: 'NOT_ENOUGH_CONTENT' },
      { ...base, status: 'QUALITY_FAILED', collectionId: 'persisted' },
      { ...base, status: 'COMPLETED', sessionId: 'session' },
    ]);
    expect(result.retryable).toHaveLength(1);
    expect(result.retained.map((row) => row.status)).toEqual([
      'QUALITY_FAILED',
      'COMPLETED',
    ]);
  });
  it('resumes an existing DRAFT after either a TTS or resource stop', () => {
    const base = {
      sessionId: 'session',
      assessmentId: 'assessment',
    } as any;
    expect(
      resumableAutomaticVoiceResult({ ...base, status: 'TTS_FAILED' }),
    ).toBe(true);
    expect(
      resumableAutomaticVoiceResult({ ...base, status: 'RESOURCE_STOPPED' }),
    ).toBe(true);
    expect(
      resumableAutomaticVoiceResult({ ...base, status: 'COMPLETED' }),
    ).toBe(false);
  });
  it('resumes a TTS draft from current cached audio without repeating inference', async () => {
    const dir = await mkdtemp(path.join(os.tmpdir(), 'product-voice-resume-'));
    try {
      const text = 'Nguồn thật đã chọn';
      const crypto = require('crypto');
      const url = 'https://www.threads.com/@root/post/ROOT';
      const ref = {entityId:'ROOT',entityType:'POST'};
      const ttsInputHash=prepareTtsInput(text).ttsInputHash;
      const audioFile=path.join(dir,'audio.wav');
      await writeFile(audioFile,Buffer.alloc(100));
      const active = session({
        id: '00000000-0000-4000-8000-000000000003',
        items: [
          {
            id: 'root',
            selected: true,
            spokenText: text, originalText:text, displayText:text,
            sourceReference:ref, sourceUrl:url, author:{handle:'root'},
            rawExtraction:{url,text,handle:'root'},
            voiceSettings:{voice:'my_yen',speed:1.3},
            automaticNormalization:{ttsInputHash,ambiguousTerms:[]},

            order: 0,
          },
        ],
        voiceAssets: [
          {
            id: 'audio',
            itemId: 'root',
            status: 'GENERATED',
            textHash: crypto.createHash('sha256').update(text).digest('hex'),
            durationMs: 59000, durationEvidence:'FFPROBE',ttsInputHash,voice:'my_yen',speed:1.3,
          },
        ],
        project: {
          ...session().project,
          timeline: {
            totalFrames: 1799,
            fps: 30,
            scenes: [{ scene: { id:'root',displayText:text,narrationText:text,subtitles:[],
              sourceReferences:[ref],styleProperties:{style:'SERIOUS'},audioAssetId:'audio' },
              subtitles:[],audioDurationMs:59000 }],
          },
        },
      });
      const studio: any = {
        jobs:{findRequest:async()=>null},
        audioFile:async()=>audioFile,
        restoreOperatorAvatars:async()=>active,
        preview:async()=>({request:{inputProps:{timeline:active.project.timeline,audioAssets:[],mediaAssets:[]}}}),
        load: jest.fn(async () => active),
        normalizeAutomaticDraft: jest.fn(async () => active),
        applyAutomaticSeriousAssets: jest.fn(async () => active),
        voiceAction: jest.fn(),
        preparePreview: jest.fn(async () => ({})),
      };
      const service = new ProductPipelineService(
        studio,
        {} as any,
        {} as any,
        {} as any,
      );
      (service as any).root = dir;
      const batch: any = {
        schemaVersion: 'product-auto-batch/1',
        id: '22222222-2222-4222-8222-222222222222',
        requestKey: 'key',
        request: autonomousProductRequest({ topic: 'công việc' }),
        status: 'RUNNING',
        stage: 'GENERATING_VOICE',
        discoveryRunId: 'run',
        results: [],
        errors: [],
        cancelRequested: false,
        startedAt: '2026-11-16T00:00:00Z',
        completedAt: null,
        createdAt: '2026-11-16T00:00:00Z',
        updatedAt: '2026-11-16T00:00:00Z',
      };
      const result: any = {
        sourceUrl: 'https://www.threads.com/@root/post/ROOT',
        collectionId: 'collection',
        assessmentId: 'assessment',
        sessionId: active.id,
        renderJobId: null,
        status: 'TTS_FAILED',
        selectedSourceIds: ['ROOT'],
        estimatedSeconds: { minimum: 65, maximum: 80 },
        measuredSeconds: null,
        timelineSeconds: null,
        warnings: ['prior runtime failure'],
      };
      batch.results.push(result);
      await (service as any).saveAuto(batch);
      const media = [{url:'https://scontent.cdninstagram.com/expired.jpg',kind:'IMAGE'}];
      active.items[0].metadata = {media};
      studio.prepareAutomaticSourceMedia = jest.fn(async () => { throw Error('LOCAL_MEDIA_REQUIRED: PUBLIC_IMAGE_HTTP_403'); });
      await expect((service as any).continueAutomaticDraft(batch,result)).rejects.toThrow('LOCAL_MEDIA_REQUIRED');
      expect(studio.normalizeAutomaticDraft).not.toHaveBeenCalled();
      expect(studio.voiceAction).not.toHaveBeenCalled();
      delete active.items[0].metadata;
      studio.releaseProductionVoice = jest.fn(async () => undefined);
      await (service as any).continueAutomaticDraft(batch,result);
      expect(studio.normalizeAutomaticDraft).toHaveBeenCalledWith(
        active.id,
        active.revision,
      );
      expect(studio.applyAutomaticSeriousAssets).toHaveBeenCalledWith(
        active.id,
        active.revision,
        'DEFER',
      );
      expect(studio.voiceAction).not.toHaveBeenCalled();
      expect(studio.releaseProductionVoice).toHaveBeenCalledTimes(1);
      expect(result).toMatchObject({
        status: 'NOT_ENOUGH_CONTENT',
        measuredSeconds: 59,
        timelineSeconds: 1799/30,
      });
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
  it('never calls an observed context verified and waits for explicit review', () => {
    const value = productStageSnapshot(
      session({
        items: [
          {
            id: 'root',
            inclusion: 'TARGET',
            selected: true,
            spokenText: 'Root',
            order: 0,
          },
          {
            id: 'context',
            inclusion: 'EXPLICIT_CONTEXT',
            selected: false,
            spokenText: 'Observed',
            order: 1,
            observationEvidence: { level: 'OBSERVED_ON_TARGET_PAGE' },
          },
        ],
      }) as any,
      'SUCCEEDED',
      [],
    );
    expect(value.stages.SOURCE.status).toBe('COMPLETED');
    expect(value.stages.HUMAN_REVIEW.status).toBe('WAITING_USER');
    expect(value.stages.HUMAN_REVIEW.evidence).toContain('1/2 selected');
    expect(value.warnings.join(' ')).toContain('unverified');
  });

  it('uses measured current audio, saved timeline and real render evidence', () => {
    const text = 'Nội dung đã duyệt để dựng bản nháp';
    const crypto = require('crypto');
    const value = productStageSnapshot(
      session({
        items: [
          {
            id: 'root',
            inclusion: 'TARGET',
            selected: true,
            spokenText: text,
            order: 0,
          },
        ],
        voiceAssets: [
          {
            id: 'audio',
            itemId: 'root',
            status: 'GENERATED',
            textHash: crypto.createHash('sha256').update(text).digest('hex'),
            durationMs: 65000,
          },
        ],
        project: {
          ...session().project,
          timeline: { totalFrames: 2100, fps: 30, scenes: [{ scene: { id: 'root' } }] },
        },
      }) as any,
      'SUCCEEDED',
      [
        {
          jobId: 'render-1',
          status: 'COMPLETED',
          completedAt: '2026-11-14T01:00:00.000Z',
          expectedDurationSeconds: 70,
          width: 720,
          height: 1280,
        } as any,
      ],
    );
    expect(value.stages.VOICE.status).toBe('COMPLETED');
    expect(value.stages.EDITOR.status).toBe('COMPLETED');
    expect(value.stages.MP4.status).toBe('COMPLETED');
    expect(value.nextStage).toBe('AI_QUALITY');
    expect(value.latestRenderJobId).toBe('render-1');
  });

  it('materializes a reviewed AI proposal into the same project without upgrading observed evidence', async () => {
    const dir = await mkdtemp(path.join(os.tmpdir(), 'product-materialize-'));
    try {
      const rootUrl = 'https://www.threads.com/@root/post/ROOT';
      const observedUrl = 'https://www.threads.com/@observer/post/OBS';
      const collection: any = {
        version: 'threads-conversation/1',
        root: {
          id: 'ROOT', url: rootUrl, author: { handle: 'root', name: null },
          originalText: 'Câu hỏi gốc', publishedAt: null,
          engagement: { likes: null, replies: null, reposts: null, shares: null },
          provenance: { documentUrl: rootUrl, observedAt: '2026-11-14T00:00:00Z', method: 'TEST', synthetic: true },
        },
        replies: [],
        unverified: [{
          url: observedUrl,
          reason: 'parent unavailable',
          observation: { level: 'OBSERVED_ON_TARGET_PAGE', targetUrl: rootUrl, observedAt: '2026-11-14T00:00:00Z', author: { handle: 'observer', name: null }, originalText: 'Góc nhìn quan sát được' },
        }],
        reportedReplyCount: null, observedReplyCount: 1, verifiedReplyCount: 0,
        unverifiedCandidateCount: 1, startedAt: '2026-11-14T00:00:00Z',
        completedAt: '2026-11-14T00:00:01Z', status: 'PARTIAL', warnings: [],
      };
      let activeSession: any = session({
        id: '00000000-0000-4000-8000-000000000002',
        items: [{ id: 'ROOT', inclusion: 'TARGET', selected: true, spokenText: 'Câu hỏi gốc', order: 0 }],
      });
      const plan: any = {
        id: 'a'.repeat(64), revision: 0, collectionId: 'collection', selectionRevision: 1,
        selectedReplyIds: [], selectedObservedUrls: [observedUrl],
        bundle: { collection, quality: {}, sourceLink: null },
        sections: [
          { id: 'hook', stage: 'HOOK', kind: 'COMMENTARY', sourceId: null, originalText: '', displayText: '', narrationText: '', sourceEvidence: 'AI_COMMENTARY' },
          { id: 'root', stage: 'CONTEXT', kind: 'QUOTE', sourceId: 'ROOT', originalText: 'Câu hỏi gốc', displayText: 'Câu hỏi gốc', narrationText: 'Câu hỏi gốc', sourceEvidence: 'ROOT_VERIFIED' },
          { id: 'observed-OBS', stage: 'DISCUSSION', kind: 'QUOTE', sourceId: 'OBS', originalText: 'Góc nhìn quan sát được', displayText: 'Góc nhìn quan sát được', narrationText: 'Góc nhìn quan sát được', sourceEvidence: 'OBSERVED_RELATIONSHIP_UNVERIFIED' },
          { id: 'commentary', stage: 'COMMENTARY', kind: 'COMMENTARY', sourceId: null, originalText: '', displayText: '', narrationText: '', sourceEvidence: 'AI_COMMENTARY' },
          { id: 'resolution', stage: 'RESOLUTION', kind: 'COMMENTARY', sourceId: null, originalText: '', displayText: '', narrationText: '', sourceEvidence: 'AI_COMMENTARY' },
        ],
      };
      const savedPlans: any[] = [];
      const studio: any = {
        load: jest.fn(async () => activeSession),
        renders: { list: jest.fn(async () => []) },
        jobs: { load: jest.fn() },
        applyEditorialDraft: jest.fn(async (_id: any, _revision: any, saved: any) => {
          activeSession = { ...activeSession, revision: 2, project: { ...activeSession.project, editorialPlan: saved }, items: saved.sections.filter((row: any) => row.narrationText).map((row: any, index: number) => ({ id: row.id, selected: true, spokenText: row.narrationText, order: index })) };
          return activeSession;
        }),
      };
      const conversations: any = { engine: {
        review: jest.fn(async () => ({ revision: 1, decision: 'ACCEPT', selectedReplyIds: [], selectedObservedUrls: [observedUrl] })),
        collection: jest.fn(async () => ({ collection })),
      } };
      const ai: any = {
        evaluator: { list: jest.fn(async () => [{ id: 'assessment', collectionId: 'collection', createdAt: '2026-11-14T00:00:00Z' }]) },
        agent: {
          proposal: jest.fn(async () => ({ id: 'b'.repeat(64), assessmentId: 'assessment' })),
          review: jest.fn(async () => ({ revision: 1, hook: 'Hook đã duyệt', sections: [
            { kind: 'QUOTE', sourceIds: ['ROOT'], text: 'Câu hỏi gốc', purpose: 'CONTEXT' },
            { kind: 'PARAPHRASE', sourceIds: ['OBS'], text: 'Góc nhìn đã biên tập', purpose: 'DISCUSSION' },
            { kind: 'COMMENTARY', sourceIds: [], text: 'Phân tích biên tập', purpose: 'ANALYSIS' },
            { kind: 'COMMENTARY', sourceIds: [], text: 'Kết luận biên tập', purpose: 'CONCLUSION' },
          ] })),
        },
      };
      const editorial: any = { engine: { list: jest.fn(async () => []) }, create: jest.fn(async () => plan), save: jest.fn(async (_id: any, body: any) => {
        const saved = { ...plan, revision: 1, sections: body.sections };
        savedPlans.push(saved);
        return saved;
      }) };
      const service = new ProductPipelineService(studio, conversations, ai, editorial);
      (service as any).root = dir;
      const id = '11111111-1111-4111-8111-111111111111';
      await writeFile(path.join(dir, id + '.json'), JSON.stringify({
        schemaVersion: 'product-pipeline/1', id, requestKey: 'key', sourceUrl: rootUrl,
        sessionId: activeSession.id, createdAt: '2026-11-14T00:00:00Z', updatedAt: '2026-11-14T00:00:00Z',
        sourceJobId: null, collectionId: 'collection', assessmentId: 'assessment', appliedReviewRevision: 1,
        editorialPlanId: null, scriptProposalId: null, scriptReviewRevision: null,
        stages: {}, nextStage: 'SCRIPT', latestRenderJobId: null, warnings: [],
      }));
      const result = await service.materializeScript(id, { proposalId: 'b'.repeat(64), reviewRevision: 1, sessionRevision: 1 });
      expect(savedPlans[0].sections.find((row: any) => row.id === 'observed-OBS')).toMatchObject({ kind: 'PARAPHRASE', narrationText: 'Góc nhìn đã biên tập', sourceEvidence: 'OBSERVED_RELATIONSHIP_UNVERIFIED' });
      expect(savedPlans[0].sections.find((row: any) => row.id === 'resolution').narrationText).toBe('Kết luận biên tập');
      expect(studio.applyEditorialDraft).toHaveBeenCalledTimes(1);
      expect(result.job.scriptProposalId).toBe('b'.repeat(64));
      expect(result.session.id).toBe(activeSession.id);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});

it.each([
  ['ADMISSION_DENIED','ADMISSION_DENIED: COMMIT_RESERVE'],
  ['RESOURCE_GUARD_STOP','RESOURCE_GUARD_STOP'],
  ['TIMEOUT','Kokoro inference deadline exceeded'],
  ['ALLOCATION_FAILURE','Allocator failed'],
  ['CLEANUP_UNVERIFIED','RESOURCE_CLEANUP_UNVERIFIED'],
  ['AUDIO_VALIDATION_FAILED','Invalid measured PCM audio format'],
])('stops on %s and preserves the persisted voice error',async(failureCategory,error)=>{
  const contract=await import('./production-contract');
  const source=jest.spyOn(contract,'sourceBlockers').mockReturnValue([]);
  try{
    const items=[{id:'one',selected:true,order:0,spokenText:'Câu chuyện.'},
      {id:'two',selected:true,order:1,spokenText:'Câu trả lời.'}];
    const state={id:'draft',revision:1,items};
    const voiceAction=jest.fn(async()=>({...state,voiceJobs:[{itemId:'one',status:'ERROR',error,failureCategory,elapsedMs:123,
      checkpointReference:'chunks/test/manifest.json',resourceDiagnostics:{chunkProgress:[{index:9,total:11}]}}]}));
    const studio={load:async()=>state,jobs:{findRequest:async()=>null},restoreOperatorAvatars:async()=>state,
      applyAutomaticSeriousAssets:async()=>state,normalizeAutomaticDraft:async()=>state,voiceAction};
    const pipeline=new ProductPipelineService(studio as any,null,null,null);
    Object.assign(pipeline,{checkAuto:async()=>undefined,saveAuto:async()=>undefined});
    const row:any={sessionId:'draft',sourceUrl:'https://www.threads.com/@tester/post/ROOT'};
    await expect((pipeline as any).continueAutomaticDraft({id:'batch',request:{voice:'my_yen',speed:1.3}},row)).rejects.toThrow(error);
    expect(row.voiceFailure).toMatchObject({failureCategory,error,itemId:'one',elapsedMs:123,completedChunks:9,totalChunks:11,
      checkpointReference:'chunks/test/manifest.json'});
    expect(voiceAction).toHaveBeenCalledTimes(1);
  }finally{source.mockRestore();}
});

it('resumes the same saved TTS batch only after a sustained probe and does not reissue it', async()=>{
  const job:any={id:'existing-batch',status:'BLOCKED',completedAt:'2026-11-27T00:00:00.000Z',
    ttsWait:{status:'WAITING',sessionId:'existing-draft',sourceUrl:'source',inputHash:'exact',
      nextProbeAt:60_000,retries:0,probes:0,previousFailure:'RESOURCE_GUARD_STOP'},
    results:[{sessionId:'existing-draft',sourceUrl:'source',assessmentId:'existing-assessment',aiLedgerIds:['old']}]};
  let running=false, allowed=false;
  const measure=jest.fn(async()=>({allowed}));
  const studio={hasHeavyWorker:()=>false,productionTtsAdmission:measure,withProductionWorker:async (work)=>work()};
  const pipeline=new ProductPipelineService(studio as any,null,null,null);
  const send=jest.fn((_id: string)=>{running=true;});
  Object.assign(pipeline,{getAuto:async()=>job,saveAuto:async()=>undefined,exactTtsSession:async()=>({inputHash:'exact'}),
    hasActiveAuto:()=>running,scheduleAuto:send});
  await pipeline.probeTtsResourceWait(job.id,59_000);
  expect(measure).not.toHaveBeenCalled();
  await pipeline.probeTtsResourceWait(job.id,60_000);
  expect(send).not.toHaveBeenCalled();
  allowed=true;
  expect((await pipeline.probeTtsResourceWait(job.id,75_000))?.retries).toBe(0);
  await pipeline.probeTtsResourceWait(job.id,180_000);
  expect(send).toHaveBeenCalledTimes(1);
  expect(send).toHaveBeenCalledWith('existing-batch');
  expect(job.results[0].aiLedgerIds).toEqual(['old']);
  expect(job.results[0].assessmentId).toBe('existing-assessment');
  running=false;
  expect((await pipeline.probeTtsResourceWait(job.id,200_000))?.blockReason).toBe('RETRY_EXHAUSTED');
  expect(send).toHaveBeenCalledTimes(1);
});

it('exhausts six persisted TTS probes without launching any worker',async()=>{
  const wait:any={status:'WAITING',sessionId:'draft',sourceUrl:'source',inputHash:'exact',
    nextProbeAt:0,retries:0,probes:0,previousFailure:'RESOURCE_GUARD_STOP'};
  const job:any={id:'job',ttsWait:wait,results:[{sessionId:'draft',sourceUrl:'source'}]};
  const measure=jest.fn(async()=>({allowed:false}));
  const pipeline=new ProductPipelineService({hasHeavyWorker:()=>false,productionTtsAdmission:measure,
    withProductionWorker:async (work)=>work()} as any,null,null,null);
  const send=jest.fn();
  Object.assign(pipeline,{getAuto:async()=>job,saveAuto:async()=>undefined,exactTtsSession:async()=>({inputHash:'exact'}),
    scheduleAuto:send});
  for(const now of [0,120000,420000,720000,1320000,1920000,2520000])await pipeline.probeTtsResourceWait(job.id,now);
  expect(measure).toHaveBeenCalledTimes(6);
  expect(send).not.toHaveBeenCalled();
  expect(wait).toMatchObject({status:'BLOCKED',blockReason:'ADMISSION_DENIED',retries:0});
});

it('authorizes only the latest exact timeout and preserves the consumed resource recovery',async()=>{
  const at='2026-11-28T04:06:00.000Z', text='Câu chuyện.';
  const normalized=prepareTtsInput(text);
  const job:any={id:'batch',status:'FAILED',dispatch:{recovery:{cacheOnly:true}},startedAt:at,request:{voice:'my_yen',speed:1.3},
    ttsWait:{status:'RESOLVED',retries:1,sessionId:'draft',sourceUrl:'source',inputHash:'exact'},
    results:[{sessionId:'draft',sourceUrl:'source',checkpoint:'DRAFT',collectionId:'collection',assessmentId:'assessment',status:'TTS_FAILED',
       aiLedgerIds:['previous']}]};
  const failure={itemId:'item',status:'ERROR',error:'Kokoro inference deadline exceeded',failureCategory:'TIMEOUT',
    completedAt:at,elapsedMs:122381,ttsInputHash:normalized.ttsInputHash,
    resourceDiagnostics:{ownedWorkerPid:42,chunkProgress:[{index:9,total:11}]}};
  const session={id:'draft',items:[{id:'item',selected:true,spokenText:text}],voiceJobs:[failure]};
  const checkpoint={checkpointReference:'chunks/exact/manifest.json',completedChunks:9,totalChunks:11};
  const verify=jest.fn(async()=>checkpoint);
  const studio={hasHeavyWorker:()=>false,withProductionWorker:async(work)=>work(),verifyTtsTimeoutRecovery:verify,
    productionTtsAdmission:async()=>({allowed:true})};
  const pipeline=new ProductPipelineService(studio as any,
    {engine:{collection:async()=>({collection:{root:{id:'root',url:'source'}}})}} as any,
    {evaluator:{get:async()=>({collectionId:'collection',rootSourceId:'root'})}} as any,null);
  const send=jest.fn((_id:string)=>undefined);
  Object.assign(pipeline,{getAuto:async()=>job,listAuto:async()=>[job],saveAuto:async()=>undefined,exactTtsSession:async()=>({session,inputHash:'exact'}),
    scheduleAuto:send});
  const request={batchId:'batch',sessionId:'draft',itemId:'item',failedAt:at};
  await expect(pipeline.authorizeTtsTimeoutRecovery({...request,failedAt:'stale'},'first')).rejects.toThrow('STALE_TTS_TIMEOUT_FAILURE');
  await pipeline.authorizeTtsTimeoutRecovery(request,'first');
  await pipeline.authorizeTtsTimeoutRecovery(request,'first');
  await expect(pipeline.authorizeTtsTimeoutRecovery(request,'second')).rejects.toThrow('TTS_TIMEOUT_RETRY_ALREADY_AUTHORIZED');
  expect(verify).toHaveBeenCalledTimes(1);
  expect(job.results[0].voiceFailure).toMatchObject({...checkpoint,itemId:'item',failureCategory:'TIMEOUT',elapsedMs:122381,error:failure.error});
  expect(job.ttsWait.retries).toBe(1);
  expect(job.results[0].aiLedgerIds).toEqual(['previous']);
  expect(send).not.toHaveBeenCalled();
  await pipeline.probeTtsResourceWait(job.id,Date.now()+1000);
  expect(send).toHaveBeenCalledTimes(1);
  expect(job.ttsTimeoutRecovery.retries).toBe(0);
  expect(job.ttsWait.retries).toBe(1);
  await expect(pipeline.authorizeTtsTimeoutRecovery(request,'first')).rejects.toThrow('TTS_TIMEOUT_RETRY_ALREADY_AUTHORIZED');
});

it('authorizes one continuation for the exact legacy warm denial and validates both reusable WAVs',async()=>{
  const at='2026-11-28T05:06:23.221Z', text='Câu chuyện.';
  const items=['first','second','remaining'].map((id,order)=>({id,order,selected:true,spokenText:text,voiceSettings:{voice:'my_yen',speed:1.3}}));
  const oldWait={status:'RESOLVED',retries:1,inputHash:'exact'};
  const timeout={...oldWait,status:'BLOCKED',blockReason:'RETRY_EXHAUSTED',sessionId:'draft',sourceUrl:'source'};
  const job:any={id:'batch',status:'BLOCKED',request:{voice:'my_yen',speed:1.3},dispatch:{recovery:{cacheOnly:true}},
    ttsWait:oldWait,ttsTimeoutRecovery:timeout,results:[{sessionId:'draft',sourceUrl:'source',checkpoint:'DRAFT',
      collectionId:'collection',assessmentId:'assessment',status:'RESOURCE_STOPPED',aiLedgerIds:['old'],
      voiceFailure:{itemId:'remaining'}}]};
  const failure={itemId:'remaining',status:'ERROR',error:'RESOURCE_GUARD_STOP: sustained WARM headroom admission denied',
    failureCategory:'RESOURCE_GUARD_STOP',completedAt:at,elapsedMs:2456,ttsInputHash:prepareTtsInput(text).ttsInputHash,
    resourceDiagnostics:{ownedWorkerPid:42,workerStarts:0,chunkProgress:[],phaseMs:{synthesis:null},
      admission:{phase:'WARM',allowed:false,samples:Array.from({length:5},(_,i)=>({
        atMs:i*500,availableMiB:483.88,systemCommitAvailableMiB:6713.83,
      }))}}};
  const session={id:'draft',items,voiceJobs:[failure]};
  const verifyWorker=jest.fn(async()=>undefined),verifyAudio=jest.fn(async(_session:string,_asset:{id:string})=>undefined);
  const studio={hasHeavyWorker:()=>false,withProductionWorker:async(work)=>work(),
    verifyPreviousTtsWorker:verifyWorker,verifyProductionAudio:verifyAudio,
    productionTtsAdmission:async()=>({allowed:true,warnings:['LOW_MEMORY_WARNING']})};
  const contract=await import('./production-contract');
  const narration=jest.spyOn(contract,'currentNarration').mockImplementation((_session,item)=>
    item.id==='remaining'?undefined:{id:item.id+'-wav',durationMs:24000} as any);
  try{
    const pipeline=new ProductPipelineService(studio as any,
      {engine:{collection:async()=>({collection:{root:{id:'root',url:'source'}}})}} as any,
      {evaluator:{get:async()=>({collectionId:'collection',rootSourceId:'root'})}} as any,null);
    const send=jest.fn();
    Object.assign(pipeline,{getAuto:async()=>job,listAuto:async()=>[job],saveAuto:async()=>undefined,
      exactTtsSession:async()=>({session,inputHash:'exact'}),scheduleAuto:send});
    const request={batchId:'batch',sessionId:'draft',itemId:'remaining',failedAt:at};
    await expect(pipeline.authorizeTtsAdmissionContinuation({...request,failedAt:'stale'},'first')).rejects.toThrow('STALE_TTS_ADMISSION_FAILURE');
    await pipeline.authorizeTtsAdmissionContinuation(request,'first');
    await pipeline.authorizeTtsAdmissionContinuation(request,'first');
    await expect(pipeline.authorizeTtsAdmissionContinuation(request,'second')).rejects.toThrow('TTS_ADMISSION_CONTINUATION_ALREADY_AUTHORIZED');
    expect(verifyWorker).toHaveBeenCalledTimes(1);
    expect(verifyAudio.mock.calls.map(call=>call[1].id)).toEqual(['first-wav','second-wav']);
    expect(job.ttsAdmissionContinuation).toMatchObject({reusedAssetIds:['first-wav','second-wav'],
      priorFailure:{classification:'ADMISSION_DENIED',inferenceStarted:false}});
    await pipeline.probeTtsResourceWait('batch',Date.now()+1000);
    expect(send).toHaveBeenCalledTimes(1);
    await expect(pipeline.authorizeTtsAdmissionContinuation(request,'first')).rejects.toThrow('TTS_ADMISSION_CONTINUATION_ALREADY_AUTHORIZED');
    expect(job).toMatchObject({ttsWait:oldWait,ttsTimeoutRecovery:timeout,ttsAdmissionContinuation:{retries:0}});
    expect(job.results[0].aiLedgerIds).toEqual(['old']);
  }finally{narration.mockRestore();}
});

it('reuses the two saved narrations and sends only the missing scene to Kokoro',async()=>{
  const contract=await import('./production-contract');
  const source=jest.spyOn(contract,'sourceBlockers').mockReturnValue([]);
  const temp=await mkdtemp(path.join(os.tmpdir(),'saved-wavs-'));
  try{
    const items=['first','second','remaining'].map((id,order)=>({id,order,selected:true,spokenText:'Câu chuyện.'}));
    const state:any={id:'draft',revision:1,items};
    const narration=jest.spyOn(contract,'currentNarration').mockImplementation((_session,item)=>
      item.id==='remaining'?undefined:{id:item.id+'-wav',durationMs:24000} as any);
    const audio=path.join(temp,'saved.wav');
    await writeFile(audio,Buffer.alloc(64));
    const voiceAction=jest.fn(async(_session:string,_item:string)=>({...state,voiceJobs:[{itemId:'remaining',status:'ERROR',error:'ADMISSION_DENIED: COMMIT_RESERVE',
      failureCategory:'ADMISSION_DENIED',resourceDiagnostics:{inferenceStarted:false},elapsedMs:2000}]}));
    const studio={load:async()=>state,jobs:{findRequest:async()=>null},restoreOperatorAvatars:async()=>state,
      applyAutomaticSeriousAssets:async()=>state,normalizeAutomaticDraft:async()=>state,voiceAction,audioFile:async()=>audio};
    try{
      const pipeline=new ProductPipelineService(studio as any,null,null,null);
      Object.assign(pipeline,{checkAuto:async()=>undefined,saveAuto:async()=>undefined});
      const row:any={sessionId:'draft',sourceUrl:'https://www.threads.com/@tester/post/ROOT',audioExecution:[]};
      await expect((pipeline as any).continueAutomaticDraft({id:'batch',request:{voice:'my_yen',speed:1.3},
        ttsAdmissionContinuation:{itemId:'remaining',reusedAssetIds:['first-wav','second-wav']}},row)).rejects.toThrow('ADMISSION_DENIED');
      expect(voiceAction).toHaveBeenCalledTimes(1);
      expect(voiceAction.mock.calls[0][1]).toBe('remaining');
      expect(row.audioExecution.map(entry=>[entry.itemId,entry.outcome])).toEqual([['first','REUSED'],['second','REUSED']]);
    }finally{narration.mockRestore();}
  }finally{source.mockRestore();await rm(temp,{recursive:true,force:true});}
});

it('uses exactly one discovery variant while preserving the Unicode editorial topic',()=>{
  const original='kinh nghiệm đi làm', variant='đi làm';
  expect(autonomousProductRequest({topic:original},variant)).toMatchObject({
    topic:original,keywords:[variant],
  });
});

it('retains a terminal media failure and reconciles one retry by its saved request after restart',async()=>{
  const temp=await mkdtemp(path.join(os.tmpdir(),'render-media-recovery-'));
  const batchEnv=process.env.STUDIO_AUTOMATION_EDITORIAL_RESUME_BATCH;
  const sessionEnv=process.env.STUDIO_AUTOMATION_DRAFT_MEDIA_SESSION;
  const sessionId='04d26672-2943-4c0d-a878-b717297d148c';
  const failedJob='be45ae50-59e4-4caa-9a79-3f7d8a5a6035';
  const sourceUrl='https://www.threads.com/@example/post/RootV';
  const row:any={sessionId,sourceUrl,status:'WAITING_HUMAN',checkpoint:'RENDER_SUBMITTED',
    collectionId:'collection',assessmentId:'assessment',renderJobId:failedJob,selectedSourceIds:['RootV'],
    warnings:['RENDER_FAILED: RENDER_PRESET_UNSUPPORTED: UNCONFIRMED_STATIC_IMAGE'],
    editorialRecovery:{outcome:'REVIEW_REQUIRED',speechRecovery:true}};
  const batch:any={id:'batch',results:[row],request:{maxRunMs:10000},dispatch:{preset:'1080P60'}};
  const hashes={a:'original-wav'};
  const current={id:sessionId,revision:4,items:[]};
  const handoff=jest.fn(async()=>undefined);
  const jobs=new StudioJobs(temp);
  const mocks=()=>({load:async()=>current,renders:{load:async()=>({status:'FAILED'})},hasHeavyWorker:()=>false,
    productionRenderHandoff:handoff, jobs:new StudioJobs(temp)});
  const wire=(studio:ReturnType<typeof mocks>)=>{
    const service=new ProductPipelineService(studio as any,null,null,null);
    Object.assign(service,{getAuto:async()=>batch,saveAuto:async()=>undefined,scheduleAuto:()=>undefined,
      checkAuto:async()=>undefined,verifyMediaRecoverySnapshot:async()=>hashes,
      requireNarration:async()=>[{id:'a',itemId:'scene',durationMs:71000}]});
    return service;
  };
  try{
    process.env.STUDIO_AUTOMATION_EDITORIAL_RESUME_BATCH=batch.id;
    process.env.STUDIO_AUTOMATION_DRAFT_MEDIA_SESSION=sessionId;
    const first=wire(mocks());
    expect(first.savedMediaRecoveryCandidate(batch,row)).toBe(true);
    await first.resumeReviewed(batch.id,sourceUrl,false,undefined,{aiBatchLimit:0,reviewId:null,mediaRecovery:true});
    expect(row).toMatchObject({checkpoint:'PREPARED',renderJobId:null,warnings:[],
      renderMediaRecovery:{failedJobId:failedJob,audioHashes:hashes,
        priorWarnings:['RENDER_FAILED: RENDER_PRESET_UNSUPPORTED: UNCONFIRMED_STATIC_IMAGE']},
      priorEditorialRecovery:{speechRecovery:true}});
    expect(first.savedMediaRecoveryCandidate(batch,row)).toBe(false);
    const requestId='auto-media-render-'+hash([batch.id,'RootV',failedJob]);
    // Simulate a crash after StudioJobs reserved the render but before the
    // batch persisted renderJobId. The new executor must observe the job.
    const submitted=await jobs.submit(sessionId,'operator:automation-render',{requestId,revision:4,preset:'1080P60'},
      async()=>({error:'test interruption'}));
    const originalWorker=wire({...mocks(),jobs});
    expect((await originalWorker.waitStudioJob(submitted.jobId,Date.now()+10000)).status).toBe('FAILED');
    const restarted=wire(mocks());
    const submitAgain=jest.spyOn(restarted,'renderPreparedDraft');
    await (restarted as any).continueAutomaticDraft(batch,row);
    expect(row.renderJobId).toBe(submitted.jobId);
    expect(row.renderMediaRecovery.failedJobId).toBe(failedJob);
    expect(submitAgain).not.toHaveBeenCalled();
    expect(handoff).not.toHaveBeenCalled();
  }finally{
    if(batchEnv===undefined)delete process.env.STUDIO_AUTOMATION_EDITORIAL_RESUME_BATCH;
    else process.env.STUDIO_AUTOMATION_EDITORIAL_RESUME_BATCH=batchEnv;
    if(sessionEnv===undefined)delete process.env.STUDIO_AUTOMATION_DRAFT_MEDIA_SESSION;
    else process.env.STUDIO_AUTOMATION_DRAFT_MEDIA_SESSION=sessionEnv;
    await rm(temp,{recursive:true,force:true});
  }
});

it('requires source access for discovery while allowing scoped saved-draft validation',async()=>{
  const previous=process.env.STUDIO_AUTOMATION_EDITORIAL_RESUME_BATCH;
  const row:any={sourceUrl:'https://www.threads.com/@example/post/Saved',
    checkpoint:'DRAFT',status:'WAITING_HUMAN',warnings:['PRONUNCIATION_REVIEW_REQUIRED'],
    editorialRecovery:{outcome:'QUEUED',speechRecovery:true}};
  const job:any={id:'saved',request:{targetVideos:1,maxRunMs:1000},dispatch:{contentFirst:true},
    resumeCandidateUrl:row.sourceUrl,results:[row],errors:[]};
  const discovery=jest.fn(), recheck=jest.fn(async(_batch:unknown,candidate:typeof row)=>{
    candidate.status='QUALITY_FAILED';
    candidate.failureCode='CONTENT_QUALITY_FAILED';
  });
  const continueDraft=jest.fn();
  const service=new ProductPipelineService({withProductionWorker:async(work)=>work()} as any,null,null,null,
    {engine:{authorizedSearch:false,start:discovery}} as any);
  Object.assign(service,{getAuto:async()=>job,saveAuto:async()=>undefined,checkAuto:async()=>undefined,
    recheckSavedEditorial:recheck,continueAutomaticDraft:continueDraft});
  try{
    process.env.STUDIO_AUTOMATION_EDITORIAL_RESUME_BATCH=job.id;
    await (service as any).executeAuto(job.id);
    expect(recheck).toHaveBeenCalledWith(job,row);
    expect(continueDraft).not.toHaveBeenCalled();
    expect(row.editorialRecovery.outcome).toBe('REJECTED');
    delete process.env.STUDIO_AUTOMATION_EDITORIAL_RESUME_BATCH;
    await (service as any).executeAuto(job.id);
    expect(job.errors).toContain('CONTENT_FIRST_AUTHORIZED_SOURCE_REQUIRED');
    expect(discovery).not.toHaveBeenCalled();
  }finally{
    if(previous===undefined)delete process.env.STUDIO_AUTOMATION_EDITORIAL_RESUME_BATCH;
    else process.env.STUDIO_AUTOMATION_EDITORIAL_RESUME_BATCH=previous;
  }
});

it('retains historical protocol failures without spending another request on editorial recovery',async()=>{
  const provider={completeJson:jest.fn()};
  const service=new ProductPipelineService({} as any,null,{provider} as any,null);
  const history={policyVersion:'draft-pronunciation/1',fallback:{status:'FAILED',error:'AI_PRONUNCIATION_SCHEMA_INVALID'}};
  const row:any={aiLedgerIds:['old'],pronunciation:structuredClone(history),editorialRecovery:{aiBatchLimit:2}};
  const session={items:[{selected:true,id:'a',spokenText:'Cần vs thêm.'}]};
  await (service as any).resolveDraftPronunciation({results:[row]},row,session);
  expect(row.pronunciation).toEqual(history);
  expect(row.aiLedgerIds).toEqual(['old']);
  expect(provider.completeJson).not.toHaveBeenCalled();
});

it('limits saved editorial TTS recovery to the expressly scoped session and original attempt',()=>{
  const batchScope=process.env.STUDIO_AUTOMATION_EDITORIAL_RESUME_BATCH;
  const sessionScope=process.env.STUDIO_AUTOMATION_EDITORIAL_TTS_SESSION;
  try{
    const service=new ProductPipelineService({} as any,null,null,null);
    const row={sessionId:'s',status:'TTS_FAILED',checkpoint:'DRAFT',assessmentId:'cached',
      collectionId:'saved',editorialRecovery:{outcome:'FAILED'},voiceFailure:{failureCategory:'RESOURCE_GUARD_STOP'}};
    const batch:any={id:'b',status:'PARTIAL',results:[row]};
    process.env.STUDIO_AUTOMATION_EDITORIAL_RESUME_BATCH='b';
    process.env.STUDIO_AUTOMATION_EDITORIAL_TTS_SESSION='other';
    expect(service.savedEditorialTtsCandidate(batch)).toBeUndefined();
    process.env.STUDIO_AUTOMATION_EDITORIAL_TTS_SESSION='s';
    expect(service.savedEditorialTtsCandidate(batch)).toBe(row);
    row.voiceFailure.failureCategory='CLEANUP_UNVERIFIED';
    expect(service.savedEditorialTtsCandidate(batch)).toBeUndefined();
    row.voiceFailure.failureCategory='RESOURCE_GUARD_STOP';
    batch.ttsWait={status:'BLOCKED',retries:1};
    expect(service.savedEditorialTtsCandidate(batch)).toBeUndefined();
  }finally{
    if(batchScope===undefined)delete process.env.STUDIO_AUTOMATION_EDITORIAL_RESUME_BATCH;
    else process.env.STUDIO_AUTOMATION_EDITORIAL_RESUME_BATCH=batchScope;
    if(sessionScope===undefined)delete process.env.STUDIO_AUTOMATION_EDITORIAL_TTS_SESSION;
    else process.env.STUDIO_AUTOMATION_EDITORIAL_TTS_SESSION=sessionScope;
  }
});

it('leaves a persisted resource-stopped batch terminal when reconciliation has an older snapshot',async()=>{
  const service=new ProductPipelineService({} as any,null,null,null);
  const batch={id:'fixture',dispatch:{},status:'BLOCKED',restartAttempts:0};
  const save=jest.fn();
  Object.assign(service,{getAuto:async()=>batch,saveAuto:save});
  await expect(service.resumeAuto(batch.id,true)).resolves.toBe(batch);
  expect(save).not.toHaveBeenCalled();
  expect(batch.restartAttempts).toBe(0);
});

it.each(['CONVERSATION_RESOURCE_GUARD_STOP_PHYSICAL','AI_RATE_LIMITED'])(
  'preserves all seven verified captures before stopping for %s',async code=>{
    const collections=Array.from({length:7},(_,i)=>({
      root:{id:'FIXTURE'+i,url:'https://www.threads.com/@author/post/FIXTURE'+i,
        originalText:'Kinh nghiệm làm việc từ fixture.',provenance:{observedAt:new Date().toISOString(),synthetic:false}},replies:[],
    }));
    const now=Date.now(), resource=code.startsWith('CONVERSATION');
    const run={id:'verified-run',execution:'LIVE',status:resource?'BLOCKED':'COMPLETED',candidates:[],collections,
      captureHashes:Object.fromEntries(collections.map(row=>[row.root.url,hash(row)])),
      attemptedRootIds:[...collections.map(row=>row.root.id),...(resource?['EIGHTH']:[])],
      errors:resource?[code]:[],accessAudits:resource?[{outcome:code,resources:{cleanupVerified:true,monitorExited:true,remainingPids:[]}}]:[]};
    const job:any={id:'fixture-batch',status:'QUEUED',request:{targetVideos:3,maxRunMs:10000},dispatch:{},
      results:[],errors:[]};
    const imports=jest.fn(async (collection:typeof collections[number])=>({results:[{collectionId:collection.root.id}]}));
    const service=new ProductPipelineService({withProductionWorker:async(work)=>work()} as any,
      {engine:{importCollection:imports,collection:async id=>({collection:collections.find(c=>c.root.id===id)})}} as any,
      null,null,{data:{studio:{withControlledCollection:async(work)=>work()}},engine:{start:async()=>run}} as any);
    const evaluate=jest.fn(async(_job,_collection,row:any)=>{
      row.status='AI_FAILED';
      row.warnings=['AI_RATE_LIMITED'];
      row.aiLedgerIds=['request-a'];
    });
    Object.assign(service,{getAuto:async()=>job,listAuto:async()=>[job],checkAuto:async()=>undefined,saveAuto:async()=>undefined,
      processAutomaticCollection:evaluate});
    await (service as any).executeAuto(job.id);
    expect(job.status).toBe('BLOCKED');
    expect(imports).toHaveBeenCalledTimes(7);
    expect(evaluate).toHaveBeenCalledTimes(resource?0:1);
    expect(job.results.filter(row=>row.status==='PENDING_EDITORIAL')).toHaveLength(resource?7:6);
    expect(job.collected.attemptedRootIds).toHaveLength(resource?8:7);
    if(resource) expect(job.browserInfrastructure).toMatchObject({failureCode:code,cleanupVerified:true});
    for(const row of job.results) {
      await expect(service.savedAssessmentCandidate(job,row,now)).resolves.toMatchObject({
        continuation:true,collectionId:row.collectionId,sourceUrl:row.sourceUrl,
      });
    }
    if(resource){
      job.browserInfrastructure.cleanupVerified=false;
      await expect(service.savedAssessmentCandidate(job,job.results[0],now)).resolves.toBeNull();
    }
  },
);

it('passes archived case-sensitive pilot root IDs and local attempts to browser discovery together',async()=>{
  const env=jest.replaceProperty(process,'env',{...process.env,
    STUDIO_AUTOMATION_BATCH_PILOT:'1', STUDIO_AUTOMATION_PILOT_EXCLUDED_ROOTS:'OlderA,OlderA,Oldera,invalid/root',
    STUDIO_DISCOVERY_PROVIDER:'THREADS_PUBLIC_BROWSER'});
  try{
    const job={id:'fresh-pilot',status:'QUEUED',discoveryProvider:'THREADS_PUBLIC_BROWSER',
      request:{targetVideos:3,maxRunMs:10000},dispatch:{excludedRootIds:['Scheduled']},results:[],errors:[]};
    const start=jest.fn(async(_request:any)=>({id:'offline',status:'COMPLETED',candidates:[],collections:[],
      attemptedRootIds:[],errors:[],accessAudits:[]}));
    const service=new ProductPipelineService({withProductionWorker:async(work)=>work()} as any,null,null,null,{
      data:{studio:{withControlledCollection:async(work)=>work()}},engine:{providerId:'THREADS_PUBLIC_BROWSER',start},
    } as any);
    Object.assign(service,{getAuto:async()=>job,listAuto:async()=>[job,{id:'past',collected:{attemptedRootIds:['Local']}}],
      checkAuto:async()=>undefined,saveAuto:async()=>undefined});
    await (service as any).executeAuto(job.id);
    expect(start).toHaveBeenCalledTimes(1);
    expect(start.mock.calls[0][0].excludeRootIds).toEqual(['Local','OlderA','Oldera','Scheduled']);
  }finally{env.restore();}
});

it('runs the candidate loop to its video target when exception review slots are zero',async()=>{
  const collections=Array.from({length:5},(_,i)=>({root:{url:'https://www.threads.com/@author/post/TEST'+i},replies:[]}));
  const run={id:'run',status:'COMPLETED',candidates:[],collections,errors:[],accessAudits:[],
    attemptedRootIds:collections.map((_,i)=>'TEST'+i)};
  const job:any={id:'batch',status:'QUEUED',request:{targetVideos:3,maxRunMs:10000},dispatch:{reviewSlots:0},
    results:[],errors:[]};
  const service=new ProductPipelineService({withProductionWorker:async(work)=>work()} as any,null,null,null,{
    data:{studio:{withControlledCollection:async(work)=>work()}},engine:{start:async()=>run,get:async()=>run},
  } as any);
  const process=jest.fn(async(_job,_collection,row:any,index:number)=>{
    row.checkpoint='DRAFT';
    row.status=index===0?'WAITING_HUMAN':'COMPLETED';
    if(index===0)row.warnings=['PRONUNCIATION_REVIEW_REQUIRED','vs'];
  });
  Object.assign(service,{getAuto:async()=>job,listAuto:async()=>[job],checkAuto:async()=>undefined,saveAuto:async()=>undefined,
    processAutomaticCollection:process});
  await (service as any).executeAuto(job.id);
  expect(job.status).toBe('COMPLETED');
  expect(job.results[0]).toMatchObject({status:'WAITING_HUMAN',checkpoint:'DRAFT',reviewDeferral:'EXCEPTION_REVIEW_CAPACITY'});
  await expect(service.savedAssessmentCandidate(job,{...job.results[0],collectionId:'observed'})).resolves.toBeNull();
  expect(job.results.filter(row=>row.status==='COMPLETED')).toHaveLength(3);
  expect(process).toHaveBeenCalledTimes(4);
  await (service as any).executeAuto(job.id);
  expect(process).toHaveBeenCalledTimes(4);
});
it.each(['DRAFT_CREATED','PREPARED'])('rechecks a cached selected course catalogue before resuming %s',async checkpoint=>{
  const sourceId='Course01';
  const displayText='CHƯƠNG TRÌNH dành cho học viên mới\nNền tảng: xử lý vật liệu\nThực hành: dự án cuối khóa\nHotline: 0900 111 222';
  const studio={
    load:jest.fn(async()=>({items:[{selected:true,displayText,
      sourceReference:{entityType:'COMMENT'},sourceUrl:'https://www.threads.net/@example/post/'+sourceId}]})),
    jobs:{findRequest:jest.fn(async()=>null)},
    productionRenderHandoff:jest.fn(),
    normalizeAutomaticDraft:jest.fn(),
  };
  const pipeline=new ProductPipelineService(studio as any,null,null,null);
  const row={sessionId:'existing-session',sourceUrl:'https://www.threads.com/@example/post/ROOT',checkpoint,selectedSourceIds:[sourceId],durationPool:[{id:sourceId}]};
  await (pipeline as any).continueAutomaticDraft({id:'batch',request:{}},row);
  expect(row).toMatchObject({
    status:'QUALITY_FAILED',failureCode:'CONTENT_QUALITY_FAILED',warnings:['COMMERCIAL_CALL_TO_ACTION'],
  });
  expect(studio.normalizeAutomaticDraft).not.toHaveBeenCalled();
  expect(studio.productionRenderHandoff).not.toHaveBeenCalled();
});
import { pronunciationAlternative } from './product-pipeline';

it('uses a verified alternative after a numeric pronunciation blocker',()=>{
  const rootText='kinh nghiệm học tập '.repeat(35).trim();
  const safeText='mình thường trao đổi với đồng nghiệp về cách chuẩn bị hồ sơ '.repeat(12).trim();
  const blockedText='Mình làm việc từ khi 25t.';
  const make=(id:string,type:'POST'|'COMMENT',body:string,selected:boolean)=>{
    const url='https://www.threads.com/@fixture/post/'+id;
    return {id,revision:0,sourceUrl:url,selected,originalText:body,spokenText:body,displayText:body,
      author:{handle:'fixture'},rawExtraction:{url,handle:'fixture',text:body},
      sourceReference:{entityType:type,entityId:id},observationEvidence:{level:'PARENT_VERIFIED',targetUrl:'https://www.threads.com/@fixture/post/root'}};
  };
  const current={project:{style:'SERIOUS'},items:[make('root','POST',rootText,true),
    make('blocked','COMMENT',blockedText,true),make('safe','COMMENT',safeText,false)]} as any;
  const root={id:'root',text:rootText,score:80};
  const pool=[{id:'safe',text:safeText,score:80,parentId:'root'}, {id:'blocked',text:blockedText,score:90,parentId:'root'}];
  expect(pronunciationAlternative(current,root,pool,1.3)).toEqual(['root','safe']);
  current.items[2].observationEvidence.level='OBSERVED_ON_TARGET_PAGE';
  expect(pronunciationAlternative(current,root,pool,1.3)).toBeNull();
});


it('uses no keyword in feed production and labels collected content outside the saved topics',()=>{
  const request=autonomousProductRequest({topic:'Khám phá Threads'},undefined,'https://www.threads.com/@authorized');
  expect(request).toMatchObject({topic:'Khám phá Threads',keywords:[]});
  const originalText='Cách ủ cà phê bằng bình thủy tinh ở nhà. Mình thử vài mẻ khác nhau.';
  expect(classifyDiscoveredTopic({originalText} as any)).toMatchObject({label:originalText,basis:'ROOT_TEXT'});
  expect(classifyDiscoveredTopic({originalText,topic:'Cà phê'} as any)).toEqual({label:'Cà phê',basis:'SOURCE_TOPIC'});
  expect(classifyDiscoveredTopic({originalText:'Mình đổi công sở và gặp đồng nghiệp mới.'} as any))
    .toEqual({label:'Công việc và đi làm',basis:'LEXICAL_TOPIC'});
});


it('keeps historical render keys and creates valid distinct retry keys for Threads IDs with underscores',()=>{
  const batch='5ffe9fd3-06e0-44a7-bea2-4a9ceebc164f';
  expect(automaticRenderRequestId(batch,'ROOT-POST')).toBe('auto-render-'+batch+'-ROOT-POST');
  const key=automaticRenderRequestId(batch,'ROOT_POST');
  expect(key).toMatch(/^[a-zA-Z0-9-]{1,100}$/);
  expect(automaticRenderRequestId(batch,'ROOT_POST')).toBe(key);
  expect(key).not.toBe(automaticRenderRequestId(batch,'ROOT-POST'));
  expect(key).not.toBe(automaticRenderRequestId('other-batch','ROOT_POST'));
});

it('only binds a contextual projection to its exact prior text, source and voice',()=>{
  const text='Về quê cùng ck nuôi con.';
  const source={id:'a',selected:true,spokenText:text,originalText:text,sourceUrl:'url',
    sourceReference:{entityId:'reply',entityType:'COMMENT' as const}};
  const {contextualOverrides}=require('./draft-pronunciation');
  const projected={...source,pronunciationOverrides:contextualOverrides(source)};
  expect(Object.values(projected.pronunciationOverrides)).toContain('chồng');
  const pipeline:any=new ProductPipelineService(null,null,null,null);
  const row={sessionId:'one',sourceUrl:'url'};
  const batch:any={request:{voice:'v',speed:1},ttsWait:{sessionId:'one'}};
  batch.ttsWait.inputHash=pipeline.ttsSessionHash(batch,row,[source]);
  const pin=batch.ttsWait.inputHash;
  const next=pipeline.ttsSessionHash(batch,row,[projected]);
  expect(next).not.toBe(pin);
  for(const changed of [{spokenText:text+'!'}, {sourceUrl:'other'}, {pronunciationOverrides:{e:'chị'}}]){
    expect(()=>pipeline.bindContextualProjection(batch,row,{items:[{...projected,...changed}]},next))
      .toThrow('TTS_RECOVERY_INPUT_CHANGED');
    expect(batch.ttsWait.inputHash).toBe(pin);
  }
  pipeline.bindContextualProjection(batch,row,{items:[projected]},next);
  expect(batch.ttsWait).toMatchObject({inputHash:next,projectedFrom:{inputHash:pin}});
  expect(()=>pipeline.bindContextualProjection(batch,row,{items:[projected]},next))
    .toThrow('TTS_RECOVERY_INPUT_CHANGED');
});

it('limits a post-progress warm denial to one scoped final headroom check after the deadline',()=>{
  const service=new ProductPipelineService(null,null,null,null);
  const wait:any={sessionId:'draft',sourceUrl:'root',status:'BLOCKED',blockReason:'ADMISSION_DENIED',
    probes:6,retries:1,nextProbeAt:Date.now()+60000,admission:{allowed:false,phase:'COLD',denialReason:'SYNTHESIS_HEADROOM'}};
  const row={sourceUrl:'root',sessionId:'draft',checkpoint:'DRAFT',status:'RESOURCE_STOPPED',
    editorialRecovery:{outcome:'FAILED'},voiceFailure:{failureCategory:'ADMISSION_DENIED',
      inferenceStarted:false,admission:{phase:'WARM',allowed:false}}};
  const batch:any={id:'saved',status:'PARTIAL',ttsWait:wait,results:[row]};
  const prior={...process.env};
  try{
    process.env.STUDIO_AUTOMATION_EDITORIAL_RESUME_BATCH='saved';
    process.env.STUDIO_AUTOMATION_EDITORIAL_TTS_SESSION='draft';
    const eligible=()=>service.interruptedAdmission(batch,'draft');
    expect(eligible()).toBeUndefined();
    wait.nextProbeAt=0;
    expect(eligible()).toBe(row);
    row.voiceFailure.inferenceStarted=true;
    expect(eligible()).toBeUndefined();
    row.voiceFailure.inferenceStarted=false;
    wait.finalAdmissionCheck={itemId:'item',previousProbes:6};
    expect(eligible()).toBeUndefined();
    expect(wait).toMatchObject({retries:1,probes:6});
  }finally{process.env=prior;}
});

it('resumes a verified interrupted partial only once, retaining the charged retry across a restart',async()=>{
  const prior={...process.env};
  try{
    process.env.STUDIO_AUTOMATION_EDITORIAL_RESUME_BATCH='saved';
    process.env.STUDIO_AUTOMATION_EDITORIAL_TTS_SESSION='draft';
    const text='Anh đi làm rồi.';
    const voiceFailure={failureCategory:'RESOURCE_GUARD_STOP',itemId:'item',completedChunks:2,totalChunks:5,
      error:'RESOURCE_GUARD_STOP: interrupted',checkpointReference:'manifest'};
    const job={...voiceFailure,status:'ERROR',resourceDiagnostics:{ownedWorkerPid:42},
      ttsInputHash:prepareTtsInput(text).ttsInputHash};
    const draft={items:[{selected:true,id:'item',spokenText:text}],voiceJobs:[job]};
    const batch:any={id:'saved',status:'PARTIAL',request:{voice:'voice',speed:1},
      ttsWait:{status:'BLOCKED',blockReason:'RETRY_EXHAUSTED',retries:1,inputHash:'same',probes:2,
        previousFailure:'original stop',sessionId:'draft',sourceUrl:'root'},
      results:[{sessionId:'draft',sourceUrl:'root',checkpoint:'DRAFT',assessmentId:'a',collectionId:'c',
        status:'RESOURCE_STOPPED',voiceFailure,editorialRecovery:{outcome:'FAILED'}}]};
    const verify=jest.fn(async()=>({completedChunks:1,totalChunks:5,checkpointReference:'manifest'}));
    const make=()=>{
      const service=new ProductPipelineService({hasHeavyWorker:()=>false,verifyTtsTimeoutRecovery:verify,
        withProductionWorker:async (work:()=>Promise<unknown>)=>work()} as any,null,null,null);
      Object.assign(service,{getAuto:async()=>batch,saveAuto:async()=>undefined,
        hasActiveAuto:()=>false,exactTtsSession:async()=>({session:draft,inputHash:'same'})});
      return service;
    };
    expect(make().interruptedEditorialCheckpoint(batch,'other')).toBeUndefined();
    await expect(make().resumeEditorialCheckpoint('saved','draft')).rejects.toThrow('TTS_CHECKPOINT_PROGRESS_CHANGED');
    expect(batch.ttsWait.status).toBe('BLOCKED');
    verify.mockResolvedValue({completedChunks:2,totalChunks:5,checkpointReference:'manifest'});
    await make().resumeEditorialCheckpoint('saved','draft');
    expect(batch.ttsWait).toMatchObject({status:'WAITING',retries:1,previousProbes:2,
      checkpointResume:{reference:'manifest',completed:2,previousFailure:'original stop',stoppedFailure:voiceFailure.error}});
    Object.assign(batch.ttsWait,{status:'BLOCKED',blockReason:'RETRY_EXHAUSTED'});
    await expect(make().resumeEditorialCheckpoint('saved','draft')).resolves.toBeUndefined();
    expect(verify).toHaveBeenCalledTimes(2);
  }finally{
    process.env=prior;
  }
});

it('allows one admission-only recheck for the exact saved editorial candidate',async()=>{
  const prior={...process.env};
  try{
    process.env.STUDIO_AUTOMATION_EDITORIAL_RESUME_BATCH='saved';
    process.env.STUDIO_AUTOMATION_EDITORIAL_TTS_SESSION='chosen';
    const batch:any={ttsWait:{status:'BLOCKED',blockReason:'ADMISSION_DENIED',sessionId:'sibling',retries:0,probes:3}};
    const service=new ProductPipelineService(null,null,null,null);
    Object.assign(service,{getAuto:async()=>batch,saveAuto:async()=>{}});
    await service.rearmTtsAdmission('saved');
    expect(batch.ttsWait.status).toBe('BLOCKED');
    batch.ttsWait.sessionId='chosen';
    await service.rearmTtsAdmission('saved');
    expect(batch.ttsWait).toMatchObject({status:'WAITING',previousProbes:3,retries:0});
    Object.assign(batch.ttsWait,{status:'BLOCKED',probes:3,blockReason:'ADMISSION_DENIED'});
    await service.rearmTtsAdmission('saved');
    expect(batch.ttsWait).toMatchObject({status:'BLOCKED',previousProbes:3,probes:3});
  }finally{
    for(const key of ['STUDIO_AUTOMATION_EDITORIAL_RESUME_BATCH','STUDIO_AUTOMATION_EDITORIAL_TTS_SESSION']){
      if(prior[key]===undefined)delete process.env[key];else process.env[key]=prior[key];
    }
  }
});
