import http from 'node:http';
import fs from 'node:fs';

const socket = '/run/apibond/api.sock';
const paths = new Set(['/v1/messages', '/v1/messages/count_tokens']);
fs.rmSync(socket, { force: true });
process.umask(0o077);

// Claude Code can append system reminders after a user turn. Qwen's template
// accepts system text only at the start. Preserve the order of the text blocks.
function normalizeSystem(payload) {
  if (!Array.isArray(payload.messages) || !payload.messages.some(m => m.role === 'system')) return;
  const text = [];
  function append(content) {
    if (typeof content === 'string') text.push(content);
    else for (const block of content) {
      if (block.type !== 'text' || typeof block.text !== 'string') throw new Error('Non-text system block');
      text.push(block.text);
    }
  }
  if (payload.system != null) append(payload.system);
  payload.messages = payload.messages.filter(message => {
    if (message.role !== 'system') return true;
    append(message.content);
    return false;
  });
  payload.system = text.join('\n\n');
}

http.createServer(async (req, res) => {
  function fail(status, message) {
    if (res.headersSent) return res.destroy();
    res.writeHead(status, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ type: 'error', error: { type: 'invalid_request_error', message } }));
  }
  const path = req.url.split('?')[0];
  if (req.method !== 'POST' || !paths.has(path)) return fail(403, 'Only Messages API requests are allowed');
  let body;
  try {
    const chunks = [];
    let bytes = 0;
    for await (const chunk of req) {
      bytes += chunk.length;
      if (bytes > 32 * 1024 * 1024) return fail(413, 'Request too large');
      chunks.push(chunk);
    }
    const payload = JSON.parse(Buffer.concat(chunks).toString('utf8'));
    if (payload?.model !== 'qwen38-27b') return fail(403, 'Only qwen38-27b is allowed');
    normalizeSystem(payload);
    body = Buffer.from(JSON.stringify(payload));
  } catch {
    return fail(400, 'Invalid JSON');
  }
  // Never reuse the client's destination, query string, credentials or proxy headers.
  const upstream = http.request({
    hostname: 'host.docker.internal', port: 18180, method: 'POST', path,
    headers: {
      'content-type': 'application/json', 'content-length': body.length,
      'anthropic-version': '2023-06-01'
    }
  }, response => {
    console.log(path, 'qwen38-27b', response.statusCode);
    res.writeHead(response.statusCode, {
      'content-type': response.headers['content-type'] || 'application/json'
    });
    response.on('error', () => res.destroy()).pipe(res);
  });
  upstream.setTimeout(600000, () => upstream.destroy(new Error('timeout')));
  upstream.on('error', () => fail(502, 'Apibond unavailable'));
  res.on('close', () => upstream.destroy());
  upstream.end(body);
}).listen(socket);
