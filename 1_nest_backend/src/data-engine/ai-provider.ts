import { InferenceClient } from '@huggingface/inference';
import { createHash, randomUUID } from 'node:crypto';
import {
  closeSync,
  existsSync,
  fsyncSync,
  mkdirSync,
  openSync,
  readFileSync,
  writeSync,
} from 'node:fs';
import * as path from 'node:path';
import type { AiCompletion, AiProviderConfig, AiUsage } from './ai-contracts';
import { productionWindow } from '../studio/automation-window';
import type { AutomationPolicy } from '../studio/automation.types';

export interface AiBudgetScope {
  productionDayKey?: string;
  priorLedgerIds?: readonly string[];
}

export interface AiJsonRequest extends AiBudgetScope {
  beforeInvocation?: (ledgerId: string) => Promise<void>;
  system: string;
  input: unknown;
  maxTokens?: number;
  temperature?: number;
  signal?: AbortSignal;
  invocationKey?: string;
}
export interface AiRequestSummary {
  requests: number;
  failures: number;
  totalTokens: number | null;
  estimatedCostUsd: number | null;
}
export interface ContentAiProvider {
  readonly name: 'HUGGING_FACE';
  config(): AiProviderConfig;
  requestSummary?(ids: string[]): AiRequestSummary;
  completeJson(request: AiJsonRequest): Promise<AiCompletion>;
  availability?(now?: Date): AiProviderAvailability | null;
  recoveryStatus?(now?: Date): AiProviderAvailability | null;
  blockedInvocations?(requests: AiJsonRequest[]): ReadonlySet<string>;
  budgetBlocker?(dayKey: string): string | null;
  recordValidationOutcome?(
    ledgerId: string,
    outcome: 'VALIDATED' | 'VALIDATION_FAILED',
    category?: string,
    modelOutput?: string,
  ): void;
  metrics?(): {
    requests: number;
    reservedOutputTokens: number;
    reportedCostUsd: number;
    costTrackingAvailable: boolean;
  };
  ledgerMetrics?(): {
    requests: number;
    pending: number;
    providerSucceeded: number;
    providerFailed: number;
    validated: number;
    validationFailed: number;
    reportedCostUsd: number;
    costTrackingAvailable: boolean;
  };
}
export interface AiProviderAvailability {
  code: 'AI_PROVIDER_COOLDOWN' | 'AI_PROVIDER_QUOTA_EXHAUSTED' | 'AI_PROVIDER_PROBING';
  nextProbeAt: string | null;
  reason: 'RETRY_AFTER' | 'BACKOFF' | 'QUOTA' | 'PROBE_IN_FLIGHT' | 'PROBE_UNCONFIRMED';
  probeReady: boolean;
}

export interface AiInferenceLedgerEvent {
  schemaVersion: 'ai-inference-ledger/1';
  ledgerId: string;
  at: string;
  status:
    | 'PENDING'
    | 'PROVIDER_SUCCEEDED'
    | 'PROVIDER_FAILED'
    | 'VALIDATED'
    | 'VALIDATION_FAILED';
  model?: string;
  provider?: string;
  inputHash?: string;
  requestedMaxTokens?: number;
  productionDayKey?: string;
  invocationKey?: string;
  providerRequestId?: string | null;
  usage?: AiUsage;
  latencyMs?: number;
  failureCategory?: string;
  httpStatus?: number | null;
  retryAfterAt?: string;
  quotaExhausted?: boolean;
  probeDeadlineAt?: string;
  diagnostic?: string | null;
  sanitizedModelOutput?: string;
}

