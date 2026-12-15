import test from 'node:test';
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {createInterface} from 'node:readline';
import {once} from 'node:events';
import {DebugServerClient} from '../dist/debug-server-client.js';

test('packaged diagnostic reports no VM and rejects guest operations', {skip:!process.env.PCSX2_MCP_TEST_BIN,timeout:10000},async t=>{
  const child=spawn(process.env.PCSX2_MCP_TEST_BIN,['--mcp-diagnostic'],{stdio:['ignore','pipe','inherit']});
  t.after(async()=>{if(child.exitCode===null && !child.signalCode){const closed=once(child,'exit');child.kill();await closed;}});
  const lines=createInterface({input:child.stdout});
  const [line]=await once(lines,'line');
  const client=new DebugServerClient('127.0.0.1',Number(line));
  await client.connect();t.after(()=>client.disconnect());
  const first=await client.getStatus();assert.equal(first.quiescent,false);assert.equal(first.alive,false);
  assert.equal(first.state,'shutdown');
  assert.match(first.session,/^[a-f0-9-]{36}$/);
  assert.equal(first.generation,'0'); assert.equal(first.epoch,'0');
  assert.equal(first.pc_fresh,false); assert.equal(first.pc_valid,false);
  assert.equal(first.active_operation,null); assert.equal(first.ownership,'exact');
  assert.equal(first.pc,undefined);assert.deepEqual(await client.stopEvent(),{});
  for(const action of [()=>client.readRegisters(),()=>client.getBacktrace("ee"),()=>client.getBacktrace("iop"),()=>client.step(),()=>client.snapshot([]),()=>client.pause()])
    await assert.rejects(action,/paused CPU boundary required|no VM/);
  assert.deepEqual(await client.getStatus(),first);
});

test('packaged native handler checks selected identity before returning a stop record', {
  skip:!process.env.PCSX2_MCP_TEST_BIN,timeout:10000
}, async t=>{
  const child=spawn(process.env.PCSX2_MCP_TEST_BIN,['--mcp-diagnostic'],{stdio:['ignore','pipe','inherit']});
  t.after(async()=>{if(child.exitCode===null && !child.signalCode){const closed=once(child,'exit');child.kill();await closed;}});
  const [line]=await once(createInterface({input:child.stdout}),'line');
  const net=await import('node:net');
  const peer=net.createConnection(Number(line),'127.0.0.1');
  t.after(()=>peer.destroy());
  const lines=createInterface({input:peer});
  let id=0;
  async function send(cmd,fields={}) {
    const reply=once(lines,'line');
    peer.write(JSON.stringify({cmd,id:++id,...fields})+'\n');
    return JSON.parse((await reply)[0]);
  }
  const {data}=await send('status');
  assert.equal(data.session_guard,true);
  for(const [session,generation,ok] of [[data.session,data.generation,true],[data.session,'100',false],['different',data.generation,false]]) {
    const reply=await send('get_stop_event',{expected_session:session,expected_generation:generation});
    assert.equal(reply.ok,ok);
    if(!ok) assert.match(reply.error,/session or generation changed/);
  }
});
