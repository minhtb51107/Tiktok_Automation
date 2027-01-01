import { AutomationStore, automationKey } from './automation.store';
import { verifyBrowserHandoff } from '../data-engine/browser-handoff';
import type { QualityRun } from '../data-engine/content-discovery';
import { ttsAdmission, type TtsFailureEvidence } from './tts-resource-policy';
import { BadRequestException, ConflictException, Injectable, Optional } from '@nestjs/common';
import { createHash, randomUUID } from 'crypto';
import { promises as fs } from 'fs';
import * as path from 'path';
import { replaceFile } from './atomic-file';
import { prepareTtsInput } from './speech-normalizer';
import { offlineNormalize } from './offline-normalization';
import type { StudioSession } from './studio.contracts';
import { isOperatorRenderPreset, type OperatorRenderPreset, type RenderManifest } from './render.types';
import { StudioService } from './studio.service';
import { ConversationStudioService } from '../data-engine/conversation.controller';
import { AiAssessmentBudgetBlocked, type AiAssessmentProgress } from '../data-engine/ai-content';
import { assessedReplyDecision, corroboratedRootTopic, durationPlans, EVALUATION_VERSION, MAX_DURATION_CANDIDATES, MAX_DURATION_SELECTED_REPLIES, routeEvaluation, type DurationSource,
  type EvaluationEvidence, type RoutingDecision } from '../data-engine/evaluation-router';
import type { AiCandidateAssessment, AiContentAssessment } from '../data-engine/ai-contracts';
import { isBrowserInfrastructureFailure } from '../data-engine/browser-resource-policy';
import { AiContentStudioService } from '../data-engine/ai.controller';
import { EditorialStudioService } from '../data-engine/editorial.controller';
import type { EditorialPlan, EditorialSection } from '../data-engine/editorial-contracts';
import { observedContextViews } from '../data-engine/conversation-context';
import { ContentQualityService } from '../data-engine/content-quality.controller';
import type { DiscoveryProviderId } from '../data-engine/content-discovery';
import { tinySearchCollectionAuthorized } from '../data-engine/tinysearch';
import { cascadeConversation, classifyReplyPromotion, promotionalIntent } from '../data-engine/content-selection';
import type { ThreadCollection, ConversationReview } from '../data-engine/conversation-contracts';
import { assertRenderable, currentNarration, sourceBlockers } from './production-contract';
import { validateDraftArtifact } from './production-artifact';
import { snapshotHash } from './render-policy';
import { canonicalPost } from '../data-engine/conversation-identity';
import { AiInferenceLedger, isAiAvailabilityFailure } from '../data-engine/ai-provider';
import { hash,normalize } from '../data-engine/rules';
import { DISCOVERY_TOPICS } from '../data-engine/gold-v2';
import type { AiBudgetScope } from '../data-engine/ai-provider';
import { matchesHistoricalSpelling } from './speech-normalizer';
import { draftSpeechEligibility, scopedMachineOverrides, replayGroupedPronunciation,
  contextualOverrides, corroboratedReadings, CHOICE_VERSION, validateGroupedPronunciation,
  DRAFT_PRONUNCIATION_VERSION, type MachinePronunciationReading } from './draft-pronunciation';
import { DEEP_CONVERSATION_BUDGET } from '../data-engine/conversation-public';

export type ProductStage =
  | 'SOURCE'
  | 'AI_QUALITY'
  | 'HUMAN_REVIEW'
  | 'SCRIPT'
  | 'VOICE'
  | 'EDITOR'
  | 'MP4';

export type ProductStageStatus =
  | 'NOT_STARTED'
  | 'RUNNING'
  | 'WAITING_USER'
  | 'READY'
  | 'COMPLETED'
  | 'FAILED';

export interface ProductPipelineJob {
  schemaVersion: 'product-pipeline/1';
  id: string;
  requestKey: string;
  sourceUrl: string;
  sessionId: string;
  createdAt: string;
  updatedAt: string;
  sourceJobId: string | null;
  collectionId: string | null;
  assessmentId: string | null;
  appliedReviewRevision: number | null;
  editorialPlanId: string | null;
  scriptProposalId: string | null;
  scriptReviewRevision: number | null;
  stages: Record<
    ProductStage,
    { status: ProductStageStatus; reason: string; evidence: string[] }
  >;
  nextStage: ProductStage | null;
  latestRenderJobId: string | null;
  warnings: string[];
  /** Exact-source, verified-reply selection for a DRAFT; never user approval. */
  automaticDraftSelection?: boolean;
}

export type AutonomousProductStage =
  | 'DISCOVERING'
  | 'COLLECTING'
  | 'VALIDATING'
  | 'SCORING'
  | 'NORMALIZING'
  | 'CHECKING_DURATION'
  | 'GENERATING_VOICE'
  | 'PREPARING_TIMELINE'
  | 'RENDERING'
  | 'VERIFYING'
  | 'COMPLETED';

export interface AutonomousVideoResult {
  sourceUrl: string;
  collectionId: string | null;
  assessmentId: string | null;
  sessionId: string | null;
  renderJobId: string | null;
  status:
    | 'COMPLETED'
    | 'PENDING_EDITORIAL'
    | 'NOT_ENOUGH_CONTENT'
    | 'QUALITY_FAILED'
    | 'AI_FAILED'
    | 'AI_BUDGET_EXHAUSTED'
    | 'TTS_FAILED'
    | 'RENDER_FAILED'
    | 'ACCESS_BLOCKED'
    | 'RESOURCE_STOPPED'
    | 'WAITING_HUMAN';
  checkpoint?: 'RESERVED' | 'COLLECTED' | 'ASSESSED' | 'DRAFT' | 'PREPARED' | 'RENDER_SUBMITTED';
  aiLedgerIds?: string[];
  aiAssessmentProgress?: AiAssessmentProgress;
  editorial?: { version: string; routes: RoutingDecision[]; deferredSourceIds: string[];
    collectedReplies: number; latencyMs?: number; providerFailures?: number; completedReplyCoverage?: boolean };
  durationPool?: DurationSource[];
  durationFeasible?: boolean;
  collectionSupply?: NonNullable<ThreadCollection['acquisition']>['supply'];
  discoveredTopic?: {label:string; basis:'ROOT_TEXT'|'SOURCE_TOPIC'|'LEXICAL_TOPIC'};
  pronunciationAlternative?: string[];
  durationCorrection?: string[];
  durationCorrections?: string[][];
  failureCode?: 'AI_BUDGET_EXHAUSTED' | 'AI_PROVIDER_FAILED' | 'AI_SCHEMA_INVALID' |
    'CONTENT_NOT_ENOUGH' | 'CONTENT_DURATION_TOO_LONG' | 'CONTENT_QUALITY_FAILED';
  reviewChoice?: {type:'SELECT_ROOT'|'SELECT_REPLIES';options:{sourceId:string;preview:string}[]};
  reviewDeferral?: 'EXCEPTION_REVIEW_CAPACITY';
  reviewedChoice?: {type:'SELECT_ROOT'|'SELECT_REPLIES';selectedSourceIds:string[]};
  artifact?: Awaited<ReturnType<typeof validateDraftArtifact>>;
  selectedSourceIds: string[];
  estimatedSeconds: { minimum: number; maximum: number } | null;
  measuredSeconds: number | null;
  timelineSeconds: number | null;
  voiceFailure?: TtsFailureEvidence;
  editorialRecovery?: {version:string;originalSourceIds:string[];rejected:Array<{sourceId:string;reason:string}>;
    outcome:'QUEUED'|'RENDER_CHECKED'|'REVIEW_REQUIRED'|'REJECTED'|'FAILED';aiBatchLimit:number;reviewId:string|null;humanRequestId?:string;speechRecovery?:true;mediaRecovery?:true};
  priorEditorialRecovery?: AutonomousVideoResult['editorialRecovery'];
  renderMediaRecovery?: {failedJobId:string; audioHashes:Record<string,string>; priorWarnings:string[]};
  pronunciation?: {policyVersion:string; corroborated?:MachinePronunciationReading[]; protocolAttempts?: Array<{
      version:typeof DRAFT_PRONUNCIATION_VERSION|typeof CHOICE_VERSION; inputHash:string;ledgerId?:string;status:'RESERVED'|'VALIDATED'|'PARTIAL'|'EMPTY'|'FAILED';
      model?:string;error?:string;readings?:MachinePronunciationReading[];rejected?:ReturnType<typeof validateGroupedPronunciation>['rejected'];unresolved?:string[] }>;
    advisories?:Array<{itemId:string;term:string}>;
    literalFallbacks?:Array<{itemId:string;term:string;start:number;end:number;inputHash:string;provenance:'DRAFT_LITERAL'}>;
    historicalReplay?: {ledgerId:string;validation?:ReturnType<typeof replayGroupedPronunciation>;error?:string};
    fallback?:{inputHash:string; ledgerId?:string; status:'RESERVED'|'VALIDATED'|'FAILED';
      model?:string;error?:string;readings?:MachinePronunciationReading[]} };
  audioExecution?: Array<{itemId:string;assetId:string;durationMs:number;outcome:'REUSED'|'GENERATED'|'CACHE_HIT';
    elapsedMs?:number;metrics?:import('./tts-resource-policy').SynthesisMetrics}>;
  warnings: string[];
}

export interface AutomaticDispatch {
  preset: OperatorRenderPreset;
  aiRequestLimit: number;
  reviewBeforeRender: boolean;
  reviewSlots?:number;
  dayKey: string;
  discoveryKeyword?: string;
  feedUrl?: string;
  contentFirst?: boolean;
  excludedRootIds?: string[];
  recovery?: { batchId: string; collectionId: string; sourceUrl: string; cacheOnly?: boolean; continuation?: boolean };
}

export interface TtsTimeoutRequest {
  batchId:string;
  sessionId:string;
  itemId:string;
  failedAt:string;
}

// Deadlines are stored on the batch. Never restart the clock on boot.
const ADMISSION_DELAYS_SECONDS = [60,120,300,300,600,600] as const;
export interface TtsResourceWait {
  status: 'WAITING' | 'RETRYING' | 'BLOCKED' | 'RESOLVED';
  sourceUrl: string;
  sessionId: string;
  inputHash: string;
  nextProbeAt: number;
  projectedFrom?: {inputHash:string; checkedAt:number; priorBlock?:'CLEANUP_OR_IDENTITY'};
  finalAdmissionCheck?: {itemId:string; requestedAt:number; previousProbes:number};
  probes: number;
  retries: number;
  previousFailure: string;
  blockReason?: 'ADMISSION_DENIED'|'CLEANUP_OR_IDENTITY'|'RETRY_EXHAUSTED';
  previousProbes?: number;
  checkpointResume?: {reference:string; completed:number; previousProbes:number;
    previousFailure:string; stoppedFailure:string; authorizedAt:number};
  admission?: Awaited<ReturnType<StudioService['productionTtsAdmission']>>;
}

