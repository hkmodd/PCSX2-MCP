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
  assert.equal(first.pc,undefined);assert.deepEqual(await client.stopEvent(),{});
  for(const action of [()=>client.readRegisters(),()=>client.step(),()=>client.snapshot([]),()=>client.pause()])
    await assert.rejects(action,/paused CPU boundary required|no VM/);
  assert.deepEqual(await client.getStatus(),first);
});
