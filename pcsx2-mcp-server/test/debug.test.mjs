import test from 'node:test';
import assert from 'node:assert/strict';
import net from 'node:net';
import { once } from 'node:events';
import { DebugServerClient } from '../dist/debug-server-client.js';

async function fixture(t,handler,timeout=1000) {
  const server=net.createServer(s=>{
    let buffer='';
    s.on('error',()=>{});
    s.on('data',chunk=>{
      buffer+=chunk;
      while(buffer.includes('\n')) {
        const pos=buffer.indexOf('\n');
        const cmd=JSON.parse(buffer.slice(0,pos));
        buffer=buffer.slice(pos+1);
        handler(s,cmd);
      }
    });
  });
  server.listen(0,'127.0.0.1'); await once(server,'listening');
  const c=new DebugServerClient('127.0.0.1',server.address().port,timeout);
  t.after(async()=>{c.disconnect(); await new Promise(resolve=>server.close(resolve));});
  await c.connect(); return c;
}
for(const ids of [false,true]) test('ordered fragmented replies, IDs '+ids,async t=>{
  const c=await fixture(t,(s,cmd)=>{
    const line=JSON.stringify({ok:true,id:ids?cmd.id:undefined,data:cmd.cpu});
    s.write(line.slice(0,5));setImmediate(()=>s.write(line.slice(5)+'\n'));
  });
  assert.deepEqual(await Promise.all([c.getStatus('ee'),c.getStatus('iop')]),['ee','iop']);
});
for(const fault of ['close','bad-id','timeout','extra','bad-json']) test(fault+' retires stream and queued calls',async t=>{
  let seen=0;
  const c=await fixture(t,(s,cmd)=>{
    seen++;
    if(seen>1) return s.write('{"ok":true,"data":"fresh"}\n');
    if(fault==='close')s.end();
    if(fault==='bad-id')s.write('{"ok":true,"id":-5}\n');
    if(fault==='extra')s.write('{"ok":true}\n{"ok":true}\n');
    if(fault==='bad-json')s.write('{oops}\n');
    if(fault==='timeout')s.once('close',()=>s.destroy());
  },200);
  await Promise.all([assert.rejects(c.resume(),/outcome unknown/),assert.rejects(c.getStatus(),/before dispatch/)]);
  assert.equal(seen,1); await c.connect();assert.equal(await c.getStatus(),'fresh');
});
