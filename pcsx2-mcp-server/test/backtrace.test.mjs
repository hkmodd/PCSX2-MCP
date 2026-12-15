import test from 'node:test';
import assert from 'node:assert/strict';
import {parseBacktrace} from '../dist/debug-contract.js';

const current = {entry:'0x00100000',pc:'0x00100020',sp:'0x00092f00',stack_size:0,disasm:'j'};
const sentinel = {...current,pc:'0xffffffff',disasm:'sd'};

test('legacy EE and IOP replies omit guessed callers and sentinel disassembly', () => {
  for (const pcs of [['0x00100020','0x0010001c','0xffffffff'],
                     ['0x0000ae94','0x0000bc6c','0xffffffff','0xffffffff']]) {
    const {frames,reason}=parseBacktrace({frames:pcs.map(pc=>({...current,pc}))},4);
    assert.deepEqual(frames,[{...current,pc:pcs[0],entry:null,stack_size:null,disasm:'(legacy instruction unverified)'}]);
    assert.match(reason,/legacy/);
  }
  assert.throws(()=>parseBacktrace({frames:[sentinel]},1),/Unaligned/);
});

test('partial trace checks count, PCs, entry, reason and requested depth', () => {
  const base={frames:[current],partial:true,reason:'frame limit',frame_count:1};
  assert.deepEqual(parseBacktrace(base,1),{frames:[current],reason:'frame limit'});
  for(const delta of [{frames:[sentinel]}, {frames:[{...current,entry:'0xffffffff'}]},
    {frame_count:2},{reason:''},{partial:false}])
    assert.throws(()=>parseBacktrace({...base,...delta},1));
  assert.throws(()=>parseBacktrace({...base,frames:[current,current],frame_count:2},1));
});

test('ABI link hint remains outside the verified frame list', () => {
  const hint={call_pc:'0x00100100',return_pc:'0x00100108'};
  const reply={frames:[current],partial:true,reason:'unknown older frame',frame_count:1,link_hint:hint};
  assert.deepEqual(parseBacktrace(reply,4),{frames:[current],hint,reason:reply.reason});
  assert.throws(()=>parseBacktrace({...reply,link_hint:{...hint,return_pc:'0x00100104'}},4),/Invalid link/);
});
