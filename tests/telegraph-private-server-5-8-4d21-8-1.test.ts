import { createServer } from 'node:net';
import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { buildTelegraphHttpApp } from '../src/telegraph/http.js';
import {
  TELEGRAPH_PRIVATE_CONFIG_ERROR,
  TELEGRAPH_PRIVATE_LOOPBACK_HOSTS,
  TELEGRAPH_PRIVATE_SERVER_VERSION,
  TELEGRAPH_PRIVATE_STARTUP_ERROR,
  TelegraphPrivateServerError,
  loadTelegraphPrivateServerConfig,
  parseTelegraphPrivateServerConfig,
  startTelegraphPrivateServer,
  type TelegraphPrivateServerHandle,
} from '../src/telegraph/private-server.js';

const handles: TelegraphPrivateServerHandle[] = [];
afterEach(async () => { await Promise.all(handles.splice(0).map((handle) => handle.close())); });

describe('Phase 5.8.4D.21.8.1 private configuration', () => {
  it('freezes the process version and loopback allowlist', () => { expect(TELEGRAPH_PRIVATE_SERVER_VERSION).toBe('5.8.4D.21.8.1'); expect(TELEGRAPH_PRIVATE_LOOPBACK_HOSTS).toEqual(['127.0.0.1', '::1', 'localhost']); });
  it.each(['127.0.0.1', '::1', 'localhost'])('accepts loopback host %s', (host) => expect(parseTelegraphPrivateServerConfig({ host, port: 49191, auth: { mode: 'none' } }).host).toBe(host));
  it('defaults an omitted host explicitly to IPv4 loopback', () => expect(parseTelegraphPrivateServerConfig({ port: 49191, auth: { mode: 'none' } }).host).toBe('127.0.0.1'));
  it.each(['0.0.0.0', '192.168.1.50', '8.8.8.8', 'example.com', '', '127.0.0.1.example'])('rejects non-loopback host %s', (host) => expect(() => parseTelegraphPrivateServerConfig({ host, port: 49191, auth: { mode: 'none' } })).toThrowError(expect.objectContaining({ code: TELEGRAPH_PRIVATE_CONFIG_ERROR })));
  it.each([1, 49191, 65535])('accepts valid port %i', (port) => expect(parseTelegraphPrivateServerConfig({ host: '127.0.0.1', port, auth: { mode: 'none' } }).port).toBe(port));
  it.each([0, -1, 65536, 49191.5, Number.NaN, '49191'])('rejects invalid port %#', (port) => expect(() => parseTelegraphPrivateServerConfig({ host: '127.0.0.1', port, auth: { mode: 'none' } })).toThrowError(expect.objectContaining({ code: TELEGRAPH_PRIVATE_CONFIG_ERROR })));
  it('rejects unknown process configuration', () => expect(() => parseTelegraphPrivateServerConfig({ host: '127.0.0.1', port: 49191, auth: { mode: 'none' }, wallet: 'fictional' })).toThrow(TelegraphPrivateServerError));
});

describe('Phase 5.8.4D.21.8.1 environment and auth isolation', () => {
  it('reads only owned private-process variables and ignores unrelated/OpenAI variables', () => { const base = { SIGVORA_TELEGRAPH_PRIVATE_PORT: '49191', OPENAI_API_KEY: 'must-be-irrelevant', HOST: '0.0.0.0', PORT: '80' }; expect(loadTelegraphPrivateServerConfig(base)).toEqual({ host: '127.0.0.1', port: 49191, auth: { mode: 'none' } }); });
  it.each([
    [{ SIGVORA_TELEGRAPH_PRIVATE_PORT: '49191', SIGVORA_TELEGRAPH_PRIVATE_AUTH_MODE: 'bearer', SIGVORA_TELEGRAPH_PRIVATE_AUTH_SECRET: 'fictional' }, { mode: 'bearer', secret: 'fictional' }],
    [{ SIGVORA_TELEGRAPH_PRIVATE_PORT: '49191', SIGVORA_TELEGRAPH_PRIVATE_AUTH_MODE: 'header', SIGVORA_TELEGRAPH_PRIVATE_AUTH_HEADER: 'X-Test-Key', SIGVORA_TELEGRAPH_PRIVATE_AUTH_SECRET: 'fictional' }, { mode: 'header', headerName: 'X-Test-Key', secret: 'fictional' }],
  ] as const)('passes through existing D.21.7 auth semantics %#', (environment, auth) => expect(loadTelegraphPrivateServerConfig(environment).auth).toEqual(auth));
  it.each([{}, { SIGVORA_TELEGRAPH_PRIVATE_PORT: '0' }, { SIGVORA_TELEGRAPH_PRIVATE_PORT: '1.5' }, { SIGVORA_TELEGRAPH_PRIVATE_PORT: '49191', SIGVORA_TELEGRAPH_PRIVATE_AUTH_MODE: 'header' }])('fails closed for invalid environment %#', (environment) => expect(() => loadTelegraphPrivateServerConfig(environment)).toThrowError(expect.objectContaining({ code: TELEGRAPH_PRIVATE_CONFIG_ERROR })));
});

