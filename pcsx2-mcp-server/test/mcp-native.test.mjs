import test from 'node:test';
import assert from 'node:assert/strict';
import net from 'node:net';
import {once} from 'node:events';
import {createInterface} from 'node:readline';
import {resolve} from 'node:path';
import {randomUUID} from 'node:crypto';
import {Client} from '@modelcontextprotocol/sdk/client/index.js';
import {StdioClientTransport} from '@modelcontextprotocol/sdk/client/stdio.js';

test('stdio MCP transports native owners, exact cleanup and status errors', async () => {
  const address = '0x00001000';
  const gui = {kind:'gui',address,enabled:false};
  const observation = {state:'paused',alive:true,paused:true,quiescent:true,pc:address,
    pc_valid:true,pc_fresh:true,cycles:7,generation:'5',epoch:'12',session:randomUUID(),
    ownership:'exact',active_operation:null};
  let statusError = false;
  const server = net.createServer(peer => {
    let owned;
    createInterface({input:peer}).on('line',line => {
      const q = JSON.parse(line);
      let result;
      switch(q.cmd) {
        case 'status':
          result = statusError ? {ok:false,error:'VM changed'} : {data:observation}; break;
        case 'set_breakpoint':
          owned = {owner:randomUUID(),address:q.address};
          result = owned; break;
        case 'list_breakpoints':
          result = {breakpoints:owned ? [gui,{...owned,enabled:true,kind:'mcp'}] : [gui]}; break;
        case 'remove_breakpoint':
          if (!owned || owned.owner !== q.owner || owned.address !== q.address) {
            result = {ok:false,error:'stale owner'}; break;
          }
          result = owned; owned = undefined; break;
        case 'clear_breakpoints':
          assert.equal(q.scope,'private');
          result = {scope:'private',removed:owned ? [owned] : [],watchpoints_removed:0};
          owned = undefined; break;
        default: throw new Error(q.cmd);
      }
      peer.write(JSON.stringify({ok:true,id:q.id,...result})+'\n');
    });
  });
  const client = new Client({name:'ownership-test',version:'1'});
  server.listen(0,'127.0.0.1'); await once(server,'listening');
  try {
    await client.connect(new StdioClientTransport({command:process.execPath,args:[resolve('dist/index.js')]}));
    const call = (name,args={}) => client.callTool({name,arguments:args});
    const text = async (name,args) => {
      const reply = await call(name,args);
      assert.ok(!reply.isError,reply.content[0].text);
      return reply.content[0].text;
    };
    const connect = () => text('pcsx2_connect',{mode:'debug',debug_port:server.address().port});
    await connect();
    assert.deepEqual(JSON.parse(await text('pcsx2_status')).debug,observation);
    const add = async () => JSON.parse(await text('pcsx2_set_breakpoint',{address}));
    const first = await add();
    const inventory = await text('pcsx2_list_breakpoints');
    assert.ok(inventory.includes(first.owner) && inventory.includes('gui'));
    assert.deepEqual(JSON.parse(await text('pcsx2_remove_breakpoint',first)),first);
    const second = await add();
    assert.notEqual(first.owner,second.owner);
    assert.ok((await call('pcsx2_remove_breakpoint',first)).isError);
    assert.deepEqual(JSON.parse(await text('pcsx2_clear_all_breakpoints')),{scope:'private',removed:[second],watchpoints_removed:0});
    const third = await add();
    await connect();
    assert.ok((await call('pcsx2_remove_breakpoint',third)).isError);
    assert.equal(await text('pcsx2_list_breakpoints'),'1 breakpoint(s):\n0x00001000 ❌ gui');
    statusError = true;
    const failure = await call('pcsx2_status');
    assert.ok(failure.isError); assert.match(failure.content[0].text,/VM changed/);
  } finally {
    await client.close(); await new Promise(resolve => server.close(resolve));
  }
});
