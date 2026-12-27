import { spawn, type ChildProcess } from 'child_process';
import { existsSync } from 'fs';
import * as path from 'path';
import { performance } from 'perf_hooks';
import { createInterface } from 'readline';
import {
  BROWSER_RESOURCE_POLICY as POLICY,
  browserResourceDecision,
  browserFailureCategory,
  type BrowserMemorySample,
  type BrowserResourceReport,
  type BrowserMonitorDiagnostics,
} from './browser-resource-policy';

export interface ResourceMonitor {
  diagnostics?: BrowserMonitorDiagnostics;
  start(
    sample: (s: BrowserMemorySample) => void,
    stop: (code: string) => void,
  ): Promise<void>;
  track(pid: number): Promise<void>;
  cleanup(): Promise<{
    ownedPids: number[];
    forcedPids: number[];
    remainingPids: number[];
  }>;
  close(): Promise<boolean>;
}

// A local cleanup latch can be relaxed only for a native, browser-free probe.
let reprobeInFlight = false;
let probeOwner: BrowserResourceGuard | undefined;
export async function probeNativeBrowserMonitor(verifyAbsent?: () => Promise<void>) {
  if (active || reprobeInFlight) throw Error('CONVERSATION_BROWSER_BUSY_OR_CLEANUP_UNVERIFIED');
  const blocked = cleanupBlocked;
  if (blocked && !verifyAbsent) throw Error('CONVERSATION_BROWSER_CLEANUP_UNVERIFIED');
  reprobeInFlight = true;
  try {
    await verifyAbsent?.();
    if (active) throw Error('CONVERSATION_BROWSER_BUSY_OR_CLEANUP_UNVERIFIED');
    cleanupBlocked = false;
    const result = await sampleNativeMonitor();
    await verifyAbsent?.();
    if (blocked && !result.healthy) cleanupBlocked = true;
    return result;
  } catch (error) {
    if (blocked) cleanupBlocked = true;
    throw error;
  } finally { probeOwner = undefined; reprobeInFlight = false; }
}