export interface AutonomousProductBatch {
  schemaVersion: 'product-auto-batch/1';
  id: string;
  requestKey: string;
  request: {
    topic: string;
    style: 'SERIOUS';
    keywords: string[];
    keywordExpansion: 'OFF' | 'EXPLICIT';
    targetVideos: number;
    maxCandidates: number;
    maxEnrich: number;
    maxRunMs: number;
    voice: 'my_yen';
    speed: 1.3;
  };
  status: 'QUEUED' | 'RUNNING' | 'COMPLETED' | 'PARTIAL' | 'BLOCKED' | 'FAILED' | 'CANCELLED';
  stage: AutonomousProductStage;
  stageEvents?: Array<{at:string;stage:AutonomousProductStage;status:AutonomousProductBatch['status']}>;
  discoveryRunId: string | null;
  discoveryProvider?: DiscoveryProviderId;
  collected?: { discoveredRoots: number; collectedReplies: number; collectedRoots?:number;
    duplicateSourceIds?: string[];
    discoveredSourceIds?:string[]; collectedSourceIds?:string[]; attemptedRootIds?:string[]; execution?:'LIVE'|'SYNTHETIC' };
  inference?: import('../data-engine/ai-provider').AiRequestSummary;
  ttsWait?: TtsResourceWait;
  priorTtsWaits?: TtsResourceWait[];
  ttsTimeoutRecovery?: TtsResourceWait & { requestId:string; failedAt:string; itemId:string; checkpointReference:string };
  ttsAdmissionContinuation?: TtsResourceWait & {
    requestId:string; failedAt:string; itemId:string; reusedAssetIds:string[];
    priorFailure:TtsFailureEvidence & {classification:'ADMISSION_DENIED'};
  };
  browserInfrastructure?: { failureCode: string; cleanupVerified: boolean; diagnosticReference: string };
  sourceRecheck?: {collectionId:string;status:'STARTED'|'VERIFIED'|'FAILED';observedAt?:string;
    inputHash:string;captureHash?:string;reason?:string;audits:NonNullable<QualityRun['accessAudits']>};
  dispatchRequestId?: string;
  dispatch?: AutomaticDispatch;
  discoveryResumeAttempted?: boolean;
  restartAttempts?:number;
  resumeCandidateUrl?:string;
  results: AutonomousVideoResult[];
  /** Prior side-effect-free evaluations retained when an explicit resume re-runs policy code. */
  priorResults?: Array<{
    resumedAt: string;
    reason: 'POLICY_REEVALUATION_NO_SIDE_EFFECTS';
    results: AutonomousVideoResult[];
  }>;
  errors: string[];
  cancelRequested: boolean;
  startedAt: string | null;
  completedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export const SERIOUS_DRAFT_DURATION_POLICY = {
  minimumSeconds: 60,
  preferredMinimumSeconds: 65,
  maximumSeconds: 90,
} as const;

export function seriousDraftDurationStatus(seconds: number) {
  if (!Number.isFinite(seconds) || seconds < SERIOUS_DRAFT_DURATION_POLICY.minimumSeconds)
    return 'TOO_SHORT' as const;
  if (seconds > SERIOUS_DRAFT_DURATION_POLICY.maximumSeconds)
    return 'TOO_LONG' as const;
  return seconds < SERIOUS_DRAFT_DURATION_POLICY.preferredMinimumSeconds
    ? ('PASS_BELOW_PREFERRED' as const)
    : ('PASS_PREFERRED' as const);
}

export function automaticRenderRequestId(batchId: string, sourceId: string) {
  const legacy = 'auto-render-' + batchId + '-' + sourceId;
  return /^[a-zA-Z0-9-]{1,100}$/.test(legacy) ? legacy : 'auto-render-' + hash({batchId,sourceId});
}

export function measuredMp4Duration(manifest: Pick<RenderManifest, 'probe'>) {
  const seconds = Number(
    (manifest.probe as { format?: { duration?: string | number } } | undefined)
      ?.format?.duration,
  );
  return Number.isFinite(seconds) && seconds > 0 ? seconds : null;
}

export function classifyDiscoveredTopic(root: ThreadCollection['root']): NonNullable<AutonomousVideoResult['discoveredTopic']> {
  if(root.topic?.trim())return {label:root.topic.trim().slice(0,120),basis:'SOURCE_TOPIC'};
  const corpus=' '+normalize(root.originalText)+' ';
  const matches=Object.values(DISCOVERY_TOPICS).map(group=>({label:group.label,
    hits:group.terms.filter(term=>corpus.includes(' '+normalize(term)+' ')).length})).sort((a,b)=>b.hits-a.hits);
  if(matches[0]?.hits)return {label:matches[0].label,basis:'LEXICAL_TOPIC'};
  return {label:root.originalText.replace(/\s+/g,' ').trim().slice(0,120),basis:'ROOT_TEXT'};
}

export const autonomousProductRequest = (body: any, discoveryKeyword?: string, feedUrl?:string): AutonomousProductBatch['request'] => {
  const topic = typeof body?.topic === 'string' ? body.topic.trim() : '',
    style = body?.style ?? 'SERIOUS',
    targetVideos = body?.targetVideos ?? 1,
    maxCandidates = body?.maxCandidates ?? 30,
    maxEnrich = body?.maxEnrich ?? 10,
    maxRunMs = body?.maxRunMs ?? 3_600_000,
    keywordExpansion = (discoveryKeyword===undefined ? body?.keywordExpansion==='EXPLICIT' : discoveryKeyword!==topic) ? 'EXPLICIT' : 'OFF',
    explicit = Array.isArray(body?.keywords)
      ? body.keywords.map((x: unknown) => String(x).trim()).filter(Boolean)
      : [],
    keywords = feedUrl ? [] : discoveryKeyword === undefined
      ? [...new Set<string>([topic, ...(keywordExpansion === 'EXPLICIT' ? explicit : [])])]
      : [discoveryKeyword];
  if (
    !topic || topic.length > 120 || style !== 'SERIOUS' ||
    !Number.isInteger(targetVideos) || targetVideos < 1 || targetVideos > 3 ||
    !Number.isInteger(maxCandidates) || maxCandidates < 1 || maxCandidates > 30 ||
    !Number.isInteger(maxEnrich) || maxEnrich < 1 || maxEnrich > 10 || maxEnrich > maxCandidates ||
    !Number.isInteger(maxRunMs) || maxRunMs < 60_000 || maxRunMs > 3_600_000 ||
    (!feedUrl&&!keywords.length) || keywords.length > 8 || keywords.some((x) => !x.trim() || x.length > 120)
  ) throw new BadRequestException('Invalid autonomous DRAFT request');
  return { topic, style, keywords, keywordExpansion, targetVideos, maxCandidates, maxEnrich, maxRunMs, voice: 'my_yen', speed: 1.3 };
};

export const autonomousDiscoveryErrors = (run: {
  status: string;
  errors?: string[];
  diagnosis?: { stage?: string; outcome?: string };
  collections?: unknown[];
}) => [
  ...new Set([
    ...(run.errors || []),
    ...(!run.collections?.length && run.status !== 'COMPLETED'
      ? [
          `DISCOVERY_${run.diagnosis?.outcome || 'UNKNOWN'}_AT_${run.diagnosis?.stage || 'UNKNOWN'}`,
        ]
      : []),
  ]),
];

const stages: ProductStage[] = [
  'SOURCE',
  'AI_QUALITY',
  'HUMAN_REVIEW',
  'SCRIPT',
  'VOICE',
  'EDITOR',
  'MP4',
];

export function automaticAiLedgerIds(batch:AutonomousProductBatch, sourceUrl?:string) {
  const rows=[...batch.results,...(batch.priorResults??[]).flatMap(attempt=>attempt.results)];
  return [...new Set(rows.filter(row=>!sourceUrl||row.sourceUrl===sourceUrl).flatMap(row=>row.aiLedgerIds??[]))];
}

function threadsUrl(value: unknown) {
  if (typeof value !== 'string' || value.length > 500)
    throw new BadRequestException('Enter one public Threads permalink');
  let url: URL;
  try {
    url = new URL(value.trim());
  } catch {
    throw new BadRequestException('Enter one public Threads permalink');
  }
  if (
    !['threads.com', 'www.threads.com'].includes(url.hostname.toLowerCase()) ||
    !/^\/@[^/]+\/post\/[A-Za-z0-9_-]+\/?$/.test(url.pathname)
  )
    throw new BadRequestException(
      'Use a canonical https://www.threads.com/@handle/post/id permalink',
    );
  url.protocol = 'https:';
  url.hostname = 'www.threads.com';
  url.search = '';
  url.hash = '';
  url.pathname = url.pathname.replace(/\/$/, '');
  return url.toString();
}

const currentAudio = (session: StudioSession, itemId: string) => {
  const item = session.items.find((row) => row.id === itemId);
  const spokenHash = createHash('sha256')
    .update(item?.spokenText || '')
    .digest('hex');
  const ttsHash = item
    ? prepareTtsInput(item.spokenText, item.pronunciationOverrides).ttsInputHash
    : null;
  return session.voiceAssets?.some(
    (asset) =>
      asset.itemId === itemId &&
      asset.status !== 'STALE' &&
      asset.textHash === spokenHash &&
      (!asset.ttsInputHash || asset.ttsInputHash === ttsHash) &&
      asset.durationMs > 0,
  );
};

export const partitionAutomaticResumeResults = (
  rows: AutonomousVideoResult[],
) => {
  const retryable: AutonomousVideoResult[] = [],
    retained: AutonomousVideoResult[] = [];
  for (const row of rows) {
    const noSideEffects =
      !row.collectionId &&
      !row.assessmentId &&
      !row.sessionId &&
      !row.renderJobId;
    if (
      noSideEffects &&
      ['NOT_ENOUGH_CONTENT', 'QUALITY_FAILED'].includes(row.status)
    )
      retryable.push(row);
    else retained.push(row);
  }
  return { retryable, retained };
};

export const resumableAutomaticVoiceResult = (
  row: AutonomousVideoResult,
) =>
  ['TTS_FAILED', 'RESOURCE_STOPPED'].includes(row.status) &&
  !!row.sessionId &&
  !!row.assessmentId;

export function productStageSnapshot(
  session: StudioSession,
  sourceJobStatus: string | null,
  renders: RenderManifest[],
  state: { assessmentId?: string | null; reviewApplied?: boolean; scriptMaterialized?: boolean; sourceOnlyDraft?: boolean } = {},
): Pick<
  ProductPipelineJob,
  'stages' | 'nextStage' | 'latestRenderJobId' | 'warnings'
> {
  const selected = session.items
      .filter((item) => item.selected)
      .sort((a, b) => a.order - b.order),
    sourceReady = session.items.some((item) => item.inclusion === 'TARGET'),
    sourceFailed = sourceJobStatus === 'FAILED' || session.status === 'ERROR',
    voiceReady =
      selected.length > 0 && selected.every((item) => currentAudio(session, item.id)),
    scriptReady =
      (!!state.sourceOnlyDraft ||
        (!!state.scriptMaterialized && !!session.project.editorialPlan)) &&
      selected.length > 0 &&
      selected.every((item) => item.spokenText.trim()),
    timelineReady =
      !!session.project.timeline &&
      session.project.timeline.scenes.length === selected.length,
    completedRenders = renders
      .filter((render) => render.status === 'COMPLETED')
      .sort((a, b) => b.completedAt!.localeCompare(a.completedAt!)),
    result = {} as ProductPipelineJob['stages'];

  result.SOURCE = sourceFailed
    ? {
        status: 'FAILED',
        reason: 'Collection failed; preserved errors are available in Source.',
        evidence: session.errors,
      }
    : sourceReady
      ? {
          status: 'COMPLETED',
          reason: 'Canonical target was materialized in this project.',
          evidence: [
            `${session.items.length} source cards`,
            `${session.items.filter((item) => item.inclusion === 'EXPLICIT_CONTEXT').length} observed contexts`,
          ],
        }
      : sourceJobStatus && ['QUEUED', 'RUNNING'].includes(sourceJobStatus)
        ? {
            status: 'RUNNING',
            reason: 'The existing bounded Source collector is running.',
            evidence: sourceJobStatus ? [sourceJobStatus] : [],
          }
        : {
            status: 'NOT_STARTED',
            reason: 'Explicit collection has not completed.',
            evidence: [],
          };
  result.AI_QUALITY = state.assessmentId
    ? {
        status: 'COMPLETED',
        reason: 'A persisted AI assessment is linked to this exact collection.',
        evidence: [state.assessmentId],
      }
    : sourceReady
    ? {
        status: 'WAITING_USER',
        reason:
          'AI evaluation is explicit and budgeted. It is never started by opening or resuming this pipeline.',
        evidence: ['Rule-based Source Quality remains available without inference.'],
      }
    : {
        status: 'NOT_STARTED',
        reason: 'Source is required first.',
        evidence: [],
      };
  result.HUMAN_REVIEW = state.reviewApplied
    ? {
        status: 'COMPLETED',
        reason: 'An explicit ACCEPT review revision was applied to this DRAFT project.',
        evidence: [`${selected.length}/${session.items.length} selected`],
      }
    : state.sourceOnlyDraft
    ? {
        status: 'READY',
        reason:
          'Verified source-only material was selected automatically for this DRAFT. This is not USER_APPROVED or publishing approval.',
        evidence: [`${selected.length}/${session.items.length} selected`],
      }
    : sourceReady
    ? {
        status: 'WAITING_USER',
        reason:
          'Review root and observed/verified evidence, then select only material allowed in the DRAFT.',
        evidence: [
          `${selected.length}/${session.items.length} selected`,
          'Selection does not grant rights or publication approval.',
        ],
      }
    : {
        status: 'NOT_STARTED',
        reason: 'Source is required first.',
        evidence: [],
      };
  result.SCRIPT = scriptReady
    ? {
        status: 'READY',
        reason: 'The reviewed AI/editorial DRAFT is materialized as editable scenes in this project.',
        evidence: [`${selected.length} narration scenes`],
      }
    : {
        status: selected.length ? 'WAITING_USER' : 'NOT_STARTED',
        reason: selected.length
          ? 'Review and save narration for every selected scene.'
          : 'Select source material first.',
        evidence: [],
      };
  result.VOICE = voiceReady
    ? {
        status: 'COMPLETED',
        reason: 'Every selected scene has a current measured DRAFT audio asset.',
        evidence: selected.map((item) => item.id),
      }
    : {
        status: scriptReady ? 'WAITING_USER' : 'NOT_STARTED',
        reason: scriptReady
          ? 'Generate DRAFT audio explicitly in the existing Voice workspace.'
          : 'A saved Script is required first.',
        evidence: [],
      };
  result.EDITOR = timelineReady
    ? {
        status: 'COMPLETED',
        reason: 'The existing timeline engine has a saved scene for every selection.',
        evidence: [
          `${session.project.timeline!.totalFrames} frames`,
          `${session.project.timeline!.fps} FPS`,
        ],
      }
    : {
        status: voiceReady ? 'WAITING_USER' : 'NOT_STARTED',
        reason: voiceReady
          ? 'Prepare and review the existing Editor timeline.'
          : 'Current measured voice assets are required.',
        evidence: [],
      };
  result.MP4 = completedRenders.length
    ? {
        status: 'COMPLETED',
        reason: 'At least one real MP4 completed for this project.',
        evidence: completedRenders.map(
          (render) =>
            `${render.jobId}: ${render.expectedDurationSeconds.toFixed(3)}s ${render.width}x${render.height}`,
        ),
      }
    : {
        status: timelineReady ? 'WAITING_USER' : 'NOT_STARTED',
        reason: timelineReady
          ? 'Run an explicit DRAFT render in MP4 Output.'
          : 'A prepared timeline is required.',
        evidence: [],
      };
  const nextStage = stages.find((stage) =>
    ['NOT_STARTED', 'RUNNING', 'WAITING_USER', 'FAILED'].includes(result[stage].status),
  ) ?? null;
  return {
    stages: result,
    nextStage,
    latestRenderJobId: completedRenders[0]?.jobId ?? null,
    warnings: [
      'Observed context remains unverified unless parent evidence says otherwise.',
      'DRAFT audio and MP4 do not grant content rights or publishing approval.',
      ...(session.errors || []),
    ],
  };
}

export function activeTtsRecovery(batch: AutonomousProductBatch) {
  return batch.ttsAdmissionContinuation??batch.ttsTimeoutRecovery??batch.ttsWait;
}

export function matchesInterruptedReading(item:StudioSession['items'][number],expected:string){
  if(prepareTtsInput(item.spokenText,item.pronunciationOverrides).ttsInputHash===expected)return true;
  const previous=item.automaticNormalization;
  if(!previous?.normalizationVersion?.includes(' / vi-social-speech/3.4 / ')||
    previous.ttsInputHash!==expected||previous.outputHash!==createHash('sha256').update(item.spokenText).digest('hex')||
    Object.keys(item.pronunciationOverrides??{}).length)return false;
  // Reproduce the old, rejected spelling solely for proof. Only a grounded
  // occurrence whose projected narration is clear may replace a failed input.
  const readings=corroboratedReadings([item]);
  if(!readings.length||!draftSpeechEligibility(item.spokenText,contextualOverrides(item)).eligible)return false;
  return matchesHistoricalSpelling(item.spokenText,readings,expected);
}

export function speechReady(text:string){
  const projected=offlineNormalize({id:'preview',revision:0,spokenText:text,originalText:text}).proposedSpokenText;
  const item={id:'preview',spokenText:projected,originalText:text,sourceReference:{entityId:'preview',entityType:'POST' as const}};
  return !!projected&&draftSpeechEligibility(projected,contextualOverrides(item)).eligible;
}

export function pronunciationAlternative(session: StudioSession, root: DurationSource, replies: DurationSource[], speed: number) {
  const items=new Map(session.items.map(item=>[canonicalPost(item.sourceUrl)?.id,item]));
  const clean=(source:DurationSource)=>{
    const item=items.get(source.id);
    if(!item||item.displayText!==source.text||
      (item.sourceReference.entityType==='COMMENT'&&classifyReplyPromotion(item.displayText)==='ADVERTISEMENT'))return false;
    const proposed=offlineNormalize(item).proposedSpokenText;
    return !!proposed&&draftSpeechEligibility(proposed,contextualOverrides({...item,spokenText:proposed})).eligible;
  };
  if(!clean(root))return null;
  const measured=(source:DurationSource)=>({
    ...source,measuredSeconds:currentNarration(session,items.get(source.id))?.durationMs/1000||undefined,
  });
  // One selection is committed. Inspect at most three ranked verified subsets.
  for(const plan of durationPlans(measured(root),replies.filter(clean).map(measured),speed,true).slice(0,3)){
    const ids=[root.id,...plan.ids];
    const selected=new Set(ids);
    if(session.items.filter(item=>item.selected).length===ids.length&&
      session.items.filter(item=>item.selected).every(item=>selected.has(canonicalPost(item.sourceUrl)?.id)))continue;
    const projected={...session,items:session.items.map(item=>({...item,selected:selected.has(canonicalPost(item.sourceUrl)?.id)}))};
    if(!sourceBlockers(projected).length)return ids;
  }
  return null;
}

@Injectable()
export class ProductPipelineService {
  private root = path.join(
    process.env.STUDIO_DATA_ROOT
      ? path.resolve(process.env.STUDIO_DATA_ROOT)
      : path.resolve(process.cwd(), '.studio-data'),
    'product-jobs',
  );
  private autoRunning = new Set<string>();
  private autoAdmission: Promise<unknown> = Promise.resolve();
  private durableEpoch = 0;
  private autoWrites: Promise<unknown> = Promise.resolve();
  private serializeAuto<T>(work: () => Promise<T>) {
    const result = this.autoAdmission.then(work);
    this.autoAdmission = result.catch(() => undefined);
    return result;
  }
  hasActiveAuto() { return this.autoRunning.size !== 0; }
  private automaticDiscoveryProvider() {
    return this.quality?.engine?.providerId??'THREADS_PUBLIC_BROWSER';
  }
  private requirePinnedDiscovery(job:AutonomousProductBatch) {
    if((job.discoveryProvider??'THREADS_PUBLIC_BROWSER')!==this.automaticDiscoveryProvider())
      throw new ConflictException('QUALITY_DISCOVERY_PROVIDER_CONFLICT');
  }
  private authoredAcceptanceSource() {
    return this.quality?.engine?.providerId==='SYNTHETIC' &&
      process.env.STUDIO_DATA04_LIVE_ENABLED==='0' &&
      process.env.STUDIO_DATA_QUALITY_LIVE_ENABLED==='0' &&
      process.env.STUDIO_PRODUCT_AUTOMATION_LIVE_ENABLED==='0' && !!process.env.STUDIO_DATA_ROOT;
  }
  productionLiveAuthorized() {
    if(this.authoredAcceptanceSource())return true;
    return ['STUDIO_PRODUCT_AUTOMATION_LIVE_ENABLED','STUDIO_DATA_QUALITY_LIVE_ENABLED','STUDIO_DATA04_LIVE_ENABLED']
      .every(key => process.env[key] === '1') && this.quality?.collectionEnabled?.()!==false;
  }
  authorizedContentFeeds() {
    return this.quality?.engine?.authorizedFeeds ?? [];
  }
  authorizedContentSearch() {
    return this.quality?.engine?.authorizedSearch===true;
  }
  private requireContentSource(dispatch?:AutomaticDispatch) {
    if(dispatch?.feedUrl ? !this.authorizedContentFeeds().includes(dispatch.feedUrl) : dispatch?.contentFirst&&!this.authorizedContentSearch())
      throw new ConflictException('CONTENT_FIRST_AUTHORIZED_SOURCE_REQUIRED');
  }
  aiAvailability(now = new Date()) {
    return this.ai?.provider?.availability?.(now) ?? null;
  }
  aiBudgetBlocker(dayKey:string) {
    return this.ai?.provider?.budgetBlocker?.(dayKey)??null;
  }

  constructor(
    readonly studio: StudioService,
    readonly conversations: ConversationStudioService,
    readonly ai: AiContentStudioService,
    readonly editorial: EditorialStudioService,
    @Optional() readonly quality?: ContentQualityService,
    @Optional() readonly automationStore?: AutomationStore,
  ) {}
  private file(id: string) {
    if (!/^[a-f0-9-]{36}$/.test(id))
      throw new BadRequestException('Invalid product job ID');
    return path.join(this.root, id + '.json');
  }
  private async save(job: ProductPipelineJob) {
    await fs.mkdir(this.root, { recursive: true });
    const tmp = this.file(job.id) + '.tmp';
    await fs.writeFile(tmp, JSON.stringify(job, null, 2));
    await replaceFile(tmp, this.file(job.id));
    return job;
  }
  private autoRoot() {
    return path.join(this.root, 'autonomous');
  }
  private autoFile(id: string) {
    if (!/^[a-f0-9-]{36}$/.test(id))
      throw new BadRequestException('Invalid autonomous batch ID');
    return path.join(this.autoRoot(), id + '.json');
  }
  private async saveAuto(job: AutonomousProductBatch, clearCancellation = false) {
    const write = this.autoWrites.then(async () => {
      job.updatedAt = new Date().toISOString();
      await fs.mkdir(this.autoRoot(), { recursive: true });
      const file = this.autoFile(job.id), tmp = file + '.tmp';
      const previous = await fs.readFile(file, 'utf8').catch(error => {
        if (error.code === 'ENOENT') return null;
        throw error;
      });
      const old = previous ? JSON.parse(previous) as AutonomousProductBatch : null;
      if (old?.cancelRequested && !clearCancellation) job.cancelRequested = true;
      if(!old||old.stage!==job.stage||old.status!==job.status)
        job.stageEvents=[...(old?.stageEvents??[]),{at:job.updatedAt,stage:job.stage,status:job.status}];
      await fs.writeFile(tmp, JSON.stringify(job, null, 2));
      await replaceFile(tmp, file);
      this.durableEpoch++;
      return job;
    });
    this.autoWrites = write.catch(() => undefined);
    return write;
  }

