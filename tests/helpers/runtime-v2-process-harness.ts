import { spawn, spawnSync, type ChildProcessWithoutNullStreams } from 'node:child_process';
import { request } from 'node:http';
import { once } from 'node:events';
import { performance } from 'node:perf_hooks';

export type AttemptOutcome = 'HTTP_200' | 'HTTP_NON_200' | 'CONNECTION_REFUSED' | 'CONNECTION_RESET' | 'CLIENT_TIMEOUT' | 'DNS_FAILURE' | 'PROXY_FAILURE' | 'TLS_FAILURE' | 'REQUEST_EXCEPTION' | 'CHILD_EXITED' | 'UNKNOWN';
export type ReadinessOutcome = 'READY' | 'EXITED_SAFE_CONFIG_FAILURE' | 'EXITED_SAFE_INTERNAL_FAILURE' | 'ALIVE_NOT_READY' | 'PORT_MISMATCH' | 'SPAWN_FAILURE' | 'READINESS_CLIENT_FAILURE' | 'HARNESS_FAILURE' | 'UNKNOWN';
export type StreamState = 'UNAVAILABLE' | 'EMPTY' | 'SAFE_NONEMPTY' | 'UNSAFE_NONEMPTY';

export interface AttemptRecord {
  attempt: number; elapsedMs: number; outcome: AttemptOutcome; childAlive: boolean;
  portListening?: boolean; status?: number; errorCode?: string;
}

export interface StreamClassification { state: StreamState; bytes: number; violationCategories: string[]; violationCount: number }

