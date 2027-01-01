/** Advisory headroom is deliberately separate from emergency stop conditions. */
export const TTS_RESOURCE_POLICY = {version:'tts-resource/2',coldWarningMiB:1536,warmWarningMiB:384,stopMiB:256,commitStopMiB:512,probeMaxCharacters:160,probeTimeoutMs:90000};
export type TtsFailureCategory='ADMISSION_DENIED'|'RESOURCE_GUARD_STOP'|'ALLOCATION_FAILURE'|'TIMEOUT'|'WINDOWS_OOM_EVIDENCE'|'CLEANUP_UNVERIFIED'|'AUDIO_VALIDATION_FAILED'|'UNKNOWN';
export class TtsExecutionError extends Error {
 constructor(readonly category:TtsFailureCategory,message:string,readonly evidence?:Record<string,unknown>){super(message);}
}
export function ttsResourceBlock(availableBytes:number,warm=false){
 const availableMiB=Math.floor(availableBytes/1024**2);
 return availableMiB<TTS_RESOURCE_POLICY.stopMiB?`RESOURCE_GUARD_STOP: ${availableMiB} MiB available, below ${TTS_RESOURCE_POLICY.stopMiB} MiB emergency floor. No inference started.`:null;
}
export function ttsResourceWarnings(availableBytes:number,warm=false){
 const availableMiB=Math.floor(availableBytes/1024**2),warning=warm?TTS_RESOURCE_POLICY.warmWarningMiB:TTS_RESOURCE_POLICY.coldWarningMiB;
 return availableMiB<warning?[`LOW_HEADROOM_WARNING: ${availableMiB} MiB available; ${warning} MiB is advisory, NOT a benchmarked minimum.`]:[];
}
export function ttsFailureCategory(error:unknown):TtsFailureCategory {
 if(error instanceof TtsExecutionError)return error.category;
 const message=error instanceof Error?error.message:'';
 if(message.startsWith('ADMISSION_DENIED:'))return 'ADMISSION_DENIED';
 if(message.includes('CLEANUP_UNVERIFIED'))return 'CLEANUP_UNVERIFIED';
 if(/^(?:RESOURCE_GUARD_STOP|BLOCKED_RESOURCE):/.test(message))return 'RESOURCE_GUARD_STOP';
 return 'UNKNOWN'; // A process exit or the word OOM is not Windows evidence.
}
export interface BoundedProbeExecution {
 mode:'LOCAL_BOUNDED_PROBE';approvalId:string;leaseToken:string;approved:true;
}
export const DRAFT_TTS_LIMITS={workerTimeoutMs:240000,totalTimeoutMs:300000,maxCharacters:2000};
export function ttsDeadlines(now: number, execution?: LocalTtsExecution, productionDeadlineAt?: number) {
  if (execution?.mode==='LOCAL_BOUNDED_PROBE') return {policy:execution.mode,totalDeadlineAt:now+120000,synthesisLimitMs:TTS_RESOURCE_POLICY.probeTimeoutMs};
  if (execution?.mode==='LOCAL_DRAFT_BATCH') return {policy:execution.mode,totalDeadlineAt:Math.min(execution.deadlineAt,now+DRAFT_TTS_LIMITS.totalTimeoutMs),synthesisLimitMs:DRAFT_TTS_LIMITS.workerTimeoutMs};
  if (productionDeadlineAt!==undefined) return {policy:'AUTOMATIC_PRODUCTION',totalDeadlineAt:Math.min(productionDeadlineAt,now+DRAFT_TTS_LIMITS.totalTimeoutMs),synthesisLimitMs:DRAFT_TTS_LIMITS.workerTimeoutMs};
  return {policy:'DEFAULT',totalDeadlineAt:undefined,synthesisLimitMs:120000};
}
export function ttsRemainingSynthesis(plan: ReturnType<typeof ttsDeadlines>, now: number) {
  return Math.min(plan.synthesisLimitMs,(plan.totalDeadlineAt??Infinity)-now);
}
export interface TtsFailureEvidence {
  failureCategory: TtsFailureCategory;
  error: string;
  itemId: string;
  elapsedMs: number;
  completedChunks: number | null;
  totalChunks: number | null;
  checkpointReference: string | null;
  deadline?: SynthesisMetrics['deadline'];
  phaseMs?: SynthesisMetrics['phaseMs'];
  admission?: ReturnType<typeof ttsAdmission>;
  inferenceStarted?: boolean;
  peakRssMiB?: number | null;
  minimumAvailableMiB?: number | null;
}
export interface ApprovedDraftExecution {
 mode:'LOCAL_DRAFT_BATCH';approvalId:string;leaseToken:string;approved:true;
 inputHash:string;deadlineAt:number;
}
export type LocalTtsExecution=BoundedProbeExecution|ApprovedDraftExecution;
export function validateLocalExecution(text:string,execution:LocalTtsExecution){
 if(execution.mode==='LOCAL_BOUNDED_PROBE')return validateBoundedProbe(text,execution);
 if(execution.mode!=='LOCAL_DRAFT_BATCH'||execution.approved!==true||!/^[a-f0-9-]{36}$/.test(execution.approvalId)||!/^[a-f0-9-]{36}$/.test(execution.leaseToken)||!/^[a-f0-9]{64}$/.test(execution.inputHash)||!text.trim()||[...text].length>DRAFT_TTS_LIMITS.maxCharacters||!Number.isFinite(execution.deadlineAt)||execution.deadlineAt<=Date.now()||execution.deadlineAt>Date.now()+DRAFT_TTS_LIMITS.totalTimeoutMs+1000)throw Error('INVALID_APPROVED_DRAFT_EXECUTION');
}
export function validateBoundedProbe(text:string,execution:BoundedProbeExecution){
 if(execution.mode!=='LOCAL_BOUNDED_PROBE'||execution.approved!==true||!/^[a-f0-9-]{36}$/.test(execution.approvalId)||!/^[a-f0-9-]{36}$/.test(execution.leaseToken)||!text.trim()||[...text].length>TTS_RESOURCE_POLICY.probeMaxCharacters)throw Error('INVALID_BOUNDED_PROBE_APPROVAL_OR_TEXT');
}
export interface SynthesisMetrics {
 inputCharacters:number; sentenceChunks:number; maxSentenceCharacters:number;
 elapsedMs:number; peakRssMiB:number|null; peakPrivateMiB:number|null; minimumAvailableMiB:number|null;
 modelBefore?:unknown; modelAfter?:unknown;
 runtimeBefore?:unknown;runtimeAfter?:unknown;inferenceBefore?:unknown;inferenceAfter?:unknown;
  chunkSamples?:Array<{index:number;characters:number;before:unknown;after:unknown}>;
  modelLoadStrategy?:'MMAP_ASSIGN'|'ORT_EXTERNAL';
  backend?:'pytorch'|'onnx';
  threads?:number;
  torchImported?:boolean;
  transformersImported?:boolean;
 admission?:ReturnType<typeof ttsAdmission>;
 deadline?:ReturnType<typeof ttsDeadlines>;
 phaseMs?:{modelLoad:number|null;synthesis:number|null;assembly:number|null};
 synthesizedChunks?:number; reusedChunks?:number; modelLoads?:number;
}