  // Publish only durable checkpoints. Queue admission precedes the atomic rename.
  get checkpointEpoch() { return this.durableEpoch; }
  async getAuto(id: string, diagnostics = true) {
    const job = JSON.parse(
      await fs.readFile(this.autoFile(id), 'utf8').catch(() => {
        throw new BadRequestException('Unknown autonomous batch');
      }),
    ) as AutonomousProductBatch;
    // Historical batch files remain immutable evidence. Enrich only the API
    // view when an older executor stopped before copying discovery diagnostics.
    if (diagnostics && !job.errors.length && job.discoveryRunId && this.quality) {
      const run = await this.quality.engine.get(job.discoveryRunId).catch(() => null);
      if (run) job.errors = autonomousDiscoveryErrors(run);
    }
    return job;
  }
  async listAuto(diagnostics = true) {
    const rows: AutonomousProductBatch[] = [];
    for (const name of await fs.readdir(this.autoRoot()).catch(() => []))
      if (/^[a-f0-9-]{36}\.json$/.test(name))
        rows.push(await this.getAuto(name.slice(0, -5),diagnostics));
    return rows.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }
  startAuto(body: any, dispatch?: AutomaticDispatch) {
    return this.serializeAuto(async () => {
      if (body?.confirmLive !== true || !this.productionLiveAuthorized())
        throw new BadRequestException('AUTONOMOUS_LIVE_APPROVAL_REQUIRED');
      const scoped=process.env.STUDIO_AUTOMATION_COLLECTION_BATCH;
      if (scoped && (!dispatch?.recovery?.continuation || dispatch.recovery.batchId!==scoped))
        throw new ConflictException('SAVED_COLLECTION_SCOPE_MISMATCH');
      if (process.env.STUDIO_AUTOMATION_ENABLED==='1'&&!dispatch)throw new ConflictException('USE_AUTOMATION_SCHEDULER');
      if (!this.quality) throw new BadRequestException('AUTONOMOUS_DISCOVERY_UNAVAILABLE');
      this.requireContentSource(dispatch);
      const request = autonomousProductRequest(body, dispatch?.discoveryKeyword,dispatch?.feedUrl);
      const dispatchRequestId: string | undefined = body.requestId;
      if (dispatchRequestId !== undefined &&
          (typeof dispatchRequestId !== 'string' || !/^[\w-]{1,100}$/.test(dispatchRequestId)))
        throw new BadRequestException('INVALID_DISPATCH_REQUEST_ID');
      if (dispatch && (!dispatchRequestId || !isOperatorRenderPreset(dispatch.preset)))
        throw new BadRequestException('INVALID_AUTOMATION_DISPATCH');
      const requestKey = createHash('sha256').update(JSON.stringify(dispatchRequestId === undefined
        ? { version: 'product-auto-batch/1', request }
        : { version: 'product-auto-dispatch/1', request, dispatchRequestId, dispatch })).digest('hex');
      const old = (await this.listAuto()).find(row => dispatchRequestId === undefined
        ? row.requestKey === requestKey : row.dispatchRequestId === dispatchRequestId);
      if (old) {
        if (old.requestKey !== requestKey) throw new ConflictException('AUTOMATION_REQUEST_ID_CONFLICT');
        return old;
      }
      const availability = this.aiAvailability();
      if (availability && !dispatch?.recovery?.cacheOnly) throw new ConflictException(availability.code);
      if (this.hasActiveAuto() || this.studio.hasHeavyWorker()) throw new ConflictException('RESOURCE_BLOCKED');
      const now = new Date().toISOString();
      const job: AutonomousProductBatch = {
        schemaVersion: 'product-auto-batch/1', id: randomUUID(), requestKey, request,
        dispatchRequestId, dispatch, status: 'QUEUED', stage: 'DISCOVERING',
        discoveryRunId: null, discoveryProvider: this.automaticDiscoveryProvider(), results: [], errors: [], cancelRequested: false,
        startedAt: null, completedAt: null, createdAt: now, updatedAt: now,
      };
      await this.saveAuto(job);
      this.scheduleAuto(job.id);
      return job;
    });
  }
  private scheduleAuto(id: string) {
    this.autoRunning.add(id);
    setImmediate(() => void this.executeAuto(id).catch(() => undefined));
  }
  cancelAuto(id: string) {
    return this.serializeAuto(async () => {
      const job = await this.getAuto(id);
      if(job.dispatch)throw new ConflictException('USE_AUTOMATION_SCHEDULER');
      if (['QUEUED', 'RUNNING'].includes(job.status)) {
        // Queue behind checkpoint writes and update only the cancellation bit.
        const write = this.autoWrites.then(async () => {
          const current = await this.getAuto(id);
          current.cancelRequested = true;
          const file = this.autoFile(id);
          await fs.writeFile(file + '.tmp', JSON.stringify(current, null, 2));
          await replaceFile(file + '.tmp', file);
          this.durableEpoch++;
          return current;
        });
        this.autoWrites = write.catch(() => undefined);
        return write;
      }
      return job;
    });
  }
  resumeAuto(id: string, scheduled=false) {
    return this.serializeAuto(async () => {
      const job = await this.getAuto(id);
      if (job.dispatch&&!scheduled)throw new ConflictException('USE_AUTOMATION_SCHEDULER');
      if (this.autoRunning.has(id) || job.status === 'COMPLETED') return job;
      // Reconciliation may have taken its snapshot before a durable terminal write.
      if(scheduled&&!['QUEUED','RUNNING'].includes(job.status))return job;
      // An interrupted browser check has no durable cleanup acknowledgement.
      // Seal it before retry admission or any external call, even if the source has since expired.
      if (job.sourceRecheck?.status==='STARTED') {
        job.sourceRecheck.status='FAILED';
        job.sourceRecheck.reason='SAVED_SOURCE_RECHECK_INTERRUPTED';
        job.browserInfrastructure={failureCode:'CONVERSATION_BROWSER_CLEANUP_UNVERIFIED',
          cleanupVerified:false,diagnosticReference:snapshotHash(job.sourceRecheck)};
        job.status='BLOCKED';
        job.completedAt=new Date().toISOString();
        job.errors.push(job.browserInfrastructure.failureCode);
        await this.saveAuto(job);
        return job;
      }
      if (scheduled&&(job.restartAttempts??0)>=1)throw new ConflictException('AUTOMATION_ATTEMPT_LIMIT');
      if (scheduled)job.restartAttempts=(job.restartAttempts??0)+1;
      const editorialResume=process.env.STUDIO_AUTOMATION_EDITORIAL_RESUME_BATCH===id&&
        job.results.some(row=>row.editorialRecovery?.outcome==='QUEUED'&&row.sourceUrl===job.resumeCandidateUrl);
      if(!editorialResume&&!job.dispatch?.recovery)this.requirePinnedDiscovery(job);
      if ((!this.productionLiveAuthorized()&&!editorialResume) || job.status === 'BLOCKED')
        throw new BadRequestException('A new LIVE authorization is required');
      if (this.hasActiveAuto() || this.studio.hasHeavyWorker()) throw new ConflictException('RESOURCE_BLOCKED');
      const partition = partitionAutomaticResumeResults(job.results);
      if (!editorialResume&&partition.retryable.length) {
        job.priorResults = [...(job.priorResults || []), {
          resumedAt: new Date().toISOString(), reason: 'POLICY_REEVALUATION_NO_SIDE_EFFECTS', results: partition.retryable,
        }];
        job.results = partition.retained;
      }
      job.cancelRequested = false;
      job.status = 'QUEUED';
      job.completedAt = null;
      await this.saveAuto(job, true);
      this.scheduleAuto(id);
      return job;
    });
  }
  finalizeInterruptedCancellation(id:string) {
    return this.serializeAuto(async()=>{
      const batch=await this.getAuto(id);
      if(!this.hasActiveAuto()&&batch.cancelRequested&&['QUEUED','RUNNING'].includes(batch.status)){
        batch.status='CANCELLED';batch.completedAt=new Date().toISOString();
        await this.saveAuto(batch);
      }
    });
  }
  savedSpeechRecoveryCandidate(batch:AutonomousProductBatch,row:AutonomousVideoResult) {
    const session=process.env.STUDIO_AUTOMATION_DRAFT_SPEECH_SESSION;
    return !!session&&process.env.STUDIO_AUTOMATION_EDITORIAL_RESUME_BATCH===batch.id&&row.sessionId===session&&
      !row.renderJobId&&!!row.collectionId&&!!row.assessmentId&&row.checkpoint==='DRAFT'&&!row.editorialRecovery&&
      (row.status==='WAITING_HUMAN'&&row.warnings[0]==='PRONUNCIATION_REVIEW_REQUIRED'||
       row.status==='TTS_FAILED'&&row.warnings.some(warning=>warning.startsWith('REVIEW_NUMBER_CONTEXT:')));
  }
  savedMediaRecoveryCandidate(batch:AutonomousProductBatch,row:AutonomousVideoResult) {
    const session=process.env.STUDIO_AUTOMATION_DRAFT_MEDIA_SESSION;
    if(!session||process.env.STUDIO_AUTOMATION_EDITORIAL_RESUME_BATCH!==batch.id||row.sessionId!==session||
      !row.collectionId||!row.assessmentId||row.editorialRecovery?.mediaRecovery||row.renderMediaRecovery)return false;
    if(row.renderJobId)return row.checkpoint==='RENDER_SUBMITTED'&&['WAITING_HUMAN','RENDER_FAILED'].includes(row.status)&&
      row.warnings.some(warning=>warning.endsWith('RENDER_PRESET_UNSUPPORTED: UNCONFIRMED_STATIC_IMAGE'));
    return row.checkpoint==='DRAFT'&&['TTS_FAILED','RENDER_FAILED'].includes(row.status)&&
      row.warnings.some(warning=>warning.startsWith('LOCAL_MEDIA_REQUIRED'));
  }
  resumeReviewed(id:string,sourceUrl:string,approved:boolean,choice?:AutonomousVideoResult['reviewedChoice'],editorialAuthorization?:{aiBatchLimit:number;reviewId:string|null;humanRequestId?:string;speechRecovery?:true;mediaRecovery?:true}) {
    return this.serializeAuto(async()=>{
      const editorialResume=editorialAuthorization!==undefined&&process.env.STUDIO_AUTOMATION_EDITORIAL_RESUME_BATCH===id;
      if((!this.productionLiveAuthorized()&&!editorialResume)||this.hasActiveAuto()||this.studio.hasHeavyWorker())
        throw new ConflictException('RESOURCE_BLOCKED');
      const batch=await this.getAuto(id);
      const row=batch.results.find(x=>x.sourceUrl===sourceUrl&&(editorialAuthorization?.mediaRecovery?this.savedMediaRecoveryCandidate(batch,x):editorialAuthorization?.speechRecovery?this.savedSpeechRecoveryCandidate(batch,x):x.status==='WAITING_HUMAN'));
      if(!row)return;
      if(editorialResume){
        const previous=row.editorialRecovery;
        const newHumanReading=previous?.outcome==='REVIEW_REQUIRED'&&editorialAuthorization.humanRequestId&&
          previous.humanRequestId!==editorialAuthorization.humanRequestId;
        if(approved||choice||(previous&&!newHumanReading&&!editorialAuthorization.mediaRecovery)||!row.collectionId||!row.assessmentId||!row.sessionId||
          (!editorialAuthorization.speechRecovery&&!editorialAuthorization.mediaRecovery&&row.warnings[0]!=='PRONUNCIATION_REVIEW_REQUIRED')||
          (row.renderJobId&&!editorialAuthorization.mediaRecovery))
          throw new ConflictException('SAVED_EDITORIAL_RECOVERY_INELIGIBLE');
        if(editorialAuthorization.mediaRecovery){
          const session=await this.studio.load(row.sessionId);
          if(row.renderJobId){
            const failedJobId=row.renderJobId;
            const audioHashes=await this.verifyMediaRecoverySnapshot(batch,row,session,failedJobId);
            row.renderMediaRecovery={failedJobId,audioHashes,priorWarnings:[...row.warnings]};
            row.warnings=row.warnings.filter(warning=>!warning.endsWith('RENDER_PRESET_UNSUPPORTED: UNCONFIRMED_STATIC_IMAGE'));
            row.renderJobId=null;
            row.checkpoint='PREPARED';
          }else{
            const assets=await this.requireNarration(session);
            for(const asset of assets)await this.studio.verifyProductionAudio(session.id,asset);
          }
          if(previous)row.priorEditorialRecovery=structuredClone(previous);
        }
        row.editorialRecovery={version:EVALUATION_VERSION,originalSourceIds:[...row.selectedSourceIds],
          rejected:[],outcome:'QUEUED',...editorialAuthorization};
      }
      if(approved&&row.warnings[0]!=='REVIEW_BEFORE_RENDER')throw new BadRequestException('REVIEW_CANNOT_BYPASS_BLOCKER');
      if(choice)row.reviewedChoice=choice;
      if(!approved&&row.sessionId&&!row.renderMediaRecovery)row.checkpoint='DRAFT';
      row.status='QUALITY_FAILED';
      batch.resumeCandidateUrl=sourceUrl;
      batch.status='QUEUED';batch.completedAt=null;
      await this.saveAuto(batch);
      this.scheduleAuto(id);
    });
  }
  private async checkAuto(batch: AutonomousProductBatch) {
    if ((await this.getAuto(batch.id)).cancelRequested) throw Error('AUTONOMOUS_CANCELLED');
  }
  async start(value: unknown) {
    const sourceUrl = threadsUrl(value),
      requestKey = createHash('sha256')
        .update('product-pipeline/1\n' + sourceUrl)
        .digest('hex');
    for (const name of await fs.readdir(this.root).catch(() => [])) {
      if (!/^[a-f0-9-]{36}\.json$/.test(name)) continue;
      const old: ProductPipelineJob = JSON.parse(
        await fs.readFile(path.join(this.root, name), 'utf8'),
      );
      if (old.requestKey === requestKey) return this.get(old.id);
    }
    const session = await this.studio.create(),
      now = new Date().toISOString(),
      base = productStageSnapshot(session, null, []),
      job: ProductPipelineJob = {
        schemaVersion: 'product-pipeline/1',
        id: randomUUID(),
        requestKey,
        sourceUrl,
        sessionId: session.id,
        createdAt: now,
        updatedAt: now,
        sourceJobId: null,
        collectionId: null,
        assessmentId: null,
        appliedReviewRevision: null,
        editorialPlanId: null,
        scriptProposalId: null,
        scriptReviewRevision: null,
        ...base,
      };
    await this.save(job);
    const sourceJob = await this.studio.startJob(session.id, {
      operation: 'fetch',
      input: {
        revision: session.revision,
        scope: 'WITH_CONTEXT',
        urls: [sourceUrl],
      },
    });
    job.sourceJobId = sourceJob.jobId;
    job.updatedAt = new Date().toISOString();
    return this.save(job);
  }
  async get(id: string) {
    const job: ProductPipelineJob = JSON.parse(
        await fs.readFile(this.file(id), 'utf8').catch(() => {
          throw new BadRequestException('Unknown product job');
        }),
      ),
      session = await this.studio.load(job.sessionId),
      sourceJob = job.sourceJobId
        ? await this.studio.jobs.load(job.sourceJobId)
        : null,
      sourceReady = session.items.some((item) => item.inclusion === 'TARGET');
    if (sourceReady && !job.collectionId) {
      const attempt = session.attempts?.find(
        (row) => row.matchedTargetId && row.records.length,
      );
      if (attempt) {
        const run = await this.conversations.engine.importObservedCapture(
          attempt,
          `product-${job.id}`,
        );
        job.collectionId = run.results[0]?.collectionId ?? null;
      }
    }
    if (job.collectionId) {
      const assessments = await this.ai.evaluator.list();
      const matching = assessments
        .filter((row: any) => row.collectionId === job.collectionId)
        .sort((a: any, b: any) => b.createdAt.localeCompare(a.createdAt));
      job.assessmentId = matching[0]?.id ?? null;
    }
    const snapshot = productStageSnapshot(
        session,
        sourceJob?.status ?? null,
        await this.studio.renders.list(session.id),
        {
          assessmentId: job.assessmentId,
          reviewApplied: job.appliedReviewRevision !== null,
          scriptMaterialized:
            !!job.editorialPlanId &&
            !!job.scriptProposalId &&
            job.scriptReviewRevision !== null,
          sourceOnlyDraft: job.automaticDraftSelection === true,
        },
      );
    Object.assign(job, snapshot, { updatedAt: new Date().toISOString() });
    return this.save(job);
  }
  async applyReview(id: string, revision: number) {
    const job: ProductPipelineJob = JSON.parse(
      await fs.readFile(this.file(id), 'utf8').catch(() => {
        throw new BadRequestException('Unknown product job');
      }),
    );
    if (!job.collectionId)
      throw new BadRequestException('Collect and sync Source before review');
    const review = await this.conversations.engine.review(job.collectionId);
    if (review.revision !== revision || review.decision !== 'ACCEPT')
      throw new BadRequestException('An exact ACCEPT review revision is required');
    const session = await this.studio.load(job.sessionId),
      selectedUrls = new Set(review.selectedObservedUrls || []),
      selectedIds = new Set(review.selectedReplyIds);
    const saved = await this.studio.mutate(job.sessionId, {
      revision: session.revision,
      title: session.title,
      items: session.items.map((item) => ({
        id: item.id,
        selected:
          item.inclusion === 'TARGET' ||
          selectedUrls.has(item.sourceUrl) ||
          selectedIds.has(item.sourceId || ''),
        displayText: item.displayText,
        spokenText: item.spokenText,
        metadata: item.metadata,
        pronunciationOverrides: item.pronunciationOverrides,
      })),
    });
    job.appliedReviewRevision = review.revision;
    job.updatedAt = new Date().toISOString();
    await this.save(job);
    return { job: await this.get(job.id), session: saved };
  }
  async materializeScript(
    id: string,
    body: { proposalId?: unknown; reviewRevision?: unknown; sessionRevision?: unknown },
  ) {
    const job: ProductPipelineJob = JSON.parse(
      await fs.readFile(this.file(id), 'utf8').catch(() => {
        throw new BadRequestException('Unknown product job');
      }),
    );
    if (!job.collectionId || job.appliedReviewRevision === null)
      throw new BadRequestException('Apply an accepted conversation review first');
    if (
      typeof body?.proposalId !== 'string' ||
      !/^[a-f0-9]{64}$/.test(body.proposalId) ||
      !Number.isInteger(body.reviewRevision) ||
      !Number.isInteger(body.sessionRevision)
    )
      throw new BadRequestException('Invalid Script DRAFT materialization request');
    const conversationReview = await this.conversations.engine.review(job.collectionId);
    if (
      conversationReview.decision !== 'ACCEPT' ||
      conversationReview.revision !== job.appliedReviewRevision
    )
      throw new BadRequestException('Conversation review changed; apply it again');
    const proposal = await this.ai.agent.proposal(body.proposalId);
    const scriptReview = await this.ai.agent.review(body.proposalId);
    if (!scriptReview || scriptReview.revision !== body.reviewRevision)
      throw new BadRequestException('Save and reopen the exact Script review revision');
    if (job.assessmentId && proposal.assessmentId !== job.assessmentId)
      throw new BadRequestException('Script proposal belongs to another assessment');
    if (
      job.scriptProposalId === proposal.id &&
      job.scriptReviewRevision === scriptReview.revision &&
      job.editorialPlanId
    )
      return {
        job: await this.get(job.id),
        plan: await this.editorial.engine.get(job.editorialPlanId),
        session: await this.studio.load(job.sessionId),
      };
    const record = await this.conversations.engine.collection(job.collectionId);
    const observed = observedContextViews(record.collection);
    const selectedSourceIds = new Set<string>([
      record.collection.root.id,
      ...conversationReview.selectedReplyIds,
      ...observed
        .filter((row) => (conversationReview.selectedObservedUrls || []).includes(row.url))
        .map((row) => row.id),
    ]);
    for (const section of scriptReview.sections)
      if (
        section.kind !== 'COMMENTARY' &&
        section.sourceIds.some((sourceId) => !selectedSourceIds.has(sourceId))
      )
        throw new BadRequestException(
          'AI Script cites source material outside the persisted editorial review',
        );
    let plan = (await this.editorial.engine.list()).find(
      (row) =>
        row.collectionId === job.collectionId &&
        row.selectionRevision === conversationReview.revision,
    );
    if (!plan)
      plan = await this.editorial.create({
        collectionId: job.collectionId,
        selectionRevision: conversationReview.revision,
        selectionConfirmed: true,
        requestId: `product-${job.id}-${conversationReview.revision}`,
        style: 'SERIOUS',
      });
    const sourceDrafts = new Map<string, typeof scriptReview.sections>();
    const commentary: typeof scriptReview.sections = [];
    for (const section of scriptReview.sections) {
      if (section.kind === 'COMMENTARY') commentary.push(section);
      else
        for (const sourceId of section.sourceIds)
          sourceDrafts.set(sourceId, [
            ...(sourceDrafts.get(sourceId) || []),
            section,
          ]);
    }
    const isConclusion = (section: (typeof scriptReview.sections)[number]) =>
      /(conclusion|resolution|kết luận|kết thúc)/iu.test(section.purpose);
    const conclusion = commentary.filter(isConclusion);
    const analysis = commentary.filter((row) => !isConclusion(row));
    const sections: EditorialSection[] = plan.sections.map((section) => {
      if (section.stage === 'HOOK')
        return {
          ...section,
          displayText: scriptReview!.hook,
          narrationText: scriptReview!.hook,
        };
      if (section.stage === 'COMMENTARY' || section.stage === 'RESOLUTION') {
        const rows = section.stage === 'RESOLUTION' ? conclusion : analysis;
        const text = rows.map((row) => row.text.trim()).filter(Boolean).join('\n\n');
        return { ...section, displayText: text, narrationText: text };
      }
      const rows = section.sourceId ? sourceDrafts.get(section.sourceId) || [] : [];
      if (!rows.length) return section;
      const text = rows.map((row) => row.text.trim()).filter(Boolean).join('\n\n');
      const exactQuote = rows.length === 1 && rows[0].kind === 'QUOTE' && text === section.originalText;
      return {
        ...section,
        kind: exactQuote ? ('QUOTE' as const) : ('PARAPHRASE' as const),
        displayText: text,
        narrationText: text,
      };
    });
    plan = await this.editorial.save(plan.id, {
      revision: plan.revision,
      sections,
    });
    const session = await this.studio.applyEditorialDraft(
      job.sessionId,
      body.sessionRevision as number,
      plan,
    );
    job.editorialPlanId = plan.id;
    job.scriptProposalId = proposal.id;
    job.scriptReviewRevision = scriptReview.revision;
    job.updatedAt = new Date().toISOString();
    await this.save(job);
    return { job: await this.get(job.id), plan, session };
  }
  private async registerAutomaticDraft(
    sourceUrl: string,
    session: StudioSession,
    collectionId: string,
    assessmentId: string,
  ) {
    const now = new Date().toISOString(),
      id = randomUUID(),
      snapshot = productStageSnapshot(session, null, [], {
        assessmentId,
        sourceOnlyDraft: true,
      }),
      job: ProductPipelineJob = {
        schemaVersion: 'product-pipeline/1',
        id,
        requestKey: createHash('sha256')
          .update(`product-auto-draft/1\n${collectionId}`)
          .digest('hex'),
        sourceUrl,
        sessionId: session.id,
        createdAt: now,
        updatedAt: now,
        sourceJobId: null,
        collectionId,
        assessmentId,
        appliedReviewRevision: null,
        editorialPlanId: null,
        scriptProposalId: null,
        scriptReviewRevision: null,
        automaticDraftSelection: true,
        ...snapshot,
      };
    return this.save(job);
  }
  async waitStudioJob(jobId: string, deadlineMs: number) {
    while (Date.now() < deadlineMs) {
      const job = await this.studio.jobs.load(jobId);
      if (!['QUEUED', 'RUNNING'].includes(job.status)) return job;
      await new Promise((resolve) => setTimeout(resolve, 1000));
    }
    throw Error('AUTONOMOUS_STAGE_TIMEOUT');
  }
  async renderPreparedDraft(session: StudioSession, preset: OperatorRenderPreset, requestId: string) {
    const prior = await this.studio.jobs.findRequest(session.id, 'operator:automation-render', requestId);
    if (prior) return prior;
    return this.studio.jobs.submit(session.id, 'operator:automation-render', {
      requestId, revision: session.revision, preset,
    }, (tick, jobId) => this.studio.runOperatorDraft(session.id, session.revision, requestId, tick, jobId, preset,
      async (current, props) => {
        assertRenderable(current, props, true);
        if (current.items.some(item=>item.selected&&this.isCommercialReply(item)))
          throw Error('COMMERCIAL_CALL_TO_ACTION');
        if (snapshotHash(current.project.timeline) !== snapshotHash(props.timeline)) throw Error('STALE_REVISION');
        await this.requireNarration(current);
      }, true));
  }

