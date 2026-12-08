const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');
const ts=require('../website/node_modules/typescript');

test('website proxy returns binary PNG byte-for-byte and retains attachment/cookies',async()=>{
  const bytes=Buffer.from([137,80,78,71,13,10,26,10,0,255,192,128]);
  const source=fs.readFileSync(path.join(__dirname,'../website/src/lib/backendProxy.ts'),'utf8');
  const code=ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
  class NextResponse extends Response {
    static json(data,options){return new NextResponse(JSON.stringify(data),options);}
  }
  const exports={};
  const context=vm.createContext({exports,require:()=>({NextResponse}),URL,process:{env:{}},console,
    fetch:async()=>new Response(bytes,{status:200,headers:{'content-type':'image/png','content-disposition':'inline; filename="slip.png"','set-cookie':'fake=test; HttpOnly'}})});
  vm.runInContext(code,context);
  const response=await exports.proxyToBackend({method:'GET',headers:new Headers(),nextUrl:{search:'',origin:'https://site.example'}},'/api/admin/slip/fake.png');
  assert.deepEqual(Buffer.from(await response.arrayBuffer()),bytes);
  assert.equal(response.headers.get('content-type'),'image/png');
  assert.match(response.headers.get('content-disposition'),/slip.png/);
  assert.match(response.headers.get('set-cookie'),/fake=test/);
});
