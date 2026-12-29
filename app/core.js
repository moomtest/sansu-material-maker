export function clamp(v,min,max){return Math.max(min,Math.min(max,v))}
export function rectFromPoints(a,b){return {x:Math.min(a.x,b.x),y:Math.min(a.y,b.y),w:Math.abs(a.x-b.x),h:Math.abs(a.y-b.y)}}
export function paperLayout(paper,orient,n){
 let [w,h]=({A4:[210,297],A3:[297,420],B4:[257,364],B5:[182,257]})[paper];
 if(orient==='l')[w,h]=[h,w];
 const cols=n===1?1:n===2?(w>h?2:1):n===12?3:2;
 return {w,h,n,cols,rows:Math.ceil(n/cols),m:8,g:3};
}
export function makeImagePDF(jpg,width,height,w,h){
  const enc=new TextEncoder(), chunks=[], offsets=[0]; let pos=0;
  function put(v){ if(typeof v==='string')v=enc.encode(v); chunks.push(v); pos+=v.length }
  function obj(n,s){ offsets[n]=pos; put(n+' 0 obj\n'); put(s); put('\nendobj\n') }
  const pw=(w*72/25.4).toFixed(3), ph=(h*72/25.4).toFixed(3); put('%PDF-1.4\n');
  obj(1,'<< /Type /Catalog /Pages 2 0 R >>');
  obj(2,'<< /Type /Pages /Kids [3 0 R] /Count 1 >>');
  obj(3,`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${pw} ${ph}] /Resources << /XObject << /Im0 4 0 R >> >> /Contents 5 0 R >>`);
  offsets[4]=pos; put(`4 0 obj\n<< /Type /XObject /Subtype /Image /Width ${width} /Height ${height} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${jpg.length} >>\nstream\n`); put(jpg); put('\nendstream\nendobj\n');
  const s=`q\n${pw} 0 0 ${ph} 0 0 cm\n/Im0 Do\nQ\n`; obj(5,`<< /Length ${enc.encode(s).length} >>\nstream\n${s}endstream`);
  const xref=pos; put('xref\n0 6\n0000000000 65535 f \n'); for(let i=1;i<=5;i++)put(String(offsets[i]).padStart(10,'0')+' 00000 n \n'); put(`trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`);
  return new Blob(chunks,{type:'application/pdf'});
}