  private isCommercialReply(item: StudioSession['items'][number]) {
    return item.sourceReference?.entityType==='COMMENT'&&classifyReplyPromotion(item.displayText)==='ADVERTISEMENT';
  }

  private async requireNarration(session: StudioSession) {
    const assets = [];
    for (const item of session.items.filter(x => x.selected)) {
      const asset = currentNarration(session, item);
      if (!asset || (await fs.stat(await this.studio.audioFile(session.id, asset.id))).size <= 44)
        throw Error('CURRENT_MEASURED_AUDIO_REQUIRED:' + item.id);
      assets.push(asset);
    }
    return assets;
  }

  private async verifyMediaRecoverySnapshot(batch:AutonomousProductBatch,row:AutonomousVideoResult,
    session:StudioSession,failedJobId:string) {
    const [manifest,job]=await Promise.all([
      this.studio.renders.load(session.id,failedJobId),this.studio.jobs.load(failedJobId),
    ]);
    const sourceId=canonicalPost(row.sourceUrl)?.id;
    const selected=session.items.filter(item=>item.selected);
    const props=(await this.studio.preview(session.id)).request.inputProps;
    if(!sourceId||manifest.jobId!==failedJobId||manifest.sessionId!==session.id||
      manifest.projectId!==session.project.id||manifest.status!=='FAILED'||job.status!=='FAILED'||
      job.sessionId!==session.id||job.operation!=='operator:automation-render'||
      job.operatorRequestId!==automaticRenderRequestId(batch.id,sourceId)||
      manifest.mode!=='DRAFT'||!manifest.requireSparse||manifest.revision!==session.revision||
      job.inputRevision!==session.revision||manifest.preset!==(batch.dispatch?.preset??'1080P60')||
      manifest.frameRange[0]!==0||manifest.frameRange[1]!==manifest.totalFrames-1||
      manifest.error!=='RENDER_FAILED: RENDER_PRESET_UNSUPPORTED: UNCONFIRMED_STATIC_IMAGE'||
      manifest.timelineHash!==snapshotHash(session.project.timeline)||manifest.previewHash!==snapshotHash(props)||
      JSON.stringify(selected.map(item=>canonicalPost(item.sourceUrl)?.id))!==JSON.stringify(row.selectedSourceIds)||
      ['TOO_SHORT','TOO_LONG'].includes(seriousDraftDurationStatus(manifest.expectedDurationSeconds)))
      throw new ConflictException('SAVED_RENDER_MEDIA_RECOVERY_CHECKPOINT_MISMATCH');
    assertRenderable(session,props,true);
    const audioHashes:Record<string,string>={};
    for(const asset of await this.requireNarration(session)){
      await this.studio.verifyProductionAudio(session.id,asset);
      audioHashes[asset.id]=createHash('sha256').update(await fs.readFile(await this.studio.audioFile(session.id,asset.id))).digest('hex');
    }
    return audioHashes;
  }

  private async applyDurationSelection(session: StudioSession, ids: string[]) {
    const sourceId = (item: StudioSession['items'][number]) => canonicalPost(item.sourceUrl)?.id;
    const items=session.items, order=new Map(ids.map((id,index)=>[id,index]));
    if(ids.some(id=>items.filter(item=>sourceId(item)===id).length!==1))throw Error('INVALID_DURATION_SOURCE_SELECTION');
    const selected=items.filter(item=>item.selected).map(sourceId);
    if(JSON.stringify(selected)===JSON.stringify(ids))return session;
    return this.studio.mutate(session.id,{revision:session.revision,title:session.title,
      items:items.slice().sort((a,b)=>(order.get(sourceId(a))??Infinity)-(order.get(sourceId(b))??Infinity))
        .map(item=>({id:item.id,selected:order.has(sourceId(item)),displayText:item.displayText,spokenText:item.spokenText}))});
  }

  savedPronunciationEvidence(row:AutonomousVideoResult,items:StudioSession['items']) {
    const failed=row.pronunciation?.protocolAttempts?.find(value=>value.status==='FAILED'&&value.ledgerId);
    if(!failed||!row.aiLedgerIds?.includes(failed.ledgerId))return undefined;
    const entry=new AiInferenceLedger().events().find(event=>event.ledgerId===failed.ledgerId&&
      event.status==='VALIDATION_FAILED'&&event.sanitizedModelOutput);
    if(!entry)return undefined;
    try{return {ledgerId:entry.ledgerId,validation:replayGroupedPronunciation(entry.sanitizedModelOutput,items)};}
    catch(error){return {ledgerId:entry.ledgerId,error:(error as Error).message};}
  }

  private async resolveDraftPronunciation(batch:AutonomousProductBatch,row:AutonomousVideoResult,session:StudioSession) {
    const items=session.items.filter(item=>item.selected);
    const record=row.pronunciation??={policyVersion:DRAFT_PRONUNCIATION_VERSION};
    const readings = corroboratedReadings(items);
    // Prior machine attempts remain audit evidence. Re-evaluate the current
    // text locally and never treat an old model response as a human decision.
    if(readings.length){
      record.corroborated=readings;
      await this.saveAuto(batch);
    } else return session;
    const patches=items.flatMap(item=>{
      const overrides=scopedMachineOverrides(item,readings);
      return JSON.stringify(overrides)===JSON.stringify(item.pronunciationOverrides??{})?[]:[{id:item.id,pronunciationOverrides:overrides}];
    });
    if(!patches.length)return session;
    // Existing revision lock, invalidation and source preservation apply.
    return this.studio.mutate(session.id,{revision:session.revision,title:session.title,items:session.items.map(item=>({
      id:item.id,selected:item.selected,displayText:item.displayText,spokenText:item.spokenText,
      pronunciationOverrides:patches.find(patch=>patch.id===item.id)?.pronunciationOverrides??item.pronunciationOverrides,
    }))});
  }

  private async continueAutomaticDraft(batch: AutonomousProductBatch, result: AutonomousVideoResult, deadlineAt=Date.now()+(batch.request.maxRunMs??3600000)) {
    if (!result.sessionId) throw Error('AUTONOMOUS_DRAFT_SESSION_MISSING');
    const continuation=batch.ttsAdmissionContinuation;
    const id = result.sessionId, preset = batch.dispatch?.preset ?? '1080P60';
    const sourceId=canonicalPost(result.sourceUrl)?.id;
    if(!sourceId)throw Error('INVALID_SOURCE_PROJECTION');
    const recovery=result.renderMediaRecovery;
    const requestId=recovery?'auto-media-render-'+snapshotHash([batch.id,sourceId,recovery.failedJobId]):
      automaticRenderRequestId(batch.id,sourceId);
    let current = await this.studio.load(id);
    const existing = result.renderJobId
      ? await this.studio.jobs.load(result.renderJobId)
      : await this.studio.jobs.findRequest(id, 'operator:automation-render', requestId);
    if(recovery){
      if(existing&&(existing.sessionId!==id||existing.operatorRequestId!==requestId))
        throw Error('SAVED_RENDER_MEDIA_RECOVERY_JOB_MISMATCH');
      const hashes=await this.verifyMediaRecoverySnapshot(batch,result,current,recovery.failedJobId);
      if(snapshotHash(hashes)!==snapshotHash(recovery.audioHashes))
        throw Error('AUDIO_VALIDATION_FAILED: media recovery WAV bytes changed');
      if(!existing)result.audioExecution=(await this.requireNarration(current)).map(asset=>
        ({itemId:asset.itemId,assetId:asset.id,durationMs:asset.durationMs,outcome:'REUSED'}));
    }
    if (!existing) {
      const commercialReplies=current.items.filter(item=>this.isCommercialReply(item));
      const commercialIds=new Set(commercialReplies.map(item=>canonicalPost(item.sourceUrl)?.id));
      const plannedIds=result.checkpoint!=='PREPARED'&&result.durationPool?.length
        ? result.durationCorrection??result.selectedSourceIds : null;
      if(plannedIds ? plannedIds.some(key=>commercialIds.has(key)) : commercialReplies.some(item=>item.selected)){
        result.status='QUALITY_FAILED';
        result.failureCode='CONTENT_QUALITY_FAILED';
        result.warnings=['COMMERCIAL_CALL_TO_ACTION'];
        return;
      }
      if(result.durationPool?.length)
        result.durationPool=result.durationPool.filter(source=>!commercialIds.has(source.id));
    }
    if (result.checkpoint !== 'PREPARED' && !existing) {
      await this.checkAuto(batch);
      const blockers = sourceBlockers(current);
      if (blockers.length) throw Error(blockers.join('; '));
      if(result.durationPool?.length)
        current=await this.applyDurationSelection(current,result.durationCorrection??result.selectedSourceIds);
      current = await this.studio.restoreOperatorAvatars(id, current.revision);
      current = await this.studio.applyAutomaticSeriousAssets(id, current.revision, 'DEFER');
      const prepare=async():Promise<boolean>=>{
        if(current.items.some(item=>item.selected&&item.metadata?.media?.length))
          current=await this.studio.prepareAutomaticSourceMedia(id,current.revision);
        current=await this.studio.normalizeAutomaticDraft(id,current.revision);
        const resolved=await this.resolveDraftPronunciation(batch,result,current);
        if(resolved!==current) current=await this.studio.normalizeAutomaticDraft(id,resolved.revision);
        const selectedReadings=current.items.filter(item=>item.selected).map(item=>({
          itemId:item.id,...draftSpeechEligibility(item.spokenText,item.pronunciationOverrides),
        }));
        const ambiguous=selectedReadings.flatMap(item=>item.material.map(term=>term.term));
        const unsafe=selectedReadings.flatMap(item=>item.input.warnings);
        result.pronunciation.literalFallbacks=selectedReadings.flatMap(item=>[...item.literal,...item.advisory].map(({term,start,end})=>
          ({itemId:item.itemId,term,start,end,inputHash:snapshotHash(item.input.inputText),provenance:'DRAFT_LITERAL' as const})));

        result.pronunciation.advisories=selectedReadings.flatMap(item=>item.advisory.map(term=>({itemId:item.itemId,term:term.term})));
        const registerReadings=result.pronunciation.protocolAttempts?.flatMap(attempt=>attempt.readings??[])
          .filter(reading=>reading.decision==='KEEP_REGISTER')??[];
        for(const item of selectedReadings){
          for(const reading of registerReadings){
            if(reading.itemId===item.itemId&&!result.pronunciation.advisories.some(entry=>
              entry.itemId===item.itemId&&entry.term===reading.term))
              result.pronunciation.advisories.push({itemId:item.itemId,term:reading.term});
          }
        }
        if(ambiguous.length||unsafe.length){
          if(!continuation&&!result.audioExecution?.length&&!result.pronunciationAlternative&&!result.durationCorrection&&!result.reviewedChoice&&
            (!result.editorialRecovery||result.editorialRecovery.speechRecovery)&&result.collectionId&&result.assessmentId&&result.durationPool?.length){
            const {collection}=await this.conversations.engine.collection(result.collectionId);
            const assessment=await this.ai.evaluator.get(result.assessmentId);
            const cascade=cascadeConversation(collection,new Date().toISOString(),(batch.dispatch?.feedUrl||batch.dispatch?.contentFirst)?[]:[batch.request.topic],{durationPoolLimit:MAX_DURATION_CANDIDATES});
            if(assessment.collectionId!==result.collectionId||assessment.rootSourceId!==cascade.root.id||
              canonicalPost(collection.root.url)?.url!==canonicalPost(result.sourceUrl)?.url)throw Error('AUTOMATION_ASSESSMENT_SOURCE_MISMATCH');
            const accepted=new Set(assessment.candidates.filter(row=>assessedReplyDecision(row)==='ACCEPT').map(row=>row.sourceId));
            const originallyEligible=new Set(result.durationPool.map(row=>row.id));
            const pool=cascade.pool.filter(row=>accepted.has(row.id)&&originallyEligible.has(row.id));
            const alternative=pronunciationAlternative(current,cascade.root,pool,batch.request.speed);
            if(alternative){
              await this.checkAuto(batch);
              result.pronunciationAlternative=alternative;
              result.selectedSourceIds=alternative;
              await this.saveAuto(batch);
              current=await this.applyDurationSelection(current,alternative);
              return prepare();
            }
          }
          result.status='WAITING_HUMAN';result.warnings=['PRONUNCIATION_REVIEW_REQUIRED',...new Set([...ambiguous,...unsafe])];return false;
        }
        result.warnings=(result.pronunciation.advisories.length||result.pronunciation.literalFallbacks.length)?['DRAFT_PRONUNCIATION_ADVISORY']:[];
        // Admission was pinned before the automatic occurrence overrides were
        // committed. Bind subsequent probes to the exact, verified projection.
        const wait=activeTtsRecovery(batch);
        if(wait?.status==='RETRYING'&&wait.sessionId===id&&result.editorialRecovery){
          const {session,inputHash}=await this.exactTtsSession(batch,result);
          if(inputHash!==wait.inputHash)this.bindContextualProjection(batch,result,session,inputHash);
        }
        batch.stage='GENERATING_VOICE';await this.saveAuto(batch);
        const selected=current.items.filter(row=>row.selected).sort((a,b)=>a.order-b.order);
        if(continuation && !result.audioExecution?.length){
          const saved=selected.filter(item=>item.id!==continuation.itemId).map(item=>currentNarration(current,item)?.id);
          if(JSON.stringify(saved)!==JSON.stringify(continuation.reusedAssetIds))
            throw Error('AUDIO_VALIDATION_FAILED: saved narration identity changed');
        }
        result.audioExecution??=[];
        for(const item of selected){
          await this.checkAuto(batch);
          const cached=currentNarration(current,item);
          if(cached&&(await fs.stat(await this.studio.audioFile(id,cached.id)).catch(()=>null))?.size>44){
            if(!result.audioExecution.some(audio=>audio.assetId===cached.id))
              result.audioExecution.push({itemId:item.id,assetId:cached.id,durationMs:cached.durationMs,outcome:'REUSED'});
            continue;
          }
          if(result.editorialRecovery?.mediaRecovery)
            throw Error('AUDIO_VALIDATION_FAILED: saved narration unavailable for media-only recovery');
          if(continuation&&item.id!==continuation.itemId)
            throw Error('AUDIO_VALIDATION_FAILED: verified saved asset unavailable');
          current=await this.studio.voiceAction(id,item.id,{revision:current.revision,action:'GENERATE',
            voice:batch.request.voice,speed:batch.request.speed,draft:true},undefined,deadlineAt);
          const generated=current.items.find(row=>row.id===item.id);
          const asset=generated&&currentNarration(current,generated);
          if(!asset){
            const voiceJob=current.voiceJobs?.filter(job=>job.itemId===item.id).slice(-1)[0];
            if(voiceJob?.status==='ERROR'&&voiceJob.error){
              result.voiceFailure=this.voiceFailure(voiceJob);
              throw Error(voiceJob.error);
            }
            throw Error('CURRENT_MEASURED_AUDIO_REQUIRED:'+item.id);
          }
          const generatedJob=current.voiceJobs?.slice(-1)[0];
          result.audioExecution.push({itemId:item.id,assetId:asset.id,durationMs:asset.durationMs,
            outcome:asset.synthesisPerformed&&asset.synthesisMetrics?.synthesizedChunks!==0?'GENERATED':'CACHE_HIT',elapsedMs:generatedJob?.elapsedMs,metrics:asset.synthesisMetrics});
          await this.saveAuto(batch);
        }
        const assets=await this.requireNarration(current);
        result.measuredSeconds=assets.reduce((sum,asset)=>sum+asset.durationMs/1000,0);
        batch.stage='PREPARING_TIMELINE';await this.saveAuto(batch);
        await this.studio.preparePreview(id,current.revision,true);
        current=await this.studio.load(id);
        const timeline=current.project.timeline;
        if(!timeline)throw Error('AUTONOMOUS_TIMELINE_MISSING');
        assertRenderable(current,(await this.studio.preview(id)).request.inputProps,true);
        result.timelineSeconds=timeline.totalFrames/timeline.fps;
        return true;
      };
      if(!await prepare())return;
      const outside=()=>['TOO_SHORT','TOO_LONG'].includes(seriousDraftDurationStatus(result.timelineSeconds));
      const corrections=result.durationCorrections??(result.durationCorrection?[result.durationCorrection]:[]);
      while(outside()&&corrections.length<2&&result.durationPool?.length&&!result.reviewedChoice){
        const itemsById=new Map(current.items.map(item=>[canonicalPost(item.sourceUrl)?.id,item]));
        const measured=new Map(current.items.map(item=>[canonicalPost(item.sourceUrl)?.id,currentNarration(current,item)?.durationMs]));
        const pool=result.durationPool.map(row=>({...row,measuredSeconds:measured.get(row.id)?measured.get(row.id)!/1000:undefined}));
        const eligible=pool.slice(1).filter(row=>{
          const item=itemsById.get(row.id);
          if(!item)return false;
          const proposed=offlineNormalize(item).proposedSpokenText;
          return !!proposed&&draftSpeechEligibility(proposed,contextualOverrides({...item,spokenText:proposed})).eligible;
        });
        const prior=new Set(result.selectedSourceIds);
        const plan=durationPlans(pool[0],eligible,batch.request.speed).find(choice=>{
          const ids=new Set([pool[0].id,...choice.ids]);
          return [...ids].filter(key=>!prior.has(key)&&!measured.get(key)).length<=(continuation?0:1) &&
            (ids.size!==prior.size||[...ids].some(key=>!prior.has(key))) &&
            !corrections.some(previous=>previous.length===ids.size&&previous.every(key=>ids.has(key)));
        });
        if(!plan)break;
        {
          await this.checkAuto(batch);
          result.durationCorrection=[pool[0].id,...plan.ids];
          corrections.push(result.durationCorrection);
          result.durationCorrections=corrections;
          result.selectedSourceIds=result.durationCorrection;
          await this.saveAuto(batch);
          current=await this.applyDurationSelection(current,result.durationCorrection);
          if(!await prepare())return;
        }
      }
      await this.studio.releaseProductionVoice();
      if(outside()){
        result.status='NOT_ENOUGH_CONTENT';
        result.failureCode=result.timelineSeconds>90?'CONTENT_DURATION_TOO_LONG':'CONTENT_NOT_ENOUGH';
        result.warnings=['MEASURED_DURATION_OUT_OF_RANGE'];return;
      }
      const withGameplay=await this.studio.applyAutomaticSeriousAssets(id,current.revision,'MEASURED');
      if(withGameplay.revision!==current.revision){
        await this.studio.preparePreview(id,withGameplay.revision,true);
        current=await this.studio.load(id);
        assertRenderable(current,(await this.studio.preview(id)).request.inputProps,true);
      }
      result.checkpoint = 'PREPARED';
      if (batch.dispatch?.reviewBeforeRender) {
        result.status = 'WAITING_HUMAN';
        result.warnings = ['REVIEW_BEFORE_RENDER'];
        return;
      }
      await this.saveAuto(batch);
    }
    await this.checkAuto(batch);
    if(!existing&&Date.now()>=deadlineAt)throw Error('AUTONOMOUS_STAGE_TIMEOUT');
    if(!existing)await this.studio.productionRenderHandoff();
    batch.stage = 'RENDERING';
    await this.saveAuto(batch);
    const submitted = existing ?? await this.renderPreparedDraft(current, preset, requestId);
    result.renderJobId = submitted.jobId;
    result.checkpoint = 'RENDER_SUBMITTED';
    await this.saveAuto(batch);
    const completed = await this.waitStudioJob(submitted.jobId, deadlineAt);
    const finishedManifest = await this.studio.renders.load(id, submitted.jobId).catch(()=>null);
    if (completed.status !== 'SUCCEEDED' && finishedManifest?.status!=='COMPLETED') {
      result.status = /RENDER_PRESET_UNSUPPORTED|RENDER_FPS_CONVERSION_UNSUPPORTED/.test(completed.error ?? '')
        ? 'WAITING_HUMAN' : 'RENDER_FAILED';
      result.warnings = [completed.error || completed.status];
      return;
    }
    batch.stage = 'VERIFYING';
    await this.saveAuto(batch);
    const artifact = await validateDraftArtifact(this.studio, id, submitted.jobId, preset, submitted.inputRevision);
    if (['TOO_SHORT','TOO_LONG'].includes(seriousDraftDurationStatus(artifact.durationSeconds)))
      throw Error('MP4_DURATION_OUT_OF_RANGE');
    result.artifact = artifact;
    result.timelineSeconds = artifact.durationSeconds;
    result.status = 'COMPLETED';
  }

