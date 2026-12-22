import { randomBytes } from 'node:crypto';
import { lookup } from 'node:dns';
import http from 'node:http';
import https from 'node:https';
import { BlockList, isIP } from 'node:net';
import { once } from 'node:events';

const local = new BlockList();
for (const [address, bits] of [['127.0.0.0', 8], ['10.0.0.0', 8], ['172.16.0.0', 12], ['192.168.0.0', 16],
  ['100.64.0.0', 10]]) {
  local.addSubnet(address, bits);
}
local.addAddress('::1', 'ipv6');
local.addSubnet('fc00::', 7, 'ipv6');
const allowed = ip => local.check(ip, isIP(ip) === 6 ? 'ipv6' : 'ipv4');
const maxBody = 32 * 1024 * 1024;
const hopHeaders = new Set(['connection', 'keep-alive', 'proxy-authenticate', 'proxy-authorization', 'te',
  'trailer', 'transfer-encoding', 'upgrade', 'host', 'content-length', 'expect']);

/** Accept an API base with or without /v1. */
function baseEndpoint(baseUrl) {
  const url = new URL(baseUrl.trim());
  if (!['http:', 'https:'].includes(url.protocol)) throw new Error('Expected an HTTP or HTTPS API base URL');
  url.pathname = url.pathname.replace(/\/+$/, '').replace(/\/v1$/, '') || '/';
  return url;
}

/** Offline packages additionally refuse public addresses and URL credentials. */
export function endpoint(baseUrl) {
  const url = baseEndpoint(baseUrl);
  const host = url.hostname.replace(/^\[|\]$/g, '');
  if (url.username || url.password || url.search || url.hash ||
      (isIP(host) && !allowed(host))) throw new Error('Expected a LAN or loopback API base URL');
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

function textBlocks(content) {
  const blocks = typeof content === 'string' ? [{ type: 'text', text: content }] : content;
  for (const block of blocks) {
    if (block.type !== 'text' || typeof block.text !== 'string') throw new Error('Non-text system block');
  }
  return blocks;
}

/**
 * Qwen's template rejects system messages after the first turn. Leading ones join
 * the system prompt; later ones stay in place as user reminders, so the prompt
 * prefix never changes and the server can keep reusing its cache.
 */
export function normalizeSystem(data) {
  if (!data.messages?.some(m => m.role === 'system')) return;
  const leading = [];
  const messages = [];
  let pending = [];
  for (const message of data.messages) {
    if (message.role === 'system') {
      const text = textBlocks(message.content).map(block => block.text).join('\n\n');
      if (!messages.length) { leading.push(text); continue; }
      const reminder = { type: 'text', text: `<system-reminder>\n${text}\n</system-reminder>` };
      const last = messages.at(-1);
      if (last.role === 'user') last.content = [...asBlocks(last.content), reminder];
      else pending.push(reminder);
    } else if (pending.length && message.role === 'user') {
      // Tool results must stay first in a user turn, hence append.
      messages.push({ ...message, content: [...asBlocks(message.content), ...pending] });
      pending = [];
    } else {
      if (pending.length) messages.push({ role: 'user', content: pending });
      pending = [];
      messages.push({ ...message });
    }
  }
  if (pending.length) messages.push({ role: 'user', content: pending });
  data.messages = messages;
  if (leading.length) {
    data.system = [...(data.system == null ? [] : textBlocks(data.system).map(block => block.text)), ...leading].join('\n\n');
  }
}

function asBlocks(content) {
  return typeof content === 'string' ? [{ type: 'text', text: content }] : content;
}

/**
 * Relay Claude Code to the configured server from a loopback port owned by this process.
 * strict: offline packages accept only LAN targets, one model and the Messages paths.
 */
export async function startGateway(config, { strict = true } = {}) {
  const base = strict ? endpoint(config.baseUrl) : baseEndpoint(config.baseUrl);
  const transport = base.protocol === 'https:' ? https : http;
  // The ordinary launcher keeps the server's own token and forwards it unchanged. Requiring
  // the header is enough to stop web pages from reaching the server through this port.
  const token = strict ? randomBytes(32).toString('hex') : config.authToken?.trim() || 'lmstudio';
  const agent = strict ? false : new transport.Agent({ keepAlive: true, proxyEnv: process.env });
  const server = http.createServer(async (req, res) => {
    function fail(status, message) {
      if (res.headersSent) return res.destroy();
      res.writeHead(status, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ type:'error', error:{type:'api_error', message} }));
    }
    const [path] = req.url.split('?');
    const isMessages = req.method === 'POST' && ['/v1/messages', '/v1/messages/count_tokens'].includes(path);
    const authorized = strict ? req.headers.authorization === 'Bearer ' + token && isMessages
      : req.headers.authorization?.startsWith('Bearer ');
    if (!authorized) return fail(403, 'Forbidden');
    try {
      const chunks = [];
      let size = 0;
      for await (const chunk of req) {
        size += chunk.length;
        if (size > maxBody) return fail(413, 'Request too large');
        chunks.push(chunk);
      }
      let body = Buffer.concat(chunks);
      if (isMessages) {
        const data = JSON.parse(body.toString());
        if (strict && data.model !== config.model) return fail(403, 'Model not allowed');
        normalizeSystem(data);
        body = Buffer.from(JSON.stringify(data));
      }
      const headers = strict ? { 'content-type':'application/json', 'anthropic-version':'2023-06-01' }
        : forwardable(req.headers);
      if (body.length || req.method === 'POST') headers['content-length'] = body.length;
      if (strict && config.authToken) headers.authorization = 'Bearer ' + config.authToken;
      const upstream = transport.request(base, {
        path: base.pathname.replace(/\/$/, '') + (strict ? path : req.url), method:req.method, headers, agent,
        ...(strict ? { lookup:lookupLocal } : {})
      }, response => {
        if (strict && response.statusCode >= 300 && response.statusCode < 400) {
          response.destroy();
          return fail(502, 'API redirects disabled');
        }
        res.writeHead(response.statusCode, strict ? {
          'content-type':response.headers['content-type'] || 'application/json'
        } : forwardable(response.headers));
        response.on('error', () => res.destroy()).pipe(res);
      });
      upstream.setTimeout(600000, () => upstream.destroy(new Error('timeout')));
      upstream.on('error', err => fail(502, `Model server unavailable at ${base.origin}: ${err.code || err.message}`));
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
    close() { server.close(); server.closeAllConnections(); if (agent) agent.destroy(); }
  };
}

function forwardable(headers) {
  return Object.fromEntries(Object.entries(headers).filter(([name]) => !hopHeaders.has(name)));
}
