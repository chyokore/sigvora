import { Worker } from 'node:worker_threads';
import { performance } from 'node:perf_hooks';
import type { TelegraphHttpResponse } from './http.js';
import type { TelegraphTransportRequestEnvelope } from './transport-contracts.js';
import {
  durationBucket,
  TELEGRAPH_PRODUCTION_OBSERVABILITY_VERSION,
  type TelegraphProductionEvent,
  type TelegraphProductionEventName,
  type TelegraphProductionEventSink,
} from './production-observability.js';
import {
  telegraphWorkerRequestSchema,
  telegraphWorkerResponseSchema,
} from './production-worker-contract.js';
import { telegraphProductionExecutionConfigSchema } from './production-runtime-config.js';

export const TELEGRAPH_PRODUCTION_POOL_VERSION = '5.8.4D.24' as const;
export const TELEGRAPH_PRODUCTION_TIMEOUT_SEMANTICS =
  'The configured deadline applies separately to bounded FIFO wait and active worker execution.' as const;

export type TelegraphProductionExecutionFailureCode = 'RATE_LIMITED' | 'TIMEOUT' | 'INTERNAL' | 'SHUTDOWN';

export class TelegraphProductionExecutionError extends Error {
  constructor(readonly code: TelegraphProductionExecutionFailureCode) {
    super('SIGVORA_TELEGRAPH_EXECUTION_ERROR');
    this.name = 'TelegraphProductionExecutionError';
  }
}

export interface TelegraphWorkerLike {
  readonly isOnline?: boolean;
  postMessage(value: unknown): void;
  terminate(): Promise<number>;
  on(event: 'online', listener: () => void): this;
  on(event: 'message', listener: (value: unknown) => void): this;
  on(event: 'error', listener: (error: Error) => void): this;
  on(event: 'exit', listener: (code: number) => void): this;
}

export type TelegraphWorkerFactory = () => TelegraphWorkerLike;

export interface TelegraphProductionPoolConfig {
  workerCount: number;
  queueLimit: number;
  analysisTimeoutMs: number;
  shutdownGraceMs: number;
}

interface Job {
  id: string;
  correlationId: string;
  request: TelegraphTransportRequestEnvelope;
  state: 'QUEUED' | 'RUNNING' | 'COMPLETED' | 'TIMED_OUT' | 'FAILED' | 'REJECTED';
  admittedAt: number;
  timer?: ReturnType<typeof setTimeout>;
  resolve: (value: TelegraphHttpResponse) => void;
  reject: (error: TelegraphProductionExecutionError) => void;
}

interface Slot { worker: TelegraphWorkerLike; current: Job | undefined; retired: boolean; healthy: boolean }

export interface TelegraphProductionWorkerPool {
  execute(request: unknown): Promise<TelegraphHttpResponse>;
  whenReady(): Promise<void>;
  isReady(): boolean;
  close(): Promise<void>;
  readonly activeCount: number;
  readonly queuedCount: number;
  readonly admissionCount: number;
}

export interface TelegraphProductionPoolDependencies {
  workerFactory?: TelegraphWorkerFactory;
  observe?: TelegraphProductionEventSink;
}

export function createNodeTelegraphWorker(): TelegraphWorkerLike {
  return new Worker(new URL('./production-worker.js', import.meta.url), { env: {} });
}