  private async recheckSavedEditorial(batch:AutonomousProductBatch,row:AutonomousVideoResult) {
    const report=row.editorialRecovery;
    const session=await this.studio.load(row.sessionId);
    const [saved,assessment]=await Promise.all([
      this.conversations.engine.collection(row.collectionId),this.ai.evaluator.get(row.assessmentId)]);
    const collection=saved.collection;
    if(assessment.id!==row.assessmentId||assessment.collectionId!==row.collectionId||assessment.rootSourceId!==collection.root.id||
      collection.root.url!==row.sourceUrl||collection.root.provenance.synthetic||sourceBlockers(session).length)
      throw Error('SAVED_EDITORIAL_SOURCE_MISMATCH');
    const selected=session.items.filter(item=>item.selected);
    const actualSources=new Map([collection.root,...collection.replies].map(source=>[source.id,source]));
    const capture=collection.sourceCapture;
    const trustedCapture=capture&&canonicalPost(capture.canonicalUrl)?.url===canonicalPost(collection.root.url)?.url&&
      capture.matchedTargetId===collection.root.id&&
      ['DOM_PERMALINK','PUBLIC_CANONICAL_METADATA'].includes(capture.matchMethod??'');
    const sourceMatches=(item:StudioSession['items'][number])=>{
      const identity=canonicalPost(item.sourceUrl);
      const source=actualSources.get(identity?.id);
      if(!source||source.provenance.synthetic||identity.url!==canonicalPost(source.url)?.url||
        identity.handle!==source.author.handle)return false;
      if(source.originalText===item.originalText)return true;
      if(!trustedCapture)return false;
      const records=source.id===collection.root.id ? capture.records.slice(0,1) :
        [...(capture.contextCandidates??[]),...(collection.observedCards??[])];
      return records.some(record=>canonicalPost(record.url)?.url===identity.url&&
        record.handle?.replace(/^@/,'')===identity.handle&&record.text===item.originalText);
    };
    const currentIds=selected.map(item=>canonicalPost(item.sourceUrl)?.id);
    if(selected.some(item=>!sourceMatches(item)))
      throw Error('SAVED_EDITORIAL_SOURCE_MISMATCH');
    if(![report.originalSourceIds,row.selectedSourceIds].some(ids=>
      ids.length===currentIds.length&&ids.every(id=>currentIds.includes(id))))
      throw Error('SAVED_EDITORIAL_SELECTION_CHANGED');
    report.rejected=[];
    const rootPromotion=promotionalIntent(collection.root.originalText);
    if(rootPromotion){
      report.rejected.push({sourceId:collection.root.id,reason:rootPromotion});
      row.status='QUALITY_FAILED';row.failureCode='CONTENT_QUALITY_FAILED';row.warnings=[rootPromotion];return;
    }
    const cascade=cascadeConversation(collection,new Date().toISOString(),(batch.dispatch?.feedUrl||batch.dispatch?.contentFirst)?[]:[batch.request.topic]);
    const retained=cascade.rows.filter(entry=>{
      const candidate=assessment.candidates.find(row=>row.sourceId===entry.row.id);
      if(!report.originalSourceIds.includes(entry.row.id)&&(!session.items.some(item=>canonicalPost(item.sourceUrl)?.id===entry.row.id&&
        sourceMatches(item))||!candidate||assessedReplyDecision(candidate)!=='ACCEPT'))return false;
      const reason=entry.blockers[0]??
        (!entry.row.useful||!candidate||assessedReplyDecision(candidate)!=='ACCEPT'?'DISCUSSION_VALUE_OR_EVIDENCE_REQUIRED':null);
      if(reason)report.rejected.push({sourceId:entry.row.id,reason});
      return !reason;
    }).map(entry=>({id:entry.row.id,parentId:entry.parentId,text:entry.row.displayText,score:entry.row.score,
      ...(entry.row.mixedPromotion?{mixedPromotion:true}:{})}));
    const preferable=[...retained].sort((a,b)=>Number(!!a.mixedPromotion)-Number(!!b.mixedPromotion)||
      Number(report.originalSourceIds.includes(b.id))-Number(report.originalSourceIds.includes(a.id))||b.score-a.score);
    const plans=durationPlans(cascade.root,preferable.slice(0,8),batch.request.speed,true);
    const same=plans.find(plan=>plan.ids.length===currentIds.length-1&&plan.ids.every(id=>currentIds.includes(id)));
    const feasible=report.speechRecovery||report.mediaRecovery?same:plans[0];
    if(!feasible){
      row.status='NOT_ENOUGH_CONTENT';row.failureCode='CONTENT_NOT_ENOUGH';
      row.warnings=['NO_FEASIBLE_SAVED_SELECTION_AFTER_EDITORIAL_FILTER'];return;
    }
    row.selectedSourceIds=report.speechRecovery||report.mediaRecovery?currentIds:[collection.root.id,...feasible.ids];
    row.durationPool=[cascade.root,...preferable.slice(0,8)];
    delete row.durationCorrection;
    await this.saveAuto(batch);
    const next=await this.applyDurationSelection(session,row.selectedSourceIds);
    if(next.id!==session.id)throw Error('SAVED_EDITORIAL_SESSION_CHANGED');
  }

  private async processAutomaticCollection(batch: AutonomousProductBatch, collection: ThreadCollection,
    result: AutonomousVideoResult, index: number, deadlineAt?:number) {
    const identity = canonicalPost(collection.root.url);
    if (result.sessionId) return this.continueAutomaticDraft(batch, result, deadlineAt);
    const started=Date.now();
    const rejectRoot=(code:string)=>{
      const evidence:EvaluationEvidence={sourceId:collection.root.id,hardBlockers:[code],heuristicScore:null,
        signals:{},uncertaintyReasons:[],policyVersion:EVALUATION_VERSION};
      result.editorial={version:EVALUATION_VERSION,routes:[routeEvaluation(evidence)],deferredSourceIds:[],
        collectedReplies:collection.replies.length,latencyMs:Date.now()-started};
      result.status='QUALITY_FAILED';result.failureCode='CONTENT_QUALITY_FAILED';result.warnings=[code];
    };
    if (!identity || identity.id!==collection.root.id || identity.handle!==collection.root.author.handle ||
        collection.root.provenance.synthetic!==this.authoredAcceptanceSource() || !collection.root.originalText.trim()){
      rejectRoot('INVALID_SOURCE_PROJECTION');return;
    }
    let cascade:ReturnType<typeof cascadeConversation>;
    try {
      cascade=cascadeConversation(collection,new Date().toISOString(),(batch.dispatch?.feedUrl||batch.dispatch?.contentFirst)?[]:batch.dispatch?[batch.request.topic]:[batch.request.topic,...batch.request.keywords],{allowSynthetic:this.authoredAcceptanceSource(),durationPoolLimit:MAX_DURATION_CANDIDATES});
    }catch(error){
      if(!/^QUALITY_(CAPTURE|ROOT)_/.test((error as Error).message))throw error;
      rejectRoot((error as Error).message);return;
    }
    if(batch.dispatch?.feedUrl||batch.dispatch?.contentFirst)result.discoveredTopic=classifyDiscoveredTopic(collection.root);
    const rootEvidence:EvaluationEvidence={sourceId:collection.root.id,
      hardBlockers:[...(!cascade.root.text.trim()?['EMPTY_SOURCE']:[]),
        ...(cascade.prior.reasons.includes('ROOT_COMMERCIAL_SIGNAL_REQUIRES_REVIEW')?['COMMERCIAL_CALL_TO_ACTION']:[])],
      heuristicScore:null,signals:{lexicalMatch:cascade.prior.topicRelevance.status==='OBSERVED_LEXICAL_MATCH'},
      uncertaintyReasons:(batch.dispatch?.feedUrl||batch.dispatch?.contentFirst)?[]:['ROOT_TOPIC_UNCERTAIN'],policyVersion:EVALUATION_VERSION};
    const evidence=new Map(cascade.rows.map(({row,blockers})=>[row.id,{sourceId:row.id,hardBlockers:blockers,
      heuristicScore:row.score,signals:{verified:row.relationship==='PARENT_VERIFIED',lexicalOverlap:row.relevance,useful:row.useful},
      uncertaintyReasons:['EDITORIAL_UTILITY_UNCERTAIN'],policyVersion:EVALUATION_VERSION} satisfies EvaluationEvidence]));
    const routes=new Map<string,RoutingDecision>();
    const remember=(decision:RoutingDecision)=>routes.set(decision.sourceId,decision);
    const persistRoutes=()=>{
      result.editorial.routes=[...routes.values()];
      result.editorial.latencyMs=Date.now()-started;
    };
    result.editorial={version:EVALUATION_VERSION,routes:[],deferredSourceIds:[],collectedReplies:collection.replies.length};
    for(const item of evidence.values())if(item.hardBlockers.length)remember(routeEvaluation(item));
    const plans=durationPlans(cascade.root,cascade.pool,batch.request.speed,true);
    result.durationFeasible=plans.length>0;
    result.collectionSupply=collection.acquisition?.supply;
    if(rootEvidence.hardBlockers.length||!plans.length){
      if(!plans.length)rootEvidence.hardBlockers.push('NO_DURATION_FEASIBLE_SOURCE_SUBSET');
      remember(routeEvaluation(rootEvidence));persistRoutes();
      result.status=rootEvidence.hardBlockers.some(code=>code!=='NO_DURATION_FEASIBLE_SOURCE_SUBSET')?'QUALITY_FAILED':'NOT_ENOUGH_CONTENT';
      result.failureCode=result.status==='QUALITY_FAILED'?'CONTENT_QUALITY_FAILED':'CONTENT_NOT_ENOUGH';
      result.warnings=[...rootEvidence.hardBlockers];
      if(result.status==='NOT_ENOUGH_CONTENT'&&result.collectionSupply&&
        ['REPORTED_REPLY_GAP','COUNT_UNAVAILABLE','COLLECTION_LIMIT'].includes(result.collectionSupply.coverage))
        result.warnings.push('COLLECTION_COVERAGE_'+result.collectionSupply.coverage);
      return;
    }
    const stored = result.collectionId ?? batch.dispatch?.recovery?.collectionId;
    const imported = stored ? null : await this.conversations.engine.importCollection(collection, 'auto-' + batch.id + '-' + index);
    const collectionId = stored ?? imported?.results[0]?.collectionId;
    if (!collectionId) throw Error('AUTONOMOUS_COLLECTION_IMPORT_FAILED');
    const heuristic=stored?(await this.conversations.engine.collection(collectionId)).evaluation:imported.results[0]?.evaluation;
    const input={collectionId,collection,style:'SERIOUS' as const,heuristic};
    result.collectionId=collectionId;result.checkpoint='COLLECTED';batch.stage='SCORING';
    const evaluator=this.ai.evaluator, spent=()=>automaticAiLedgerIds(batch).length;
    const aiLimit=batch.dispatch?.aiRequestLimit??30, cacheOnly=batch.dispatch?.recovery?.cacheOnly===true;
    const budgetScope:AiBudgetScope={productionDayKey:batch.dispatch?.dayKey,
      priorLedgerIds:automaticAiLedgerIds(batch,result.sourceUrl)};
    if(batch.dispatch?.recovery){
      const original=await this.getAuto(batch.dispatch.recovery.batchId);
      budgetScope.priorLedgerIds=[...budgetScope.priorLedgerIds??[],...automaticAiLedgerIds(original,result.sourceUrl)];
    }
    const reserve=async(ledgerId:string)=>{
      await this.checkAuto(batch);
      if(cacheOnly||spent()>=aiLimit)throw Error('DAILY_AI_LIMIT_REACHED');
      (result.aiLedgerIds??=[]).push(ledgerId);persistRoutes();await this.saveAuto(batch);
    };
    let assessment: AiContentAssessment;
    let diagnosticPool=cascade.pool;
    try {
      if(batch.dispatch?.feedUrl||batch.dispatch?.contentFirst){
        const route=routeEvaluation(rootEvidence,{validated:'ACCEPT'});
        route.reasons=['NO_PREDEFINED_TOPIC_FILTER'];
        remember(route);
      }else{
        const cachedRoot=await evaluator.rootTopic(collection.root.id,collection.root.originalText,batch.request.topic,false);
        const corroborated=corroboratedRootTopic(collection.root.originalText,batch.request.topic,collection.root.topic);
        const rootVerdict=(verdict?:string)=>verdict==='RELEVANT'?'ACCEPT':verdict==='IRRELEVANT'?'REJECT':verdict==='UNCERTAIN'?'WAITING_HUMAN':undefined;
        let rootRoute=routeEvaluation(rootEvidence,{validated:rootVerdict(cachedRoot?.assessment.verdict),cached:!!cachedRoot,
          rootTopicCorroborated:corroborated,providerAvailable:!cacheOnly&&spent()<aiLimit});
        remember(rootRoute);
        if(rootRoute.providerRequired){
          const judged=await evaluator.rootTopic(collection.root.id,collection.root.originalText,batch.request.topic,true,reserve,budgetScope);
          rootRoute=routeEvaluation(rootEvidence,{validated:rootVerdict(judged?.assessment.verdict)??'WAITING_HUMAN',cached:judged?.cached});
          // Keep the provider route as an audit reason after its validated decision.
          rootRoute.reasons.unshift('LLM_FALLBACK');
          remember(rootRoute);
        }
        persistRoutes();
        if(rootRoute.decision==='REJECT'){result.status='QUALITY_FAILED';result.failureCode='CONTENT_QUALITY_FAILED';return;}
        if(rootRoute.decision==='WAITING_HUMAN'&&result.reviewedChoice?.type!=='SELECT_ROOT'){
          result.reviewChoice={type:'SELECT_ROOT',options:[{sourceId:collection.root.id,preview:collection.root.originalText.slice(0,280)}]};
          result.status='WAITING_HUMAN';result.warnings=['ROOT_TOPIC_REVIEW_REQUIRED'];return;
        }
      }
      // The old full assessment is reusable only if its precise V1.1 input
      // still hashes to the current evaluator's cache key.
      const old=await evaluator.cachedAssessment(input,new Set(cascade.legacyIds));
      const eligibleIds=new Set(cascade.pool.map(row=>row.id));
      const cachedRows=old?.candidates??await evaluator.cachedCandidateAssessments(input,eligibleIds);
      const byId=new Map(cachedRows.map(row=>[row.sourceId,row]));
      const oldHasPlan=old&&plans.some(plan=>plan.ids.every(id=>byId.has(id)&&assessedReplyDecision(byId.get(id))==='ACCEPT'));
      if(old&&!oldHasPlan){
        const checkpoints=await evaluator.cachedCandidateAssessments(input,eligibleIds);
        for(const row of checkpoints)if(!byId.has(row.sourceId))byId.set(row.sourceId,row);
      }
      const verdict=assessedReplyDecision;
      const blocked=await evaluator.blockedCandidateInvocations?.(input,eligibleIds,budgetScope)??new Set<string>();
      const plausiblePlans=plans.filter(plan=>plan.ids.every(id=>!byId.has(id)||verdict(byId.get(id))==='ACCEPT'));
      const viablePlans=plausiblePlans.filter(plan=>plan.ids.every(id=>byId.has(id)||!blocked.has(id)));
      if(plausiblePlans.length&&!viablePlans.length)throw Error('AI_INVOCATION_ALREADY_SUBMITTED');
      const cachedHasPlan=viablePlans.some(plan=>plan.ids.every(id=>byId.has(id)));
      const shortlist=new Set<string>();
      for(const plan of cachedHasPlan?[]:viablePlans.slice(0,3)){
        const union=new Set([...shortlist,...plan.ids.filter(id=>!byId.has(id))]);
        if(union.size>MAX_DURATION_SELECTED_REPLIES)continue;
        for(const id of union)shortlist.add(id);
      }
      // Complete coverage applies to this explicit scope only. Deferred rows
      // are never passed to the optimizer as accepted or labeled as rejected.
      const scope=new Set(cascade.pool.map(row=>row.id).filter(id=>byId.has(id)||shortlist.has(id)));
      result.editorial.deferredSourceIds=cascade.rows.filter(({row})=>!scope.has(row.id)&&!evidence.get(row.id)?.hardBlockers.length).map(({row})=>row.id);
      for(const id of scope)remember(routeEvaluation(evidence.get(id),{
        validated:byId.has(id)?verdict(byId.get(id)):undefined,cached:byId.has(id),providerAvailable:!cacheOnly&&spent()<aiLimit,
      }));
      if (cacheOnly && [...scope].some(id=>!byId.has(id))) {
        for(const id of scope)if(!byId.has(id))scope.delete(id);
        result.editorial.deferredSourceIds.push(...[...shortlist].filter(id=>!scope.has(id)));
      }
      persistRoutes();await this.saveAuto(batch);
      assessment=oldHasPlan?old:await evaluator.evaluate(input,undefined,reserve,scope,{
        remainingRequests:cacheOnly?0:Math.max(0,aiLimit-spent()),resumable:true,scope:budgetScope,isolateInvalid:true});
      const validated=new Map<string,AiCandidateAssessment>(assessment.candidates.map(row=>[row.sourceId,row]));
      const invalid=new Set(assessment.invalidCandidateIds??[]);
      if([...scope].some(id=>validated.has(id)===invalid.has(id)))throw Error('AI_SCHEMA_SOURCE_COVERAGE');
      result.editorial.completedReplyCoverage=!invalid.size;
      for(const id of scope){
        if(invalid.has(id)){
          const item=evidence.get(id);
          remember(routeEvaluation({...item,hardBlockers:[...item.hardBlockers,'AI_REPLY_SCHEMA_INVALID']}));
          continue;
        }
        const route=routeEvaluation(evidence.get(id),{validated:verdict(validated.get(id)),cached:byId.has(id)});
        const evaluated=validated.get(id);
        route.reasons.push('MACHINE_DISCUSSION_ROLE:'+evaluated.contentRole,'MACHINE_CONTEXT_RELATION:'+evaluated.contextRelation);
        if(!byId.has(id))route.reasons.unshift('LLM_FALLBACK');
        remember(route);
      }
      diagnosticPool=cascade.pool.filter(row=>scope.has(row.id)&&routes.get(row.id)?.decision==='ACCEPT')
        .map(row=>({...row,score:(row.score+validated.get(row.id).usefulness)/2}));
    } catch (error) {
      persistRoutes();
      if ((error as Error).message === 'AUTONOMOUS_CANCELLED') throw error;
      if (error instanceof AiAssessmentBudgetBlocked) {
        result.status='AI_BUDGET_EXHAUSTED';result.failureCode='AI_BUDGET_EXHAUSTED';
        result.aiAssessmentProgress=error.progress;result.warnings=[error.budgetCode,'AI_BUDGET_EXHAUSTED'];return;
      }
      result.status='AI_FAILED';
      result.editorial.providerFailures=1;
      const code=(error as Error).message;
      result.failureCode=/^AI_(SCHEMA_|JSON_)/.test(code)?'AI_SCHEMA_INVALID':'AI_PROVIDER_FAILED';
      result.warnings=[result.failureCode,...(/^AI_[A-Z0-9_]+$/.test(code)?[code]:[])];return;
    }
    result.assessmentId=assessment.id;result.checkpoint='ASSESSED';persistRoutes();
    const chosenIds=result.reviewedChoice?.type==='SELECT_REPLIES'?result.reviewedChoice.selectedSourceIds:null;
    if(chosenIds?.some(id=>!diagnosticPool.some(row=>row.id===id)))throw Error('REVIEW_CANNOT_BYPASS_BLOCKER');
    // Order feasible, assessed options without changing editorial scores or
    // widening the assessed pool. Never substitute a reviewed selection.
    const preferReady=!chosenIds&&speechReady(cascade.root.text);
    const clean=new Set(preferReady?diagnosticPool.filter(reply=>speechReady(reply.text)).map(r=>r.id):[]);
    const choices=durationPlans(cascade.root,diagnosticPool,batch.request.speed,true);
    const chosen=(preferReady&&
      choices.find(plan=>plan.ids.every(id=>clean.has(id))))||choices
      .find(plan=>!chosenIds||plan.ids.length===chosenIds.length&&plan.ids.every(id=>chosenIds.includes(id)));
    if(!chosen){
      result.status='NOT_ENOUGH_CONTENT';result.failureCode='CONTENT_NOT_ENOUGH';
      result.warnings=['NO_DURATION_FEASIBLE_VALIDATED_SELECTION'];return;
    }
    const selectedIds=chosen.ids;
    result.durationPool=[cascade.root,...(chosenIds?diagnosticPool.filter(row=>chosenIds.includes(row.id)):diagnosticPool)];
    result.selectedSourceIds=[collection.root.id,...selectedIds];
    result.estimatedSeconds={minimum:chosen.minimumSeconds,maximum:chosen.maximumSeconds};
    result.reviewChoice=undefined;
    await this.checkAuto(batch);
    batch.stage = 'NORMALIZING';
    await this.saveAuto(batch);
    const review = await this.conversations.engine.review(collectionId);
    const draftReview: ConversationReview = {...review, selectedReplyIds:selectedIds, selectedObservedUrls:[],
      decision:'NEEDS_REVIEW', reason:'AUTOMATIC_VERIFIED_SOURCE_SELECTION_FOR_DRAFT'};
    const draft = await this.studio.createConversationDraft(collection,draftReview,'auto-'+batch.id+'-'+identity.id,true);
    result.sessionId = draft.id;
    result.checkpoint = 'DRAFT';
    await this.saveAuto(batch);
    await this.registerAutomaticDraft(collection.root.url,draft,collectionId,assessment.id);
    await this.continueAutomaticDraft(batch,result,deadlineAt);
  }

