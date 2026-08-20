import dns from 'node:dns/promises';
import net from 'node:net';
import tls from 'node:tls';

const hostname = 'api.openai.com';
const port = 443;
const safeError = (error) => {
  const source = error instanceof Error ? error : new Error('Unknown error');
  const cause = source.cause instanceof Error ? source.cause : undefined;
  const fields = ['name', 'code', 'errno', 'syscall', 'hostname', 'address', 'port', 'message'];
  return Object.fromEntries(fields.flatMap((field) => {
    const value = source[field] ?? cause?.[field];
    return value === undefined ? [] : [[field, value]];
  }));
};
const socketResult = (factory, success) => new Promise((resolve) => {
  const started = performance.now();
  const socket = factory();
  socket.setTimeout(10_000);
  socket.once('connect', () => {
    if (socket instanceof tls.TLSSocket) return;
    resolve({ success: true, latency_ms: Number((performance.now() - started).toFixed(1)) });
    socket.destroy();
  });
  socket.once('secureConnect', () => {
    resolve({ success: true, latency_ms: Number((performance.now() - started).toFixed(1)), ...success(socket) });
    socket.destroy();
  });
  socket.once('timeout', () => socket.destroy(Object.assign(new Error('Socket timed out'), { code: 'ETIMEDOUT' })));
  socket.once('error', (error) => resolve({ success: false, latency_ms: Number((performance.now() - started).toFixed(1)), error: safeError(error) }));
});

console.log(JSON.stringify({ section: 'runtime', node_version: process.version, executable: process.execPath, platform: process.platform, release: process.release, architecture: process.arch, shell: process.env.ComSpec ?? process.env.SHELL ?? null }));
try {
  const addresses = await dns.lookup(hostname, { all: true });
  console.log(JSON.stringify({ section: 'dns', success: true, addresses }));
} catch (error) {
  console.log(JSON.stringify({ section: 'dns', success: false, error: safeError(error) }));
}
console.log(JSON.stringify({ section: 'tcp', ...(await socketResult(() => net.connect({ host: hostname, port }), () => ({}))) }));
console.log(JSON.stringify({ section: 'tls', ...(await socketResult(() => tls.connect({ host: hostname, port, servername: hostname, rejectUnauthorized: true }), (socket) => ({ authorized: socket.authorized, authorization_error: socket.authorizationError ?? null, protocol: socket.getProtocol(), cipher: socket.getCipher()?.name ?? null, peer_subject: socket.getPeerCertificate().subject?.CN ?? null, peer_issuer: socket.getPeerCertificate().issuer?.CN ?? null, valid_to: socket.getPeerCertificate().valid_to ?? null }))) }));
const fetchStarted = performance.now();
try {
  const response = await fetch(`https://${hostname}/`, { method: 'GET', redirect: 'manual', signal: AbortSignal.timeout(10_000) });
  console.log(JSON.stringify({ section: 'fetch', response_received: true, status: response.status, status_text: response.statusText, latency_ms: Number((performance.now() - fetchStarted).toFixed(1)) }));
  await response.body?.cancel();
} catch (error) {
  console.log(JSON.stringify({ section: 'fetch', response_received: false, latency_ms: Number((performance.now() - fetchStarted).toFixed(1)), error: safeError(error) }));
}

const proxyVariables = ['HTTP_PROXY', 'HTTPS_PROXY', 'NO_PROXY', 'ALL_PROXY', 'NODE_EXTRA_CA_CERTS', 'NODE_TLS_REJECT_UNAUTHORIZED'];
for (const name of proxyVariables) {
  const value = process.env[name] ?? process.env[name.toLowerCase()];
  let safeValue;
  if (value && ['HTTP_PROXY', 'HTTPS_PROXY', 'ALL_PROXY'].includes(name)) {
    try { safeValue = new URL(value).hostname; } catch { safeValue = '[present, unparsable]'; }
  } else if (value && name === 'NO_PROXY') safeValue = value.split(',').map((entry) => entry.trim()).filter(Boolean).slice(0, 20);
  else if (value && name === 'NODE_EXTRA_CA_CERTS') safeValue = '[path configured]';
  else if (value && name === 'NODE_TLS_REJECT_UNAUTHORIZED') safeValue = value;
  console.log(JSON.stringify({ section: 'environment', name, present: Boolean(value), ...(safeValue === undefined ? {} : { safe_value: safeValue }), dangerous: name === 'NODE_TLS_REJECT_UNAUTHORIZED' && value === '0' }));
}
