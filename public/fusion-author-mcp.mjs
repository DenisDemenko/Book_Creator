// Node.js 22+. Put FUSION_STUDIO_TOKEN in the client's secret store, never in a prompt.
import { createInterface } from 'node:readline';
const token = process.env.FUSION_STUDIO_TOKEN?.trim();
if (!token) {
  console.error('Set FUSION_STUDIO_TOKEN in your MCP client.');
  process.exit(2);
}
const endpoint = new URL(
  process.env.FUSION_STUDIO_ENDPOINT || 'https://www.fusionlab.in.ua/studio/api/external/v1/mcp',
);
if (
  (!['https://www.fusionlab.in.ua', 'https://app.fusionlab.in.ua', 'https://fusionlab.in.ua'].includes(
    endpoint.origin,
  ) &&
    !(endpoint.protocol === 'http:' && ['localhost', '127.0.0.1'].includes(endpoint.hostname))) ||
  !/^\/(studio\/)?api\/external\/v1\/mcp$/.test(endpoint.pathname) ||
  endpoint.search ||
  endpoint.hash ||
  endpoint.username ||
  endpoint.password
) {
  console.error('Invalid Studio endpoint.');
  process.exit(2);
}
const emit = (value) => process.stdout.write(JSON.stringify(value) + '\n');
for await (const line of createInterface({ input: process.stdin, crlfDelay: Infinity })) {
  if (!line.trim()) continue;
  let msg;
  try {
    msg = JSON.parse(line);
  } catch {
    emit({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error' } });
    continue;
  }
  try {
    const r = await fetch(endpoint, {
      method: 'POST',
      redirect: 'error',
      signal: AbortSignal.timeout(30000),
      headers: {
        Authorization: 'Bearer ' + token,
        Accept: 'application/json, text/event-stream',
        'Content-Type': 'application/json',
      },
      body: line,
    });
    if (!r.ok) throw Error();
    if (r.status !== 202 && msg?.id != null) {
      const data = await r.json();
      if (data.jsonrpc !== '2.0' || data.id !== msg.id) throw Error();
      emit(data);
    }
  } catch {
    if (msg?.id != null)
      emit({
        jsonrpc: '2.0',
        id: msg.id,
        error: { code: -32001, message: 'Check Studio URL and MCP key. Retry with the same requestId.' },
      });
  }
}
