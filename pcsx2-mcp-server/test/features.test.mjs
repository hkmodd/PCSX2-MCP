import test from 'node:test';
import assert from 'node:assert/strict';
import net from 'node:net';
import {once} from 'node:events';
import {createInterface} from 'node:readline';
import {resolve} from 'node:path';
import {Client} from '@modelcontextprotocol/sdk/client/index.js';
import {StdioClientTransport} from '@modelcontextprotocol/sdk/client/stdio.js';

async function adapter(t, accept, env) {
  const server = net.createServer(accept);
  server.listen(0,'127.0.0.1');
  await once(server,'listening');
  const client = new Client({name:'acceptance',version:'1'});
  t.after(async () => { await client.close(); await new Promise(done => server.close(done)); });
  await client.connect(new StdioClientTransport({command:process.execPath,args:[resolve('dist/index.js')],env}));
  const call = (name,args={}) => client.callTool({name:'pcsx2_'+name,arguments:args});
  const text = async (name,args) => {
    const r = await call(name,args);
    assert.ok(!r.isError,r.content[0].text);
    return r.content[0].text;
  };
  return {call,text,port:server.address().port};
}

test('stdio debugger value rendering, guarded memory operations and stop reporting',async t => {
  const pc='0x00001000', next='0x00001004';
  const reg='feedfacecafebabe0123456789abcdef';
  const mem=Buffer.alloc(8200);
  mem[4096]=0xfa;
  let generation='2', writes=0, release, started;
  const waiting = new Promise(done => {started=done});
  const status=()=>({session:'f419f9f2-4c7f-4e16-9c86-1df51346cf2e',generation,epoch:'5',
    state:'paused',alive:true,paused:true,quiescent:true,pc_valid:true,pc_fresh:true,pc,cycles:88,
    ownership:'exact',active_operation:null});
  const event={reason:'step_complete',pc:next,sequence:'1',registers:{pc:next}};
  const {call,text,port}=await adapter(t,peer=>{
    createInterface({input:peer}).on('line',async line=>{
      const q=JSON.parse(line);
      let result;
      switch(q.cmd) {
        case 'status': result={data:status()}; break;
        case 'read_registers':
          result={data:{pc,bank:{regs:[{name:'sample',value:reg,display:''}],size:128,count:1}}}; break;
        case 'write_register': assert.equal(q.value,reg); result={}; break;
        case 'read_memory': {
          const offset=Number(q.address);
          if(offset===8192) {result={ok:false,error:'unmapped memory'};break;}
          result={hex:mem.subarray(offset,offset+q.length).toString('hex')}; break;
        }
        case 'write_memory':
          writes++; Buffer.from(q.data,'hex').copy(mem,Number(q.address));
          result={written:q.data.length/2}; break;
        case 'read_string': result={string:'probe'}; break;
        case 'evaluate':
          assert.equal(q.expression,'wide'); result={hex:'0xfedcba9876543210',result:Number(0xfedcba9876543210n)}; break;
        case 'disassemble': result={instructions:[{address:pc,opcode:'0x00000000',disasm:'nop'}]}; break;
        case 'get_threads': result={threads:[{id:7,pc,status:1,wait_type:0}]}; break;
        case 'get_modules': assert.equal(q.cpu,'iop'); result={modules:[{name:'homebrew',version:12}]}; break;
        case 'get_backtrace': result={partial:true,reason:'frame limit',frame_count:1,frames:[{entry:pc,pc,sp:next,stack_size:null,disasm:'nop'}]}; break;
        case 'list_memchecks': result={memchecks:[{start:pc,end:next,hits:3,last_pc:pc}]}; break;
        case 'set_memcheck': case 'remove_memcheck':
          result={ok:false,error:'private watchpoints unsupported on pinned interpreter'}; break;
        case 'step': case 'step_over':
          result={old_pc:pc,new_pc:next,opcode:'0x00000000',disasm:'nop',event}; break;
        case 'pause': result={pc}; break;
        case 'resume': result={}; break;
        case 'get_stop_event': result={event}; break;
        case 'snapshot':
          started(); await new Promise(done=>{release=done;});
          result={data:{...status(),registers:{pc},memory:[]}}; break;
        case 'set_breakpoint':
          assert.equal(q.condition,'('); result={ok:false,error:'invalid expression'}; break;
        default: throw Error(q.cmd);
      }
      peer.write(JSON.stringify({ok:true,id:q.id,...result})+'\n');
    });
  });
  const connect={mode:'debug',debug_port:port};
  await text('connect',connect);
  for(const [cpu,category] of [['ee',0],['ee',1],['ee',2],['ee',3],['ee',4],['ee',5],['ee',6],['iop',0]])
    assert.ok((await text('read_registers',{cpu,category})).includes(reg));
  await text('write_register',{category:0,index:2,value:reg});
  await text('write_memory',{address:'01',data:'01 02 03 04'});
  assert.match(await text('read_memory',{address:'01',length:4,format:'u32_array'}),/0x04030201/);
  for(const args of [{address:'01',data:'abx'},{address:'bad!',data:'00'},{address:'ffffffff',data:'0102'}])
    assert.ok((await call('write_memory',args)).isError);
  assert.equal(writes,1);
  assert.match(await text('read_string',{address:pc}),/"probe" \(5 chars\)/);
  assert.match(await text('find_pattern',{pattern:'fa ??',start:'0',end:'2000'}),/^1 match\(es\):\n0x00001000$/);
  assert.ok((await call('find_pattern',{pattern:'fa',start:'2000',end:'2004'})).isError);
  assert.ok((await call('find_pattern',{pattern:'1g',start:'0',end:'4'})).isError);
  const range={address:'0x0',length:4};
  assert.match(await text('memory_diff',range),/saved/);
  mem[0]=0xa1;
  assert.match(await text('memory_diff',range),/00 → a1/);
  await text('memory_diff',range); generation='3';
  assert.ok((await call('memory_diff',range)).isError);
  assert.match(await text('disassemble',{address:pc,count:1}),/0x00000000\s+nop/);
  assert.ok((await text('evaluate',{expression:'wide'})).includes(String(0xfedcba9876543210n)));
  for(const cpu of ['ee','iop']) {
    assert.match(await text('get_threads',{cpu}),/TID 7/);
    assert.match(await text('get_backtrace',{cpu}),/#0 entry=0x00001000/);
  }
  assert.match(await text('get_modules'),/homebrew \(v12\)/);
  assert.match(await text('list_watchpoints'),/3 hits/);
  for(const cmd of ['set_watchpoint','remove_watchpoint']) assert.ok((await call(cmd,{address:pc})).isError);
  assert.ok((await call('set_breakpoint',{address:pc,condition:'('})).isError);
  assert.match(await text('pause'),/0x00001000/);
  assert.match(await text('continue'),/Resumed/);
  assert.match(await text('step'),/PC=0x00001004/);
  assert.match(await text('step_over'),/0x00001000 → 0x00001004/);
  assert.deepEqual(JSON.parse(await text('get_stop_event')),event);
  const pending=text('snapshot',{ranges:[]});
  await waiting;
  try { assert.match((await call('connect',connect)).content[0].text,/busy/); }
  finally {release();}
  assert.equal(JSON.parse(await pending).cycles,88);
});

test('PINE-only stdio metadata, binary memory, queued state requests and malformed replies',async t=>{
  const memory=Buffer.from('abc\0');
  const slots=[];
  let badRead=false, ignoreWrite=false;
  const {text,call,port}=await adapter(t,peer=>{
    let buffered=Buffer.alloc(0);
    peer.on('data',chunk=>{
      buffered=Buffer.concat([buffered,chunk]);
      while(buffered.length>=4 && buffered.length>=buffered.readUInt32LE()) {
        const size=buffered.readUInt32LE();
        const q=buffered.subarray(4,size);
        buffered=buffered.subarray(size);
        const op=q[0];
        let payload;
        if(op===0) payload=badRead ? Buffer.alloc(0) : Buffer.from([memory[q.readUInt32LE(1)]]);
        else if(op===4) {if(!ignoreWrite) memory[q.readUInt32LE(1)]=q[5];payload=Buffer.alloc(0);}
        else if(op===9 || op===10) { slots.push([op,q[1]]);payload=Buffer.alloc(0); }
        else if(op===15) payload=Buffer.from([1,0,0,0]);
        else {
          const value={8:'PCSX2 fixture',11:'probe',12:'TEST',13:'abc',14:'1'}[op];
          assert.ok(value); const str=Buffer.from(value+'\0');
          payload=Buffer.alloc(4+str.length);payload.writeUInt32LE(str.length);str.copy(payload,4);
        }
        const reply=Buffer.alloc(5+payload.length);
        reply.writeUInt32LE(reply.length);payload.copy(reply,5);peer.write(reply);
      }
    });
  });
  await text('connect',{mode:'pine',pine_endpoint:'tcp://127.0.0.1:'+port});
  assert.match(await text('game_info'),/ID: TEST.*Status: Paused/s);
  assert.match(await text('read_string',{address:'0',max_length:4}),/"abc"/);
  await text('write_memory',{address:'1',data:'aa'});
  assert.match(await text('read_memory',{address:'0',length:4,format:'hex'}),/61aa6300/);
  assert.match(await text('save_state',{slot:9}),/requested.*completion unverified/);
  assert.match(await text('load_state',{slot:9}),/requested.*completion unverified/);
  assert.ok((await call('load_state',{slot:1.5})).isError);
  assert.deepEqual(slots,[[9,9],[10,9]]);
  ignoreWrite=true;
  const ignored=await call('write_memory',{address:'1',data:'cc'});
  assert.ok(ignored.isError); assert.match(ignored.content[0].text,/readback differs/);
  badRead=true;
  assert.ok((await call('read_memory',{address:'0',length:1})).isError);
});

test('operator-selected adapter refuses PINE, rejects wrong handshake and pins later requests',async t=>{
  const session='f419f9f2-4c7f-4e16-9c86-1df51346cf2e';
  let generation='7';
  const sent=[];
  const {text,call,port}=await adapter(t,peer=>createInterface({input:peer}).on('line',line=>{
    const q=JSON.parse(line);
    sent.push(q);
    const data={session,generation,epoch:'9',session_guard:true,state:'running',paused:false,alive:true,
      quiescent:false,pc_valid:false,pc_fresh:false,ownership:'exact',active_operation:null};
    const payload=q.cmd==='status' ? {data} : {event:{}};
    peer.write(JSON.stringify({id:q.id,ok:true,...payload})+'\n');
  }),{PCSX2_MCP_SESSION:session,PCSX2_MCP_GENERATION:'7'});
  const args={mode:'debug',debug_port:port};
  assert.ok((await call('connect',{mode:'auto'})).isError);
  assert.equal(sent.length,0);
  await text('connect',args);
  await text('get_stop_event');
  assert.deepEqual([sent.at(-1).expected_session,sent.at(-1).expected_generation],[session,'7']);
  generation='8';
  assert.ok((await call('status')).isError);
  assert.ok((await call('connect',args)).isError);
  assert.ok((await call('continue')).isError);
  assert.ok(!sent.some(q=>q.cmd==='resume'));
});