export interface TtsHeadroomSample {
  atMs: number;
  availableMiB: number;
  systemCommitAvailableMiB: number;
}
export const TTS_ADMISSION = { coldMiB: 1024, warmMiB: 512, coldCommitMiB: 1792, warmCommitMiB: 1024 };
// Short-lived allocations occur after the five-sample probe. Reserve
// a startup/burst margin above the stop floor for unattended inference.
export const SYNTHESIS_MARGIN = { COLD: 640, WARM: 480 } as const;
export function synthesisHeadroom(phase:'COLD'|'WARM', backend='pytorch') {
  // This local FP32 CPU profile has no torch imports or CPU heap arena.
  // Reclaimable mapped tensor pages still affect available physical memory.
  // Two Windows incidents lost over 467 MiB during warm inference despite
  // <165 MiB private worker memory. Reserve for file-backed pages + host jitter.
  if(backend==='onnx')return TTS_RESOURCE_POLICY.stopMiB+(phase==='COLD'?544:512);
  return TTS_RESOURCE_POLICY.stopMiB+SYNTHESIS_MARGIN[phase];
}
export function ttsAdmission(samples: Array<TtsHeadroomSample | null>, phase: 'COLD'|'WARM'|'RENDER', automaticProduction=false) {
  const physical = phase==='COLD'?TTS_ADMISSION.coldMiB:phase==='WARM'?TTS_ADMISSION.warmMiB:TTS_RESOURCE_POLICY.stopMiB;
  const advisory = automaticProduction && phase!=='RENDER' ? physical : null;
  const requiredPhysical = advisory===null ? physical : TTS_RESOURCE_POLICY.stopMiB;
  const commit = phase==='COLD'?TTS_ADMISSION.coldCommitMiB:phase==='WARM'?TTS_ADMISSION.warmCommitMiB:TTS_RESOURCE_POLICY.commitStopMiB;
  const nonNull = samples.filter((row): row is TtsHeadroomSample => !!row);
  const valid = samples.length===5 && nonNull.length===5 && nonNull.every((row,i)=>
    [row.atMs,row.availableMiB,row.systemCommitAvailableMiB].every(n=>Number.isFinite(n)&&n>=0) &&
    (!i||row.atMs>nonNull[i-1].atMs)) && nonNull[4].atMs-nonNull[0].atMs>=1900 &&
    nonNull[4].atMs-nonNull[0].atMs<=5000;
  const minimumAvailableMiB=valid?Math.min(...nonNull.map(row=>row.availableMiB)):null;
  const minimumCommitReserveMiB=valid?Math.min(...nonNull.map(row=>row.systemCommitAvailableMiB)):null;
  const denialReason = !valid || minimumAvailableMiB===null || minimumCommitReserveMiB===null ? 'INVALID_MEASUREMENT' :
    minimumAvailableMiB<requiredPhysical ? 'PHYSICAL_FLOOR' :
    minimumCommitReserveMiB<commit ? 'COMMIT_RESERVE' : null;
  const warnings = valid && advisory!==null && minimumAvailableMiB!==null && minimumAvailableMiB<advisory ? ['LOW_MEMORY_WARNING'] : [];
  return { phase, allowed:denialReason===null, denialReason, warnings, advisoryAvailableMiB:advisory,
    minimumAvailableMiB, minimumCommitReserveMiB, requiredAvailableMiB:requiredPhysical,requiredCommitReserveMiB:commit,
    samples };
}
