import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { once } from 'node:events';
import { endpoint, startGateway } from './gateway.mjs';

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
    body:{model:'qwen38-27b',system:'first\n\nsecond',messages:[{role:'user',content:'hello'}]}});
});
