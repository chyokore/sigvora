import { parentPort } from 'node:worker_threads';
import { handleTelegraphMinerRequest } from './miner-handler.js';
import { projectFraudDetectionSignals } from './fraud-detection-signal-projection.js';
import { telegraphWorkerRequestSchema, type TelegraphWorkerResponse } from './production-worker-contract.js';

export const TELEGRAPH_PRODUCTION_WORKER_VERSION = '5.8.4D.24' as const;

if (parentPort !== null) {
  parentPort.on('message', (value: unknown) => {
    const parsed = telegraphWorkerRequestSchema.safeParse(value);
    if (!parsed.success) return;
    let response: TelegraphWorkerResponse;
    try {
      const result = handleTelegraphMinerRequest(parsed.data.request, {
        authMode: 'none', authorize: () => 'AUTHORIZED', admit: () => 'ADMITTED',
      });
      response = result.kind === 'TRANSPORT_FAILURE'
        ? { kind: 'RESULT', jobId: parsed.data.jobId, response: result.failure }
        : { kind: 'RESULT', jobId: parsed.data.jobId, response: projectFraudDetectionSignals(result) };
    } catch {
      response = { kind: 'FAILURE', jobId: parsed.data.jobId };
    }
    parentPort?.postMessage(response);
  });
}