  async inspectInterruptedBrowser(batch: AutonomousProductBatch) {
    const fault=batch.browserInfrastructure;
    if(!fault || fault.cleanupVerified || fault.failureCode!=='CONVERSATION_BROWSER_CLEANUP_UNVERIFIED' ||
       !batch.dispatch)
      throw Error('BROWSER_INCIDENT_MISMATCH');
    const check=batch.sourceRecheck;
    if(check){
      if(check.status!=='FAILED'||check.collectionId!==batch.dispatch.recovery?.collectionId||
         snapshotHash(check)!==fault.diagnosticReference||!check.audits.length||check.audits.some(a=>!a.resources))
        throw Error('BROWSER_AUDIT_INCOMPLETE');
      return verifyBrowserHandoff(check.audits.map(a=>a.resources));
    }
    if(fault.diagnosticReference!==batch.discoveryRunId || batch.collected?.execution!=='LIVE')
      throw Error('BROWSER_INCIDENT_MISMATCH');
    const run=await this.quality.engine.get(fault.diagnosticReference);
    if(run.id!==batch.discoveryRunId || run.execution!=='LIVE' || !run.errors.includes(fault.failureCode) ||
       !run.accessAudits?.length || run.accessAudits.some(a=>!a.resources))
      throw Error('BROWSER_AUDIT_INCOMPLETE');
    return verifyBrowserHandoff(run.accessAudits.map(a=>a.resources));
  }

  async savedAssessmentCandidate(batch: AutonomousProductBatch, result: AutonomousVideoResult, now = Date.now(), planOnly=false) {
    if (!result.collectionId || result.sessionId || result.reviewDeferral) return null;
    const incident=batch.browserInfrastructure;
    if (incident?.cleanupVerified===false) {
      if(!this.automationStore || !this.quality || batch.discoveryRunId!==incident.diagnosticReference ||
         result.checkpoint!=='COLLECTED' || result.status!=='PENDING_EDITORIAL')return null;
      const proof=await this.automationStore.get<import('./automation.types').AutomationInfrastructureRecovery>(
        'infrastructure',automationKey('verified-browser',batch.id,incident.diagnosticReference));
      if(proof?.status!=='CLEARED'||proof.batchId!==batch.id||!proof.handoff?.verifiedAt||
         proof.diagnosticReference!==incident.diagnosticReference||!proof.probe?.cleanupVerified||
         !proof.probe.monitorExited)return null;
    }
    const sourceId=canonicalPost(result.sourceUrl)?.id;
    if(this.automaticDiscoveryProvider()==='TINYSEARCH'&&(!sourceId||!tinySearchCollectionAuthorized(sourceId)))return null;
    const budgetBlocked=['AI_BUDGET_EXHAUSTED','AI_FAILED'].includes(result.status) &&
      result.warnings.some(code=>code==='DAILY_AI_LIMIT_REACHED'||code==='AI_COST_TRACKING_UNAVAILABLE'||
        /^AI_(REQUEST|TOKEN|COST)_BUDGET_EXCEEDED$/.test(code));
    const legacyCacheOnly=!!result.assessmentId&&!result.editorial&&
      (result.status==='NOT_ENOUGH_CONTENT'||result.status==='WAITING_HUMAN'&&result.warnings.includes('ROOT_TOPIC_REVIEW_REQUIRED'));
    let cacheOnly=legacyCacheOnly;
    const continuation = Boolean(batch.dispatch && sourceId &&
      (batch.collected?.attemptedRootIds?.includes(sourceId) || batch.dispatch.recovery?.continuation));
    const parked = result.status === 'PENDING_EDITORIAL' ||
      (result.status === 'AI_FAILED' && result.warnings.some(isAiAvailabilityFailure));
    const exactRetry=continuation&&result.status==='AI_FAILED'&&result.failureCode==='AI_PROVIDER_FAILED'&&
      !!result.aiLedgerIds?.length&&!!(batch.dispatch?.contentFirst||batch.dispatch?.feedUrl);
    if ((!budgetBlocked && !cacheOnly && !(continuation && (parked||exactRetry))) ||
        (continuation && (batch.discoveryProvider ?? 'THREADS_PUBLIC_BROWSER') !== this.automaticDiscoveryProvider()))
      return null;
    const record = await this.conversations.engine.collection(result.collectionId);
    if(result.status==='PENDING_EDITORIAL'&&(batch.dispatch?.contentFirst||batch.dispatch?.feedUrl)&&
      record.collection.acquisition?.supply?.feasible===false)return null;
    const root = record.collection.root;
    const identity = canonicalPost(root.url);
    const observedAt = Date.parse(root.provenance.observedAt);
    if (!identity || identity.url !== canonicalPost(result.sourceUrl)?.url ||
        root.provenance.synthetic || !root.originalText.trim() ||
        !Number.isFinite(observedAt) || observedAt > now) return null;
    const expired=now-observedAt > 24*60*60_000;
    // A read-only plan can report expired checkpoints. Only an explicit scoped dispatch
    // can act on this requirement, after a fresh check of the same conversation.
    if (expired && !(planOnly && incident?.cleanupVerified===false && continuation &&
        result.checkpoint==='COLLECTED' && result.status==='PENDING_EDITORIAL' && record.collection.acquisition?.supply?.feasible===true &&
        !result.assessmentId && batch.discoveryProvider==='THREADS_PUBLIC_BROWSER' &&
        this.productionLiveAuthorized())) return null;
    // Reading a run re-hashes every captured conversation. Disqualify stale or
    // infeasible rows first, still verify the capture before any admission.
    if (incident?.cleanupVerified===false) {
      const run=await this.quality.engine.get(batch.discoveryRunId);
      if(run.execution!=='LIVE'||run.id!==batch.discoveryRunId||!run.collections.some(c=>
        c.root.url===result.sourceUrl && snapshotHash(c)===snapshotHash(record.collection))) return null;
    }
    if(exactRetry&&!parked){
      const cascade=cascadeConversation(record.collection,new Date(now).toISOString(),[],{durationPoolLimit:MAX_DURATION_CANDIDATES});
      const input={collectionId:result.collectionId,collection:record.collection,style:'SERIOUS' as const,heuristic:record.evaluation};
      const ids=new Set(cascade.pool.map(reply=>reply.id));
      const [blocked,cached]=await Promise.all([
        this.ai.evaluator.blockedCandidateInvocations(input,ids,{priorLedgerIds:result.aiLedgerIds}),
        this.ai.evaluator.cachedCandidateAssessments(input,ids),
      ]);
      const validated=new Map(cached.map(candidate=>[candidate.sourceId,assessedReplyDecision(candidate)]));
      if(!blocked.size||!durationPlans(cascade.root,cascade.pool.filter(reply=>
        validated.has(reply.id)?validated.get(reply.id)==='ACCEPT':!blocked.has(reply.id)),batch.request.speed,true).length)
        return null;
      cacheOnly=durationPlans(cascade.root,cascade.pool.filter(reply=>validated.get(reply.id)==='ACCEPT'),
        batch.request.speed,true).length>0;
    }
    if(legacyCacheOnly){
      const cascade=cascadeConversation(record.collection,new Date(now).toISOString(),(batch.dispatch?.feedUrl||batch.dispatch?.contentFirst)?[]:[batch.request.topic]);
      const input={collectionId:result.collectionId,collection:record.collection,style:'SERIOUS' as const,heuristic:record.evaluation};
      const exact=await this.ai.evaluator.cachedAssessment(input,new Set(cascade.legacyIds));
      const cachedTopic=(batch.dispatch?.feedUrl||batch.dispatch?.contentFirst)?null:await this.ai.evaluator.rootTopic(root.id,root.originalText,batch.request.topic,false);
      if(!exact||exact.id!==result.assessmentId||
        (!(batch.dispatch?.feedUrl||batch.dispatch?.contentFirst)&&!(cachedTopic?cachedTopic.assessment.verdict==='RELEVANT':corroboratedRootTopic(root.originalText,batch.request.topic,root.topic)))||
        !durationPlans(cascade.root,cascade.pool.filter(reply=>exact.candidates.some(row=>row.sourceId===reply.id&&assessedReplyDecision(row)==='ACCEPT')),batch.request.speed,true).length)return null;
    }
    return {batchId:batch.id,collectionId:result.collectionId,sourceUrl:identity.url,
      ...(expired?{requiresFreshEvidence:true}:{}),
      ...(planOnly&&!expired?{expiresAt:observedAt+86_400_000}:{}),
      ...(cacheOnly?{cacheOnly:true}:{}), ...(continuation&&!legacyCacheOnly?{continuation:true}:{})};
  }

