import { randomBytes } from 'node:crypto';
import { lookup } from 'node:dns';
import http from 'node:http';
import https from 'node:https';
import { BlockList, isIP } from 'node:net';
import { once } from 'node:events';

const local = new BlockList();
for (const [address, bits] of [['127.0.0.0', 8], ['10.0.0.0', 8], ['172.16.0.0', 12], ['192.168.0.0', 16]]) {
  local.addSubnet(address, bits);
}
local.addAddress('::1', 'ipv6');
local.addSubnet('fc00::', 7, 'ipv6');
const allowed = ip => local.check(ip, isIP(ip) === 6 ? 'ipv6' : 'ipv4');

export function endpoint(baseUrl) {
  const url = new URL(baseUrl);
  const host = url.hostname.replace(/^\[|\]$/g, '');
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password || url.search || url.hash ||
      (isIP(host) && !allowed(host))) throw new Error('Expected a LAN or loopback API base URL');
  url.pathname = url.pathname.replace(/\/+$/, '').replace(/\/v1$/, '') || '/';
  return url;
}

// Pass only private addresses to the socket, even if a DNS record changes.
function lookupLocal(host, options, callback) {
  lookup(host, { all: true }, (error, addresses) => {
    if (error) return callback(error);
    const valid = addresses.filter(a => allowed(a.address));
    if (!valid.length) return callback(new Error('No LAN address for API host'));
    if (options.all) callback(null, valid);
    else callback(null, valid[0].address, valid[0].family);
  });
}

// Qwen's template rejects system reminders interleaved with user turns.
export function normalizeSystem(data) {
  if (!data.messages?.some(m => m.role === 'system')) return;
  const parts = [];
  function append(content) {
    if (typeof content === 'string') return parts.push(content);
    for (const block of content) {
      if (block.type !== 'text' || typeof block.text !== 'string') throw new Error('Non-text system block');
      parts.push(block.text);
    }
  }
  if (data.system != null) append(data.system);
  data.messages = data.messages.filter(m => {
    if (m.role !== 'system') return true;
    append(m.content);
    return false;
  });
  data.system = parts.join('\n\n');
}

export async function startGateway(config) {
  const base = endpoint(config.baseUrl);
  const transport = base.protocol === 'https:' ? https : http;
  const token = randomBytes(32).toString('hex');
  const server = http.createServer(async (req, res) => {
    function fail(status, message) {
      if (res.headersSent) return res.destroy();
      res.writeHead(status, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ type:'error', error:{type:'api_error', message} }));
    }
    const path = req.url.split('?')[0];
    if (req.headers.authorization !== 'Bearer ' + token || req.method !== 'POST' ||
        !['/v1/messages', '/v1/messages/count_tokens'].includes(path)) return fail(403, 'Forbidden');
    try {
      const chunks = [];
      let size = 0;
      for await (const chunk of req) {
        size += chunk.length;
        if (size > 32 * 1024 * 1024) return fail(413, 'Request too large');
        chunks.push(chunk);
      }
      const data = JSON.parse(Buffer.concat(chunks).toString());
      if (data.model !== config.model) return fail(403, 'Model not allowed');
      normalizeSystem(data);
      const body = Buffer.from(JSON.stringify(data));
      const headers = { 'content-type':'application/json', 'content-length':body.length,
        'anthropic-version':'2023-06-01' };
      if (config.authToken) headers.authorization = 'Bearer ' + config.authToken;
      const upstream = transport.request(base, {
        path: base.pathname.replace(/\/$/, '') + path, method:'POST', lookup:lookupLocal,
        headers, agent:false
      }, response => {
        if (response.statusCode >= 300 && response.statusCode < 400) {
          response.destroy();
          return fail(502, 'API redirects disabled');
        }
        res.writeHead(response.statusCode, {
          'content-type':response.headers['content-type'] || 'application/json'
        });
        response.on('error', () => res.destroy()).pipe(res);
      });
      upstream.setTimeout(600000, () => upstream.destroy(new Error('timeout')));
      upstream.on('error', err => fail(502, 'LAN API unavailable: ' + (err.code || err.message)));
      res.on('close', () => upstream.destroy());
      upstream.end(body);
    } catch {
      fail(400, 'Invalid request');
    }
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  return {
    baseUrl: 'http://127.0.0.1:' + server.address().port, authToken:token,
    close() { server.close(); server.closeAllConnections(); }
  };
}