async function sampleNativeMonitor() {
  const guard = new BrowserResourceGuard(4500);
  probeOwner = guard;
  try {
    await guard.start();
    const deadline = performance.now() + 2600;
    while (guard.report.samples < 4 && performance.now() < deadline) {
      await new Promise((resolve) => setTimeout(resolve, POLICY.sampleMs));
      guard.check();
    }
  } catch {
    // The report carries the fixed guard code and bounded diagnostics.
  } finally {
    await guard.close().catch(() => undefined);
  }
  const report = guard.report;
  const healthy =
    report.samples >= 4 &&
    !report.stopCode &&
    report.timing.maxNativeGapMs < POLICY.sampleStaleMs &&
    report.timing.maxReceivedGapMs < POLICY.sampleStaleMs &&
    report.cleanupVerified &&
    report.monitorExited;
  return { healthy, report };
}
/** Internal, fixed native helper. No shell, arbitrary PID termination or credential forwarding. */
export class NativeBrowserMonitor implements ResourceMonitor {
  private child: ChildProcess;
  private handlers = new Map<
    string,
    {
      resolve: (x: any) => void;
      reject: (e: Error) => void;
      timer: ReturnType<typeof setTimeout>;
    }
  >();
  private first: () => void;
  private failure: (code: string) => void;
  private firstReject: (e: Error) => void;
  private lastCleanup: any;
  private shuttingDown = false;
  readonly diagnostics: BrowserMonitorDiagnostics = {
    protocolErrors: 0,
    stderrCodes: [],
    exitCode: null,
    exitSignal: null,
  };
  private sequence = 0;
  private nativeTimestamp = -1;
  constructor(
    private timeoutMs: number,
    private testOwnedNode = false,
  ) {}
  async start(
    sample: (s: BrowserMemorySample) => void,
    stop: (code: string) => void,
  ) {
    if (process.platform !== 'win32')
      throw Error('CONVERSATION_RESOURCE_MEASUREMENT_UNAVAILABLE');
    const python = [
      process.env.STUDIO_PYTHON,
      path.join(
        process.env.LOCALAPPDATA || '',
        'Programs/Python/Python314/python.exe',
      ),
    ].find((x) => x && existsSync(x));
    if (!python) throw Error('CONVERSATION_RESOURCE_MEASUREMENT_UNAVAILABLE');
    const script = path.resolve(
      __dirname,
      '../../scripts/browser-resource-monitor.py',
    );
    this.failure = stop;
    const ready = new Promise<void>((resolve, reject) => {
      this.first = resolve;
      this.firstReject = reject;
    });
    // Deliberately exclude THREADS/AI credentials from this read-only observer.
    const env = Object.fromEntries(
      Object.entries(process.env).filter(([k]) =>
        /^(PATH|SYSTEMROOT|WINDIR|TEMP|TMP|USERPROFILE|APPDATA|LOCALAPPDATA|COMSPEC|PATHEXT)$/i.test(
          k,
        ),
      ),
    );
    this.child = spawn(
      python,
      [
        '-B',
        script,
        String(process.pid),
        String((this.timeoutMs + 15000) / 1000),
        String(POLICY.emergencyAvailableMiB),
        String(POLICY.emergencyCommitReserveMiB),
        ...(this.testOwnedNode ? ['--test-owned-node'] : []),
      ],
      { windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'], env },
    );
    const stderr = createInterface({ input: this.child.stderr! });
    stderr.on('line', (line) => {
      if (this.diagnostics.stderrCodes.length >= 8) return;
      this.diagnostics.stderrCodes.push(
        /^(?:OWNER_NOT_PARENT|PROCESS_IDENTITY_UNAVAILABLE|SNAPSHOT_UNAVAILABLE|MONITOR_NATIVE_EXCEPTION|MONITOR_INVALID_COMMAND)$/.test(
          line,
        )
          ? line
          : 'MONITOR_STDERR_REDACTED',
      );
    });
    const input = createInterface({ input: this.child.stdout! });
    input.on('line', (line) => {
      try {
        const e = JSON.parse(line);
        if (e.event === 'sample') {
          const row = e.sample as BrowserMemorySample;
          if (
            !Number.isSafeInteger(row?.sequence) ||
            row.sequence !== this.sequence + 1 ||
            row.nativeMonotonicMs <= this.nativeTimestamp ||
            ![
              row.nativeMonotonicMs,
              row.nativeDurationMs,
              row.discoveryDurationMs,
            ].every((v) => Number.isFinite(v) && v >= 0) ||
            !Array.isArray(row.ownedPids) ||
            !row.ownedPids.every((v) => Number.isSafeInteger(v) && v > 0)
          )
            throw Error('INVALID_MONITOR_SAMPLE');
          this.sequence = row.sequence;
          this.nativeTimestamp = row.nativeMonotonicMs;
          sample(row);
          this.first?.();
        } else if (e.event === 'stop') this.failure(e.code);
        else {
          if (!['cleanup', 'tracked'].includes(e.event))
            throw Error('UNKNOWN_MONITOR_EVENT');
          if (e.event === 'cleanup') this.lastCleanup = e;
          const key = e.event === 'tracked' ? 'tracked:' + e.pid : e.event;
          const h = this.handlers.get(key);
          if (h) {
            clearTimeout(h.timer);
            this.handlers.delete(key);
            if (e.event === 'tracked' && !e.accepted)
              h.reject(Error('CONVERSATION_BROWSER_OWNERSHIP_UNVERIFIED'));
            else h.resolve(e);
          }
        }
      } catch {
        this.diagnostics.protocolErrors++;
        this.failure('CONVERSATION_RESOURCE_MEASUREMENT_UNAVAILABLE');
      }
    });
    const failed = () => {
      this.failure('CONVERSATION_RESOURCE_MEASUREMENT_UNAVAILABLE');
      this.firstReject?.(
        Error('CONVERSATION_RESOURCE_MEASUREMENT_UNAVAILABLE'),
      );
      for (const h of this.handlers.values()) {
        clearTimeout(h.timer);
        h.reject(Error('CONVERSATION_RESOURCE_MEASUREMENT_UNAVAILABLE'));
      }
      this.handlers.clear();
    };
    this.child.once('error', failed);
    this.child.stdin!.on('error', () =>
      this.failure('CONVERSATION_RESOURCE_MEASUREMENT_UNAVAILABLE'),
    );
    this.child.once('close', (code, signal) => {
      this.diagnostics.exitCode = code;
      this.diagnostics.exitSignal = signal;
      input.close();
      stderr.close();
      if (!this.shuttingDown || this.handlers.size) failed();
    });
    let timer: ReturnType<typeof setTimeout>;
    try {
      await Promise.race([
        ready,
        new Promise<never>((_, reject) => {
          timer = setTimeout(
            () =>
              reject(Error('CONVERSATION_RESOURCE_MEASUREMENT_UNAVAILABLE')),
            POLICY.monitorResponseMs,
          );
        }),
      ]);
    } finally {
      clearTimeout(timer!);
    }
  }
  private request(key: string, body: unknown) {
    return new Promise<any>((resolve, reject) => {
      const timer = setTimeout(() => {
        this.handlers.delete(key);
        reject(Error('CONVERSATION_BROWSER_CLEANUP_UNVERIFIED'));
      }, POLICY.monitorResponseMs);
      this.handlers.set(key, { resolve, reject, timer });
      if (!this.child?.stdin?.writable) {
        clearTimeout(timer);
        this.handlers.delete(key);
        reject(Error('CONVERSATION_RESOURCE_MEASUREMENT_UNAVAILABLE'));
        return;
      }
      this.child.stdin.write(JSON.stringify(body) + '\n', (e) => {
        if (e) {
          clearTimeout(timer);
          this.handlers.delete(key);
          reject(Error('CONVERSATION_RESOURCE_MEASUREMENT_UNAVAILABLE'));
        }
      });
    });
  }
  async track(pid: number) {
    await this.request('tracked:' + pid, { op: 'track', pid });
  }
  async cleanup() {
    if (!this.child)
      return { ownedPids: [], forcedPids: [], remainingPids: [] };
    return this.request('cleanup', { op: 'cleanup' });
  }
  async close() {
    if (!this.child) return true;
    if (
      this.diagnostics.exitCode !== null ||
      this.diagnostics.exitSignal !== null
    )
      return (
        this.diagnostics.exitCode === 0 &&
        this.lastCleanup?.remainingPids?.length === 0
      );
    this.shuttingDown = true;
    const exited = new Promise<boolean>((resolve) =>
      this.child.once('close', (code) =>
        resolve(code === 0 && this.lastCleanup?.remainingPids?.length === 0),
      ),
    );
    this.child.stdin?.end(JSON.stringify({ op: 'shutdown' }) + '\n');
    let timer: ReturnType<typeof setTimeout>;
    try {
      return await Promise.race([
        exited,
        new Promise<boolean>((resolve) => {
          timer = setTimeout(() => resolve(false), POLICY.monitorResponseMs);
        }),
      ]);
    } finally {
      clearTimeout(timer!);
    }
  }
}

type BrowserLike = { close(): Promise<void>; process(): ChildProcess | null };
let active = false,
  cleanupBlocked = false;
export function assertBrowserResourceHandoff() {
  if (active || cleanupBlocked || reprobeInFlight) throw Error('RESOURCE_BROWSER_CLEANUP_UNVERIFIED');
}

/** One lifecycle: monitor begins BEFORE launch; close/verification completes BEFORE another launch. */
export class BrowserResourceGuard {
  readonly abort = new AbortController();
  readonly report: BrowserResourceReport = {
    policy: POLICY,
    samples: 0,
    warnings: [],
    minimumAvailableMiB: null,
    minimumCommitReserveMiB: null,
    peakSampledBrowserRssMiB: null,
    peakSampledBrowserPrivateMiB: null,
    ownedPids: [],
    forcedPids: [],
    remainingPids: null,
    stopCode: null,
    failureCategory: null,
    cleanupVerified: false,
    monitorExited: false,
    windowsOomEvidence: null,
    timing: {
      lastSequence: null,
      lastNativeMonotonicMs: null,
      maxNativeDurationMs: 0,
      maxDiscoveryDurationMs: 0,
      maxNativeGapMs: 0,
      maxReceivedGapMs: 0,
      maxDeliveryDriftMs: 0,
      maxEventLoopDelayMs: 0,
      lastSampleAgeMs: null,
      invalidSamples: 0,
    },
  };
  private browser: BrowserLike;
  private deadline: ReturnType<typeof setTimeout>;
  private acquired = false;
  private closing: Promise<void>;
  private watchdog: ReturnType<typeof setInterval>;
  private lastSampleAt = 0;
  private watchdogAt = 0;
  constructor(
    private timeoutMs: number,
    private monitor: ResourceMonitor = new NativeBrowserMonitor(timeoutMs),
  ) {
    this.report.monitor = monitor.diagnostics;
  }
  async start() {
    if (active || cleanupBlocked || (reprobeInFlight && this !== probeOwner))
      throw Error('CONVERSATION_BROWSER_BUSY_OR_CLEANUP_UNVERIFIED');
    active = true;
    this.acquired = true;
    this.deadline = setTimeout(
      () => this.stop('CONVERSATION_TIME_BUDGET'),
      this.timeoutMs,
    );
    try {
      await this.monitor.start(
        (s) => this.sample(s),
        (code) => this.stop(code),
      );
      this.check();
      this.watchdogAt = performance.now();
      this.watchdog = setInterval(() => {
        const now = performance.now();
        this.report.timing.maxEventLoopDelayMs = Math.max(
          this.report.timing.maxEventLoopDelayMs,
          now - this.watchdogAt - POLICY.sampleMs,
        );
        this.watchdogAt = now;
        if (now - this.lastSampleAt > POLICY.sampleStaleMs)
          this.stop('CONVERSATION_RESOURCE_MEASUREMENT_STALE');
      }, POLICY.sampleMs);
    } catch (e) {
      this.stop(
        e instanceof Error
          ? e.message
          : 'CONVERSATION_RESOURCE_MEASUREMENT_UNAVAILABLE',
      );
      throw e;
    }
  }
  private sample(s: BrowserMemorySample) {
    const now = performance.now(),
      t = this.report.timing,
      previous = this.lastSampleAt;
    const d = browserResourceDecision(s);
    if (d.stop === 'CONVERSATION_RESOURCE_MEASUREMENT_UNAVAILABLE')
      t.invalidSamples++;
    if (previous)
      t.maxReceivedGapMs = Math.max(t.maxReceivedGapMs, now - previous);
    if (s.nativeMonotonicMs !== undefined) {
      if (previous && t.lastNativeMonotonicMs !== null) {
        const gap = s.nativeMonotonicMs - t.lastNativeMonotonicMs;
        t.maxNativeGapMs = Math.max(t.maxNativeGapMs, gap);
        t.maxDeliveryDriftMs = Math.max(
          t.maxDeliveryDriftMs,
          now - previous - gap,
        );
      }
      t.lastNativeMonotonicMs = s.nativeMonotonicMs;
      t.lastSequence = s.sequence;
      t.maxNativeDurationMs = Math.max(
        t.maxNativeDurationMs,
        s.nativeDurationMs,
      );
      t.maxDiscoveryDurationMs = Math.max(
        t.maxDiscoveryDurationMs,
        s.discoveryDurationMs,
      );
    }
    this.lastSampleAt = now;
    this.report.samples++;
    if (Number.isFinite(s.availableMiB))
      this.report.minimumAvailableMiB = Math.min(
        this.report.minimumAvailableMiB ?? Infinity,
        s.availableMiB,
      );
    if (Number.isFinite(s.systemCommitAvailableMiB))
      this.report.minimumCommitReserveMiB = Math.min(
        this.report.minimumCommitReserveMiB ?? Infinity,
        s.systemCommitAvailableMiB,
      );
    this.report.peakSampledBrowserRssMiB = Math.max(
      this.report.peakSampledBrowserRssMiB ?? 0,
      s.browserRssMiB || 0,
    );
    this.report.peakSampledBrowserPrivateMiB = Math.max(
      this.report.peakSampledBrowserPrivateMiB ?? 0,
      s.browserPrivateMiB || 0,
    );
    this.report.ownedPids = [
      ...new Set([...this.report.ownedPids, ...s.ownedPids]),
    ];
    if (d.warning && !this.report.warnings.includes(d.warning))
      this.report.warnings.push(d.warning);
    if (d.stop) this.stop(d.stop);
  }
  stop(code: string) {
    if (!this.report.stopCode) {
      this.report.stopCode = /^CONVERSATION_[A-Z0-9_]+$/.test(code)
        ? code
        : 'CONVERSATION_RESOURCE_MEASUREMENT_UNAVAILABLE';
      this.report.failureCategory = browserFailureCategory(
        this.report.stopCode,
      );
      this.report.timing.lastSampleAgeMs = this.lastSampleAt
        ? performance.now() - this.lastSampleAt
        : null;
      this.abort.abort();
    }
  }
  check() {
    if (this.report.stopCode) throw Error(this.report.stopCode);
  }
  async launch<T extends BrowserLike>(
    fn: (signal: AbortSignal) => Promise<T>,
  ): Promise<T> {
    this.check();
    this.report.timing.launchStartedAt = new Date().toISOString();
    const browser = await fn(this.abort.signal);
    this.browser = browser;
    const child = browser.process();
    if (!child?.pid) throw Error('CONVERSATION_BROWSER_OWNERSHIP_UNVERIFIED');
    await this.monitor.track(child.pid);
    this.report.timing.ownershipTrackedAt = new Date().toISOString();
    this.check();
    return browser;
  }
  async close() {
    if (!this.acquired) return;
    if (!this.closing) this.closing = this.finish();
    return this.closing;
  }
  private async finish() {
    this.report.timing.cleanupStartedAt = new Date().toISOString();
    clearTimeout(this.deadline);
    clearInterval(this.watchdog);
    let timer: ReturnType<typeof setTimeout>;
    try {
      if (this.browser)
        try {
          await Promise.race([
            this.browser.close().catch(() => {}),
            new Promise<void>((r) => {
              timer = setTimeout(r, POLICY.gracefulCloseMs);
            }),
          ]);
        } finally {
          clearTimeout(timer!);
        }
      const cleanup = await this.monitor.cleanup();
      this.report.ownedPids = [
        ...new Set([...this.report.ownedPids, ...cleanup.ownedPids]),
      ];
      this.report.forcedPids = cleanup.forcedPids;
      this.report.remainingPids = cleanup.remainingPids;
      this.report.monitorExited = await this.monitor.close();
      this.report.cleanupVerified =
        cleanup.remainingPids.length === 0 && this.report.monitorExited;
      if (!this.report.cleanupVerified)
        throw Error('CONVERSATION_BROWSER_CLEANUP_UNVERIFIED');
    } catch {
      this.stop('CONVERSATION_BROWSER_CLEANUP_UNVERIFIED');
      this.report.monitorExited = await this.monitor.close().catch(() => false);
      cleanupBlocked = true;
      throw Error('CONVERSATION_BROWSER_CLEANUP_UNVERIFIED');
    } finally {
      const r = this.report,
        t = r.timing;
      if (r.stopCode === 'CONVERSATION_RESOURCE_MEASUREMENT_STALE') {
        r.measurementCause =
          t.maxEventLoopDelayMs >= POLICY.sampleStaleMs
            ? 'NODE_EVENT_LOOP_DELAY'
            : t.maxNativeDurationMs >= POLICY.sampleStaleMs
              ? 'SLOW_NATIVE_MEASUREMENT'
              : 'DELAYED_SAMPLE_DELIVERY';
      } else if (
        r.stopCode === 'CONVERSATION_RESOURCE_MEASUREMENT_UNAVAILABLE'
      ) {
        r.measurementCause =
          t.invalidSamples || r.monitor?.protocolErrors
            ? 'INVALID_MEASUREMENT'
            : r.monitor && (r.monitor.exitCode !== null || r.monitor.exitSignal !== null)
              ? 'MONITOR_EXIT'
              : 'MEASUREMENT_UNAVAILABLE';
      } else if (r.stopCode === 'CONVERSATION_RESOURCE_GUARD_STOP_PHYSICAL')
        r.measurementCause = 'PHYSICAL_SHORTAGE';
      else if (r.stopCode === 'CONVERSATION_RESOURCE_GUARD_STOP_COMMIT')
        r.measurementCause = 'COMMIT_SHORTAGE';
      if (t.lastSampleAgeMs === null && this.lastSampleAt)
        t.lastSampleAgeMs = performance.now() - this.lastSampleAt;
      t.cleanupFinishedAt = new Date().toISOString();
      active = false;
      this.acquired = false;
    }
  }
}