  private async exactTtsSession(batch: AutonomousProductBatch, row: AutonomousVideoResult) {
    const session=await this.studio.load(row.sessionId);
    if(sourceBlockers(session).length)throw Error('TTS_RECOVERY_SOURCE_CHANGED');
    const selected=session.items.filter(item=>item.selected);
    const ids=selected.map(item=>canonicalPost(item.sourceUrl)?.id);
    if(!row.selectedSourceIds.length || JSON.stringify(ids.slice().sort())!==JSON.stringify(row.selectedSourceIds.slice().sort()))
      throw Error('TTS_RECOVERY_SELECTION_CHANGED');
    return {session,inputHash:this.ttsSessionHash(batch,row,selected)};
  }
  private ttsSessionHash(batch:AutonomousProductBatch,row:AutonomousVideoResult,selected:StudioSession['items']){
    return snapshotHash({voice:batch.request.voice,speed:batch.request.speed,source:row.sourceUrl,
      items:selected.map(item=>({id:item.id,source:item.sourceUrl,text:item.spokenText,
        overrides:item.pronunciationOverrides,normalized:prepareTtsInput(item.spokenText,item.pronunciationOverrides).ttsInputHash}))});
  }
  private bindContextualProjection(batch:AutonomousProductBatch,row:AutonomousVideoResult,session:StudioSession,inputHash:string){
    const wait=batch.ttsWait;
    if(!wait||wait.projectedFrom||activeTtsRecovery(batch)!==wait||row.sessionId!==wait.sessionId)
      throw Error('TTS_RECOVERY_INPUT_CHANGED');
    // Reproduce the old fingerprint by reversing only automatic, occurrence-
    // scoped overrides. Changes to source, text, voice or selection fail closed.
    const previous=session.items.filter(i=>i.selected).map(item=>{
      if(!Object.keys(item.pronunciationOverrides??{}).length)return item;
      const original={...item,pronunciationOverrides:undefined};
      if(snapshotHash(contextualOverrides(original))!==snapshotHash(item.pronunciationOverrides)||
         !draftSpeechEligibility(item.spokenText,item.pronunciationOverrides).eligible)
        throw Error('TTS_RECOVERY_INPUT_CHANGED');
      return original;
    });
    if(this.ttsSessionHash(batch,row,previous)!==wait.inputHash)throw Error('TTS_RECOVERY_INPUT_CHANGED');
    wait.projectedFrom={inputHash:wait.inputHash,checkedAt:Date.now(),
      ...(wait.blockReason==='CLEANUP_OR_IDENTITY'?{priorBlock:wait.blockReason}:{})};
    wait.inputHash=inputHash;
  }
  private voiceFailure(job: NonNullable<StudioSession['voiceJobs']>[number]): TtsFailureEvidence {
    const last=job.resourceDiagnostics?.chunkProgress?.slice(-1)[0];
    return { failureCategory:job.failureCategory??'UNKNOWN',error:job.error,itemId:job.itemId,elapsedMs:job.elapsedMs,
      completedChunks:Number.isInteger(last?.index)?Number(last.index):null,
      totalChunks:Number.isInteger(last?.total)?Number(last.total):null,
      checkpointReference:job.checkpointReference??null,deadline:job.resourceDiagnostics?.deadline,phaseMs:job.resourceDiagnostics?.phaseMs,
      admission:job.resourceDiagnostics?.admission, inferenceStarted:job.resourceDiagnostics?.inferenceStarted,
      peakRssMiB:job.resourceDiagnostics?.samples?.length?Math.max(...job.resourceDiagnostics.samples.map(sample=>sample.peakRssMiB)):null,
      minimumAvailableMiB:job.resourceDiagnostics?.samples?.length?Math.min(...job.resourceDiagnostics.samples.map(sample=>sample.availableMiB)):null };
  }
  async authorizeTtsAdmissionContinuation(request:TtsTimeoutRequest,requestId:string) {
    return this.serializeAuto(async()=>{
      const batch=await this.getAuto(request.batchId), existing=batch.ttsAdmissionContinuation;
      if(existing){
        if(existing.requestId===requestId&&existing.sessionId===request.sessionId&&existing.itemId===request.itemId&&
          existing.failedAt===request.failedAt&&existing.status==='WAITING')return;
        throw new ConflictException('TTS_ADMISSION_CONTINUATION_ALREADY_AUTHORIZED');
      }
      const prior=batch.ttsTimeoutRecovery;
      if(this.hasActiveAuto()||this.studio.hasHeavyWorker()||batch.cancelRequested||batch.status!=='BLOCKED'||
        prior?.status!=='BLOCKED'||prior.blockReason!=='RETRY_EXHAUSTED'||prior.retries!==1||
        batch.ttsWait?.status!=='RESOLVED'||batch.ttsWait.retries!==1||!batch.dispatch?.recovery?.cacheOnly)
        throw new ConflictException('TTS_ADMISSION_CONTINUATION_INELIGIBLE');
      if((await this.listAuto()).some(other=>other.id!==batch.id&&(['QUEUED','RUNNING'].includes(other.status)||
        (activeTtsRecovery(other)&&activeTtsRecovery(other).status!=='RESOLVED'))))
        throw new ConflictException('TTS_ADMISSION_CONTINUATION_CONFLICT');
      const row=batch.results.find(result=>result.sessionId===request.sessionId&&result.status==='RESOURCE_STOPPED'&&
        result.checkpoint==='DRAFT'&&result.assessmentId&&result.collectionId&&!result.renderJobId);
      if(!row||prior.sessionId!==row.sessionId||prior.sourceUrl!==row.sourceUrl||row.voiceFailure?.itemId!==request.itemId)
        throw new ConflictException('TTS_ADMISSION_SESSION_MISMATCH');
      const {session,inputHash}=await this.exactTtsSession(batch,row);
      const failure=session.voiceJobs?.slice(-1)[0],diagnostic=failure?.resourceDiagnostics;
      const item=session.items.find(item=>item.selected&&item.id===request.itemId);
      const admission=diagnostic?.admission;
      const policy=ttsAdmission(admission?.samples??[],'WARM',true);
      // V1.2.2 persisted this preflight refusal as RESOURCE_GUARD_STOP. Accept only
      // that exact legacy failure shape, with the mandatory requirements satisfied.
      if(!item||item.voiceSettings?.voice!==batch.request.voice||item.voiceSettings?.speed!==batch.request.speed||
        !failure||failure.itemId!==item.id||failure.status!=='ERROR'||failure.completedAt!==request.failedAt||
        failure.failureCategory!=='RESOURCE_GUARD_STOP'||failure.error!=='RESOURCE_GUARD_STOP: sustained WARM headroom admission denied'||
        diagnostic?.workerStarts!==0||diagnostic.chunkProgress?.length!==0||diagnostic.phaseMs?.synthesis!==null||
        admission?.phase!=='WARM'||admission.allowed!==false||!policy.allowed||!policy.warnings.includes('LOW_MEMORY_WARNING')||
        failure.ttsInputHash!==prepareTtsInput(item.spokenText,item.pronunciationOverrides).ttsInputHash||
        prior.inputHash!==inputHash||batch.ttsWait.inputHash!==inputHash)
        throw new ConflictException('STALE_TTS_ADMISSION_FAILURE');
      const [collection,assessment]=await Promise.all([
        this.conversations.engine.collection(row.collectionId),this.ai.evaluator.get(row.assessmentId)]);
      if(collection.collection.root.url!==row.sourceUrl||assessment.collectionId!==row.collectionId||
        assessment.rootSourceId!==collection.collection.root.id)throw Error('TTS_RECOVERY_ASSESSMENT_CHANGED');
      const selected=session.items.filter(item=>item.selected).sort((a,b)=>a.order-b.order);
      const saved=selected.filter(other=>other.id!==item.id).map(other=>currentNarration(session,other));
      if(saved.length!==2||saved.some(asset=>!asset)||currentNarration(session,item))
        throw new ConflictException('TTS_ADMISSION_SAVED_NARRATION_MISMATCH');
      await this.studio.withProductionWorker(async()=>{
        await this.studio.verifyPreviousTtsWorker(diagnostic.ownedWorkerPid);
        for(const asset of saved)await this.studio.verifyProductionAudio(session.id,asset);
      });
      batch.ttsAdmissionContinuation={status:'WAITING',requestId,failedAt:request.failedAt,itemId:item.id,
        sessionId:row.sessionId,sourceUrl:row.sourceUrl,inputHash,nextProbeAt:Date.now(),probes:0,retries:0,
        previousFailure:failure.error,priorFailure:{...this.voiceFailure(failure),classification:'ADMISSION_DENIED',inferenceStarted:false},
        reusedAssetIds:saved.map(asset=>asset.id)};
      await this.saveAuto(batch);
    });
  }
  async authorizeTtsTimeoutRecovery(request:TtsTimeoutRequest, requestId:string) {
    return this.serializeAuto(async()=>{
      const batch=await this.getAuto(request.batchId),existing=batch.ttsTimeoutRecovery;
      if(existing){
        if(existing.requestId===requestId&&existing.sessionId===request.sessionId&&existing.itemId===request.itemId&&
           existing.failedAt===request.failedAt&&existing.status==='WAITING')return;
        throw new ConflictException('TTS_TIMEOUT_RETRY_ALREADY_AUTHORIZED');
      }
      if(this.hasActiveAuto()||this.studio.hasHeavyWorker()||
          batch.status!=='FAILED'||batch.ttsWait?.status!=='RESOLVED'||batch.ttsWait.retries!==1||!batch.dispatch?.recovery?.cacheOnly)
        throw new ConflictException('TTS_TIMEOUT_RECOVERY_INELIGIBLE');
      if((await this.listAuto()).some(other=>{
        const wait=activeTtsRecovery(other);
        return other.id!==batch.id&&(['QUEUED','RUNNING'].includes(other.status)||wait&&wait.status!=='RESOLVED');
      }))throw new ConflictException('TTS_TIMEOUT_RECOVERY_CONFLICT');
      const row=batch.results.find(result=>result.sessionId===request.sessionId&&result.status==='TTS_FAILED'&&
         result.checkpoint==='DRAFT'&&result.assessmentId&&result.collectionId&&!result.renderJobId);
      if(!row||batch.ttsWait.sessionId!==row.sessionId||batch.ttsWait.sourceUrl!==row.sourceUrl)
        throw new ConflictException('TTS_TIMEOUT_SESSION_MISMATCH');
      const {session,inputHash}=await this.exactTtsSession(batch,row);
      const failure=session.voiceJobs?.slice(-1)[0],item=session.items.find(item=>item.id===request.itemId&&item.selected);
      if(!item||!failure||failure.status!=='ERROR'||failure.failureCategory!=='TIMEOUT'||
          failure.completedAt!==request.failedAt||failure.itemId!==request.itemId||
          failure.ttsInputHash!==prepareTtsInput(item.spokenText,item.pronunciationOverrides).ttsInputHash||
          batch.ttsWait.inputHash!==inputHash)throw new ConflictException('STALE_TTS_TIMEOUT_FAILURE');
      const [collection,assessment]=await Promise.all([
        this.conversations.engine.collection(row.collectionId),this.ai.evaluator.get(row.assessmentId)]);
      if(collection.collection.root.url!==row.sourceUrl||assessment.collectionId!==row.collectionId||
         assessment.rootSourceId!==collection.collection.root.id)throw Error('TTS_RECOVERY_ASSESSMENT_CHANGED');
      const checkpoint=await this.studio.withProductionWorker(()=>this.studio.verifyTtsTimeoutRecovery(
        session,request.itemId,batch.request.voice,batch.request.speed,failure.resourceDiagnostics?.ownedWorkerPid));
      row.voiceFailure={...this.voiceFailure(failure),...checkpoint};
      row.warnings=[failure.error];
      batch.ttsTimeoutRecovery={status:'WAITING',requestId,failedAt:request.failedAt,itemId:request.itemId,
        checkpointReference:checkpoint.checkpointReference,sessionId:row.sessionId,sourceUrl:row.sourceUrl,inputHash,
        previousFailure:failure.error,nextProbeAt:Date.now(),probes:0,retries:0};
      await this.saveAuto(batch);
    });
  }
  async adoptTtsResourceWait(id: string) {
    return this.serializeAuto(async()=>{
      const batch=await this.getAuto(id);
      const editorial=this.savedEditorialTtsCandidate(batch);
      if(batch.ttsWait&&!editorial || (!editorial&&(!batch.dispatch?.recovery?.cacheOnly||batch.status!=='FAILED')))return batch.ttsWait;
      const row=editorial??batch.results.find(result=>result.status==='TTS_FAILED'&&result.sessionId&&result.assessmentId&&
        result.collectionId&&!result.renderJobId&&result.checkpoint==='DRAFT');
      if(!row)return undefined;
      const {session,inputHash}=await this.exactTtsSession(batch,row);
      const failure=session.voiceJobs?.filter(job=>job.status==='ERROR').slice(-1)[0];
      if(!/^(RESOURCE_GUARD_STOP|ADMISSION_DENIED):/.test(failure?.error??''))return undefined;
      const collection=await this.conversations.engine.collection(row.collectionId);
      const assessment=await this.ai.evaluator.get(row.assessmentId);
      if(collection.collection.root.url!==row.sourceUrl||assessment.collectionId!==row.collectionId||
         assessment.rootSourceId!==collection.collection.root.id)throw Error('TTS_RECOVERY_ASSESSMENT_CHANGED');
      if(editorial){
        const item=session.items.find(item=>item.selected&&item.id===failure.itemId);
        if(!item||failure.failureCategory!==row.voiceFailure?.failureCategory||
          !matchesInterruptedReading(item,failure.ttsInputHash)||
          session.items.some(item=>{
            if(!item.selected)return false;
            const overrides=contextualOverrides(item);
            // Bind admission to the original persisted failure and selection.
            // The corrected projection may invalidate unfinished chunks. Never
            // admit a correction that would invalidate already measured WAVs.
            if(currentNarration(session,item)&&prepareTtsInput(item.spokenText,overrides).ttsInputHash!==
                prepareTtsInput(item.spokenText,item.pronunciationOverrides).ttsInputHash)return true;
            return !draftSpeechEligibility(item.spokenText,overrides).eligible;
          }))
          throw Error('TTS_RECOVERY_INPUT_CHANGED');
        await this.studio.withProductionWorker(async()=>{
          await this.studio.verifyPreviousTtsWorker(failure.resourceDiagnostics?.ownedWorkerPid);
          for(const target of session.items.filter(i=>i.selected)){
            const wav=currentNarration(session,target);
            if(wav)await this.studio.verifyProductionAudio(session.id,wav);
          }
        });
      }
      if(batch.ttsWait)(batch.priorTtsWaits??=[]).push(batch.ttsWait);
      batch.ttsWait={status:'WAITING',sessionId:row.sessionId,sourceUrl:row.sourceUrl,inputHash,
        previousFailure:failure.error,nextProbeAt:Date.parse(failure.completedAt)+60000,probes:0,retries:0};
      await this.saveAuto(batch);
      return batch.ttsWait;
    });
  }
  // Only a new, explicitly scoped invocation can resume verified progress
  // after the existing synthesis retry. It must never be armed by a tick.
  interruptedEditorialCheckpoint(batch:AutonomousProductBatch,session:string) {
    const prior=batch.ttsWait;
    if(!session||batch.status!=='PARTIAL'||batch.cancelRequested||batch.ttsTimeoutRecovery||
       batch.ttsAdmissionContinuation||prior?.checkpointResume||prior?.status!=='BLOCKED'||
       prior.blockReason!=='RETRY_EXHAUSTED'||prior.retries!==1||prior.sessionId!==session||
       process.env.STUDIO_AUTOMATION_EDITORIAL_RESUME_BATCH!==batch.id||
       process.env.STUDIO_AUTOMATION_EDITORIAL_TTS_SESSION!==session)return;
    return batch.results.find(row=>row.sessionId===session&&row.sourceUrl===prior.sourceUrl&&
      row.status==='RESOURCE_STOPPED'&&row.checkpoint==='DRAFT'&&row.editorialRecovery?.outcome==='FAILED'&&
      row.assessmentId&&row.collectionId&&!row.renderJobId&&row.voiceFailure?.failureCategory==='RESOURCE_GUARD_STOP'&&
      (row.voiceFailure.completedChunks??0)>0&&(row.voiceFailure.completedChunks??0)<(row.voiceFailure.totalChunks??0));
  }
  async resumeEditorialCheckpoint(id:string,sessionId:string){
    return this.serializeAuto(async()=>{
      const batch=await this.getAuto(id);
      const row=this.interruptedEditorialCheckpoint(batch,sessionId),wait=batch.ttsWait;
      if(!row?.voiceFailure||!wait||this.studio.hasHeavyWorker()||this.hasActiveAuto())return;
      const {session,inputHash}=await this.exactTtsSession(batch,row);
      const job=session.voiceJobs?.slice(-1)[0];
      if(wait.inputHash!==inputHash||job?.status!=='ERROR'||job.itemId!==row.voiceFailure.itemId||
         job.error!==row.voiceFailure.error||job.failureCategory!=='RESOURCE_GUARD_STOP'||
         !job.checkpointReference||job.checkpointReference!==row.voiceFailure.checkpointReference||
         !job.resourceDiagnostics?.ownedWorkerPid)throw Error('TTS_RECOVERY_INPUT_CHANGED');
      const item=session.items.find(x=>x.selected&&x.id===job.itemId);
      if(!item||job.ttsInputHash!==prepareTtsInput(item.spokenText,item.pronunciationOverrides).ttsInputHash)
        throw Error('TTS_RECOVERY_INPUT_CHANGED');
      const proof=await this.studio.withProductionWorker(async()=>{
        const actual=await this.studio.verifyTtsTimeoutRecovery(session,job.itemId,batch.request.voice,batch.request.speed,
          job.resourceDiagnostics.ownedWorkerPid);
        for(const asset of session.voiceAssets??[]){
          const target=session.items.find(i=>i.id===asset.itemId&&i.selected);
          if(target&&currentNarration(session,target)?.id===asset.id)await this.studio.verifyProductionAudio(session.id,asset);
        }
        return actual;
      });
      if(!proof.completedChunks||proof.completedChunks>=proof.totalChunks||proof.checkpointReference!==job.checkpointReference||
        proof.completedChunks!==row.voiceFailure.completedChunks||proof.totalChunks!==row.voiceFailure.totalChunks)
        throw Error('TTS_CHECKPOINT_PROGRESS_CHANGED');
      wait.checkpointResume={reference:proof.checkpointReference,completed:proof.completedChunks,
        previousProbes:wait.probes,previousFailure:wait.previousFailure,stoppedFailure:job.error,authorizedAt:Date.now()};
      wait.previousProbes=(wait.previousProbes??0)+wait.probes;
      wait.probes=0;wait.status='WAITING';wait.nextProbeAt=Date.now()+60000;
      delete wait.blockReason;
      await this.saveAuto(batch);
      return wait;
    });
  }
  savedEditorialTtsCandidate(batch:AutonomousProductBatch) {
    if(process.env.STUDIO_AUTOMATION_EDITORIAL_RESUME_BATCH!==batch.id||batch.cancelRequested||
      (batch.ttsWait&&(batch.ttsWait.status!=='RESOLVED'||batch.ttsWait.sessionId===process.env.STUDIO_AUTOMATION_EDITORIAL_TTS_SESSION))||
      batch.status!=='PARTIAL')return undefined;
    const session=process.env.STUDIO_AUTOMATION_EDITORIAL_TTS_SESSION;
    if(!session)return undefined;
    return batch.results.find(row=>row.sessionId===session&&row.status==='TTS_FAILED'&&row.checkpoint==='DRAFT'&&
      row.assessmentId&&row.collectionId&&!row.renderJobId&&row.editorialRecovery?.outcome==='FAILED'&&
      ['RESOURCE_GUARD_STOP','ADMISSION_DENIED'].includes(row.voiceFailure?.failureCategory??''));
  }
  async probeTtsResourceWait(id: string, now: number) {
    return this.serializeAuto(async()=>{
      const batch=await this.getAuto(id), wait=activeTtsRecovery(batch);
      if(!wait || this.hasActiveAuto() || this.studio.hasHeavyWorker())return wait;
      if(wait.status==='RETRYING'){
        wait.status='BLOCKED';wait.blockReason='RETRY_EXHAUSTED'; // A restart cannot consume the same recovery retry twice.
        batch.status='BLOCKED';batch.completedAt=new Date(now).toISOString();
        await this.saveAuto(batch);
        return wait;
      }
      if(wait.status!=='WAITING'||now<wait.nextProbeAt)return wait;
      wait.probes++;
      // A single persisted wait spans process restarts. Reserve no synthesis
      // attempt until actual inference; a healthy probe can race with allocation.
      const delays=ADMISSION_DELAYS_SECONDS;
      wait.nextProbeAt=now+1000*delays[Math.min(wait.probes,delays.length-1)];
      await this.saveAuto(batch);
      const row=batch.results.find(result=>result.sessionId===wait.sessionId&&result.sourceUrl===wait.sourceUrl);
      try{
        if(!row||(await this.exactTtsSession(batch,row)).inputHash!==wait.inputHash)
          throw Error('TTS_RECOVERY_INPUT_CHANGED');
        wait.admission=await this.studio.withProductionWorker(()=>this.studio.productionTtsAdmission());
        if(wait.admission.allowed){
          wait.status='RETRYING';
          batch.status='QUEUED';batch.completedAt=null;row.status='RESOURCE_STOPPED';
          await this.saveAuto(batch);
          this.scheduleAuto(id);
          return wait;
        }
      }catch{wait.status='BLOCKED';wait.blockReason='CLEANUP_OR_IDENTITY';}
      if(wait.status==='WAITING'&&wait.probes>=delays.length){wait.status='BLOCKED';wait.blockReason='ADMISSION_DENIED';}
      await this.saveAuto(batch);
      return wait;
    });
  }
  // Explicitly scoped only. An interrupted projection must prove its old
  // fingerprint. A later cold denial after real WAV progress may receive one
  // last operator-requested probe past its deadline, with no counter reset.
  interruptedAdmission(batch:AutonomousProductBatch,session:string){
    const w=batch.ttsWait;
    if(!session||batch.cancelRequested||batch.status!=='PARTIAL'||!w||activeTtsRecovery(batch)!==w||
      w.status!=='BLOCKED'||w.sessionId!==session||w.finalAdmissionCheck||
      process.env.STUDIO_AUTOMATION_EDITORIAL_RESUME_BATCH!==batch.id||
      process.env.STUDIO_AUTOMATION_EDITORIAL_TTS_SESSION!==session)return;
    const projection=w.blockReason==='CLEANUP_OR_IDENTITY'&&!w.projectedFrom&&
      w.probes>0&&w.probes<ADMISSION_DELAYS_SECONDS.length;
    const deferred=w.blockReason==='ADMISSION_DENIED'&&w.probes===ADMISSION_DELAYS_SECONDS.length&&
      w.retries===1&&w.previousProbes===undefined&&Date.now()>=w.nextProbeAt&&
      w.admission?.phase==='COLD'&&!w.admission.allowed&&w.admission.denialReason==='SYNTHESIS_HEADROOM';
    if(!projection&&!deferred)return;
    return batch.results.find(r=>r.sourceUrl===w.sourceUrl&&r.sessionId===session&&r.checkpoint==='DRAFT'&&
      r.status==='RESOURCE_STOPPED'&&r.editorialRecovery?.outcome==='FAILED'&&!r.renderJobId&&
      r.voiceFailure?.failureCategory==='ADMISSION_DENIED'&&r.voiceFailure.inferenceStarted===false&&
      r.voiceFailure.admission?.phase==='WARM'&&!r.voiceFailure.admission.allowed);
  }
  async rearmTtsAdmission(id: string) {
    return this.serializeAuto(async()=>{
      const batch=await this.getAuto(id),wait=batch.ttsWait;
      const row=wait&&this.interruptedAdmission(batch,wait.sessionId);
      if(row&&wait&&!this.studio.hasHeavyWorker()&&!this.hasActiveAuto()){
        const {session,inputHash}=await this.exactTtsSession(batch,row);
        const job=session.voiceJobs?.slice(-1)[0];
        const target=session.items.find(i=>i.selected&&i.id===job?.itemId);
        if(!job||!target||job.status!=='ERROR'||job.itemId!==row.voiceFailure?.itemId||
          job.error!==row.voiceFailure.error||job.failureCategory!=='ADMISSION_DENIED'||
          job.resourceDiagnostics?.inferenceStarted!==false||!job.resourceDiagnostics.ownedWorkerPid||
          job.ttsInputHash!==prepareTtsInput(target.spokenText,target.pronunciationOverrides).ttsInputHash)
          throw Error('TTS_RECOVERY_INPUT_CHANGED');
        const owned=job.resourceDiagnostics.ownedWorkerPid;
        const generated=row.audioExecution?.filter(a=>a.outcome==='GENERATED')??[];
        if(!generated.length)throw Error('TTS_RECOVERY_AUDIO_MISSING');
        await this.studio.withProductionWorker(async()=>{
          await this.studio.verifyPreviousTtsWorker(owned);
          for(const wav of row.audioExecution){
            const item=session.items.find(i=>i.id===wav.itemId&&i.selected);
            const asset=item&&currentNarration(session,item);
            if(!asset||asset.id!==wav.assetId)throw Error('TTS_RECOVERY_AUDIO_MISSING');
            await this.studio.verifyProductionAudio(session.id,asset);
          }
        });
        if(wait.blockReason==='CLEANUP_OR_IDENTITY'){
          this.bindContextualProjection(batch,row,session,inputHash);
          wait.nextProbeAt=Date.now()+60000;
        }else{
          if(inputHash!==wait.inputHash||currentNarration(session,target))
            throw Error('TTS_RECOVERY_INPUT_CHANGED');
          wait.finalAdmissionCheck={itemId:target.id,requestedAt:Date.now(),previousProbes:wait.probes};
        }
        wait.status='WAITING';
        delete wait.blockReason;
        await this.saveAuto(batch);
        return wait;
      }
      if(wait?.status!=='BLOCKED'||wait.blockReason!=='ADMISSION_DENIED'||wait.retries||
        (process.env.STUDIO_AUTOMATION_EDITORIAL_TTS_SESSION&&(wait.previousProbes||
          wait.sessionId!==process.env.STUDIO_AUTOMATION_EDITORIAL_TTS_SESSION||
          id!==process.env.STUDIO_AUTOMATION_EDITORIAL_RESUME_BATCH)))return;
      wait.previousProbes=(wait.previousProbes??0)+wait.probes;
      wait.probes=0;wait.status='WAITING';wait.nextProbeAt=Date.now()+60000;
      delete wait.blockReason;
      await this.saveAuto(batch);
      return wait;
    });
  }
  private async parkTtsResourceFailure(batch:AutonomousProductBatch,row:AutonomousVideoResult,message:string) {
    const {inputHash}=await this.exactTtsSession(batch,row);
    const previous=batch.ttsWait;
    batch.ttsWait={status:previous?.retries||message.includes('CLEANUP_UNVERIFIED')?'BLOCKED':'WAITING',
      sourceUrl:row.sourceUrl,sessionId:row.sessionId,inputHash,nextProbeAt:Date.now()+60000,
      probes:previous?.probes??0,retries:previous?.retries??0,previousFailure:message,admission:previous?.admission,previousProbes:previous?.previousProbes,
      blockReason:previous?.retries?'RETRY_EXHAUSTED':message.includes('CLEANUP_UNVERIFIED')?'CLEANUP_OR_IDENTITY':undefined};
    row.status='RESOURCE_STOPPED';row.warnings=[message];
    batch.status='BLOCKED';
  }

