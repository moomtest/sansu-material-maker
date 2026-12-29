import test from 'node:test';
import assert from 'node:assert/strict';
import { createCanvas } from '@napi-rs/canvas';
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';
import { makeMultiImagePDF, applyWhiteMasks } from '../app/core.js';

// Use synthetic pages only: no textbook or other copyrighted content in the repo.
function vectorPdf(){
 const objects=['<< /Type /Catalog /Pages 2 0 R >>','<< /Type /Pages /Kids [3 0 R] /Count 1 >>','<< /Type /Page /Parent 2 0 R /MediaBox [0 0 200 100] /Resources << >> /Contents 4 0 R >>'];
 const stream='1 0 0 rg 0 0 100 100 re f\n';
 objects.push('<< /Length '+stream.length+' >>\nstream\n'+stream+'endstream');
 let s='%PDF-1.4\n',offsets=[0];for(const [i,obj] of objects.entries()){offsets.push(s.length);s+=(i+1)+' 0 obj\n'+obj+'\nendobj\n'}
 const xref=s.length;s+='xref\n0 5\n0000000000 65535 f \n'+offsets.slice(1).map(o=>String(o).padStart(10,'0')+' 00000 n \n').join('')+'trailer\n<< /Size 5 /Root 1 0 R >>\nstartxref\n'+xref+'\n%%EOF\n';
 return new TextEncoder().encode(s);
}
async function renderOne(doc,n){
 const p=await doc.getPage(n),viewport=p.getViewport({scale:1}),canvas=createCanvas(Math.ceil(viewport.width),Math.ceil(viewport.height)),ctx=canvas.getContext('2d');
 await p.render({canvasContext:ctx,viewport,background:'#ffffff'}).promise;return {canvas,ctx};
}
test('opens and renders arbitrary vector PDF, then whiteouts a selected region',async()=>{
 const task=getDocument({data:vectorPdf(),isEvalSupported:false});
 try{const doc=await task.promise;assert.equal(doc.numPages,1);const {canvas,ctx}=await renderOne(doc,1);assert.equal(canvas.width,200);assert.equal(canvas.height,100);
 assert.deepEqual([...ctx.getImageData(25,25,1,1).data],[255,0,0,255]);
 applyWhiteMasks(ctx,[{x:0,y:0,w:.25,h:.5}],200,100);
 assert.deepEqual([...ctx.getImageData(25,25,1,1).data],[255,255,255,255]);
 assert.deepEqual([...ctx.getImageData(75,25,1,1).data],[255,0,0,255]);
 }finally{await task.destroy()}
});
test('opens scanned-style PDF with two pages of different images',async()=>{
 const pages=['#ff0000','#0000ff'].map(color=>{const c=createCanvas(100,100),ctx=c.getContext('2d');ctx.fillStyle=color;ctx.fillRect(0,0,100,100);return {jpg:new Uint8Array(c.toBuffer('image/jpeg')),width:100,height:100}});
 const pdf=await makeMultiImagePDF(pages,100,100);const task=getDocument({data:new Uint8Array(await pdf.arrayBuffer()),isEvalSupported:false});
 try{const doc=await task.promise;assert.equal(doc.numPages,2);const a=await renderOne(doc,1),b=await renderOne(doc,2);assert.ok(a.ctx.getImageData(10,10,1,1).data[0]>240);assert.ok(b.ctx.getImageData(10,10,1,1).data[2]>240)}finally{await task.destroy()}
});
