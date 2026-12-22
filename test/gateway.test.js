import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { once } from 'node:events';
import { endpoint, normalizeSystem, startGateway } from '../lib/gateway.js';

test('only local IP literals and clean API URLs', () => {
  for (const bad of ['https://8.8.8.8', 'http://[2606:4700:4700::1111]', 'http://169.254.169.254',
    'http://user:secret@10.0.0.1','file:///test','https://localhost/?key=test']) {
    assert.throws(() => endpoint(bad));
  }
  assert.equal(endpoint('http://192.168.0.6:18180/v1/').pathname, '/');
});

test('session auth, model, path, system blocks, credentials and redirects', async t => {
  const requests = [];
  const mock = http.createServer(async (req,res) => {
    let body = '';
    for await (const chunk of req) body += chunk;
    requests.push({url:req.url, body:JSON.parse(body), auth:req.headers.authorization});
    if (requests.length === 2) res.writeHead(307,{location:'/other'});
    res.end('OK');
  });
  mock.listen(0,'127.0.0.1');
  await once(mock, 'listening');
  t.after(() => mock.close());
  const api = await startGateway({baseUrl:'http://localhost:'+mock.address().port+'/api/v1',
    model:'qwen38-27b', authToken:'test-only'});
  t.after(() => api.close());
  const call = async (path, token=api.authToken, model='qwen38-27b') => {
    const r = await fetch(api.baseUrl + path, { method:'POST', headers:{authorization:'Bearer '+token},
      body:JSON.stringify({model,system:[{type:'text',text:'first'}],messages:[
        {role:'user',content:'hello'},{role:'system',content:'second'}]}) });
    await r.text();
    return r.status;
  };
  assert.equal(await call('/v1/messages','other'),403);
  assert.equal(await call('/v1/messages',api.authToken,'other'),403);
  assert.equal(await call('/admin'),403);
  assert.equal(await call('/v1/messages?beta=true'),200);
  assert.equal(await call('/v1/messages/count_tokens'),502);
  assert.equal(requests.length,2);
  assert.deepEqual(requests[0],{url:'/api/v1/messages',auth:'Bearer test-only',
    body:{model:'qwen38-27b',system:[{type:'text',text:'first'}],messages:[{role:'user',content:[
      {type:'text',text:'hello'},{type:'text',text:'<system-reminder>\nsecond\n</system-reminder>'}]}]}});
});

test('a growing conversation keeps its earlier prompt unchanged', () => {
  const turn = i => [{role:'user',content:'u'+i},{role:'system',content:'r'+i},{role:'assistant',content:'a'+i}];
  const normalized = turns => {
    const data = {system:'base', messages:[{role:'system',content:'start'}, ...Array.from({length:turns},(_,i)=>turn(i)).flat()]};
    normalizeSystem(data);
    return data;
  };
  const short = normalized(2), long = normalized(3);
  assert.equal(short.system, 'base\n\nstart');
  assert.equal(long.system, short.system);
  assert.deepEqual(long.messages.slice(0, short.messages.length), short.messages);
  assert.equal(long.messages.some(m => m.role === 'system'), false);
});

test('a reminder before tool results is placed after them', () => {
  const result = {type:'tool_result',tool_use_id:'t1',content:'done'};
  const data = {messages:[{role:'user',content:'go'},{role:'assistant',content:'ok'},
    {role:'system',content:'note'},{role:'user',content:[result]}]};
  normalizeSystem(data);
  assert.deepEqual(data.messages.at(-1).content[0], result);
  assert.match(data.messages.at(-1).content[1].text, /note/);
});

test('the ordinary launcher relay forwards other models, headers and server errors', async t => {
  let seen;
  const mock = http.createServer(async (req,res) => {
    let body = '';
    for await (const chunk of req) body += chunk;
    seen = {url:req.url, body:body && JSON.parse(body), auth:req.headers.authorization, beta:req.headers['anthropic-beta']};
    res.writeHead(429, {'retry-after':'7'});
    res.end('busy');
  });
  mock.listen(0,'127.0.0.1');
  await once(mock,'listening');
  t.after(() => mock.close());
  const api = await startGateway({baseUrl:'http://127.0.0.1:'+mock.address().port+'/v1', model:'one', authToken:'key'}, {strict:false});
  t.after(() => api.close());
  const response = await fetch(api.baseUrl+'/v1/messages?beta=true', {method:'POST',
    headers:{authorization:'Bearer '+api.authToken,'anthropic-beta':'x'}, body:'{"model":"two","messages":[]}'});
  assert.equal(response.status, 429);
  assert.equal(response.headers.get('retry-after'), '7');
  assert.deepEqual(seen, {url:'/v1/messages?beta=true', body:{model:'two',messages:[]}, auth:'Bearer key', beta:'x'});
  assert.equal((await fetch(api.baseUrl+'/v1/messages', {method:'POST', body:'{}'})).status, 403);
});
