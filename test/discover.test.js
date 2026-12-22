import assert from 'node:assert/strict';
import { once } from 'node:events';
import http from 'node:http';
import test from 'node:test';
import { apiBase, discoverConnection, findLocalServers, listModels, offlineConnection } from '../lib/discover.js';

async function server(t, routes) {
  const mock = http.createServer((req, res) => {
    const body = routes[req.url];
    res.writeHead(body ? 200 : 404, { 'content-type': 'application/json' });
    res.end(JSON.stringify(body ?? {}));
  });
  mock.listen(0, '127.0.0.1');
  await once(mock, 'listening');
  t.after(() => { mock.closeAllConnections(); mock.close(); });
  return `http://127.0.0.1:${mock.address().port}`;
}
const pipe = { input: { isTTY: false }, output: { isTTY: false, write() {} } };

test('pasted addresses are accepted with or without scheme and /v1', () => {
  for (const value of ['10.0.0.2:1234', 'http://10.0.0.2:1234/', ' http://10.0.0.2:1234/v1/ ']) {
    assert.equal(apiBase(value), 'http://10.0.0.2:1234');
  }
  assert.throws(() => apiBase('ftp://10.0.0.2'));
});

test('non-chat models are hidden and reported context windows are kept', async t => {
  const url = await server(t, { '/v1/models': { data: [
    { id: 'coder', max_model_len: 40960 }, { id: 'text-embedding-x' }, { id: 'qwen3-tts-0.6b' },
    { id: 'music', apibond: { apis: ['music'] } }, { id: 'chat-only', apibond: { apis: ['openai'] } },
    { id: 'messages', apibond: { apis: ['openai', 'anthropic'] } }] } });
  assert.deepEqual(await listModels(url), [{ baseUrl: url, model: 'coder', contextTokens: 40960 }, { baseUrl: url, model: 'messages' }]);
});

test('LM Studio supplies the loaded context window', async t => {
  const url = await server(t, { '/v1/models': { data: [{ id: 'm', owned_by: 'organization_owner' }] },
    '/api/v0/models': { data: [{ id: 'm', loaded_context_length: 8192, max_context_length: 131072 }] } });
  assert.equal((await listModels(url))[0].contextTokens, 8192);
});

test('one running server with one model needs no input', async t => {
  const url = await server(t, { '/v1/models': { data: [{ id: 'only' }] } });
  const servers = [['Test', url], ['Stopped', 'http://127.0.0.1:9']];
  assert.equal((await findLocalServers(servers)).length, 1);
  assert.deepEqual(await discoverConnection([], { ...pipe, servers }), { baseUrl: url, model: 'only' });
});

test('several models or no server produce a usable error in scripts', async t => {
  const url = await server(t, { '/v1/models': { data: [{ id: 'one' }, { id: 'two' }] } });
  await assert.rejects(discoverConnection([url], pipe), /1\. one[^]*2\. two/);
  await assert.rejects(discoverConnection([], { ...pipe, servers: [] }), /No running model server/);
  await assert.rejects(discoverConnection(['http://127.0.0.1:9'], pipe), /model ID after the address/);
});

test('offline setup accepts any model and keeps the default when the server is away', async t => {
  const url = await server(t, { '/v1/models': { data: [{ id: 'other', max_model_len: 32768 }] } });
  assert.deepEqual(await offlineConnection(url, undefined, pipe), { baseUrl: url, model: 'other', contextTokens: 32768 });
  assert.deepEqual(await offlineConnection('http://127.0.0.1:9', undefined, pipe),
    { baseUrl: 'http://127.0.0.1:9', model: 'qwen38-27b', contextTokens: 150000 });
  assert.deepEqual(await offlineConnection('http://127.0.0.1:9', 'mine', pipe), { baseUrl: 'http://127.0.0.1:9', model: 'mine' });
});
