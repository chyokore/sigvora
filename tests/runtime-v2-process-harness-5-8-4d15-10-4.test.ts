import { createServer } from 'node:http';
import { once } from 'node:events';
import { describe, expect, it } from 'vitest';
import { classifyStream, directHttp, RuntimeV2ProcessHarness } from './helpers/runtime-v2-process-harness.js';

const child = (script: string, port: number) => new RuntimeV2ProcessHarness({ validationId: 'synthetic', executable: process.execPath, args: ['-e', script], cwd: process.cwd(), host: '127.0.0.1', port, environment: {} });
const freePort = async () => { const server = createServer(); server.listen(0, '127.0.0.1'); await once(server, 'listening'); const address = server.address(); if (address === null || typeof address === 'string') throw new Error('port unavailable'); const port = address.port; server.close(); await once(server, 'close'); return port; };

describe('Phase 5.8.4D.15.10.4 stream classifier', () => {
  it('classifies empty stderr as EMPTY with zero bytes', () => expect(classifyStream(null)).toMatchObject({ state: 'EMPTY', bytes: 0, violationCount: 0 }));
  it('classifies empty stdout as EMPTY', () => expect(classifyStream('')).toMatchObject({ state: 'EMPTY', bytes: 0 }));
  it('classifies unavailable output separately', () => expect(classifyStream(undefined).state).toBe('UNAVAILABLE'));
  it('classifies safe non-empty output', () => expect(classifyStream('server ready').state).toBe('SAFE_NONEMPTY'));
  it('detects a forbidden Windows path', () => expect(classifyStream('C:\\Users\\example\\server.js').violationCategories).toContain('windows_path'));
  it('detects a forbidden Unix path', () => expect(classifyStream('/home/example/server.js').violationCategories).toContain('unix_path'));
  it('detects a stack marker', () => expect(classifyStream('at start (server.js:12:3)').violationCategories).toContain('stack_frame'));
});

describe.sequential('Phase 5.8.4D.15.10.4 direct readiness and lifecycle', () => {
  it('classifies HTTP 200 without a proxy abstraction', async () => { const server = createServer((_req, res) => { res.end('ok'); }); server.listen(0, '127.0.0.1'); await once(server, 'listening'); const address = server.address(); if (address === null || typeof address === 'string') throw new Error('address unavailable'); expect(await directHttp('127.0.0.1', address.port, '/health')).toMatchObject({ outcome: 'HTTP_200', status: 200 }); server.close(); await once(server, 'close'); });
  it('classifies connection refused', async () => expect((await directHttp('127.0.0.1', await freePort(), '/health', 'GET', undefined, 500)).outcome).toBe('CONNECTION_REFUSED'));
  it('classifies client timeout', async () => { const server = createServer(); server.listen(0, '127.0.0.1'); await once(server, 'listening'); const address = server.address(); if (address === null || typeof address === 'string') throw new Error('address unavailable'); expect((await directHttp('127.0.0.1', address.port, '/health', 'GET', undefined, 100)).outcome).toBe('CLIENT_TIMEOUT'); server.close(); await once(server, 'close'); });
  it('retains every attempt and classifies child exit', async () => { const port = await freePort(); const harness = child('setTimeout(() => process.exit(0), 100)', port); harness.start(); const result = await harness.waitForReadiness(1_000, 50, 100); expect(result.outcome).toBe('UNKNOWN'); expect(harness.attempts.at(-1)?.outcome).toBe('CHILD_EXITED'); expect(harness.attempts.length).toBeGreaterThan(1); await harness.stop(); });
  it('keeps readiness evidence when the classifier fails', async () => { const port = await freePort(); const harness = child("require('http').createServer((q,s)=>s.end('ok')).listen(process.env.PORT,'127.0.0.1')", port); harness.start(); expect((await harness.waitForReadiness(3_000, 50, 200)).outcome).toBe('READY'); const diagnostic = harness.diagnostics(() => { throw new Error('synthetic classifier failure'); }); expect(diagnostic.classifierError).toBe('Error'); expect(diagnostic.attempts.at(-1)?.outcome).toBe('HTTP_200'); await harness.stop(); });
  it('cleanup kills a live child and closes its port', async () => { const port = await freePort(); const harness = child("require('http').createServer((q,s)=>s.end('ok')).listen(process.env.PORT,'127.0.0.1')", port); harness.start(); expect((await harness.waitForReadiness(3_000, 50, 200)).outcome).toBe('READY'); expect(await harness.stop()).toMatchObject({ processExited: true, portClosed: true }); expect((await directHttp('127.0.0.1', port, '/health', 'GET', undefined, 200)).outcome).toBe('CONNECTION_REFUSED'); });
  it('stores safe error codes without raw error messages', async () => { const port = await freePort(); const harness = child('setTimeout(() => {}, 5000)', port); harness.start(); await harness.waitForReadiness(300, 50, 100); expect(JSON.stringify(harness.attempts)).not.toMatch(/connect ECONNREFUSED|127\.0\.0\.1:/); expect(harness.attempts[0]?.errorCode).toBe('ECONNREFUSED'); await harness.stop(); });
});
