import { DATA_SCHEMA } from './contracts';
import { canonicalPost } from './conversation-identity';
import type { PopularityCandidate } from './conversation-contracts';
import type { DiscoveryAudit, DiscoveryOptions, QualityProvider } from './content-discovery';
import type { DataStore } from './store';
import { hash } from './rules';

const endpoint = 'https://api.search.tinyfish.ai';
const maxPages = 3;

export function tinySearchPost(value: unknown) {
  if (typeof value !== 'string' || value.length > 2048 || !/^https:\/\//iu.test(value) ||
      /[\\\s]/u.test(value) || /\/(?:\.|%2e){1,2}(?:\/|[?#]|$)/iu.test(value)) return null;
  try {
    const url = new URL(value);
    if (url.port || url.username || url.password) return null;
    const match = url.pathname.match(/^\/@([\w.-]+)\/post\/([\w-]+)(?:\/([^/]+))?\/?$/u);
    if (!match) return null;
    if (match[3]) {
      const slug = decodeURIComponent(match[3]);
      if (!/^[\p{L}\p{M}\p{N}_-]+$/u.test(slug) ||
        /^(?:media|image|images|photo|photos|video|videos|repost|reposts|share|embed|login)$/iu.test(slug)) return null;
    }
    if ([...url.searchParams.keys()].some(key => /^(?:media|media_id|img_index)$/iu.test(key))) return null;
    return canonicalPost(url.origin + '/@' + match[1] + '/post/' + match[2]);
  } catch { return null; }
}

function authorizedRoots(env:NodeJS.ProcessEnv) {
  if (!env.STUDIO_THREADS_COLLECTION_AUTHORIZATION?.trim() ||
      !env.STUDIO_THREADS_CONTENT_USE_AUTHORIZATION?.trim()) return [];
  return (env.STUDIO_TINYSEARCH_AUTHORIZED_ROOT_IDS??'').split(',')
    .map(id=>id.trim()).filter(id=>/^[A-Za-z0-9_-]{1,64}$/u.test(id));
}

export function tinySearchCollectionAuthorized(rootId?:string, env = process.env) {
  const roots = authorizedRoots(env);
  return rootId === undefined ? roots.length > 0 : roots.includes(rootId);
}

export function createTinySearchDiscover(
  store: Pick<DataStore, 'read' | 'write'>,
  env = process.env,
  fetchPage: typeof fetch = fetch,
  timeoutMs = 8000,
): QualityProvider['discover'] {
  return async (query, audit, limit = 10, options: DiscoveryOptions = {}) => {
    const started = Date.now();
    let requests = 0, rawResults = 0, discarded = 0, httpStatus: number | null = null;
    let outcome = 'RESULTS';
    const candidates: PopularityCandidate[] = [];
    const seen = new Set(options.excludeRootIds);
    const freeLimit = Number(env.STUDIO_TINYSEARCH_FREE_REQUEST_LIMIT);
    try {
      const key = env.TINYFISH_API_KEY?.trim();
      if (!key) throw Error('TINYSEARCH_ACCESS_BLOCKED_MISSING_KEY');
      if (env.STUDIO_TINYSEARCH_FREE_ONLY_CONFIRMED !== '1' ||
          !env.STUDIO_TINYSEARCH_URL_RETENTION_AUTHORIZATION?.trim() ||
          !Number.isInteger(freeLimit) || freeLimit < 1 || freeLimit > 12000)
        throw Error('TINYSEARCH_ACCESS_BLOCKED_CONFIGURATION');
      const allowed = options.forCollection ? new Set(authorizedRoots(env)) : null;
      if (allowed && !allowed.size) throw Error('TINYSEARCH_ACCESS_BLOCKED_COLLECTION_APPROVAL');

      for (let page = 0; page < maxPages && candidates.length < limit; page++) {
        const remaining = options.deadlineAt === undefined ? timeoutMs : options.deadlineAt - Date.now();
        if (remaining <= 0) throw Error('TINYSEARCH_TIMEOUT');
        const signal = AbortSignal.timeout(Math.min(timeoutMs, remaining));
        const day = new Date().toISOString().slice(0, 10);
        const ledgerKey = 'tinysearch-usage/' + hash(day) + '.json';
        const usage = await store.read<{day:string;requests:number;quotaExhausted?:boolean}>(ledgerKey);
        if (usage && (usage.day !== day || !Number.isInteger(usage.requests) || usage.requests < 0))
          throw Error('TINYSEARCH_ACCESS_BLOCKED_LEDGER');
        if (usage?.quotaExhausted || (usage?.requests ?? 0) >= freeLimit)
          throw Error('TINYSEARCH_QUOTA_EXHAUSTED');
        const next = {schemaVersion:DATA_SCHEMA,day,requests:(usage?.requests ?? 0) + 1};
        await store.write(ledgerKey, next);
        const url = new URL(endpoint);
        url.search = new URLSearchParams({query,include_domains:'threads.com',location:'VN',language:'vi',page:String(page)}).toString();
        requests++;
        httpStatus = null;
        let response: Response;
        try {
          response = await fetchPage(url,{method:'GET',headers:{'X-API-Key':key},signal,redirect:'error'});
        } catch {
          throw Error(signal.aborted?'TINYSEARCH_TIMEOUT':'TINYSEARCH_NETWORK_ERROR');
        }
        httpStatus = response.status;
        if (httpStatus === 401 || httpStatus === 403) {
          await response.body?.cancel().catch(() => {});
          throw Error('TINYSEARCH_HTTP_' + httpStatus);
        }
        if (httpStatus === 402 || httpStatus === 429) {
          const detail = httpStatus === 429
            ? await response.json().catch(() => null) : null;
          if (httpStatus === 402) await response.body?.cancel().catch(() => {});
          if (httpStatus === 402 || detail?.details?.reason === 'free_allowance_exhausted' ||
              detail?.error?.details?.reason === 'free_allowance_exhausted') {
            await store.write(ledgerKey,{...next,quotaExhausted:true});
            throw Error('TINYSEARCH_QUOTA_EXHAUSTED');
          }
          throw Error('TINYSEARCH_HTTP_429');
        }
        if (!response.ok) {
          await response.body?.cancel().catch(() => {});
          throw Error('TINYSEARCH_PROVIDER_FAILED');
        }
        const body = await response.json().catch(() => null);
        if (signal.aborted) throw Error('TINYSEARCH_TIMEOUT');
        if (!Array.isArray(body?.results) || body.results.length > 100 ||
            body.results.some((row: any) => typeof row?.url !== 'string'))
          throw Error('TINYSEARCH_MALFORMED_RESPONSE');
        rawResults += body.results.length;
        if (!body.results.length) break;
        for (const row of body.results) {
          const post = tinySearchPost(row.url);
          if (!post || seen.has(post.id) || (allowed && !allowed.has(post.id))) { discarded++; continue; }
          candidates.push({url:post.url,observedOrder:candidates.length,post:null});
          seen.add(post.id);
          if (candidates.length === limit) break;
        }
      }
      if (!candidates.length) throw Error(rawResults?'TINYSEARCH_NO_NEW_CANDIDATES':'TINYSEARCH_NO_RESULTS');
      return candidates;
    } catch (error) {
      outcome = error instanceof Error && /^TINYSEARCH_[A-Z0-9_]+$/u.test(error.message)
        ? error.message : 'TINYSEARCH_ACCESS_BLOCKED_LEDGER';
      throw Error(outcome);
    } finally {
      const event: DiscoveryAudit = {provider:'TINYSEARCH',requests,rawResults,discarded,
        candidates:candidates.length,elapsedMs:Date.now()-started,httpStatus,outcome};
      audit?.(event);
    }
  };
}
