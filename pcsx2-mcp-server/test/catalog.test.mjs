import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {Client} from '@modelcontextprotocol/sdk/client/index.js';
import {StdioClientTransport} from '@modelcontextprotocol/sdk/client/stdio.js';

test('published catalog exactly matches SDK tool discovery',async()=>{
  const client=new Client({name:'catalog-test',version:'1'});
  try {
    await client.connect(new StdioClientTransport({command:process.execPath,args:[resolve('dist/index.js')]}));
    const {tools}=await client.listTools();
    const actual=Object.fromEntries(tools.map(t=>[t.name,{input:t.inputSchema,output:t.outputSchema??null}]));
    const recorded=JSON.parse(await readFile('../docs/mcp-schemas.json','utf8'));
    assert.deepEqual(actual,recorded);
    const matrix=await readFile('../docs/feature-acceptance.md','utf8');
    assert.deepEqual([...matrix.matchAll(/^\| `((?:pcsx2|ps2recomp)_\w+)` \|/gm)].map(m=>m[1]).sort(),Object.keys(actual).sort());
  } finally {await client.close();}
});
