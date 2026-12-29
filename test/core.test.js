import test from 'node:test';import assert from 'node:assert/strict';
import {clamp,rectFromPoints,paperLayout,makeImagePDF} from '../app/core.js';import {INDEX,SIZE} from '../app/book-index.js';
test('crop in reverse direction',()=>assert.deepEqual(rectFromPoints({x:.75,y:.75},{x:.25,y:.25}),{x:.25,y:.25,w:.5,h:.5}));
test('bounds',()=>{assert.equal(clamp(-1,0,1),0);assert.equal(clamp(2,0,1),1)});
test('paper sizes and grid',()=>{assert.deepEqual(paperLayout('A3','l',1),{w:420,h:297,n:1,cols:1,rows:1,m:8,g:3});assert.equal(paperLayout('A4','p',6).rows,3);assert.equal(paperLayout('B4','p',12).cols,3)});
test('all 178 page ranges inside source PDF',()=>{assert.equal(INDEX.length,178);for(const [o,l] of INDEX){assert.ok(o>=0&&l>0&&o+l<=SIZE)}});
test('PDF xref and A4 dimensions',async()=>{const b=makeImagePDF(Uint8Array.of(255,216,255,217),2,2,210,297);const s=Buffer.from(await b.arrayBuffer()).toString('latin1');assert.match(s,/MediaBox \[0 0 595\.276 841\.890\]/);const x=Number(s.match(/startxref\n(\d+)/)[1]);assert.equal(s.slice(x,x+4),'xref');for(const [i,m] of [...s.matchAll(/(\d{10}) 00000 n /g)].entries())assert.equal(s.slice(+m[1],+m[1]+7),`${i+1} 0 obj`)});