const forbidden = [
  ['authorization', /Authorization/i], ['cookie', /Cookie/i], ['api_key', /OPENAI_API_KEY|\bsk-[A-Za-z0-9]/i],
  ['windows_path', /[A-Z]:\\(?:Users|home|workspace)\\/i], ['unix_path', /(?:^|\s)\/(?:home|Users|workspace)\//i],
  ['file_uri', /file:\/\//i], ['stack_frame', /\bat\s+.*\.(?:js|ts):\d|\.(?:js|ts):\d+:\d+/i],
  ['raw_evidence', /VALIDATION_RAW_EVIDENCE_MARKER/i], ['environment_dump', /(?:^|\s)(?:PATH|HOME|USERPROFILE)=/i],
] as const;

export function classifyStream(value: string | null | undefined): StreamClassification {
  if (value === undefined) return { state: 'UNAVAILABLE', bytes: 0, violationCategories: [], violationCount: 0 };
  const text = value === null ? '' : String(value);
  if (text.length === 0) return { state: 'EMPTY', bytes: 0, violationCategories: [], violationCount: 0 };
  const violations = forbidden.filter(([, pattern]) => pattern.test(text)).map(([name]) => name);
  return { state: violations.length === 0 ? 'SAFE_NONEMPTY' : 'UNSAFE_NONEMPTY', bytes: Buffer.byteLength(text, 'utf8'), violationCategories: violations, violationCount: violations.length };
}

function mapError(code: string | undefined, timedOut: boolean): AttemptOutcome {
  if (timedOut) return 'CLIENT_TIMEOUT';
  if (code === 'ECONNREFUSED') return 'CONNECTION_REFUSED';
  if (code === 'ECONNRESET') return 'CONNECTION_RESET';
  if (code === 'ENOTFOUND' || code === 'EAI_AGAIN') return 'DNS_FAILURE';
  if (code?.startsWith('ERR_TLS') === true) return 'TLS_FAILURE';
  return code === undefined ? 'UNKNOWN' : 'REQUEST_EXCEPTION';
}

export async function directHttp(host: string, port: number, path: string, method = 'GET', body?: string, timeoutMs = 1_000, headers: Record<string, string> = {}): Promise<{ outcome: AttemptOutcome; status?: number; body: string; errorCode?: string }> {
  return await new Promise((resolve) => {
    let settled = false; let timedOut = false;
    const finish = (value: { outcome: AttemptOutcome; status?: number; body: string; errorCode?: string }) => { if (!settled) { settled = true; resolve(value); } };
    const req = request({ host, port, path, method, headers: { ...headers, ...(body === undefined ? {} : { 'content-length': Buffer.byteLength(body) }) } }, (response) => {
      const chunks: Buffer[] = []; let size = 0;
      response.on('data', (chunk: Buffer) => { if (size < 16_384) { const bounded = chunk.subarray(0, 16_384 - size); chunks.push(bounded); size += bounded.length; } });
      response.on('end', () => finish({ outcome: response.statusCode === 200 ? 'HTTP_200' : 'HTTP_NON_200', ...(response.statusCode === undefined ? {} : { status: response.statusCode }), body: Buffer.concat(chunks).toString('utf8') }));
      response.resume();
    });
    req.setTimeout(timeoutMs, () => { timedOut = true; req.destroy(); finish({ outcome: 'CLIENT_TIMEOUT', body: '', errorCode: 'ETIMEDOUT' }); });
    req.on('error', (error: NodeJS.ErrnoException) => finish({ outcome: mapError(error.code, timedOut), body: '', ...(error.code === undefined ? {} : { errorCode: error.code }) }));
    if (body !== undefined) req.write(body);
    req.end();
  });
}

export interface HarnessOptions { validationId: string; executable: string; args: string[]; cwd: string; host: string; port: number; environment: NodeJS.ProcessEnv }

export function inspectWindowsListener(port: number, pid: number | undefined): { available: boolean; listening: boolean; loopbackOnly: boolean } {
  if (process.platform !== 'win32' || pid === undefined) return { available: false, listening: false, loopbackOnly: false };
  const result = spawnSync('netstat', ['-ano', '-p', 'tcp'], { encoding: 'utf8' });
  if (result.status !== 0) return { available: false, listening: false, loopbackOnly: false };
  const lines = result.stdout.split(/\r?\n/).filter((line) => line.includes(`:${port}`) && line.includes('LISTENING') && line.trim().endsWith(String(pid)));
  return { available: true, listening: lines.length > 0, loopbackOnly: lines.length > 0 && lines.every((line) => /\s127\.0\.0\.1:\d+\s/.test(line)) };
}

export class RuntimeV2ProcessHarness {
  readonly attempts: AttemptRecord[] = [];
  private child?: ChildProcessWithoutNullStreams;
  private stdout = ''; private stderr = ''; private spawnFailure?: string;
  constructor(readonly options: HarnessOptions) {}

  start(): void {
    const base = { ...process.env };
    delete base.OPENAI_API_KEY;
    try {
      const child = spawn(this.options.executable, this.options.args, { cwd: this.options.cwd, env: { ...base, ...this.options.environment, HOST: this.options.host, PORT: String(this.options.port) }, stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true });
      this.child = child;
      child.stdin.end();
      child.stdout.on('data', (chunk: Buffer) => { this.stdout = (this.stdout + chunk.toString('utf8')).slice(-65_536); });
      child.stderr.on('data', (chunk: Buffer) => { this.stderr = (this.stderr + chunk.toString('utf8')).slice(-65_536); });
      child.on('error', (error: NodeJS.ErrnoException) => { this.spawnFailure = error.code ?? error.name; });
    } catch (error) { this.spawnFailure = error instanceof Error ? error.name : 'UnknownSpawnFailure'; }
  }

  get pid(): number | undefined { return this.child?.pid; }
  get alive(): boolean { return this.child !== undefined && this.child.exitCode === null && this.child.signalCode === null; }

  listenerState(): boolean | undefined {
    const inspection = inspectWindowsListener(this.options.port, this.pid);
    return inspection.available ? inspection.listening : undefined;
  }

  async waitForReadiness(deadlineMs = 20_000, pollMs = 250, requestTimeoutMs = 1_000): Promise<{ outcome: ReadinessOutcome; elapsedMs: number }> {
    if (this.spawnFailure !== undefined || this.child === undefined) return { outcome: 'SPAWN_FAILURE', elapsedMs: 0 };
    const started = performance.now(); let attempt = 0;
    while (performance.now() - started < deadlineMs) {
      attempt += 1;
      if (!this.alive) { const listening = this.listenerState(); this.attempts.push({ attempt, elapsedMs: Math.round(performance.now() - started), outcome: 'CHILD_EXITED', childAlive: false, ...(listening === undefined ? {} : { portListening: listening }) }); return { outcome: this.classifyExit(), elapsedMs: Math.round(performance.now() - started) }; }
      const probe = await directHttp(this.options.host, this.options.port, '/health', 'GET', undefined, requestTimeoutMs);
      const record: AttemptRecord = { attempt, elapsedMs: Math.round(performance.now() - started), outcome: probe.outcome, childAlive: this.alive, portListening: probe.outcome === 'HTTP_200' || probe.outcome === 'HTTP_NON_200', ...(probe.status === undefined ? {} : { status: probe.status }), ...(probe.errorCode === undefined ? {} : { errorCode: probe.errorCode }) };
      this.attempts.push(record);
      if (probe.outcome === 'HTTP_200') return { outcome: 'READY', elapsedMs: record.elapsedMs };
      await new Promise((resolve) => setTimeout(resolve, pollMs));
    }
    return { outcome: this.alive ? 'ALIVE_NOT_READY' : this.classifyExit(), elapsedMs: Math.round(performance.now() - started) };
  }

  private classifyExit(): ReadinessOutcome {
    if (this.stderr.includes('SIGVORA_STARTUP_CONFIG_ERROR')) return 'EXITED_SAFE_CONFIG_FAILURE';
    if (this.stderr.includes('SIGVORA_STARTUP_INTERNAL_ERROR')) return 'EXITED_SAFE_INTERNAL_FAILURE';
    return this.spawnFailure === undefined ? 'UNKNOWN' : 'SPAWN_FAILURE';
  }

  diagnostics(classifier: (value: string | null | undefined) => StreamClassification = classifyStream) {
    let classifierError: string | undefined; let stdout: StreamClassification | undefined; let stderr: StreamClassification | undefined;
    try { stdout = classifier(this.stdout); stderr = classifier(this.stderr); } catch (error) { classifierError = error instanceof Error ? error.name : 'UnknownClassifierFailure'; }
    return { stdout, stderr, ...(classifierError === undefined ? {} : { classifierError }), pid: this.pid, exitCode: this.child?.exitCode ?? null, signal: this.child?.signalCode ?? null, attempts: [...this.attempts] };
  }

  async stop(graceMs = 2_000): Promise<{ processExited: boolean; portClosed?: boolean }> {
    if (this.child === undefined) return { processExited: true };
    if (this.alive) { this.child.kill(); await Promise.race([once(this.child, 'exit'), new Promise((resolve) => setTimeout(resolve, graceMs))]); }
    if (this.alive) this.child.kill('SIGKILL');
    return { processExited: !this.alive, ...(this.listenerState() === undefined ? {} : { portClosed: !this.listenerState() }) };
  }
}
