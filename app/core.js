export function clamp(v,min,max){return Math.max(min,Math.min(max,v))}
export function rectFromPoints(a,b){return {x:Math.min(a.x,b.x),y:Math.min(a.y,b.y),w:Math.abs(a.x-b.x),h:Math.abs(a.y-b.y)}}
export function paperLayout(paper,orient,n){
 let [w,h]=({A4:[210,297],A3:[297,420],B4:[257,364],B5:[182,257]})[paper];
 if(orient==='l')[w,h]=[h,w];
 const cols=n===1?1:n===2?(w>h?2:1):n===12?3:2;
 return {w,h,n,cols,rows:Math.ceil(n/cols),m:8,g:3};
}
// Each row is an output sheet; numbers identify cuts, null/omitted cells are empty.
export function planSheets(count,n,active,batch,mixed){
  if(!count)return [];
  if(!mixed)return (batch?Array.from({length:count},(_,i)=>i):[active]).map(i=>Array(n).fill(i));
  if(!batch)return [Array.from({length:n},(_,i)=>i%count)];
  return Array.from({length:Math.ceil(count/n)},(_,p)=>Array.from({length:Math.min(n,count-p*n)},(_,i)=>p*n+i));
}
export function makeImagePDF(jpg,width,height,w,h){
 return makeMultiImagePDF([{jpg,width,height}],w,h);
}
export function makeMultiImagePDF(pages,w,h){
  if(!pages.length)throw new Error('出力するページがありません');
  const enc=new TextEncoder(), chunks=[], offsets=[0]; let pos=0;
  function put(v){if(typeof v==='string')v=enc.encode(v);chunks.push(v);pos+=v.length}
  function obj(n,s){offsets[n]=pos;put(n+' 0 obj\n');put(s);put('\nendobj\n')}
  const pw=(w*72/25.4).toFixed(3),ph=(h*72/25.4).toFixed(3);
  put('%PDF-1.4\n');
  obj(1,'<< /Type /Catalog /Pages 2 0 R >>');
  obj(2,`<< /Type /Pages /Kids [${pages.map((_,i)=>3+3*i+' 0 R').join(' ')}] /Count ${pages.length} >>`);
  pages.forEach(({jpg,width,height},i)=>{
    const pn=3+3*i,im=pn+1,ct=pn+2;
    obj(pn,`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${pw} ${ph}] /Resources << /XObject << /Im0 ${im} 0 R >> >> /Contents ${ct} 0 R >>`);
    offsets[im]=pos;put(`${im} 0 obj\n<< /Type /XObject /Subtype /Image /Width ${width} /Height ${height} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${jpg.length} >>\nstream\n`);put(jpg);put('\nendstream\nendobj\n');
    const s=`q\n${pw} 0 0 ${ph} 0 0 cm\n/Im0 Do\nQ\n`; obj(ct,`<< /Length ${enc.encode(s).length} >>\nstream\n${s}endstream`);
  });
  const xref=pos,total=3+3*pages.length;
  put(`xref\n0 ${total}\n0000000000 65535 f \n`);
  for(let i=1;i<total;i++)put(String(offsets[i]).padStart(10,'0')+' 00000 n \n');
  put(`trailer\n<< /Size ${total} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`);
  return new Blob(chunks,{type:'application/pdf'});
}

// Normalized rectangles are flattened into opaque white pixels before export.
export function maskPixelRect(r,w,h){
  const x=clamp(Math.floor(r.x*w),0,w),y=clamp(Math.floor(r.y*h),0,h);
  const right=clamp(Math.ceil((r.x+r.w)*w),0,w),bottom=clamp(Math.ceil((r.y+r.h)*h),0,h);
  return {x,y,w:Math.max(0,right-x),h:Math.max(0,bottom-y)};
}
export function applyWhiteMasks(ctx,rects,w,h){
  ctx.save();ctx.globalAlpha=1;ctx.globalCompositeOperation='source-over';ctx.fillStyle='#ffffff';
  for(const r of rects){const p=maskPixelRect(r,w,h);if(p.w&&p.h)ctx.fillRect(p.x,p.y,p.w,p.h)}
  ctx.restore();
}
