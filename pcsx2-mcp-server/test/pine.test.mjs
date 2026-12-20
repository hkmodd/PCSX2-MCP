import test from 'node:test';
import assert from 'node:assert/strict';
import net from 'node:net';
import { once } from 'node:events';
import { mkdtemp, rm } from 'node:fs/promises';
import { pineEndpoint } from '../dist/pine-endpoint.js';
import { PineClient } from '../dist/pine-client.js';

test('PCSX2 slot naming, platform defaults and explicit endpoints', () => {
  assert.deepEqual(pineEndpoint(28011, undefined, 'win32', {}), {host:'127.0.0.1',port:28011});
  assert.equal(pineEndpoint(28011, undefined, 'darwin', {TMPDIR:'/private/t/'}).path, '/private/t/pcsx2.sock');
  assert.equal(pineEndpoint(28012, undefined, 'linux', {XDG_RUNTIME_DIR:'/run/user/1'}).path, '/run/user/1/pcsx2.sock.28012');
  assert.equal(pineEndpoint(28011, undefined, 'linux', {}).path, '/tmp/pcsx2.sock');
  assert.deepEqual(pineEndpoint(28011, 'tcp://localhost:1234'), {host:'localhost',port:1234});
  assert.equal(pineEndpoint(28011, '/override.sock').path, '/override.sock');
});
test('byte length, malformed path and invalid port', () => {
  for (const [platform,max] of [['darwin',103],['linux',107]]) {
    assert.equal(pineEndpoint(1,'/'+'a'.repeat(max-1),platform).path.length,max);
    assert.throws(()=>pineEndpoint(1,'/'+'é'.repeat(Math.ceil(max/2)),platform));
  }
  for(const path of ['relative','/bad\0path','tcp://localhost']) assert.throws(()=>pineEndpoint(1,path));
  assert.throws(()=>pineEndpoint(0));
});
for(const unix of [false,true]) test(unix?'Unix socket wire exchange':'TCP wire exchange',
 {skip:unix && process.platform==='win32'}, async () => {
  const dir=unix?await mkdtemp('/tmp/pine-'):null;
  const server=net.createServer(socket=>{
    let request=Buffer.alloc(0);
    socket.on('data', chunk=>{
      request=Buffer.concat([request,chunk]);
      if(request.length<9)return;
      assert.deepEqual([...request],[9,0,0,0,0,4,3,2,1]);
      socket.write(Buffer.from([6,0]));
      setImmediate(()=>socket.end(Buffer.from([0,0,0,0xab])));
    });
  });
  server.listen(unix?{path:dir+'/s'}:{host:'127.0.0.1',port:0});
  await once(server,'listening');
  const client=unix?new PineClient(undefined,28011,{path:dir+'/s'}):new PineClient('127.0.0.1',server.address().port);
  try { await client.connect(); assert.equal(await client.read8(0x01020304),0xab); }
  finally {client.disconnect(); await new Promise(resolve=>server.close(resolve)); if(dir)await rm(dir,{recursive:true});}
});
