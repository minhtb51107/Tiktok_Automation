import { describe, expect, jest, test } from '@jest/globals';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import * as path from 'node:path';
import { AiInferenceLedger, HuggingFaceContentProvider, huggingFaceConfig } from './ai-provider';

const memoryLedger = () =>
  ({ append: jest.fn(), events: () => [], file: 'MEMORY' }) as any;

const response = {
  id: 'request-test',
  model: 'test/model',
  choices: [{ message: { content: '{"ok":true}' }, finish_reason: 'stop' }],
  usage: { prompt_tokens: 8, completion_tokens: 4, total_tokens: 12 },
  estimated_cost: 0.0002,
};

describe('Hugging Face bounded provider', () => {
  test.each([false,true])('persists a 429 across restart and bounds retry (exhausted quota: %s)',async quota=>{
    const dir=await mkdtemp(path.join(tmpdir(),'ai-ledger-cooldown-'));
    try{
      const at=new Date('2026-12-15T00:05:00+07:00');
      jest.useFakeTimers({now:at});
      const env={STUDIO_DATA_ROOT:dir,HUGGINGFACE_API_KEY:'FIXTURE_ONLY'};
      let calls=0;
      const send=jest.fn(async()=>{
        if(++calls===3&&!quota)return response;
        throw {httpResponse:new Response(JSON.stringify({code:quota?'insufficient_quota':'rate_limited'}),{
          status:429,headers:quota?{}:{'Retry-After':'120'},
        })};
      });
      const restart=()=>new HuggingFaceContentProvider(env,(()=>({chatCompletion:send})) as any);
      const request={system:'test',input:{},maxTokens:10,invocationKey:'first-root'};
      await expect(restart().completeJson(request)).rejects.toThrow('AI_RATE_LIMITED');
      expect(restart().availability()).toMatchObject(quota
        ? {code:'AI_PROVIDER_QUOTA_EXHAUSTED',nextProbeAt:null}
        : {code:'AI_PROVIDER_COOLDOWN',nextProbeAt:new Date(+at+120000).toISOString()});
      jest.setSystemTime(new Date(+at+90000));
      await expect(restart().completeJson({...request,invocationKey:'second-root'})).rejects
        .toThrow(quota?'AI_PROVIDER_QUOTA_EXHAUSTED':'AI_PROVIDER_COOLDOWN');
      expect(send).toHaveBeenCalledTimes(1);
      jest.setSystemTime(new Date(+at+121000));
      if(!quota) await expect(restart().completeJson(request)).rejects.toThrow('AI_RATE_LIMITED');
      jest.setSystemTime(new Date(+at+220000));
      await expect(restart().completeJson(request)).rejects.toThrow(quota?'AI_PROVIDER_QUOTA_EXHAUSTED':'AI_PROVIDER_COOLDOWN');
      if(!quota){
        jest.setSystemTime(new Date(+at+241000));
        await expect(restart().completeJson(request)).resolves.toMatchObject({content:'{"ok":true}'});
        expect(restart().recoveryStatus()).toBeNull();
        await expect(restart().completeJson(request)).rejects.toThrow('AI_INVOCATION_ALREADY_SUBMITTED');
      }
      expect(send).toHaveBeenCalledTimes(quota?1:3);
      expect(new AiInferenceLedger(env).events().filter(e=>e.status==='PENDING')).toHaveLength(quota?1:3);
    } finally {jest.useRealTimers();await rm(dir,{recursive:true,force:true});}
  });

  test('backs off across midnight and caps repeated transient failures at thirty minutes',async()=>{
    const dir=await mkdtemp(path.join(tmpdir(),'ai-ledger-backoff-'));
    try{
      let now=Date.parse('2026-12-15T23:58:00+07:00');
      jest.useFakeTimers({now});
      const env={STUDIO_DATA_ROOT:dir,HUGGINGFACE_API_KEY:'FIXTURE_ONLY'};
      const send=jest.fn(async()=>{throw {httpResponse:new Response(null,{status:429})};});
      const restart=()=>new HuggingFaceContentProvider(env,(()=>({chatCompletion:send})) as any);
      const request={system:'test',input:{},maxTokens:10,invocationKey:'same-declined-request'};
      for(const delay of [60,120,240,480,960,1800,1800]){
        await expect(restart().completeJson(request)).rejects.toThrow('AI_RATE_LIMITED');
        const until=now+delay*1000;
        expect(restart().availability()).toMatchObject({code:'AI_PROVIDER_COOLDOWN',reason:'BACKOFF',nextProbeAt:new Date(until).toISOString()});
        jest.setSystemTime(until-1);
        await expect(restart().completeJson(request)).rejects.toThrow('AI_PROVIDER_COOLDOWN');
        jest.setSystemTime(until);
        expect(restart().recoveryStatus().probeReady).toBe(true);
        now=until;
      }
      expect(send).toHaveBeenCalledTimes(7);
    }finally{jest.useRealTimers();await rm(dir,{recursive:true,force:true});}
  });

  test('allows one persisted probe in flight and backs off after a non-429 probe failure',async()=>{
    const dir=await mkdtemp(path.join(tmpdir(),'ai-ledger-probe-'));
    try{
      const now=Date.parse('2026-12-15T04:00:00+07:00');
      jest.useFakeTimers({now});
      const env={STUDIO_DATA_ROOT:dir,HUGGINGFACE_API_KEY:'FIXTURE_ONLY'};
      let rejectProbe:(reason:unknown)=>void, submitted:()=>void;
      const started=new Promise<void>(resolve=>{submitted=resolve;});
      const send=jest.fn(async()=>{
        if(send.mock.calls.length===1)throw {httpResponse:new Response(null,{status:429})};
        return new Promise<typeof response>((_,reject)=>{rejectProbe=reject;submitted();});
      });
      const restart=()=>new HuggingFaceContentProvider(env,(()=>({chatCompletion:send})) as any);
      const request={system:'test',input:{},maxTokens:10,invocationKey:'same-declined-request'};
      await expect(restart().completeJson(request)).rejects.toThrow('AI_RATE_LIMITED');
      jest.setSystemTime(now+60000);
      const probing=restart().completeJson(request);
      await started;
      expect(restart().availability()).toMatchObject({code:'AI_PROVIDER_PROBING',reason:'PROBE_IN_FLIGHT'});
      await expect(restart().completeJson({...request,invocationKey:'other-request'})).rejects.toThrow('AI_PROVIDER_PROBING');
      rejectProbe({name:'TimeoutError'});
      await expect(probing).rejects.toThrow('AI_TIMEOUT');
      expect(restart().availability()).toMatchObject({reason:'BACKOFF',nextProbeAt:new Date(now+180000).toISOString()});
      jest.setSystemTime(now+180000);
      await expect(restart().completeJson(request)).rejects.toThrow('AI_INVOCATION_ALREADY_SUBMITTED');
      expect(send).toHaveBeenCalledTimes(2);
    }finally{jest.useRealTimers();await rm(dir,{recursive:true,force:true});}
  });

  test.each([
    ['HUGGINGFACE_REQUEST_BUDGET','1','AI_REQUEST_BUDGET_EXCEEDED'],
    ['HUGGINGFACE_TOKEN_BUDGET','100','AI_TOKEN_BUDGET_EXCEEDED'],
    ['HUGGINGFACE_COST_BUDGET_USD','0.0002','AI_COST_BUDGET_EXCEEDED'],
  ])('%s persists across restart and admits a fresh production day',async (setting,limit,code)=>{
    const dir=await mkdtemp(path.join(tmpdir(),'ai-ledger-day-'));
    try{
      const env={STUDIO_DATA_ROOT:dir,HUGGINGFACE_API_KEY:'FIXTURE_ONLY',[setting]:limit};
      const send=jest.fn(async()=>response);
      const restart=()=>new HuggingFaceContentProvider(env,(()=>({chatCompletion:send})) as any);
      const request={system:'test',input:{},maxTokens:60,productionDayKey:'2026-12-14'};
      await restart().completeJson(request);
      await expect(restart().completeJson(request)).rejects.toThrow(code);
      await restart().completeJson({...request,productionDayKey:'2026-12-15'});
      expect(send).toHaveBeenCalledTimes(2);
      expect(new AiInferenceLedger(env).events().filter(e=>e.status==='PENDING').map(e=>e.productionDayKey))
        .toEqual(['2026-12-14','2026-12-15']);
    }finally{await rm(dir,{recursive:true,force:true});}
  });

  test('treats a crash-left reservation as uncertain and never resends the same invocation',async()=>{
    const dir=await mkdtemp(path.join(tmpdir(),'ai-ledger-interrupted-'));
    try{
      const env={STUDIO_DATA_ROOT:dir,HUGGINGFACE_API_KEY:'FIXTURE_ONLY'};
      const ledger=new AiInferenceLedger(env);
      const never=new Promise<typeof response>(()=>{});
      let notify:()=>void;
      const submitted=new Promise<void>(resolve=>{notify=resolve;});
      const first=new HuggingFaceContentProvider(env,(()=>({chatCompletion:()=>{notify();return never;}})) as any);
      const send=jest.fn(async()=>response);
      const restart=new HuggingFaceContentProvider(env,(()=>({chatCompletion:send})) as any);
      const request={system:'test',input:{},productionDayKey:'2026-12-14',invocationKey:'stable-candidate'};
      void first.completeJson(request);
      await submitted;
      expect(restart.blockedInvocations([request,{...request,invocationKey:'other'}]))
        .toEqual(new Set(['stable-candidate']));
      expect(restart.budgetBlocker('2026-12-14')).toBe('AI_COST_TRACKING_UNAVAILABLE');
      expect(restart.budgetBlocker('2026-12-15')).toBeNull();
      await expect(restart.completeJson({...request,invocationKey:'other'})).rejects.toThrow('AI_COST_TRACKING_UNAVAILABLE');
      await expect(restart.completeJson({...request,productionDayKey:'2026-12-15'})).rejects.toThrow('AI_INVOCATION_ALREADY_SUBMITTED');
      await restart.completeJson({...request,productionDayKey:'2026-12-15',invocationKey:'new-source'});
      expect(send).toHaveBeenCalledTimes(1);
      expect(ledger.summary()).toMatchObject({requests:2,pending:1,costTrackingAvailable:false});
    }finally{await rm(dir,{recursive:true,force:true});}
  });

  test('uses the shared overnight day for legacy debits and default invocations',async()=>{
    const dir=await mkdtemp(path.join(tmpdir(),'ai-ledger-overnight-'));
    try{
      await mkdir(path.join(dir,'automation'));
      await writeFile(path.join(dir,'automation','policy.json'),JSON.stringify({
        schemaVersion:'automation-policy/1',schedule:{enabled:true,start:'23:00',end:'07:00'},
      }));
      const env={STUDIO_DATA_ROOT:dir,HUGGINGFACE_API_KEY:'FIXTURE_ONLY',HUGGINGFACE_REQUEST_BUDGET:'1'};
      const ledger=new AiInferenceLedger(env);
      ledger.append({schemaVersion:'ai-inference-ledger/1',ledgerId:'legacy',at:'2026-12-15T00:01:00+07:00',
        status:'PENDING',requestedMaxTokens:20});
      const send=jest.fn(async()=>response);
      const provider=new HuggingFaceContentProvider(env,(()=>({chatCompletion:send})) as any);
      jest.useFakeTimers({now:new Date('2026-12-15T05:00:00+07:00')});
      expect(provider.metrics()).toMatchObject({requests:1,reservedOutputTokens:20,costTrackingAvailable:false});
      await expect(provider.completeJson({system:'test',input:{}})).rejects.toThrow('AI_REQUEST_BUDGET_EXCEEDED');
      jest.setSystemTime(new Date('2026-12-15T23:00:00+07:00'));
      await provider.completeJson({system:'test',input:{}});
      expect(ledger.events().filter(e=>e.status==='PENDING').map(e=>e.productionDayKey))
        .toEqual([undefined,'2026-12-15']);
      expect(send).toHaveBeenCalledTimes(1);
    }finally{jest.useRealTimers();await rm(dir,{recursive:true,force:true});}
  });
  test('safe config reports credential presence without exposing its value', () => {
    const env = {
      HUGGINGFACE_API_KEY: 'SECRET_TEST_VALUE',
    } as NodeJS.ProcessEnv;
    const config = huggingFaceConfig(env);
    expect(config.credential).toBe('present');
    expect(JSON.stringify(config)).not.toContain('SECRET_TEST_VALUE');
  });

  test('uses configured model/provider, captures usage and never retries', async () => {
    let calls = 0;
    const dir = await mkdtemp(path.join(tmpdir(), 'ai-ledger-success-'));
    const ledger = path.join(dir, 'ledger.jsonl');
    const provider = new HuggingFaceContentProvider(
      {
        HUGGINGFACE_API_KEY: 'SECRET_TEST_VALUE',
        HUGGINGFACE_MODEL: 'test/model',
        HUGGINGFACE_PROVIDER: 'auto',
        HUGGINGFACE_REQUEST_BUDGET: '1',
        HUGGINGFACE_TOKEN_BUDGET: '100',
        HUGGINGFACE_MAX_TOKENS: '50',
        HUGGINGFACE_LEDGER_PATH: ledger,
      },
      (() => ({
        chatCompletion: async (input: any, options: any) => {
          calls++;
          expect(input.model).toBe('test/model');
          expect(input.provider).toBe('auto');
          expect(options.retry_on_error).toBe(false);
          return response;
        },
      })) as any,
      undefined,
    );
    const result = await provider.completeJson({
      system: 'test',
      input: { test: true },
      maxTokens: 20,
    });
    expect(result.usage.totalTokens).toBe(12);
    expect(result.usage.estimatedCostUsd).toBe(0.0002);
    expect(result.usage.costSource).toBe('PROVIDER_REPORTED');
    provider.recordValidationOutcome(
      result.ledgerId,
      'VALIDATION_FAILED',
      'AI_SCRIPT_SCHEMA_INVALID',
      '{"api_key":"secret-test","bad":true}',
    );
    await expect(
      provider.completeJson({ system: 'test', input: {} }),
    ).rejects.toThrow('AI_REQUEST_BUDGET_EXCEEDED');
    expect(calls).toBe(1);
    const events = (await readFile(ledger, 'utf8'))
      .trim()
      .split(/\r?\n/)
      .map((line) => JSON.parse(line));
    expect(events.map((event) => event.status)).toEqual([
      'PENDING',
      'PROVIDER_SUCCEEDED',
      'VALIDATION_FAILED',
    ]);
    expect(events[0]).toMatchObject({
      model: 'test/model',
      requestedMaxTokens: 20,
    });
    expect(events[0].inputHash).toMatch(/^[a-f0-9]{64}$/);
    expect(events[1].usage.totalTokens).toBe(12);
    expect(events[2].failureCategory).toBe('AI_SCRIPT_SCHEMA_INVALID');
    expect(events[2].sanitizedModelOutput).not.toContain('secret-test');
    expect(JSON.stringify(events)).not.toContain('SECRET_TEST_VALUE');
    expect(provider.ledgerMetrics()).toEqual({
      requests: 1,
      pending: 0,
      providerSucceeded: 1,
      providerFailed: 0,
      validated: 0,
      validationFailed: 1,
      reportedCostUsd: 0.0002,
      costTrackingAvailable: true,
    });
    await rm(dir, { recursive: true, force: true });
  });

  test('classifies HTTP 402 and does not leak provider response', async () => {
    const provider = new HuggingFaceContentProvider(
      { HUGGINGFACE_API_KEY: 'SECRET_TEST_VALUE' },
      (() => ({
        chatCompletion: async () => {
          throw {
            httpResponse: {
              status: 402,
              clone: () => ({
                text: async () =>
                  JSON.stringify({
                    error: 'Payment required for routed request',
                    detail:
                      'account balance check failed; token=' +
                      ['hf_', 'x'.repeat(24)].join(''),
                  }),
              }),
            },
            message: 'sensitive response body',
          };
        },
      })) as any,
      memoryLedger(),
    );
    try {
      await provider.completeJson({ system: 'test', input: {} });
      throw Error('EXPECTED_PROVIDER_ERROR');
    } catch (error: any) {
      expect(error.message).toBe('AI_BLOCKED_BILLING');
      expect(error.providerDiagnostic).toContain('Payment required');
      expect(error.providerDiagnostic).toContain('[REDACTED_HF_TOKEN]');
      expect(error.providerDiagnostic).not.toContain(
        ['hf_', 'x'.repeat(24)].join(''),
      );
    }
  });

  test('uses Qwen non-thinking switch and accepts only final content', async () => {
    let system = '';
    const provider = new HuggingFaceContentProvider(
      {
        HUGGINGFACE_API_KEY: 'SECRET_TEST_VALUE',
        HUGGINGFACE_MODEL: 'Qwen/Qwen3-14B',
        HUGGINGFACE_REASONING_MODE: 'DISABLED',
      },
      (() => ({
        chatCompletion: async (input: any) => {
          system = input.messages[0].content;
          return {
            ...response,
            model: 'Qwen/Qwen3-14B',
            choices: [
              {
                message: {
                  reasoning_content: 'internal reasoning is not persisted',
                  content: '{"ok":true}',
                },
                finish_reason: 'stop',
              },
            ],
          };
        },
      })) as any,
      memoryLedger(),
    );
    expect(
      (await provider.completeJson({ system: 'Return JSON.', input: {} }))
        .content,
    ).toBe('{"ok":true}');
    expect(system).toContain('/no_think');
  });

  test('reasoning without final content is an incomplete response, not success', async () => {
    const provider = new HuggingFaceContentProvider(
      {
        HUGGINGFACE_API_KEY: 'SECRET_TEST_VALUE',
        HUGGINGFACE_MODEL: 'Qwen/Qwen3-14B',
      },
      (() => ({
        chatCompletion: async () => ({
          ...response,
          choices: [
            {
              message: {
                reasoning_content: 'budget consumed by reasoning',
                content: '',
              },
              finish_reason: 'length',
            },
          ],
        }),
      })) as any,
      memoryLedger(),
    );
    try {
      await provider.completeJson({ system: 'Return JSON.', input: {} });
      throw Error('EXPECTED_INCOMPLETE_RESPONSE');
    } catch (error: any) {
      expect(error.message).toBe('AI_REASONING_OUTPUT_INCOMPLETE');
      expect(error.providerDiagnostic).toContain('final content was empty');
      expect(error.providerDiagnostic).not.toContain('budget consumed');
    }
  });
});
