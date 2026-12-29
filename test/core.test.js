import test from 'node:test';import assert from 'node:assert/strict';
import {clamp,rectFromPoints,paperLayout,makeImagePDF} from '../app/core.js';import {INDEX,SIZE} from '../app/book-index.js';
test('crop in reverse direction',()=>assert.deepEqual(rectFromPoints({x:.75,y:.75},{x:.25,y:.25}),{x:.25,y:.25,w:.5,h:.5}));
test('bounds',()=>{assert.equal(clamp(-1,0,1),0);assert.equal(clamp(2,0,1),1)});
test('paper sizes and grid',()=>{assert.deepEqual(paperLayout('A3','l',1),{w:420,h:297,n:1,cols:1,rows:1,m:8,g:3});assert.equal(paperLayout('A4','p',6).rows,3);assert.equal(paperLayout('B4','p',12).cols,3)});
test('all 178 page ranges inside source PDF',()=>{assert.equal(INDEX.length,178);for(const [o,l] of INDEX){assert.ok(o>=0&&l>0&&o+l<=SIZE)}});
test('PDF xref and A4 dimensions',async()=>{const b=makeImagePDF(Uint8Array.of(255,216,255,217),2,2,210,297);const s=Buffer.from(await b.arrayBuffer()).toString('latin1');assert.match(s,/MediaBox \[0 0 595\.276 841\.890\]/);const x=Number(s.match(/startxref\n(\d+)/)[1]);assert.equal(s.slice(x,x+4),'xref');for(const [i,m] of [...s.matchAll(/(\d{10}) 00000 n /g)].entries())assert.equal(s.slice(+m[1],+m[1]+7),`${i+1} 0 obj`)});
import {planSheets,makeMultiImagePDF} from '../app/core.js';
test('batch repeats each cut on a separate sheet',()=>assert.deepEqual(planSheets(3,2,1,true,false),[[0,0],[1,1],[2,2]]));
test('mixed batch includes every cut without duplication',()=>assert.deepEqual(planSheets(5,2,0,true,true),[[0,1],[2,3],[4]]));
test('single selection and legacy mixed mode',()=>{assert.deepEqual(planSheets(3,2,1,false,false),[[1,1]]);assert.deepEqual(planSheets(2,4,0,false,true),[[0,1,0,1]]);assert.deepEqual(planSheets(0,6,0,true,true),[])});
test('multi-page PDF page tree and all xref offsets',async()=>{const b=makeMultiImagePDF(Array.from({length:3},()=>({jpg:Uint8Array.of(255,216,255,217),width:2,height:2})),210,297);const s=Buffer.from(await b.arrayBuffer()).toString('latin1');assert.match(s,/\/Kids \[3 0 R 6 0 R 9 0 R\] \/Count 3/);assert.equal([...s.matchAll(/\/Type \/Page \/Parent/g)].length,3);const x=Number(s.match(/startxref\n(\d+)/)[1]);assert.equal(s.slice(x,x+4),'xref');for(const [i,m] of [...s.matchAll(/(\d{10}) 00000 n /g)].entries())assert.ok(s.slice(+m[1]).startsWith((i+1)+' 0 obj\n'))});

import {maskPixelRect,applyWhiteMasks} from '../app/core.js';
test('white mask covers fractional pixels and clips to original',()=>{
  assert.deepEqual(maskPixelRect({x:.125,y:.25,w:.5,h:.5},10,10),{x:1,y:2,w:6,h:6});
  assert.deepEqual(maskPixelRect({x:-.2,y:.8,w:.7,h:.5},100,100),{x:0,y:80,w:50,h:20});
});
test('multiple white masks are opaque and leave unselected area alone',()=>{
  const calls=[],ctx={save(){},restore(){},fillRect(...args){calls.push([this.fillStyle,this.globalAlpha,this.globalCompositeOperation,...args])}};
  applyWhiteMasks(ctx,[{x:0,y:0,w:.25,h:.25},{x:.5,y:.5,w:.5,h:.5}],100,100);
  assert.deepEqual(calls,[['#ffffff',1,'source-over',0,0,25,25],['#ffffff',1,'source-over',50,50,50,50]]);
});