const integer = (
  value: string | undefined,
  fallback: number,
  min: number,
  max: number,
) => {
  const n = value === undefined ? fallback : Number(value);
  if (!Number.isSafeInteger(n) || n < min || n > max)
    throw Error('AI_INVALID_PROVIDER_CONFIG');
  return n;
};
const decimal = (value: string | undefined) => {
  if (value === undefined || value.trim() === '') return null;
  const n = Number(value);
  if (!Number.isFinite(n) || n < 0) throw Error('AI_INVALID_COST_CONFIG');
  return n;
};
export function huggingFaceConfig(
  env: NodeJS.ProcessEnv = process.env,
): AiProviderConfig & {
  inputUsdPerMillion: number | null;
  outputUsdPerMillion: number | null;
} {
  const model = env.HUGGINGFACE_MODEL?.trim() || 'Qwen/Qwen3-14B',
    provider = env.HUGGINGFACE_PROVIDER?.trim() || 'auto',
    reasoningMode = env.HUGGINGFACE_REASONING_MODE?.trim() || 'DISABLED';
  if (
    !/^[\w.-]+\/[\w.-]+(?::(?:cheapest|preferred))?$/.test(model) ||
    ![
      'auto',
      'baseten',
      'cerebras',
      'cohere',
      'deepinfra',
      'fal-ai',
      'featherless-ai',
      'fireworks-ai',
      'groq',
      'hf-inference',
      'novita',
      'nscale',
      'openai',
      'ovhcloud',
      'publicai',
      'replicate',
      'scaleway',
      'together',
      'wavespeed',
      'zai-org',
    ].includes(provider) ||
    !['DISABLED', 'MODEL_DEFAULT'].includes(reasoningMode)
  )
    throw Error('AI_INVALID_PROVIDER_CONFIG');
  return {
    model,
    provider,
    timeoutMs: integer(env.HUGGINGFACE_TIMEOUT_MS, 60000, 5000, 120000),
    maxTokens: integer(env.HUGGINGFACE_MAX_TOKENS, 2048, 16, 4096),
    requestBudget: integer(env.HUGGINGFACE_REQUEST_BUDGET, 100, 1, 100),
    tokenBudget: integer(env.HUGGINGFACE_TOKEN_BUDGET, 204800, 100, 500000),
    costBudgetUsd: decimal(env.HUGGINGFACE_COST_BUDGET_USD) ?? 0.5,
    credential: env.HUGGINGFACE_API_KEY?.trim() ? 'present' : 'absent',
    reasoningMode: reasoningMode as 'DISABLED' | 'MODEL_DEFAULT',
    inputUsdPerMillion: decimal(env.HUGGINGFACE_INPUT_USD_PER_MILLION),
    outputUsdPerMillion: decimal(env.HUGGINGFACE_OUTPUT_USD_PER_MILLION),
  };
}
const token = (value: unknown) =>
  typeof value === 'number' && Number.isSafeInteger(value) && value >= 0
    ? value
    : null;
function usage(
  raw: any,
  cfg: ReturnType<typeof huggingFaceConfig>,
  responseCost?: unknown,
): AiUsage {
  const input = token(raw?.prompt_tokens),
    output = token(raw?.completion_tokens),
    total = token(raw?.total_tokens),
    reportedCost =
      typeof (raw?.estimated_cost ?? responseCost) === 'number' &&
      Number.isFinite(raw?.estimated_cost ?? responseCost) &&
      (raw?.estimated_cost ?? responseCost) >= 0
        ? Number(raw?.estimated_cost ?? responseCost)
        : null,
    rated =
      cfg.inputUsdPerMillion !== null &&
      cfg.outputUsdPerMillion !== null &&
      input !== null &&
      output !== null;
  return {
    inputTokens: input,
    outputTokens: output,
    totalTokens: total,
    estimatedCostUsd:
      reportedCost !== null
        ? reportedCost
        : rated
          ? Number(
              (
                (input! * cfg.inputUsdPerMillion! +
                  output! * cfg.outputUsdPerMillion!) /
                1_000_000
              ).toFixed(8),
            )
          : null,
    costSource:
      reportedCost !== null
        ? 'PROVIDER_REPORTED'
        : rated
          ? 'CONFIGURED_RATES'
          : 'UNAVAILABLE',
  };
}
function classify(error: any) {
  const status = Number(
    error?.httpResponse?.status ?? error?.response?.status ?? error?.status,
  );
  if (status === 402) return 'AI_BLOCKED_BILLING';
  if (status === 401 || status === 403) return 'AI_BLOCKED_AUTH';
  if (status === 429) return 'AI_RATE_LIMITED';
  if (error?.name === 'AbortError' || error?.name === 'TimeoutError')
    return 'AI_TIMEOUT';
  return 'AI_PROVIDER_ERROR';
}