  private async executeAuto(id: string) {
    let job: AutonomousProductBatch;
    try {
      job = await this.getAuto(id);
      await this.studio.withProductionWorker(async () => {
        await this.checkAuto(job);
        job.status = 'RUNNING';
        job.startedAt ??= new Date().toISOString();
        await this.saveAuto(job);
        const deadlineAt=Date.now()+job.request.maxRunMs;
        const recoveryWait=activeTtsRecovery(job);
        if(recoveryWait?.status==='RETRYING'){
          const wait=recoveryWait;
          const row=job.results.find(result=>result.sessionId===wait.sessionId&&result.sourceUrl===wait.sourceUrl);
          if(!row||(await this.exactTtsSession(job,row).catch(()=>null))?.inputHash!==wait.inputHash){
            wait.status='BLOCKED';wait.blockReason='CLEANUP_OR_IDENTITY';job.status='BLOCKED';
            job.errors.push('TTS_RECOVERY_INPUT_CHANGED');
            return;
          }
          delete row.voiceFailure;
          row.audioExecution=[];
          try {
            await this.continueAutomaticDraft(job,row,deadlineAt);
            if(row.audioExecution.some(audio=>audio.outcome==='GENERATED'))wait.retries++;
            wait.status='RESOLVED';
            if(row.editorialRecovery&&row.status==='COMPLETED')row.editorialRecovery.outcome='RENDER_CHECKED';
            job.status=row.status==='COMPLETED'?'COMPLETED':row.status==='WAITING_HUMAN'?'PARTIAL':'FAILED';
            job.stage='COMPLETED';
          } catch(error) {
            const message=(error as Error).message;
            if(row.voiceFailure?.inferenceStarted||row.audioExecution.some(audio=>audio.outcome==='GENERATED'))wait.retries++;
            const denied=row.voiceFailure?.failureCategory==='ADMISSION_DENIED';
            const resource=denied||/RESOURCE_|CLEANUP_UNVERIFIED/.test(message);
            if(resource){
              if(denied&&!row.voiceFailure?.inferenceStarted&&wait.probes<ADMISSION_DELAYS_SECONDS.length){
                wait.status='WAITING';
                wait.admission=row.voiceFailure?.admission;
                wait.nextProbeAt=Math.max(wait.nextProbeAt,Date.now()+60000);
              }else{
                wait.status='BLOCKED';wait.blockReason=denied?'ADMISSION_DENIED':
                /CLEANUP_UNVERIFIED/.test(message)?'CLEANUP_OR_IDENTITY':'RETRY_EXHAUSTED';
              }
              job.status=wait.status==='WAITING'?'PARTIAL':'BLOCKED';row.status='RESOURCE_STOPPED';row.warnings=[message];
            }
            else {wait.status='RESOLVED';job.status='FAILED';row.status=row.renderJobId?'RENDER_FAILED':'TTS_FAILED';row.warnings=[message];}
          }
          return;
        }
        if(process.env.STUDIO_AUTOMATION_EDITORIAL_RESUME_BATCH===job.id){
          const row=job.results.find(result=>result.sourceUrl===job.resumeCandidateUrl&&result.editorialRecovery?.outcome==='QUEUED');
          if(!row)throw Error('SAVED_EDITORIAL_CHECKPOINT_REQUIRED');
          try{
            if(row.checkpoint!=='RENDER_SUBMITTED'&&row.checkpoint!=='PREPARED')await this.recheckSavedEditorial(job,row);
            if(!['CONTENT_QUALITY_FAILED','CONTENT_NOT_ENOUGH'].includes(row.failureCode)&&row.status!=='NOT_ENOUGH_CONTENT'&&(row.editorialRecovery.speechRecovery||row.editorialRecovery.mediaRecovery||row.warnings[0]==='PRONUNCIATION_REVIEW_REQUIRED'||
              row.checkpoint==='PREPARED'||row.checkpoint==='RENDER_SUBMITTED'))
              await this.continueAutomaticDraft(job,row,deadlineAt);
            row.editorialRecovery.outcome=row.status==='COMPLETED'?'RENDER_CHECKED':
              row.status==='WAITING_HUMAN'?'REVIEW_REQUIRED':
                ['QUALITY_FAILED','NOT_ENOUGH_CONTENT'].includes(row.status)?'REJECTED':'FAILED';
          }catch(error){
            row.editorialRecovery.outcome='FAILED';
            const message=(error as Error).message;
            row.status=row.renderJobId||row.renderMediaRecovery||message.startsWith('LOCAL_MEDIA_REQUIRED')?'RENDER_FAILED':message.startsWith('SAVED_EDITORIAL_')?'QUALITY_FAILED':'TTS_FAILED';
            row.warnings=[message];
          }
          delete job.resumeCandidateUrl;
          job.status=job.results.filter(entry=>entry.status==='COMPLETED').length>=job.request.targetVideos?'COMPLETED':'PARTIAL';
          job.stage='COMPLETED';
          return;
        }
        const recovery=job.dispatch?.recovery;
        const scope=process.env.STUDIO_AUTOMATION_COLLECTION_BATCH;
        if (scope && (!recovery?.continuation || recovery.batchId!==scope))
          throw Error('SAVED_COLLECTION_SCOPE_MISMATCH');
        let collections: ThreadCollection[];
        if (recovery) {
          const original=await this.getAuto(recovery.batchId);
          const saved=original.results.find(row=>row.collectionId===recovery.collectionId && row.sourceUrl===recovery.sourceUrl);
          const eligible=saved && await this.savedAssessmentCandidate(original,saved,Date.now(),true);
          if (!eligible || (recovery.continuation && !eligible.continuation))
            throw Error('SAVED_COLLECTION_RECOVERY_INELIGIBLE');
          collections=[(await this.conversations.engine.collection(recovery.collectionId)).collection];
          job.collected={discoveredRoots:0,collectedReplies:collections[0].replies.length};
          if(eligible.requiresFreshEvidence) {
            if(!scope || scope!==original.id || !this.productionLiveAuthorized())
              throw Error('SAVED_COLLECTION_LIVE_VERIFICATION_REQUIRED');
            // Verify one exact permalink, with the original provider and budget. No query,
            // no replacement of the historical collection or selection from newly seen replies.
            this.requireContentSource(original.dispatch);
            this.requirePinnedDiscovery(original);
            const originalInput=collections[0];
            const inputHash=snapshotHash(originalInput);
            const prior=job.sourceRecheck;
            if(prior){
              if(prior.status!=='VERIFIED'||prior.inputHash!==inputHash||prior.collectionId!==recovery.collectionId||
                 !(Date.parse(prior.observedAt)<=Date.now()&&Date.now()-Date.parse(prior.observedAt)<=86400000))
                throw Error('SAVED_SOURCE_RECHECK_INTERRUPTED_OR_STALE');
            }else{
              job.sourceRecheck={status:'STARTED',collectionId:recovery.collectionId,inputHash,audits:[]};
              await this.saveAuto(job);
              const check=job.sourceRecheck;
              try{
                const current=await this.quality.data.studio.withControlledCollection(()=>
                  this.quality.engine.provider.enrich(recovery.sourceUrl,a=>check.audits.push(structuredClone(a)),
                    {...DEEP_CONVERSATION_BUDGET,adaptiveNarrationSpeed:job.request.speed}));
                this.conversations.engine.verifySavedConversation(originalInput,current);
                check.captureHash=snapshotHash(current);
                check.observedAt=current.root.provenance.observedAt;
                if(!check.audits.length || !check.audits.every(a=>a.resources?.cleanupVerified&&a.resources.monitorExited&&
                  a.resources.remainingPids?.length===0))throw Error('CONVERSATION_BROWSER_CLEANUP_UNVERIFIED');
                check.status='VERIFIED';
              } catch(error) {
                check.status='FAILED';
                const code=(error as Error).message;
                check.reason=/^[A-Z0-9_]{1,110}$/.test(code)?code:'SAVED_SOURCE_CHECK_FAILED';
                const incomplete=!check.audits.length || check.audits.some(a=>!a.resources?.cleanupVerified||
                  !a.resources.monitorExited||a.resources.remainingPids?.length!==0);
                if(incomplete||isBrowserInfrastructureFailure(code)){
                  job.browserInfrastructure={failureCode:incomplete?'CONVERSATION_BROWSER_CLEANUP_UNVERIFIED':code,
                    cleanupVerified:!incomplete&&!!check.audits.length&&check.audits.every(a=>a.resources?.cleanupVerified&&a.resources.monitorExited),
                    diagnosticReference:snapshotHash(check)};
                  job.status='BLOCKED';job.errors.push(job.browserInfrastructure.failureCode);return;
                }
                throw Error(check.reason);
              } finally { await this.saveAuto(job); }
            }
          }
        } else {
          this.requireContentSource(job.dispatch);
          if (!this.quality) throw Error('AUTONOMOUS_DISCOVERY_UNAVAILABLE');
          this.requirePinnedDiscovery(job);
          const previousRoots=job.discoveryRunId?[]:(await this.listAuto()).filter(row=>row.id!==id)
            .flatMap(row=>row.collected?.attemptedRootIds??row.results.map(result=>canonicalPost(result.sourceUrl)?.id));
          const acceptedRoots=process.env.STUDIO_AUTOMATION_BATCH_PILOT==='1'?
            (process.env.STUDIO_AUTOMATION_PILOT_EXCLUDED_ROOTS??'').split(',').filter(id=>/^[a-zA-Z0-9_-]{1,64}$/.test(id)):[];
          const excludeRootIds=[...new Set([...previousRoots.filter(Boolean),...acceptedRoots,...(job.dispatch?.excludedRootIds??[])])].slice(-1000);
          const checkpoint={
            productionTarget:job.request.targetVideos,
            runStarted:async(run:QualityRun)=>{
              job.discoveryRunId=run.id;
              await this.saveAuto(job);
            },
            collectionSaved:async(run:QualityRun, collection:ThreadCollection,index:number)=>{
              if(!job.dispatch || (run.execution!=='LIVE'&&!this.authoredAcceptanceSource()))return;
              const key=canonicalPost(collection.root.url)?.id;
              if(!key||!(run.attemptedRootIds??job.collected?.attemptedRootIds??[]).includes(key)||
                job.results.some(row=>canonicalPost(row.sourceUrl)?.id===key))return;
              if(run.captureHashes?.[collection.root.url]!==hash(collection))
                throw Error('QUALITY_CAPTURE_INTEGRITY');
              const imported=await this.conversations.engine.importCollection(collection,'auto-'+job.id+'-'+index);
              const collectionId=imported.results[0]?.collectionId;
              if(!collectionId)throw Error('AUTONOMOUS_COLLECTION_IMPORT_FAILED');
              job.results.push({sourceUrl:collection.root.url,collectionId,assessmentId:null,sessionId:null,
                renderJobId:null,status:'PENDING_EDITORIAL',checkpoint:'COLLECTED',selectedSourceIds:[],
                collectionSupply:collection.acquisition?.supply,
                estimatedSeconds:null,measuredSeconds:null,timelineSeconds:null,warnings:[]});
              await this.saveAuto(job);
            },
          };
          let run = job.discoveryRunId ? await this.quality.engine.get(job.discoveryRunId)
            : await this.quality.data.studio.withControlledCollection(() => this.quality.engine.start({
              requestId:'auto-'+id, style:'SERIOUS', topic:job.request.topic, keywords:job.request.keywords,
              maxPosts:job.request.maxCandidates, maxEnrich:job.request.maxEnrich, priority:'BALANCED',
              ...(job.dispatch?.contentFirst?{contentFirst:true}:{}),
              ...(job.dispatch?.feedUrl?{feedUrl:job.dispatch.feedUrl}:{}),
              minInteractions:0, maxRunMs:job.request.maxRunMs, collectionBudget:{
                ...DEEP_CONVERSATION_BUDGET,adaptiveNarrationSpeed:job.request.speed,
              },
              ...(excludeRootIds.length?{excludeRootIds}:{}),
            },checkpoint));
          job.discoveryRunId=run.id;
          if((run.discoveryProvider??'THREADS_PUBLIC_BROWSER')!==this.automaticDiscoveryProvider())
            throw new ConflictException('QUALITY_DISCOVERY_PROVIDER_CONFLICT');
          if (run.status==='RUNNING') {
            if(job.discoveryResumeAttempted)throw Error('DISCOVERY_INTERRUPTED');
            job.discoveryResumeAttempted=true;
            await this.saveAuto(job);
            run=await this.quality.data.studio.withControlledCollection(()=>this.quality.engine.resume(run.id,checkpoint));
          }
          job.collected={
            discoveredRoots:run.candidates.length,collectedRoots:run.collections.length,execution:run.execution,
            discoveredSourceIds:run.candidates.map(candidate=>canonicalPost(candidate.url)?.id).filter(Boolean),
            collectedSourceIds:run.collections.map(collection=>canonicalPost(collection.root.url)?.id).filter(Boolean),
            attemptedRootIds:run.attemptedRootIds??(run.urls??[]).slice(0,run.targetCursor).map(url=>canonicalPost(url)?.id).filter(Boolean),
            collectedReplies:run.collections.reduce((n,c)=>n+c.replies.length,0),
          };
          const duplicateObservations=(run.accessAudits??[]).flatMap(audit=>
            'searchEvidence' in audit&&audit.searchEvidence?.duplicateRootIds?[audit.searchEvidence.duplicateRootIds]:[]);
          if(duplicateObservations.length)job.collected.duplicateSourceIds=[...new Set(duplicateObservations.flat())];
          job.errors = [...new Set([...job.errors,...autonomousDiscoveryErrors(run)])];
          const cleanupUnverified=(run.accessAudits??[]).some(a=>a.resources&&
            (!a.resources.cleanupVerified||!a.resources.monitorExited||a.resources.remainingPids?.length!==0));
          const fault=cleanupUnverified?'CONVERSATION_BROWSER_CLEANUP_UNVERIFIED':run.errors.find(isBrowserInfrastructureFailure);
          if (fault) {
            const audits=(run.accessAudits??[]).filter(a=>isBrowserInfrastructureFailure(a.outcome));
            job.browserInfrastructure = {failureCode:fault, diagnosticReference:run.id,
              cleanupVerified:!cleanupUnverified&&audits.length>0&&audits.every(a=>a.resources?.cleanupVerified&&a.resources.monitorExited&&a.resources.remainingPids?.length===0)};
          }
          await this.saveAuto(job);
          for(const [index,collection] of run.collections.entries())
            await checkpoint.collectionSaved(run,collection,index);
          if (fault || run.status === 'BLOCKED') {job.status='BLOCKED';return;}
          collections=run.collections.filter(collection=>!job.dispatch || run.execution!=='LIVE' ||
            job.results.some(row=>row.sourceUrl===collection.root.url));
          if((job.dispatch?.feedUrl||job.dispatch?.contentFirst)&&run.result){
            const rank=new Map(run.result.ranked.map((entry,index)=>[entry.sourceUrl,index]));
            collections.sort((a,b)=>(rank.get(a.root.url)??Infinity)-(rank.get(b.root.url)??Infinity));
            const duplicates=new Set(run.result.ranked.filter(entry=>entry.reasons.some(reason=>reason.startsWith('DUPLICATE_ROOT_OF ')))
              .map(entry=>entry.sourceUrl));
            for(const row of job.results){
              if(duplicates.has(row.sourceUrl)&&row.status==='PENDING_EDITORIAL'){
                row.status='QUALITY_FAILED';
                row.warnings=['DUPLICATE_ROOT'];
              }
            }
            collections=collections.filter(collection=>!duplicates.has(collection.root.url));
            await this.saveAuto(job);
          }
        }
        const known = new Set((await this.listAuto()).filter(row => row.id !== id)
          .flatMap(row => row.results.map(result => canonicalPost(result.sourceUrl)?.id).filter(Boolean)));
        const readyFirst=collections.map((collection,index)=>({collection,index})).sort((a,b)=>
          Number(b.collection.acquisition?.supply?.feasible===true)-Number(a.collection.acquisition?.supply?.feasible===true));
        for (const {index,collection} of readyFirst) {
          await this.checkAuto(job);
          if(this.automaticDiscoveryProvider()==='TINYSEARCH'&&!tinySearchCollectionAuthorized(collection.root.id))
            throw Error('TINYSEARCH_ACCESS_BLOCKED_COLLECTION_APPROVAL');
          if(job.resumeCandidateUrl&&job.resumeCandidateUrl!==collection.root.url)continue;
          if (!job.resumeCandidateUrl&&job.results.filter(row=>row.status==='COMPLETED').length>=job.request.targetVideos) break;
          const key = canonicalPost(collection.root.url)?.id;
          if (!key || (!recovery && known.has(key))) continue;
          let result = job.results.find(row=>canonicalPost(row.sourceUrl)?.id===key);
          if (!result) {
            result = {sourceUrl:collection.root.url, collectionId:recovery?.collectionId??null,assessmentId:null,sessionId:null,
              renderJobId:null, status:'QUALITY_FAILED', checkpoint:'RESERVED', selectedSourceIds:[],
              estimatedSeconds:null,measuredSeconds:null,timelineSeconds:null,warnings:[]};
            job.results.push(result);
            await this.saveAuto(job);
          } else if (!result.checkpoint || result.status === 'COMPLETED' || result.status === 'WAITING_HUMAN' ||
            result.status === 'NOT_ENOUGH_CONTENT' || result.status === 'AI_FAILED' || result.status === 'AI_BUDGET_EXHAUSTED') continue;
          try {
            await this.processAutomaticCollection(job,collection,result,index,deadlineAt);
          } catch (error) {
            const message=(error as Error).message;
            if (message === 'AUTONOMOUS_CANCELLED') throw error;
            if(result.sessionId&&!result.renderJobId&&/ADMISSION_DENIED|RESOURCE_GUARD_STOP|RESOURCE_(?:BROWSER_)?CLEANUP_UNVERIFIED/.test(message)){
              await this.parkTtsResourceFailure(job,result,message);
              return;
            }
            result.status=/RESOURCE/.test(message)?'RESOURCE_STOPPED':result.renderJobId||message.startsWith('LOCAL_MEDIA_REQUIRED')?'RENDER_FAILED':result.sessionId?'TTS_FAILED':'QUALITY_FAILED';
            if(result.status==='QUALITY_FAILED')result.failureCode='CONTENT_QUALITY_FAILED';
            result.warnings=[message];
          }
          if(result.status==='WAITING_HUMAN'&&job.dispatch?.reviewSlots!==undefined&&
            job.results.filter(row=>row!==result&&row.status==='WAITING_HUMAN'&&!row.reviewDeferral).length>=job.dispatch.reviewSlots)
            result.reviewDeferral='EXCEPTION_REVIEW_CAPACITY';
          await this.saveAuto(job);
          if (result.warnings.some(isAiAvailabilityFailure) || this.aiAvailability()) {
            job.status='BLOCKED';
            return;
          }
        }
        delete job.resumeCandidateUrl;
        const complete=job.results.filter(row=>row.status==='COMPLETED').length;
        job.status=complete>=job.request.targetVideos?'COMPLETED':complete||job.results.some(row=>row.status==='WAITING_HUMAN'||row.status==='AI_BUDGET_EXHAUSTED')?'PARTIAL':'FAILED';
        job.stage='COMPLETED';
      });
    } catch (error) {
      if (job) {
        const message=(error as Error).message;
        job.status=message==='AUTONOMOUS_CANCELLED'?'CANCELLED':/ACCESS|CAPTCHA|LOGIN/.test(message)?'BLOCKED':'FAILED';
        job.errors.push(message);
      }
    } finally {
      try {
        if (job) {
          job.completedAt=new Date().toISOString();
          try {job.inference=this.ai?.evaluator.requestSummary?.(automaticAiLedgerIds(job));}
          catch {job.errors.push('AI_LEDGER_SUMMARY_UNAVAILABLE');}
          await this.saveAuto(job);
        }
      } finally { this.autoRunning.delete(id); }
    }
  }
  async list() {
    const result: ProductPipelineJob[] = [];
    for (const name of await fs.readdir(this.root).catch(() => []))
      if (/^[a-f0-9-]{36}\.json$/.test(name))
        result.push(await this.get(name.slice(0, -5)));
    return result.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }
}
