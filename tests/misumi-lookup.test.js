const test=require('node:test');const assert=require('node:assert/strict');
const {validateSnapshot}=require('../electron/misumiLookup');
const base={partNo:'MC07-13',price:925.4,total:1850.8,qty:2,currency:'THB',unit:'Piece',url:'https://th.misumi-ec.com/en/vona2/detail/110302209050/'};
test('accept exact public unit price only after quantity and total agree',()=>assert.equal(validateSnapshot(base,'MC07-13',2).price,925.4));
for(const [name,patch] of Object.entries({wrongPart:{partNo:'MC07-12'},staleQty:{qty:1},staleTotal:{total:925.4},pack:{unit:'Pack'},currency:{currency:'USD'},missing:{price:null},malformed:{price:Infinity},host:{url:'https://example.com/'}}))test('reject '+name,()=>assert.equal(validateSnapshot({...base,...patch},'MC07-13',2),null));