describe('Phase 5.8.4D.21.8.1 start, route, and cleanup contract', () => {
  it('starts only on supplied loopback, exposes D.21.7, and closes deterministically', async () => {
    const port = await reserveLoopbackPort();
    const handle = await startTelegraphPrivateServer({ host: '127.0.0.1', port, auth: { mode: 'none' } });
    handles.push(handle);
    expect(handle.app.server.listening).toBe(true);
    expect(handle.app.server.address()).toMatchObject({ address: '127.0.0.1', port });
    const response = await handle.app.inject({ method: 'POST', url: '/analyze', payload: { input: { content: 'Synthetic private entry-point check.' } } });
    expect(response.statusCode).toBe(200);
    await handle.close();
    expect(handle.app.server.listening).toBe(false);
    await expect(handle.close()).resolves.toBeUndefined();
  });
  it('passes private auth configuration unchanged to the D.21.7 builder', async () => { const built = buildTelegraphHttpApp({ auth: { mode: 'none' } }); const buildApp = vi.fn(() => built); const listen = vi.spyOn(built, 'listen').mockResolvedValue(); vi.spyOn(built.server, 'address').mockReturnValue({ address: '127.0.0.1', family: 'IPv4', port: 49191 }); const handle = await startTelegraphPrivateServer({ host: '127.0.0.1', port: 49191, auth: { mode: 'header', headerName: 'X-Test', secret: 'fictional' } }, { buildApp }); handles.push(handle); expect(buildApp).toHaveBeenCalledWith({ auth: { mode: 'header', headerName: 'X-Test', secret: 'fictional' } }); expect(listen).toHaveBeenCalledWith({ host: '127.0.0.1', port: 49191 }); });
  it('sanitizes arbitrary startup failure material', async () => { const built = buildTelegraphHttpApp(); vi.spyOn(built, 'listen').mockRejectedValue(new Error('C:\\private\\source.ts /srv/private sk-fictional CREDENTIAL STACK-MARKER')); const buildApp = vi.fn(() => built); await expect(startTelegraphPrivateServer({ host: '127.0.0.1', port: 49191, auth: { mode: 'none' } }, { buildApp })).rejects.toEqual(expect.objectContaining({ code: TELEGRAPH_PRIVATE_STARTUP_ERROR, message: TELEGRAPH_PRIVATE_STARTUP_ERROR })); });
});

describe('Phase 5.8.4D.21.8.1 source boundary', () => {
  it('imports only the D.21.7 Telegraph app boundary', () => { const source = readFileSync('src/telegraph/private-server.ts', 'utf8'); expect(source).toMatch(/buildTelegraphHttpApp/); expect(source).not.toMatch(/\.\.\/app|\.\.\/server|analyzer|providers?|OpenAI|runtime-v2|v2-fraud|dotenv|fetch\s*\(|http\.request|https\.request|WebSocket|\bRPC\b|wallet|signTransaction|x402|ERC-8183/); });
  it('keeps the executable narrow and free of project bootstrap imports', () => { const source = readFileSync('src/telegraph/private-server-cli.ts', 'utf8'); expect(source).toMatch(/startTelegraphPrivateServer/); expect(source).not.toMatch(/\.\.\/app|\.\.\/server|analyzer|providers?|OpenAI|runtime-v2|dotenv|fetch\s*\(|http\.request|https\.request|WebSocket|\bRPC\b|wallet|signTransaction|x402|ERC-8183/); });
});

async function reserveLoopbackPort(): Promise<number> {
  const server = createServer();
  await new Promise<void>((resolve, reject) => { server.once('error', reject); server.listen(0, '127.0.0.1', resolve); });
  const address = server.address();
  if (address === null || typeof address === 'string') throw new Error('Synthetic loopback port unavailable.');
  await new Promise<void>((resolve, reject) => server.close((error) => error === undefined ? resolve() : reject(error)));
  return address.port;
}