const redactDiagnostic = (value: string) =>
  value
    .replace(/Bearer\s+[^\s"']+/gi, 'Bearer [REDACTED]')
    .replace(/hf_[A-Za-z0-9_-]{8,}/g, '[REDACTED_HF_TOKEN]')
    .replace(/(https?:\/\/[^\s?"']+)\?[^\s"']+/gi, '$1?[REDACTED_QUERY]')
    .replace(
      /("?(?:access[_-]?token|authorization|api[_-]?key|secret)"?\s*[:=]\s*)"?[^,}\s"]+"?/gi,
      '$1[REDACTED]',
    )
    .replace(/[\r\n\t]+/g, ' ')
    .replace(/\s{2,}/g, ' ')
    .trim()
    .slice(0, 800);

const sanitizeModelOutput = (value: string) =>
  value
    .replace(/Bearer\s+[^\s"']+/gi, 'Bearer [REDACTED]')
    .replace(/hf_[A-Za-z0-9_-]{8,}/g, '[REDACTED_HF_TOKEN]')
    .replace(
      /("?(?:access[_-]?token|authorization|api[_-]?key|secret)"?\s*[:=]\s*)"?[^,}\s"]+"?/gi,
      '$1[REDACTED]',
    )
    .slice(0, 32_000);

export class AiInferenceLedger {
  readonly file: string;
  constructor(env: NodeJS.ProcessEnv = process.env) {
    this.file = path.resolve(
      env.HUGGINGFACE_LEDGER_PATH?.trim() ||
        path.join(
          env.STUDIO_DATA_ROOT?.trim() || path.resolve('.studio-data'),
          'ai-inference-ledger.jsonl',
        ),
    );
  }
  append(event: AiInferenceLedgerEvent) {
    mkdirSync(path.dirname(this.file), { recursive: true });
    const fd = openSync(this.file, 'a');
    try {
      writeSync(fd, `${JSON.stringify(event)}\n`, undefined, 'utf8');
      fsyncSync(fd);
    } catch {
      throw Error('AI_LEDGER_WRITE_FAILED');
    } finally {
      closeSync(fd);
    }
  }
  events(): AiInferenceLedgerEvent[] {
    if (!existsSync(this.file)) return [];
    return readFileSync(this.file, 'utf8')
      .split(/\r?\n/)
      .filter(Boolean)
      .map((line) => JSON.parse(line) as AiInferenceLedgerEvent);
  }
  summary() {
    const requests = new Map<string, AiInferenceLedgerEvent[]>();
    for (const event of this.events())
      requests.set(event.ledgerId, [
        ...(requests.get(event.ledgerId) ?? []),
        event,
      ]);
    let reportedCostUsd = 0,
      costTrackingAvailable = true;
    for (const events of requests.values()) {
      const usageEvent = [...events]
        .reverse()
        .find((event) => event.usage !== undefined);
      if (!usageEvent) {
        if(events.some(event=>event.status==='PENDING')&&!providerDeclined(events))
          costTrackingAvailable=false;
        continue;
      }
      if (usageEvent.usage?.estimatedCostUsd === null)
        costTrackingAvailable = false;
      else reportedCostUsd += usageEvent.usage!.estimatedCostUsd!;
    }
    const count = (status: AiInferenceLedgerEvent['status']) =>
      [...requests.values()].filter((events) =>
        events.some((event) => event.status === status),
      ).length;
    return {
      requests: requests.size,
      pending: [...requests.values()].filter(
        (events) => events[events.length - 1]?.status === 'PENDING',
      ).length,
      providerSucceeded: count('PROVIDER_SUCCEEDED'),
      providerFailed: count('PROVIDER_FAILED'),
      validated: count('VALIDATED'),
      validationFailed: count('VALIDATION_FAILED'),
      reportedCostUsd: Number(reportedCostUsd.toFixed(8)),
      costTrackingAvailable,
    };
  }
}

const admissions = new Map<string, Promise<unknown>>();
function serializeAdmission<T>(file:string, work:()=>Promise<T>):Promise<T> {
  const next=(admissions.get(file)??Promise.resolve()).then(work);
  const tail=next.catch(()=>undefined);
  admissions.set(file,tail);
  return next.finally(()=>{
    if(admissions.get(file)===tail)admissions.delete(file);
  });
}

function providerDeclined(events:AiInferenceLedgerEvent[]) {
  return !events.some(event=>event.status==='PROVIDER_SUCCEEDED'||event.usage) &&
    events.some(event=>event.status==='PROVIDER_FAILED'&&
      ([400,401,402,403,404,429].includes(event.httpStatus??0)||event.failureCategory==='AI_RATE_LIMITED'));
}

function requestIdentity(request: AiJsonRequest, cfg: ReturnType<typeof huggingFaceConfig>) {
  const max = Math.min(request.maxTokens ?? cfg.maxTokens, cfg.maxTokens);
  const inputHash = createHash('sha256').update(JSON.stringify({
    system: request.system, input: request.input, maxTokens: max, temperature: request.temperature ?? 0.1,
  })).digest('hex');
  const invocationKey = request.invocationKey && createHash('sha256').update(JSON.stringify([
    request.invocationKey,inputHash,cfg.model,cfg.provider,cfg.reasoningMode,
  ])).digest('hex');
  return { max, inputHash, invocationKey };
}

function matchesInvocation(pending: AiInferenceLedgerEvent, request: AiJsonRequest,
  identity: ReturnType<typeof requestIdentity>, cfg: ReturnType<typeof huggingFaceConfig>) {
  return (identity.invocationKey && pending.invocationKey===identity.invocationKey) ||
    (request.priorLedgerIds?.includes(pending.ledgerId) && !pending.invocationKey &&
      pending.inputHash===identity.inputHash && pending.model===cfg.model && pending.provider===cfg.provider);
}
export const isAiAvailabilityFailure = (code: string) =>
  /^AI_(?:RATE_LIMITED|PROVIDER_(?:COOLDOWN|QUOTA_EXHAUSTED|PROBING|RETRY_LIMIT))$/.test(code);

const probeBackoffMs = (failures: number) => Math.min(30 * 60_000, 60_000 * 2 ** Math.min(5, failures - 1));

function retryAfterAt(error: any, now: number) {
  const headers = (error?.httpResponse ?? error?.response)?.headers;
  const value = typeof headers?.get === 'function' ? headers.get('Retry-After') : headers?.['retry-after'] ?? headers?.['Retry-After'];
  if (typeof value !== 'string' || !value.trim()) return undefined;
  const timestamp = /^\d+$/.test(value.trim()) ? now + Number(value) * 1000 : Date.parse(value);
  return Number.isFinite(timestamp) && timestamp >= now && timestamp <= 8.64e15
    ? new Date(timestamp).toISOString() : undefined;
}

export async function safeProviderDiagnostic(error: any) {
  const response = error?.httpResponse ?? error?.response;
  let body = '';
  try {
    if (response && typeof response.clone === 'function')
      body = await response.clone().text();
    else if (response && typeof response.text === 'function')
      body = await response.text();
    else if (typeof error?.body === 'string') body = error.body;
  } catch {
    body = '';
  }
  const parts: string[] = [];
  if (body) {
    try {
      const parsed = JSON.parse(body);
      for (const key of ['error', 'message', 'detail', 'code', 'type']) {
        const value = parsed?.[key];
        if (typeof value === 'string' || typeof value === 'number')
          parts.push(`${key}: ${String(value)}`);
      }
    } catch {
      parts.push(body);
    }
  }
  if (!parts.length && typeof error?.message === 'string')
    parts.push(error.message);
  const diagnostic = redactDiagnostic(parts.join('; '));
  return diagnostic || null;
}

export class HuggingFaceContentProvider implements ContentAiProvider {
  readonly name = 'HUGGING_FACE' as const;
  private ledger: AiInferenceLedger;
  constructor(
    private env: NodeJS.ProcessEnv = process.env,
    private clientFactory = (token: string) => new InferenceClient(token),
    ledger?: AiInferenceLedger,
  ) {
    this.ledger = ledger ?? new AiInferenceLedger(env);
  }
  config() {
    const {
      inputUsdPerMillion: _i,
      outputUsdPerMillion: _o,
      ...safe
    } = huggingFaceConfig(this.env);
    return safe;
  }
  metrics() {
    const schedule=this.schedule();
    return this.dailyUsage(this.requestsById(), productionWindow(new Date(),schedule).dayKey,schedule);
  }
  private schedule():AutomationPolicy['schedule'] {
    const policy=path.resolve(this.env.STUDIO_DATA_ROOT||'.studio-data','automation/policy.json');
    if(!existsSync(policy)) return {enabled:false,start:'23:00',end:'07:00'};
    const value=JSON.parse(readFileSync(policy,'utf8')) as AutomationPolicy;
    const clock=/^(?:[01]\d|2[0-3]):[0-5]\d$/u;
    if(value.schemaVersion!=='automation-policy/1'||typeof value.schedule?.enabled!=='boolean'||
      !clock.test(value.schedule.start)||!clock.test(value.schedule.end))
      throw Error('AI_BUDGET_POLICY_UNAVAILABLE');
    return value.schedule;
  }
  private requestsById() {
    const rows=new Map<string,AiInferenceLedgerEvent[]>();
    for(const event of this.ledger.events()){
      const request=rows.get(event.ledgerId)??[];
      request.push(event);
      rows.set(event.ledgerId,request);
    }
    return rows;
  }
  availability(now = new Date()): AiProviderAvailability | null {
    const recovery=this.recoveryStatus(now);
    return recovery?.probeReady ? null : recovery;
  }
  recoveryStatus(now = new Date()): AiProviderAvailability | null {
    return this.providerRecovery(this.requestsById(), now, this.config().provider);
  }
  private providerRecovery(rows: Map<string, AiInferenceLedgerEvent[]>, now: Date, route: string): AiProviderAvailability | null {
    let failures = 0;
    let last: AiInferenceLedgerEvent | undefined;
    let pendingProbe: AiInferenceLedgerEvent | undefined;
    for (const events of rows.values()) {
      const pending = events.find(event => event.status === 'PENDING');
      if (!pending || pending.provider !== route) continue;
      if (events.some(event => event.status === 'PROVIDER_SUCCEEDED')) {
        last = undefined; failures = 0; pendingProbe = undefined;
        continue;
      }
      const failure = events.find(event => event.status === 'PROVIDER_FAILED' &&
        (pending.probeDeadlineAt || event.httpStatus === 429 || event.failureCategory === 'AI_RATE_LIMITED'));
      if (failure) {
        failures++;
        last=failure;
        pendingProbe=undefined;
      } else if (last && pending.probeDeadlineAt) {
        failures++;
        pendingProbe=pending;
      }
    }
    if (!last) return null;
    if (pendingProbe) {
      const deadline=Date.parse(pendingProbe.probeDeadlineAt);
      const until=deadline+probeBackoffMs(failures);
      return {code:now.getTime()<deadline?'AI_PROVIDER_PROBING':'AI_PROVIDER_COOLDOWN',
        reason:now.getTime()<deadline?'PROBE_IN_FLIGHT':'PROBE_UNCONFIRMED',
        nextProbeAt:new Date(until).toISOString(),probeReady:now.getTime()>=until};
    }
    const explicit = Date.parse(last.retryAfterAt ?? '');
    const quota=last.quotaExhausted || last.httpStatus===402;
    const until=Number.isFinite(explicit) ? Math.max(explicit,Date.parse(last.at)+1000)
      : quota ? null : Date.parse(last.at)+probeBackoffMs(failures);
    return {code:quota?'AI_PROVIDER_QUOTA_EXHAUSTED':'AI_PROVIDER_COOLDOWN',
      reason:quota?'QUOTA':Number.isFinite(explicit)?'RETRY_AFTER':'BACKOFF',
      nextProbeAt:until===null ? null : new Date(until).toISOString(),
      probeReady:until!==null&&now.getTime()>=until};
  }
  private dailyUsage(rows:ReturnType<HuggingFaceContentProvider['requestsById']>,day:string,schedule:AutomationPolicy['schedule']) {
    let requests=0, reservedOutputTokens=0, reportedCostUsd=0, costTrackingAvailable=true;
    for(const events of rows.values()){
      const pending=events.find(event=>event.status==='PENDING');
      if(!pending)continue;
      const eventDay=pending.productionDayKey??productionWindow(new Date(pending.at),schedule).dayKey;
      if(eventDay!==day)continue;
      requests++;
      if(token(pending.requestedMaxTokens)===null)throw Error('AI_LEDGER_INVALID_RESERVATION');
      reservedOutputTokens+=pending.requestedMaxTokens!;
      const cost=[...events].reverse().find(event=>event.usage)?.usage?.estimatedCostUsd;
      if(typeof cost==='number'&&Number.isFinite(cost)&&cost>=0)reportedCostUsd+=cost;
      else if(!providerDeclined(events))costTrackingAvailable=false;
    }
    return {requests,reservedOutputTokens,reportedCostUsd:Number(reportedCostUsd.toFixed(8)),costTrackingAvailable};
  }
  requestSummary(ids: string[]): AiRequestSummary {
    const selected = new Set(ids),
      requests = new Set<string>();
    const usage = new Map<string, AiUsage>(),
      failures = new Set<string>();
    for (const event of this.ledger.events()) {
      if (!selected.has(event.ledgerId)) continue;
      if (event.status === 'PENDING') requests.add(event.ledgerId);
      if (event.status === 'PROVIDER_FAILED') failures.add(event.ledgerId);
      if (event.usage) usage.set(event.ledgerId, event.usage);
    }
    const sum = (key: 'totalTokens' | 'estimatedCostUsd') => {
      const values = [...requests].map((id) => usage.get(id)?.[key]);
      return values.some((value) => value == null)
        ? null
        : values.reduce((a, b) => a + b, 0);
    };
    return {
      requests: requests.size,
      failures: failures.size,
      totalTokens: sum('totalTokens'),
      estimatedCostUsd: sum('estimatedCostUsd'),
    };
  }
  ledgerMetrics() {
    return this.ledger.summary();
  }
  recordValidationOutcome(
    ledgerId: string,
    outcome: 'VALIDATED' | 'VALIDATION_FAILED',
    category?: string,
    modelOutput?: string,
  ) {
    this.ledger.append({
      schemaVersion: 'ai-inference-ledger/1',
      ledgerId,
      at: new Date().toISOString(),
      status: outcome,
      ...(category ? { failureCategory: category } : {}),
      ...(outcome === 'VALIDATION_FAILED' && modelOutput
        ? { sanitizedModelOutput: sanitizeModelOutput(modelOutput) }
        : {}),
    });
  }
  blockedInvocations(requests: AiJsonRequest[]) {
    const cfg=huggingFaceConfig(this.env);
    const unresolved=[...this.requestsById().values()].flatMap(events=>{
      const pending=events.find(event=>event.status==='PENDING');
      return pending&&!providerDeclined(events)?[pending]:[];
    });
    return new Set(requests.flatMap(request=>{
      if(!request.invocationKey)return [];
      const identity=requestIdentity(request,cfg);
      return unresolved.some(pending=>matchesInvocation(pending,request,identity,cfg))?[request.invocationKey]:[];
    }));
  }
  budgetBlocker(dayKey: string) {
    const usage=this.dailyUsage(this.requestsById(),dayKey,this.schedule());
    const cfg=huggingFaceConfig(this.env);
    if(usage.requests>=cfg.requestBudget)return 'AI_REQUEST_BUDGET_EXCEEDED';
    if(!usage.costTrackingAvailable)return 'AI_COST_TRACKING_UNAVAILABLE';
    if(usage.reportedCostUsd>=cfg.costBudgetUsd)return 'AI_COST_BUDGET_EXCEEDED';
    if(usage.reservedOutputTokens>=cfg.tokenBudget)return 'AI_TOKEN_BUDGET_EXCEEDED';
    return null;
  }
  async completeJson(request: AiJsonRequest): Promise<AiCompletion> {
    const cfg = huggingFaceConfig(this.env),
      key = this.env.HUGGINGFACE_API_KEY?.trim();
    if (!key) throw Error('AI_BLOCKED_AUTH');
    const identity=requestIdentity(request,cfg),{max,inputHash,invocationKey}=identity;
    const ledgerId=randomUUID();
    const day=await serializeAdmission(this.ledger.file,async()=>{
      const schedule=this.schedule(), now=new Date();
      const productionDayKey=request.productionDayKey??productionWindow(now,schedule).dayKey;
      if(!/^\d{4}-\d{2}-\d{2}$/u.test(productionDayKey))throw Error('AI_INVALID_PRODUCTION_DAY');
      const rows=this.requestsById();
      const recovery=this.providerRecovery(rows,now,cfg.provider);
      if(recovery&&!recovery.probeReady)throw Error(recovery.code);
      for(const events of rows.values()){
        const pending=events.find(event=>event.status==='PENDING');
        if(!pending)continue;
        if(matchesInvocation(pending,request,identity,cfg)&&!providerDeclined(events))
          throw Error('AI_INVOCATION_ALREADY_SUBMITTED');
      }
      const usage=this.dailyUsage(rows,productionDayKey,schedule);
      if(usage.requests>=cfg.requestBudget)throw Error('AI_REQUEST_BUDGET_EXCEEDED');
      if(!usage.costTrackingAvailable)throw Error('AI_COST_TRACKING_UNAVAILABLE');
      if(usage.reportedCostUsd>=cfg.costBudgetUsd)throw Error('AI_COST_BUDGET_EXCEEDED');
      if(usage.reservedOutputTokens+max>cfg.tokenBudget)throw Error('AI_TOKEN_BUDGET_EXCEEDED');
      if(request.signal?.aborted)throw request.signal.reason;
      await request.beforeInvocation?.(ledgerId);
      this.ledger.append({
        schemaVersion:'ai-inference-ledger/1',ledgerId,at:new Date().toISOString(),status:'PENDING',
        model:cfg.model,provider:cfg.provider,inputHash,requestedMaxTokens:max,productionDayKey,invocationKey,
        ...(recovery ? {probeDeadlineAt:new Date(Date.now()+cfg.timeoutMs).toISOString()} : {}),
      });
      return {productionDayKey,schedule,probing:Boolean(recovery)};
    });
    const timeout = AbortSignal.timeout(cfg.timeoutMs),
      signal = request.signal
        ? AbortSignal.any([request.signal, timeout])
        : timeout,
      start = Date.now();
    let observedUsage: AiUsage | undefined,
      observedProviderRequestId: string | null = null;
    try {
      const response = await this.clientFactory(key).chatCompletion(
        {
          model: cfg.model,
          provider: cfg.provider as any,
          messages: [
            {
              role: 'system',
              content:
                cfg.reasoningMode === 'DISABLED' &&
                /^Qwen\/Qwen3-/i.test(cfg.model)
                  ? `${request.system}\n/no_think`
                  : request.system,
            },
            { role: 'user', content: JSON.stringify(request.input) },
          ],
          temperature: request.temperature ?? 0.1,
          max_tokens: max,
          response_format: { type: 'json_object' } as any,
        },
        { signal, retry_on_error: false },
      );
      observedUsage = usage(
        response.usage,
        cfg,
        (response as any).estimated_cost,
      );
      observedProviderRequestId =
        typeof response.id === 'string' ? response.id : null;
      const message = response.choices?.[0]?.message as any,
        content = message?.content,
        reasoningPresent =
          typeof message?.reasoning_content === 'string' &&
          Boolean(message.reasoning_content.trim());
      if (typeof content !== 'string' || !content.trim()) {
        if (reasoningPresent)
          throw Object.assign(Error('AI_REASONING_OUTPUT_INCOMPLETE'), {
            providerDiagnostic:
              'Reasoning output was returned but final content was empty; output budget may have been consumed before the final answer.',
          });
        throw Error('AI_EMPTY_RESPONSE');
      }
      const completion: AiCompletion = {
        ledgerId,
        provider: 'HUGGING_FACE',
        model: response.model || cfg.model,
        providerRoute: cfg.provider,
        content,
        usage: observedUsage,
        latencyMs: Date.now() - start,
        requestId: observedProviderRequestId,
        finishReason: response.choices?.[0]?.finish_reason ?? null,
      };
      this.ledger.append({
        schemaVersion: 'ai-inference-ledger/1',
        ledgerId,
        at: new Date().toISOString(),
        status: 'PROVIDER_SUCCEEDED',
        providerRequestId: completion.requestId,
        usage: completion.usage,
        latencyMs: completion.latencyMs,
      });
      if (this.dailyUsage(this.requestsById(),day.productionDayKey,day.schedule).reportedCostUsd > cfg.costBudgetUsd)
        throw Error('AI_COST_BUDGET_EXCEEDED');
      return completion;
    } catch (error: any) {
      const classified = classify(error);
      const code = classified === 'AI_RATE_LIMITED' ? classified : /^AI_/.test(error?.message || '')
          ? error.message
          : classify(error),
        providerDiagnostic =
          typeof error?.providerDiagnostic === 'string'
            ? error.providerDiagnostic
            : await safeProviderDiagnostic(error);
      const httpStatus =
        Number(
          error?.httpResponse?.status ??
            error?.response?.status ??
            error?.status,
        ) || null;
      const rateLimit = code === 'AI_RATE_LIMITED' && !observedUsage;
      const retryAfter = rateLimit || day.probing ? retryAfterAt(error, Date.now()) : undefined;
      const quotaExhausted = rateLimit && /\b(?:quota[_ -]exceeded|insufficient[_ -]quota|quota (?:is )?exhausted|out of credits|credit balance exhausted)\b/i.test(providerDiagnostic ?? '');
      this.ledger.append({
        schemaVersion: 'ai-inference-ledger/1',
        ledgerId,
        at: new Date().toISOString(),
        status: 'PROVIDER_FAILED',
        failureCategory: code,
        httpStatus,
        ...(retryAfter ? {retryAfterAt:retryAfter} : {}),
        ...(quotaExhausted ? {quotaExhausted} : {}),
        diagnostic: providerDiagnostic,
        ...(observedProviderRequestId !== null
          ? { providerRequestId: observedProviderRequestId }
          : {}),
        ...(observedUsage ? { usage: observedUsage } : {}),
        latencyMs: Date.now() - start,
      });
      throw Object.assign(Error(code), {
        ledgerId,
        category: code,
        httpStatus,
        redactedMessage: code,
        providerDiagnostic,
      });
    }
  }
}