export function createTelegraphProductionWorkerPool(
  input: TelegraphProductionPoolConfig,
  dependencies: TelegraphProductionPoolDependencies = {},
): TelegraphProductionWorkerPool {
  const config = telegraphProductionExecutionConfigSchema.parse(input);
  const factory = dependencies.workerFactory ?? createNodeTelegraphWorker;
  const slots: Slot[] = [];
  const pending: Job[] = [];
  let closed = false;
  let nextJob = 0;
  let nextCorrelation = 0;
  let admitted = 0;

  const emit = (event: TelegraphProductionEventName, correlationId: string, extra: Partial<TelegraphProductionEvent> = {}) => {
    try {
      dependencies.observe?.(Object.freeze({
        event, correlationId, active: active(), queued: pending.length,
        contractVersion: TELEGRAPH_PRODUCTION_OBSERVABILITY_VERSION, ...extra,
      }));
    } catch { /* observability cannot affect execution */ }
  };
  const active = () => slots.filter((slot) => slot.current !== undefined).length;

  const spawn = (replacement: boolean, correlationId = 'system'): Slot => {
    const worker = factory();
    const slot: Slot = { worker, current: undefined, retired: false, healthy: worker.isOnline === true };
    slots.push(slot);
    slot.worker.on('online', () => { if (!slot.retired) { slot.healthy = true; dispatchNext(); } });
    slot.worker.on('message', (value) => complete(slot, value));
    slot.worker.on('error', () => failSlot(slot));
    slot.worker.on('exit', () => { if (!slot.retired) failSlot(slot); });
    if (replacement) emit('WORKER_REPLACED', correlationId);
    return slot;
  };

  const remove = (slot: Slot) => {
    slot.retired = true;
    slot.healthy = false;
    const index = slots.indexOf(slot);
    if (index >= 0) slots.splice(index, 1);
  };

  const replace = (slot: Slot, correlationId: string) => {
    remove(slot);
    void slot.worker.terminate().catch(() => undefined);
    if (!closed) {
      try { spawn(true, correlationId); }
      catch { emit('WORKER_FAILED', correlationId, { transportStatus: 500 }); }
    }
  };

  const settleFailure = (job: Job, code: TelegraphProductionExecutionFailureCode) => {
    if (job.state === 'COMPLETED' || job.state === 'TIMED_OUT' || job.state === 'FAILED' || job.state === 'REJECTED') return;
    if (job.timer !== undefined) clearTimeout(job.timer);
    job.state = code === 'TIMEOUT' ? 'TIMED_OUT' : code === 'RATE_LIMITED' || code === 'SHUTDOWN' ? 'REJECTED' : 'FAILED';
    job.reject(new TelegraphProductionExecutionError(code));
  };

  const dispatch = (slot: Slot, job: Job) => {
    if (closed) { settleFailure(job, 'SHUTDOWN'); return; }
    if (job.timer !== undefined) clearTimeout(job.timer);
    job.state = 'RUNNING';
    slot.current = job;
    emit('JOB_STARTED', job.correlationId);
    job.timer = setTimeout(() => {
      if (slot.current !== job || job.state !== 'RUNNING') return;
      slot.current = undefined;
      emit('JOB_TIMED_OUT', job.correlationId, { transportStatus: 503, durationBucket: durationBucket(performance.now() - job.admittedAt) });
      settleFailure(job, 'TIMEOUT');
      replace(slot, job.correlationId);
      dispatchNext();
    }, config.analysisTimeoutMs);
    try { slot.worker.postMessage(telegraphWorkerRequestSchema.parse({ kind: 'ANALYZE', jobId: job.id, request: job.request })); }
    catch { failSlot(slot); }
  };

  const dispatchNext = () => {
    if (closed) return;
    for (const slot of slots) {
      if (!slot.healthy || slot.current !== undefined) continue;
      const job = pending.shift();
      if (job === undefined) break;
      dispatch(slot, job);
    }
  };

  const complete = (slot: Slot, value: unknown) => {
    const job = slot.current;
    if (job === undefined || job.state !== 'RUNNING') return;
    const parsed = telegraphWorkerResponseSchema.safeParse(value);
    if (!parsed.success || parsed.data.jobId !== job.id || parsed.data.kind === 'FAILURE') {
      failSlot(slot);
      return;
    }
    slot.current = undefined;
    if (job.timer !== undefined) clearTimeout(job.timer);
    job.state = 'COMPLETED';
    const response = parsed.data.response;
    const analyticalStatus = 'analysis' in response ? response.analysis.result.status : undefined;
    emit('JOB_COMPLETED', job.correlationId, {
      durationBucket: durationBucket(performance.now() - job.admittedAt), transportStatus: 200,
      ...(analyticalStatus === undefined ? {} : { analyticalStatus, degraded: analyticalStatus === 'DEGRADED' }),
    });
    job.resolve(response);
    dispatchNext();
  };

  const failSlot = (slot: Slot) => {
    if (slot.retired) return;
    const job = slot.current;
    slot.current = undefined;
    const correlationId = job?.correlationId ?? 'system';
    if (job !== undefined) {
      emit('WORKER_FAILED', correlationId, { transportStatus: 500 });
      settleFailure(job, 'INTERNAL');
    }
    replace(slot, correlationId);
    dispatchNext();
  };

  for (let index = 0; index < config.workerCount; index += 1) spawn(false);

  return {
    execute: async (request: unknown) => {
      if (closed) throw new TelegraphProductionExecutionError('SHUTDOWN');
      const parsed = telegraphWorkerRequestSchema.shape.request.safeParse(request);
      if (!parsed.success) throw new TelegraphProductionExecutionError('INTERNAL');
      const idle = slots.find((slot) => slot.healthy && slot.current === undefined);
      if (idle === undefined && pending.length >= config.queueLimit) {
        const correlationId = `request-${++nextCorrelation}`;
        emit('JOB_REJECTED', correlationId, { transportStatus: 429 });
        throw new TelegraphProductionExecutionError('RATE_LIMITED');
      }
      admitted += 1;
      return await new Promise<TelegraphHttpResponse>((resolve, reject) => {
        const job: Job = {
          id: `job-${++nextJob}`, correlationId: `request-${++nextCorrelation}`, request: parsed.data,
          state: 'QUEUED', admittedAt: performance.now(), resolve, reject,
        };
        emit('JOB_ADMITTED', job.correlationId);
        if (idle !== undefined) dispatch(idle, job);
        else {
          pending.push(job);
          job.timer = setTimeout(() => {
            const index = pending.indexOf(job);
            if (index < 0 || job.state !== 'QUEUED') return;
            pending.splice(index, 1);
            emit('JOB_TIMED_OUT', job.correlationId, { transportStatus: 503, durationBucket: durationBucket(performance.now() - job.admittedAt) });
            settleFailure(job, 'TIMEOUT');
          }, config.analysisTimeoutMs);
        }
      });
    },
    whenReady: async () => {
      if (!closed && slots.length === config.workerCount && slots.every((slot) => slot.healthy)) return;
      await new Promise<void>((resolve, reject) => {
        let settled = false;
        const timer = setTimeout(() => { settled = true; reject(new TelegraphProductionExecutionError('INTERNAL')); }, config.analysisTimeoutMs);
        const poll = () => {
          if (settled) return;
          if (closed) { settled = true; clearTimeout(timer); reject(new TelegraphProductionExecutionError('SHUTDOWN')); }
          else if (slots.length === config.workerCount && slots.every((slot) => slot.healthy)) { settled = true; clearTimeout(timer); resolve(); }
          else setTimeout(poll, 5);
        };
        poll();
      });
    },
    isReady: () => !closed && slots.length === config.workerCount && slots.every((slot) => slot.healthy),
    close: async () => {
      if (closed) return;
      closed = true;
      emit('SHUTDOWN_STARTED', 'system');
      for (const job of pending.splice(0)) settleFailure(job, 'SHUTDOWN');
      if (active() > 0) await new Promise<void>((resolve) => {
        const deadline = setTimeout(resolve, config.shutdownGraceMs);
        const poll = () => {
          if (active() === 0) { clearTimeout(deadline); resolve(); }
          else setTimeout(poll, Math.min(10, config.shutdownGraceMs));
        };
        poll();
      });
      for (const slot of [...slots]) {
        const job = slot.current;
        slot.current = undefined;
        if (job !== undefined) settleFailure(job, 'SHUTDOWN');
        remove(slot);
        await slot.worker.terminate().catch(() => undefined);
      }
      emit('SHUTDOWN_COMPLETED', 'system');
    },
    get activeCount() { return active(); },
    get queuedCount() { return pending.length; },
    get admissionCount() { return admitted; },
  };
}
