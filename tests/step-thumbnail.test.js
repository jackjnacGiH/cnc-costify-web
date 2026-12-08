'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {deflateSync} = require('node:zlib');
const {createManager,MAX_STL_BYTES,MAX_EXPORT_PNG_BYTES,MAX_EXPORT_TOTAL_BYTES,blobToThumbnail,collectExportThumbnails} = require('../vendor/cnc-step-thumbnail.js');
const tick = () => new Promise(resolve => setImmediate(resolve));
const deferred = () => { let resolve; const promise = new Promise(done => {resolve=done;}); return {promise,resolve}; };
function descriptor(key='part-1') { return {key,file:new File(['STEP'], 'part.stp'),productId:`xcaf-${key}`,labelEntry:'0:1:1:1',sourceFingerprint:'a'.repeat(64)}; }
function harness(extra={}) {
    const calls=[], revoked=[], blobs=[];
    const manager=createManager({
        fetch:async(url,options)=>{calls.push({url,options});return {ok:true,headers:{get:()=>null},arrayBuffer:async()=>new ArrayBuffer(84)};},
        renderer:{render:async()=>new Blob(['png'],{type:'image/png'}),dispose(){}},
        urls:{createObjectURL:blob=>{blobs.push(blob);return `blob:preview-${blobs.length}`;},revokeObjectURL:url=>revoked.push(url)},
        ...extra
    });return {manager,calls,revoked,blobs};
}
test('STEP preview posts exact product/source selectors once and reuses the cached PNG',async()=>{
    const h=harness(), input=descriptor();
    const [first,second]=await Promise.all([h.manager.request(input),h.manager.request(input)]);
    assert.equal(h.calls.length,1);assert.equal(first,second);assert.equal(first.status,'ready');
    assert.equal(first.blob,h.blobs[0]);assert.equal(first.bytes,first.blob.size);
    assert.equal(h.calls[0].url,'/api/assembly/part-preview');
    for(const [name,value]of [['product_id',input.productId],['label_entry',input.labelEntry],['source_fingerprint',input.sourceFingerprint]])assert.equal(h.calls[0].options.body.get(name),value);
    assert.equal(h.calls[0].options.body.get('file').name,'part.stp');
    await h.manager.request(input);assert.equal(h.calls.length,1);h.manager.dispose();assert.deepEqual(h.revoked,['blob:preview-1']);
});
test('STEP preview work is serial and cancellation holds its slot until work finishes',async()=>{
    const gate=deferred();let calls=0;
    const h=harness({fetch:async()=>{calls++;if(calls===1)await gate.promise;return {ok:true,arrayBuffer:async()=>new ArrayBuffer(84)};}});
    const first=h.manager.request(descriptor('one'));await tick();
    h.manager.pause();const second=h.manager.request(descriptor('two'));await tick();assert.equal(calls,1);
    gate.resolve();assert.equal(await first,null);await second;assert.equal(calls,2);assert.equal(h.blobs.length,1);h.manager.dispose();
});
test('source removal rejects stale completion and never creates a stale blob URL',async()=>{
    const gate=deferred();const h=harness({fetch:async()=>{await gate.promise;return {ok:true,arrayBuffer:async()=>new ArrayBuffer(84)};}});
    const pending=h.manager.request(descriptor());await tick();h.manager.clear();gate.resolve();await pending;await tick();
    assert.equal(h.blobs.length,0);assert.equal(h.manager.stats().entries,0);h.manager.dispose();
});
test('STEP preview LRU and byte budget evict only unpinned cache entries and revoke URLs',async()=>{
    const h=harness({maxEntries:2,maxBytes:1024,renderer:{render:async()=>new Blob([new Uint8Array(600)],{type:'image/png'}),dispose(){}}});
    await h.manager.request(descriptor('one'));await h.manager.request(descriptor('two'));
    assert.equal(h.manager.get('one'),undefined);assert.equal(h.manager.stats().bytes,600);assert.deepEqual(h.revoked,['blob:preview-1']);
    h.manager.setVisible(new Set(['two','three']));await h.manager.request(descriptor('three'));
    assert.equal(h.manager.get('three').status,'error');assert.equal(h.manager.stats().bytes,600);h.manager.dispose();
});
test('STEP preview failures are isolated, cached until explicit retry, and do not become images',async()=>{
    let attempts=0;const h=harness({fetch:async()=>{attempts++;return {ok:attempts>1,status:409,arrayBuffer:async()=>new ArrayBuffer(84)};}});
    assert.equal((await h.manager.request(descriptor())).error,'busy');await h.manager.request(descriptor());assert.equal(attempts,1);
    h.manager.retry('part-1');assert.equal((await h.manager.request(descriptor())).status,'ready');assert.equal(attempts,2);h.manager.dispose();
});
test('oversized STEP preview payload is rejected before rendering',async()=>{
    let read=false,rendered=false;const h=harness({fetch:async()=>({ok:true,headers:{get:()=>String(MAX_STL_BYTES+1)},arrayBuffer:async()=>{read=true;return new ArrayBuffer(1);}}),renderer:{render:async()=>{rendered=true;},dispose(){}}});
    assert.equal((await h.manager.request(descriptor())).status,'error');assert.equal(read,false);assert.equal(rendered,false);h.manager.dispose();
});
test('Multi-Assembly mounts previews below Type without persisting images or changing price calculations',()=>{
    const html=fs.readFileSync(path.join(__dirname,'../Assembly_File.html'),'utf8');
    assert.match(html,/<td class="col-type">[\s\S]*?data-field="type"[\s\S]*?data-step-preview-row=/);
    const section=html.slice(html.indexOf('const stepPreviewFileIds='),html.indexOf('const I18N ='));
    assert.doesNotMatch(section,/state\.rows\s*=|calculate\(|saveDraft\(|aey-analyze/);
    assert.match(html,/root:document\.querySelector\('\.table-wrap'\),rootMargin:'120px'/);
    assert.match(html,/data\.cncHoverImage|dataset\.cncHoverImage/);
    assert.match(html,/window\.CncImageHover\?\.install\(\{scale:5\}\)/);
    assert.match(html,/window.addEventListener\('pagehide',closeStepThumbnails\)/);
});

function pngBlob(width=3,height=2,padding=0) {
    const checksum=bytes=>{let crc=0xffffffff;for(const value of bytes){crc^=value;for(let bit=0;bit<8;bit++)crc=(crc>>>1)^((crc&1)?0xedb88320:0);}return(crc^0xffffffff)>>>0;};
    const chunk=(type,data)=>{const body=Buffer.concat([Buffer.from(type),data]),result=Buffer.alloc(body.length+8);result.writeUInt32BE(data.length);body.copy(result,4);result.writeUInt32BE(checksum(body),result.length-4);return result;};
    const ihdr=Buffer.alloc(13);ihdr.writeUInt32BE(width);ihdr.writeUInt32BE(height,4);ihdr[8]=8;ihdr[9]=6;
    const pieces=[Buffer.from([137,80,78,71,13,10,26,10]),chunk('IHDR',ihdr)];
    if(padding)pieces.push(chunk('tEXt',Buffer.alloc(padding,32)));
    pieces.push(chunk('IDAT',deflateSync(Buffer.alloc((width*4+1)*height))),chunk('IEND',Buffer.alloc(0)));
    return new Blob(pieces,{type:'image/png'});
}
function trackedAbort() {
    const controller=new AbortController(),signal=controller.signal,listeners=new Set();
    const add=signal.addEventListener.bind(signal),remove=signal.removeEventListener.bind(signal);
    signal.addEventListener=(type,listener,options)=>{if(type==='abort')listeners.add(listener);return add(type,listener,options);};
    signal.removeEventListener=(type,listener,options)=>{if(type==='abort')listeners.delete(listener);return remove(type,listener,options);};
    return {controller,signal,listeners};
}
test('STEP cache settlePending waits only for the current pending snapshot',async()=>{
    const firstGate=deferred(),secondGate=deferred();let call=0;
    const h=harness({fetch:async()=>{await(++call===1?firstGate.promise:secondGate.promise);return {ok:true,arrayBuffer:async()=>new ArrayBuffer(84)};}});
    const first=h.manager.request(descriptor('first'));await tick();
    const settled=h.manager.settlePending();const second=h.manager.request(descriptor('second'));
    firstGate.resolve();await settled;assert.equal((await first).status,'ready');
    assert.equal(h.manager.get('second').status,'pending');secondGate.resolve();await second;h.manager.dispose();
});
test('STEP export PNG adapter uses verified IHDR dimensions and preserves PNG bytes',async()=>{
    const blob=pngBlob(7,4),thumbnail=await blobToThumbnail(blob);
    assert.equal(thumbnail.width,7);assert.equal(thumbnail.height,4);
    assert.deepEqual(Buffer.from(thumbnail.dataUrl.split(',')[1],'base64'),Buffer.from(await blob.arrayBuffer()));
    assert.deepEqual(Object.keys(thumbnail),['dataUrl','width','height']);
});
test('STEP export rejects malformed, oversized and unsupported PNG headers',async()=>{
    const good=Buffer.from(await pngBlob().arrayBuffer());
    for(const offset of [0,8,12,24,25,26,27,28,29]){
        const damaged=Buffer.from(good);damaged[offset]^=255;
        await assert.rejects(blobToThumbnail(new Blob([damaged],{type:'image/png'})),/INVALID_PNG/);
    }
    await assert.rejects(blobToThumbnail(pngBlob(4097,1)),/INVALID_PNG/);
    await assert.rejects(blobToThumbnail(pngBlob(1,4097)),/INVALID_PNG/);
    await assert.rejects(blobToThumbnail(new Blob([good],{type:'image/jpeg'})),/INVALID_PNG/);
    await assert.rejects(blobToThumbnail(new Blob([good.subarray(0,33)],{type:'image/png'})),/INVALID_PNG/);
    await assert.rejects(blobToThumbnail(new Blob([good.subarray(0,good.length-1)],{type:'image/png'})),/INVALID_PNG/);
    await assert.rejects(blobToThumbnail(new Blob([new Uint8Array(MAX_EXPORT_PNG_BYTES+1)],{type:'image/png'})),/INVALID_PNG/);
});
test('STEP export reuses the UI cache after pending work settles without new rendering',async()=>{
    const gate=deferred(),blob=pngBlob(6,5),progress=[];let settled=false,factoryCalls=0;
    const cache={settlePending:async()=>{await gate.promise;settled=true;},get:key=>{assert.equal(settled,true);assert.equal(key,'first');return {status:'ready',blob};}};
    const promise=collectExportThumbnails([descriptor('first'),null,descriptor('first')],{cache,onProgress:value=>progress.push(value),createManager:()=>{factoryCalls++;throw new Error('must not render');}});
    await tick();assert.deepEqual(progress,[]);gate.resolve();const result=await promise;
    assert.equal(factoryCalls,0);assert.deepEqual(result.failedIndexes,[]);assert.equal(result.thumbnails[1],null);
    assert.equal(result.thumbnails[0].width,6);assert.deepEqual(result.thumbnails[0],result.thumbnails[2]);
    assert.deepEqual(progress,[{completed:0,total:3},{completed:1,total:3},{completed:2,total:3},{completed:3,total:3}]);
});
test('STEP export lazily renders missing images serially and preserves row indexes on failure',async()=>{
    const calls=[],factoryOptions=[],blob=pngBlob();let disposed=0,active=0,maxActive=0;
    const cache={settlePending:async()=>{},get:key=>key==='ready'?{status:'ready',blob}:null};
    const result=await collectExportThumbnails([null,descriptor('ready'),descriptor('new'),descriptor('bad'),descriptor('last')],{
        cache,createManager:options=>{factoryOptions.push(options);return {request:async input=>{calls.push(input.key);active++;maxActive=Math.max(maxActive,active);await tick();active--;return input.key==='bad'?{status:'error'}:{status:'ready',blob};},dispose(){disposed++;}};}
    });
    assert.deepEqual(factoryOptions,[{maxEntries:2,maxBytes:2*1024*1024}]);assert.deepEqual(calls,['new','bad','last']);
    assert.equal(maxActive,1);assert.equal(disposed,1);assert.deepEqual(result.failedIndexes,[3]);
    assert.equal(result.thumbnails.length,5);assert.equal(result.thumbnails[0],null);assert.equal(result.thumbnails[3],null);assert.equal(result.thumbnails[4].height,2);
});
test('STEP export reports image budget overflow instead of dropping or shifting rows',async()=>{
    const base=pngBlob(1,1),blob=pngBlob(1,1,MAX_EXPORT_PNG_BYTES-base.size-12);
    assert.equal(blob.size,MAX_EXPORT_PNG_BYTES);
    const count=MAX_EXPORT_TOTAL_BYTES/MAX_EXPORT_PNG_BYTES;
    const inputs=Array.from({length:count+1},(_,index)=>descriptor(`part-${index}`));inputs.splice(2,0,null);
    const result=await collectExportThumbnails(inputs,{cache:{settlePending:async()=>{},get:()=>({status:'ready',blob})},createManager:()=>{throw new Error('cache only');}});
    assert.deepEqual(result.failedIndexes,[inputs.length-1]);assert.equal(result.thumbnails.filter(Boolean).length,count);
    assert.equal(result.thumbnails[2],null);assert.equal(result.thumbnails.at(-1),null);assert.equal(result.thumbnails.length,inputs.length);
});
test('STEP export aborts cache waiting promptly without taking ownership of the UI cache',async()=>{
    const abort=trackedAbort(),gate=deferred();let disposed=0,factories=0;
    const promise=collectExportThumbnails([descriptor()],{signal:abort.signal,cache:{settlePending:()=>gate.promise,dispose(){disposed++;}},createManager:()=>{factories++;}});
    await tick();abort.controller.abort();await assert.rejects(promise,{name:'AbortError'});
    assert.equal(disposed,0);assert.equal(factories,0);assert.equal(abort.listeners.size,0);gate.resolve();
});
test('STEP export abort disposes its local manager and removes every abort listener',async()=>{
    const abort=trackedAbort(),gate=deferred();let disposed=0;
    const promise=collectExportThumbnails([descriptor()],{signal:abort.signal,createManager:()=>({request:()=>gate.promise,dispose(){disposed++;}})});
    await tick();abort.controller.abort();await assert.rejects(promise,{name:'AbortError'});
    assert.equal(disposed,1);assert.equal(abort.listeners.size,0);gate.resolve({status:'ready',blob:pngBlob()});
});
test('STEP export rechecks abort after PNG reads and disposes on progress callback errors',async()=>{
    const abort=trackedAbort(),gate=deferred(),blob=pngBlob();let disposed=0;
    const delayed={type:blob.type,size:blob.size,arrayBuffer:()=>gate.promise};
    const promise=collectExportThumbnails([descriptor()],{signal:abort.signal,createManager:()=>({request:async()=>({status:'ready',blob:delayed}),dispose(){disposed++;}})});
    await tick();abort.controller.abort();gate.resolve(await blob.arrayBuffer());await assert.rejects(promise,{name:'AbortError'});
    assert.equal(disposed,1);assert.equal(abort.listeners.size,0);
    disposed=0;
    await assert.rejects(collectExportThumbnails([descriptor()],{createManager:()=>({request:async()=>({status:'ready',blob}),dispose(){disposed++;}}),onProgress:({completed})=>{if(completed)throw new Error('progress failed');}}),/progress failed/);
    assert.equal(disposed,1);
});
