import test from 'node:test';
import assert from 'node:assert/strict';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join,resolve } from 'node:path';

test('PS2Recomp discovery, lookup, missing match and sorted override listing',async()=>{
  const root=await mkdtemp(join(tmpdir(),'recomp fixture '));
  const client=new Client({name:'fixture',version:'1'});
  try {
    const dir=join(root,'ps2xRuntime/src/lib/overrides');
    await mkdir(dir,{recursive:true});
    await writeFile(join(dir,'0x0022.cpp'),'RECOMP_FUNC other');
    await writeFile(join(dir,'0x0011.cpp'),'RECOMP_FUNC sample');
    await mkdir(join(root,'configs')); await writeFile(join(root,'configs/test.toml'),'addr="0x0011"');
    await client.connect(new StdioClientTransport({command:process.execPath,args:[resolve('dist/index.js')],env:{PS2RECOMP_ROOT:root}}));
    const names=(await client.listTools()).tools.map(t=>t.name);
    for(const n of ['ps2recomp_lookup_function','ps2recomp_list_overrides','pcsx2_disassemble']) assert.ok(names.includes(n));
    const call=async(name,args)=>(await client.callTool({name,arguments:args})).content[0].text;
    assert.equal(await call('ps2recomp_lookup_function',{query:'0x0011'}),'Override: 0x0011.cpp → sample\nConfig: test.toml\n  addr="0x0011"');
    assert.equal(await call('ps2recomp_lookup_function',{query:'absent'}),'No results for "absent"');
    assert.equal(await call('ps2recomp_list_overrides',{}),'2 overrides:\n  0x0011 0x0011.cpp\n  0x0022 0x0022.cpp');
  } finally {await client.close();await rm(root,{recursive:true,force:true});}
});
