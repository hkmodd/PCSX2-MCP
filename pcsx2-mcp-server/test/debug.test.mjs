import test from 'node:test';
import assert from 'node:assert/strict';
import net from 'node:net';
import { once } from 'node:events';
import { DebugServerClient } from '../dist/debug-server-client.js';

const legacy = {alive:true,paused:true,pc:"0x00001000",cycles:5};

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
    const line=JSON.stringify({ok:true,id:ids?cmd.id:undefined,data:{...legacy,cpu:cmd.cpu}});
    s.write(line.slice(0,5));setImmediate(()=>s.write(line.slice(5)+'\n'));
  });
  assert.deepEqual(await Promise.all([c.getStatus('ee'),c.getStatus('iop')]),[{...legacy,cpu:'ee'},{...legacy,cpu:'iop'}]);
});
for(const fault of ['close','bad-id','timeout','extra','bad-json']) test(fault+' retires stream and queued calls',async t=>{
  let seen=0;
  const c=await fixture(t,(s,cmd)=>{
    seen++;
    if(seen>1) return s.write(JSON.stringify({ok:true,data:legacy})+'\n');
    if(fault==='close')s.end();
    if(fault==='bad-id')s.write('{"ok":true,"id":-5}\n');
    if(fault==='extra')s.write('{"ok":true}\n{"ok":true}\n');
    if(fault==='bad-json')s.write('{oops}\n');
    if(fault==='timeout')s.once('close',()=>s.destroy());
  },200);
  await Promise.all([assert.rejects(c.resume(),/outcome unknown/),assert.rejects(c.getStatus(),/before dispatch/)]);
  assert.equal(seen,1); await c.connect();assert.deepEqual(await c.getStatus(),legacy);
});

const session = '9c974dcf-a9f0-420c-badb-4618c0624998';
const address = '0x00001000';
function status(state, epoch = '1') {
  const paused = state === 'paused';
  return {state, epoch, session, generation:'1', ownership:'exact', paused,
    quiescent:paused, pc_valid:paused, pc_fresh:paused, active_operation:null,
    alive:['paused','running','resetting'].includes(state), ...(paused ? {pc:address,cycles:8} : {})};
}
function respond(s, cmd, payload) {
  s.write(JSON.stringify({id:cmd.id, ...payload}) + '\n');
}

test('status retains transitions, exact epochs and sampled PC across delayed replies', async t => {
  const phases = ['initializing','running','paused','running','resetting','stopping','shutdown'];
  let n = 0;
  const c = await fixture(t,(s,cmd) => {
    const data = status(phases[n],String(++n));
    setImmediate(() => respond(s,cmd,{ok:true,data}));
  });
  for (const [i, phase] of phases.entries())
    assert.deepEqual(await c.getStatus(),status(phase,String(i+1)));
});

test('native read errors, invalid status and disconnection are visible', async t => {
  let n = 0;
  const c = await fixture(t,(s,cmd) => {
    if (++n === 1) return respond(s,cmd,{ok:false,error:'startup unavailable'});
    respond(s,cmd,{ok:true,data:{...status('running'),pc:address}});
  });
  await assert.rejects(c.getStatus(),/startup unavailable/);
  await assert.rejects(c.getStatus(),/Inconsistent/);
  await assert.rejects(c.getStatus(),/before dispatch/);
});

test('legacy status cannot enable destructive private cleanup', async t => {
  const seen = [];
  const c = await fixture(t,(s,cmd) => {seen.push(cmd.cmd); respond(s,cmd,{ok:true,data:legacy});});
  await c.getStatus();
  await assert.rejects(c.removeBreakpoint(address,session),/Exact ownership/);
  await assert.rejects(c.clearAllBreakpoints(),/Exact ownership/);
  assert.deepEqual(seen,['status']);
});

test('malformed owner after add is ambiguous and never replayed', async t => {
  let adds = 0;
  const c = await fixture(t,(s,cmd) => {
    if (cmd.cmd === 'status') return respond(s,cmd,{ok:true,data:status('paused')});
    ++adds; respond(s,cmd,{ok:true,address});
  });
  await c.getStatus();
  await assert.rejects(c.setBreakpoint(address),/outcome unknown/);
  assert.equal(c.isConnected(),false);
  assert.equal(adds,1);
});

for (const failure of ['timeout','disconnect']) test('pending status '+failure+' yields no cached PC', async t => {
  let calls = 0;
  const c = await fixture(t,(s,cmd) => {
    if (++calls === 1) return respond(s,cmd,{ok:true,data:status('paused')});
    if (failure === 'disconnect') s.end();
  },200);
  assert.equal((await c.getStatus()).pc,address);
  await assert.rejects(c.getStatus(),failure === 'timeout' ? /Response timeout/ : /Peer closed/);
  assert.equal(c.isConnected(),false);
  assert.equal(calls,2);
});

test('step success with a timeout event is effect-unknown and retires the stream',async t=>{
  const c=await fixture(t,(s,q)=>respond(s,q,q.cmd==='status' ? {ok:true,data:status('paused')} :
    {ok:true,old_pc:address,new_pc:address,opcode:'0x00000000',disasm:'nop',event:{reason:'timeout',pc:address}}));
  await c.getStatus();
  await assert.rejects(c.step(),/outcome unknown/);
  assert.equal(c.isConnected(),false);
});
