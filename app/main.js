
import { createShelf, defaultName, KNOWN_UNITS, normalizeUnits, outlineUnits, UNIT_PRESETS, detectPreset, automaticPreset, presetUnits, preferredLower, startupRecord, shouldAutoSaveLower } from "./shelf.js";
import { INDEX, SIZE, HEAD } from "./book-index.js";
import { clamp, paperLayout, rectFromPoints, planSheets, makeMultiImagePDF, applyWhiteMasks } from "./core.js";
const $=id=>document.getElementById(id), page=$('page'), stage=$('stage'), sel=$('selection'), out=$('out'), boxLabel=$('boxLabel'), viewport=$('viewport');
let selectionVersion=0;
let previewSheet=0;
let file=null,cur=1,box=null,gesture=null,items=[],active=0,token=0,mode='crop',latestURL=null,ready=false;
let book=null,opening=null,renderTask=null;
let catalog=[],shelfBusy=false;
const shelf=createShelf();
function status(s){$('status').textContent=s}

function clearBox(){box=null;$('add').disabled=$('addMasked').disabled=true;sel.style.display='none';boxLabel.style.display='none'}
function showBox(){
  if(!box)return;
  $('add').disabled=$('addMasked').disabled=box.w<.005||box.h<.005;
  Object.assign(sel.style,{display:'block',left:box.x*100+'%',top:box.y*100+'%',width:box.w*100+'%',height:box.h*100+'%'});
  const pxW=Math.round(box.w*page.width), pxH=Math.round(box.h*page.height);
  boxLabel.textContent=pxW+'×'+pxH;
  boxLabel.style.display='block';
  boxLabel.style.left=''; boxLabel.style.top='';
}
function setMode(next){
  gesture=null; mode=next;
  ['cropMode','fingerMode','panMode'].forEach((id,i)=>{
    const on=mode===['crop','finger','pan'][i]; $(id).classList.toggle('active',on); $(id).setAttribute('aria-pressed',String(on));
  });
  stage.style.touchAction=mode==='pan'?'auto':'none';
  $('modehint').textContent=mode==='crop'?'Pencilで囲む・指でスクロール':mode==='finger'?'Pencilでも指でも囲めます。スクロールは「移動のみ」へ。':'指で紙面をスクロールできます。';
}
$('cropMode').onclick=()=>setMode('crop');
$('fingerMode').onclick=()=>setMode('finger');
$('panMode').onclick=()=>setMode('pan');
const pdfjsBase=new URL('./pdfjs/',import.meta.url);
let pdfjsPromise;
async function pdfLibrary(){
  if(!pdfjsPromise)pdfjsPromise=import(new URL('pdf.mjs',pdfjsBase).href).then(lib=>{
    lib.GlobalWorkerOptions.workerSrc=new URL('pdf.worker.mjs',pdfjsBase).href;return lib;
  }).catch(e=>{pdfjsPromise=null;throw e});
  return pdfjsPromise;
}
function stopRendering(){if(renderTask){renderTask.cancel();renderTask=null}}
function pageNumber(i){return book?.known&&i>2?i-2:i}
function fillUnits(){
  const el=$('unit');el.replaceChildren(new Option('単元を選択',''));
  for(const u of book?.units||[])el.append(new Option(u.title+'（PDF '+u.page+'）',String(u.page)));
  $('unitLabel').hidden=!book?.units?.length;el.disabled=!book?.units?.length;
  $('unitPresetHint').hidden=!book?.presetPending;
}
function renderShelf(){
  const sel=$('savedBooks');sel.replaceChildren(new Option(catalog.length?'登録済みから選択':'登録済みの教科書はありません',''));
  for(const r of catalog)sel.append(new Option(r.name+(r.count?'（'+r.count+'ページ）':''),r.id));
  sel.value=book?.recordId||'';sel.disabled=!catalog.length||shelfBusy;
  const lower=preferredLower(catalog,SIZE),currentLower=!!book&&(book.known||book.presetId==='gakuto5-lower');
  $('quickLower').disabled=!!(currentLower&&book.recordId)||!!book?.autoSaving;
  $('quickLower').textContent=book?.autoSaving?'5年下を端末に保存中…':currentLower&&book.recordId?'学校図書 5年下を表示中':lower?'学校図書 5年下を開く':'学校図書 5年下のPDFを選択（初回のみ）';
}
function setBookControls(){
  const known=!!book?.known, count=book?.count||0;
  $('bookName').textContent=book?book.name+'（'+count+' PDFページ）':'PDF未選択';
  $('pageKind').textContent=known?'教科書':'PDF';$('pageTotal').textContent=count?(known?count-2:count):'—';
  $('pn').max=String(Math.max(1,known?count-2:count));
  $('cover').textContent=known?'表紙・目次':'先頭ページ';
  for(const id of ['pn','go','prev','next','cover'])$(id).disabled=!book;
  $('rememberPDF').disabled=!book||!!book.recordId||shelfBusy||!!book.autoSaving;
  $('rememberPDF').textContent=book?.recordId?'登録済み':'このPDFを本棚に登録';
  $('editBook').disabled=!book?.recordId||shelfBusy;$('forgetPDF').disabled=!book?.recordId||shelfBusy;
  fillUnits();renderShelf();
}
async function openBook(f,{resume=null,record=null}={}){
  if(!f)return;
  const selected=++selectionVersion;++token;stopRendering();ready=false;gesture=null;clearBox();
  const previous=book;book=null;file=null;setBookControls();
  if(opening){opening.destroy().catch(()=>{});opening=null}
  if(previous?.task)previous.task.destroy().catch(()=>{});
  page.width=600;page.height=300;status('PDFを読み込み中…');
  $('bookName').textContent=record?.name||f.name;
  let task=null;
  try{
    const head=Array.from(new Uint8Array(await f.slice(0,32).arrayBuffer()),v=>v.toString(16).padStart(2,'0')).join('');
    if(selected!==selectionVersion)return;
    const known=f.size===SIZE&&head===HEAD;
    let doc=null,count=INDEX.length;
    if(!known){
      const lib=await pdfLibrary();if(selected!==selectionVersion)return;
      const bytes=new Uint8Array(await f.arrayBuffer());if(selected!==selectionVersion)return;
      task=lib.getDocument({data:bytes,cMapUrl:new URL('cmaps/',pdfjsBase).href,cMapPacked:true,
        standardFontDataUrl:new URL('standard_fonts/',pdfjsBase).href,wasmUrl:new URL('wasm/',pdfjsBase).href,
        iccUrl:new URL('iccs/',pdfjsBase).href,isEvalSupported:false});
      opening=task;
      task.onPassword=(update,reason)=>{
        const password=window.prompt(reason===lib.PasswordResponses.INCORRECT_PASSWORD?'パスワードが違います。再入力してください。':'PDFのパスワードを入力してください。');
        if(password===null)task.destroy().catch(()=>{});else update(password);
      };
      doc=await task.promise;count=doc.numPages;
    }
    if(selected!==selectionVersion){if(task)await task.destroy();return}
    opening=null;file=f;
    const saved=Array.isArray(record?.units)?record.units.filter(u=>u.page>=1&&u.page<=count):[];
    const match=detectPreset(f.name,record?.name);
    const candidate=!known&&!saved.length?automaticPreset(match,count):null;
    const units=saved.length?saved:known?KNOWN_UNITS.map(u=>({...u})):candidate?.units||[];
    const source=book={known,doc,count,task,name:record?.count?record.name:defaultName(f,known),recordId:record?.id||null,units,
      presetId:record?.presetId||candidate?.id||match||(known?'gakuto5-lower':null),
      presetFirstPage:record?.presetFirstPage||candidate?.firstPage||null,presetPending:!!candidate};
    if(!known&&!saved.length){
      source.outlinePromise=outlineUnits(doc).then(result=>{if(book===source&&!source.unitsEdited&&result.length){source.units=result;source.presetPending=false;fillUnits()}return result}).catch(()=>[]);
    }
    if(record&&!record.count){
      // Complete metadata for the legacy registration without writing its PDF again.
      source.metadataPromise=(async()=>{if(source.outlinePromise)await source.outlinePromise;if(book!==source)return;
        try{catalog=await shelf.save({...record,name:source.name,count,units:source.presetPending?[]:source.units});renderShelf()}catch{}
      })();
    }
    cur=1;setBookControls();if(source.recordId)try{localStorage.setItem('sansu-last-book',source.recordId)}catch{}
    storageMessage(record?'登録済みの教科書を開きました。':'必要に応じて「このPDFを本棚に登録」を押してください。');
    if(book===source&&!source.recordId&&shouldAutoSaveLower(known,match,count)){
      source.autoSaving=true;setBookControls();storageMessage('学校図書5年下を端末内に自動保存しています…');
      void autoStoreLower(source,f);
    }
    await load(resume??(known?3:1));
  }catch(e){
    if(task)task.destroy().catch(()=>{});
    if(selected!==selectionVersion)return;
    opening=null;status('PDFを開けませんでした。破損・パスワード・ファイル形式を確認し、選び直してください。');
    $('bookName').textContent=f.name+'（読み込み失敗）';
  }
}
$('file').onchange=e=>{const f=e.target.files[0];if(f){e.target.value='';openBook(f)}};
async function load(i){
  if(!book){status('最初にPDFを選択してください。');return}
  const source=book;
  i=clamp(Math.round(i)||1,1,source.count);const t=++token;stopRendering();ready=false;gesture=null;clearBox();cur=i;status('ページを読み込み中…');
  let url=null,pdfPage=null,temp=null,task=null;
  try{
    if(source.known){
      const [off,len]=INDEX[i-1];url=URL.createObjectURL(file.slice(off,off+len,'image/jpeg'));
      const im=new Image();im.src=url;await im.decode();if(t!==token)return;
      page.width=im.naturalWidth;page.height=im.naturalHeight;page.getContext('2d').drawImage(im,0,0);
    }else{
      pdfPage=await source.doc.getPage(i);if(t!==token)return;
      const base=pdfPage.getViewport({scale:1});
      const scale=Math.min(3.5,3200/Math.max(base.width,base.height),Math.sqrt(7500000/(base.width*base.height)));
      const v=pdfPage.getViewport({scale});temp=document.createElement('canvas');
      temp.width=Math.max(1,Math.ceil(v.width));temp.height=Math.max(1,Math.ceil(v.height));
      task=pdfPage.render({canvasContext:temp.getContext('2d'),viewport:v,background:'#ffffff'});renderTask=task;
      await task.promise;if(t!==token)return;
      page.width=temp.width;page.height=temp.height;page.getContext('2d').drawImage(temp,0,0);
    }
    ready=true;try{localStorage.setItem('sansu-page',String(i));localStorage.setItem('sansu-book-key',file.name+'|'+file.size+'|'+file.lastModified);if(source.recordId)localStorage.setItem('sansu-page:'+source.recordId,String(i))}catch(e){}
    viewport.scrollTop=viewport.scrollLeft=0;cur=i;$('pn').value=source.known?Math.max(1,i-2):i;
    status(source.known?(i===1?'表紙を表示しています。':i===2?'目次を表示しています。':`教科書 ${i-2}ページ（PDF ${i}/${source.count}）を表示しています。`):`PDF ${i}/${source.count}ページを表示しています。`);
  }catch(e){if(t===token)status('ページを読み込めませんでした。別のページを選ぶか、PDFを選び直してください。')}
  finally{if(url)URL.revokeObjectURL(url);if(renderTask===task)renderTask=null;if(temp)temp.width=temp.height=1;if(pdfPage)try{pdfPage.cleanup()}catch{}}
}
$('go').onclick=()=>load(Number($('pn').value)+(book?.known?2:0));
$('pn').onkeydown=e=>{if(e.key==='Enter')$('go').click()};
$('prev').onclick=()=>load(cur-1);$('next').onclick=()=>load(cur+1);
$('cover').onclick=()=>load(book?.known&&cur===1?2:1);
$('unit').onchange=e=>{if(book&&e.target.value)load(Number(e.target.value))};
setBookControls();
$('zoom').onchange=e=>{stage.style.width=e.target.value+'%'; stage.style.maxWidth='none'; if(+e.target.value===100){viewport.scrollLeft=0;viewport.scrollTop=0}};
function point(e){const r=page.getBoundingClientRect(); return {x:clamp((e.clientX-r.left)/r.width,0,1), y:clamp((e.clientY-r.top)/r.height,0,1)}}
function cornerAt(p,b){
  const r=page.getBoundingClientRect(); let best=null, dist=22;
  for(const [x,y] of [[0,0],[1,0],[0,1],[1,1]]){
    const d=Math.hypot((p.x-b.x-x*b.w)*r.width,(p.y-b.y-y*b.h)*r.height);
    if(d<dist){dist=d;best={x,y}}
  } return best;
}
function begin(e,id,kind){
  if(!ready||mode==='pan'||gesture)return false;
  const p=point(e);
  if(mode==='crop'&&kind==='touch'){
    gesture={id,kind:'pan',cx:e.clientX,cy:e.clientY}; return true;
  }
  const prev=box&&{...box}; let corner=prev&&cornerAt(p,prev);
  if(corner){
    gesture={id,kind:'resize',prev,anchor:{x:prev.x+(1-corner.x)*prev.w,y:prev.y+(1-corner.y)*prev.h},offset:{x:prev.x+corner.x*prev.w-p.x,y:prev.y+corner.y*prev.h-p.y}};
  }else if(prev&&p.x>prev.x&&p.x<prev.x+prev.w&&p.y>prev.y&&p.y<prev.y+prev.h){
    gesture={id,kind:'move',prev,start:p};
  }else{
    gesture={id,kind:'draw',prev,anchor:p,offset:{x:0,y:0}}; box={x:p.x,y:p.y,w:0,h:0}; showBox();
  } return true;
}
function move(e,id){
  const g=gesture; if(!g||g.id!==id)return;
  if(g.kind==='pan'){
    const dx=g.cx-e.clientX, dy=g.cy-e.clientY, old=viewport.scrollTop;
    viewport.scrollLeft+=dx; viewport.scrollTop+=dy;
    const remaining=dy-(viewport.scrollTop-old); if(Math.abs(remaining)>0.1)window.scrollBy(0,remaining);
    g.cx=e.clientX;g.cy=e.clientY;return;
  }
  const p=point(e);
  if(g.kind==='move'){
    box={...g.prev,x:clamp(g.prev.x+p.x-g.start.x,0,1-g.prev.w),y:clamp(g.prev.y+p.y-g.start.y,0,1-g.prev.h)};
  }else{
    const x=clamp(p.x+g.offset.x,0,1),y=clamp(p.y+g.offset.y,0,1),a=g.anchor;
    box=rectFromPoints(a,{x,y});
  }
  showBox();
}
function finish(e,id,cancel=false){
  const g=gesture;if(!g||g.id!==id)return;
  if(!cancel&&g.kind!=='pan')move(e,id); gesture=null;
  if(g.kind==='pan')return;
  if(cancel||!box||box.w<.005||box.h<.005){box=g.prev;if(box)showBox();else clearBox();return;}
  status('範囲を選択しました。四隅で調整するか、教材に追加してください。');
}
if(window.PointerEvent){
  stage.addEventListener('pointerdown',e=>{
    if(e.button!==0||!begin(e,e.pointerId,e.pointerType))return;
    e.preventDefault();try{stage.setPointerCapture(e.pointerId)}catch{}
  });
  stage.addEventListener('pointermove',e=>{if(gesture?.id===e.pointerId){e.preventDefault();move(e,e.pointerId)}});
  stage.addEventListener('pointerup',e=>finish(e,e.pointerId));
  stage.addEventListener('pointercancel',e=>finish(e,e.pointerId,true));
  stage.addEventListener('lostpointercapture',e=>finish(e,e.pointerId,true));
}else{
  stage.addEventListener('touchstart',e=>{const t=[...e.changedTouches].find(t=>t.touchType==='stylus')||e.changedTouches[0];if(t&&begin(t,t.identifier,t.touchType==='stylus'?'pen':'touch'))e.preventDefault()},{passive:false});
  stage.addEventListener('touchmove',e=>{for(const t of e.changedTouches){if(gesture?.id===t.identifier){e.preventDefault();move(t,t.identifier)}}},{passive:false});
  for(const type of ['touchend','touchcancel'])stage.addEventListener(type,e=>{for(const t of e.changedTouches)finish(t,t.identifier,type==='touchcancel')});
}
stage.addEventListener('contextmenu',e=>{if(mode!=='pan')e.preventDefault()});
$('clearSel').onclick=()=>{clearBox(); status('選択を解除しました。')};
function nudge(dx,dy){ if(!box){status('先に範囲を選択してください。');return;} box.x=clamp(box.x+dx,0,1-box.w); box.y=clamp(box.y+dy,0,1-box.h); showBox(); }
function resize(dw,dh){ if(!box){status('先に範囲を選択してください。');return;} const cx=box.x+box.w/2, cy=box.y+box.h/2; let nw=clamp(box.w+dw,0.01,1), nh=clamp(box.h+dh,0.01,1); let nx=clamp(cx-nw/2,0,1-nw), ny=clamp(cy-nh/2,0,1-nh); box={x:nx,y:ny,w:nw,h:nh}; showBox(); }
document.querySelectorAll('[data-move]').forEach(b=>b.onclick=()=>{const step=0.01; const d=b.dataset.move; if(d==='up')nudge(0,-step); if(d==='down')nudge(0,step); if(d==='left')nudge(-step,0); if(d==='right')nudge(step,0)});
document.querySelectorAll('[data-resize]').forEach(b=>b.onclick=()=>{const step=0.02; const d=b.dataset.resize; if(d==='wider')resize(step,0); if(d==='narrower')resize(-step,0); if(d==='taller')resize(0,step); if(d==='shorter')resize(0,-step)});
function cropCanvas(){
  if(!ready||!box||box.w<.005||box.h<.005){status('切り抜く範囲を囲んでください。');return}
  const c=document.createElement('canvas');
  c.width=Math.max(1,Math.round(box.w*page.width)); c.height=Math.max(1,Math.round(box.h*page.height));
  c.getContext('2d').drawImage(page,box.x*page.width,box.y*page.height,box.w*page.width,box.h*page.height,0,0,c.width,c.height);
  return c;
}
function addItem(it){items.push(it);active=items.length-1;previewSheet=sheets().length-1;refresh();clearBox();status('教材を追加しました。続けて別の範囲を選べます。')}
$('add').onclick=()=>{const c=cropCanvas();if(c)addItem({canvas:c,url:c.toDataURL('image/jpeg',.86),p:pageNumber(cur),bookName:book?.name||file?.name||''})};
$('addMasked').onclick=()=>{const c=cropCanvas();if(c)openMask({canvas:c,p:pageNumber(cur),bookName:book?.name||file?.name||''},null)};
function refresh(){
  const el=$('items'); el.replaceChildren();
  items.forEach((it,i)=>{
    const d=document.createElement('div'); d.className='thumb'+(i===active?' active':'');
    const im=document.createElement('img'); im.src=it.url; im.onclick=()=>{active=i; refresh()};
    const meta=document.createElement('div'); meta.className='meta'; meta.title=it.bookName||'';meta.innerHTML=`<span>p.${it.p}</span><span>${i+1}</span>`;
    const b=document.createElement('button'); b.textContent='削除'; b.onclick=()=>{items.splice(i,1); active=Math.max(0,Math.min(active,items.length-1)); refresh()};
    const edit=document.createElement('button');edit.className='ghost';edit.textContent='不要部分を消す';edit.onclick=()=>openMask(it,i);
    d.append(im,meta,edit,b); el.append(d);
  });
  draw();
}
$('reset').onclick=()=>{items=[]; active=0; refresh(); status('教材を全削除しました。')};
$('board').onclick=()=>{$('paper').value='A3'; $('orient').value='l'; $('n').value='1'; $('cm').value=0; $('cut').checked=false; $('mixed').checked=false; draw(); status('黒板掲示用の設定にしました。')};
$('hand').onclick=()=>{$('paper').value='A4'; $('orient').value='p'; $('n').value='6'; $('cm').value=0; $('cut').checked=true; draw(); status('児童配布用の設定にしました。')};
function config(){return paperLayout($('paper').value,$('orient').value,+$('n').value)}
function sheets(){return planSheets(items.length,+$('n').value,active,$('batch').checked,$('mixed').checked)}
function paint(c,scale,sheet,layout=config(),source=items,options={cut:$('cut').checked,gray:$('gray').checked,cm:+$('cm').value}){
  const {w,h,n,cols,rows,m,g}=layout; c.width=Math.round(w*scale); c.height=Math.round(h*scale);
  const ctx=c.getContext('2d'); ctx.fillStyle='white'; ctx.fillRect(0,0,c.width,c.height); ctx.save(); ctx.scale(c.width/w,c.height/h);
  let cw=(w-2*m-(cols-1)*g)/cols, ch=(h-2*m-(rows-1)*g)/rows, requested=Math.max(0,options.cm*10), limited=false;
  for(let i=0;i<n;i++){
    let x=m+i%cols*(cw+g), y=m+Math.floor(i/cols)*(ch+g);
    if(options.cut){ ctx.strokeStyle='#888'; ctx.lineWidth=.2; ctx.setLineDash([1.5,1.5]); ctx.strokeRect(x,y,cw,ch); ctx.setLineDash([]) }
    const it=source[sheet[i]]; if(!it)continue;
    let ratio=it.canvas.width/it.canvas.height, iw=Math.min(cw-2,(ch-2)*ratio,requested||Infinity), ih=iw/ratio;
    if(requested&&iw<requested-.1)limited=true;
    ctx.drawImage(it.canvas,x+(cw-iw)/2,y+(ch-ih)/2,iw,ih);
  }
  ctx.restore();
  if(options.gray){ const im=ctx.getImageData(0,0,c.width,c.height),d=im.data; for(let i=0;i<d.length;i+=4){ const v=Math.round(.299*d[i]+.587*d[i+1]+.114*d[i+2]); d[i]=d[i+1]=d[i+2]=v } ctx.putImageData(im,0,0) }
  return {limited,cw,ch};
}
function renderPreview(){
  const plan=sheets();previewSheet=Math.max(0,Math.min(previewSheet,plan.length-1));
  $('sheetLabel').textContent=plan.length?`${previewSheet+1} / ${plan.length} ページ`:'0 / 0 ページ';
  $('prevSheet').disabled=previewSheet===0;$('nextSheet').disabled=previewSheet>=plan.length-1;
  const indices=[...new Set(plan[previewSheet]||[])];
  const target=$('editTarget'),prev=target.value;target.replaceChildren();
  for(const i of indices){const opt=document.createElement('option');opt.value=i;opt.textContent=`教材 ${i+1}（p.${items[i].p}）`;target.append(opt)}
  if(prev!==''&&indices.includes(Number(prev)))target.value=prev;
  $('previewEdit').hidden=!indices.length;target.hidden=indices.length<2;
  return paint(out,2.8,plan[previewSheet]||[]);
}
$('prevSheet').onclick=()=>{previewSheet--;renderPreview()};
$('nextSheet').onclick=()=>{previewSheet++;renderPreview()};
function draw(){
  const a=config(),plan=sheets(),r=renderPreview(),people=Math.max(0,+$('students').value)+Math.max(0,+$('spares').value);
  $('copies').textContent=$('mixed').checked?'混合配置：枚数は手動指定':`各ページ ${Math.ceil(people/a.n)} 枚印刷（${a.n}面）`;
  $('layoutInfo').textContent=`教材 ${items.length}点｜PDF ${plan.length}ページ｜1枠 約 ${(r.cw/10).toFixed(1)} × ${(r.ch/10).toFixed(1)} cm`+(r.limited?'｜表示中のページは指定幅より縮小されています':'')+(!$('batch').checked&&$('mixed').checked&&items.length>a.n?'｜全図を出力するには「すべての図をPDFにまとめる」をオンにしてください。':'');
  ['pdf','share','print'].forEach(id=>$(id).disabled=!items.length);
}
['paper','orient','n','cm','cut','gray','mixed','batch','students','spares'].forEach(id=>$(id).addEventListener('input',()=>{previewSheet=0;draw()}));
async function makePDF(version){
  const layout=config(),{w,h}=layout,plan=sheets(),source=items.slice(),options={cut:$('cut').checked,gray:$('gray').checked,cm:+$('cm').value},pages=[];
  const c=document.createElement('canvas');
  try{
    for(let i=0;i<plan.length;i++){
      if(version!==exportVersion)throw Error('設定が変更されました');
      message(`PDFを作成中…（${i+1}/${plan.length}ページ）`);
      paint(c,Math.min(240/25.4,Math.sqrt(8000000/(w*h))),plan[i],layout,source,options);
      const blob=await new Promise(r=>c.toBlob(r,'image/jpeg',.94));if(!blob)throw Error('PDF画像を生成できません');
      pages.push({jpg:new Uint8Array(await blob.arrayBuffer()),width:c.width,height:c.height});
    }
    return makeMultiImagePDF(pages,w,h);
  }finally{c.width=c.height=1}
}
let prepared=null, preparing=false, exportVersion=0;
function message(t){$('exportStatus').textContent=t}
function invalidate(){exportVersion++;prepared=null;if(latestURL){URL.revokeObjectURL(latestURL);latestURL=null} $('download').hidden=true;$('saveLink').hidden=true;$('imageFallback').hidden=true;$('share').disabled=true;message(items.length?'①でPDFを準備してください。':'')}
const oldDraw=draw; draw=function(){oldDraw();invalidate()};

$('pdf').onclick=async()=>{
 if(preparing||!items.length)return; preparing=true;const v=exportVersion;$('pdf').disabled=true;message('PDFを作成中…');
 try{const count=sheets().length; const blob=await makePDF(v);if(v!==exportVersion)return; const name=`算数教材_${$('paper').value}_${$('n').value}面_${count}ページ.pdf`;prepared={blob,name};if(latestURL)URL.revokeObjectURL(latestURL);latestURL=URL.createObjectURL(blob);const a=$('download');a.href=latestURL;a.target='_blank';a.rel='noopener';a.hidden=false;const dl=$('saveLink');dl.href=latestURL;dl.download=name;dl.hidden=false;$('share').disabled=false;message('PDF作成完了（'+count+'ページ・'+Math.round(blob.size/1024)+' KB）。②を押して「ファイルに保存」を選択してください。')}
 catch(e){if(v!==exportVersion)return;message('PDF作成エラー：'+e.message+'。下の印刷用画像を試してください。')}
 finally{preparing=false;$('pdf').disabled=!items.length}
};
$('share').onclick=()=>{
 if(!prepared){message('先に①を押してください。');return}
 try{const f=new File([prepared.blob],prepared.name,{type:'application/pdf'});if(navigator.share&&(!navigator.canShare||navigator.canShare({files:[f]}))){navigator.share({files:[f]}).then(()=>message('共有操作が終了しました。保存先を確認してください。')).catch(e=>{if(e.name!=='AbortError')message('共有できませんでした。「PDFを直接開く」または予備のダウンロードを試してください。')})}else{message('この閲覧画面はファイル共有に非対応です。「PDFを直接開く」を試してください。')}}catch(e){message('共有できません：'+e.message+'。「PDFを直接開く」を試してください。')}
};
$('print').onclick=()=>{try{const c=document.createElement('canvas');const {w,h}=config();paint(c,Math.min(180/25.4,Math.sqrt(5000000/(w*h))),sheets()[previewSheet]||[]);$('exportImage').src=c.toDataURL('image/jpeg',.95);c.width=c.height=1;$('imageFallback').hidden=false;message('印刷用画像を表示しました。画像を長押しして保存してください。画像はPDFと異なり原寸印刷は保証されません。')}catch(e){message('画像生成エラー：'+e.message)}};
// Crop editor: edits are staged until Save; the original crop is never modified.
const maskDialog=$('maskEditor'),maskCanvas=$('maskCanvas'),maskStage=$('maskStage'),maskBox=$('maskBox');
let maskSession=null,maskGesture=null,maskMode='draw';
function setMaskMode(next){
  maskGesture=null;maskBox.hidden=true;maskMode=next;
  maskStage.style.touchAction=next==='draw'?'none':'pan-x pan-y';
  for(const [id,mode] of [['maskDraw','draw'],['maskPan','pan']]){
    $(id).classList.toggle('active',next===mode);$(id).setAttribute('aria-pressed',String(next===mode));
  }
}
function renderMasks(){
  const {original,rects}=maskSession,ctx=maskCanvas.getContext('2d');
  ctx.fillStyle='white';ctx.fillRect(0,0,maskCanvas.width,maskCanvas.height);
  ctx.drawImage(original,0,0,maskCanvas.width,maskCanvas.height);
  applyWhiteMasks(ctx,rects,maskCanvas.width,maskCanvas.height);
  $('maskCount').textContent=rects.length+' か所を白塗り';
  $('maskUndo').disabled=$('maskReset').disabled=!rects.length;
}
function openMask(it,index){
  const original=it.original||it.canvas;
  maskSession={it,index,original,rects:(it.masks||[]).map(r=>({...r}))};
  const factor=Math.min(1,1600/Math.max(original.width,original.height));
  maskCanvas.width=Math.max(1,Math.round(original.width*factor));maskCanvas.height=Math.max(1,Math.round(original.height*factor));
  $('maskZoom').value='100';maskStage.style.width='100%';setMaskMode('draw');renderMasks();
  $('maskSave').textContent=index===null?'教材に追加':'変更を保存';
  maskDialog.showModal();document.body.classList.add('mask-open');
  $('maskViewport').scrollTop=$('maskViewport').scrollLeft=0;
}
function maskPoint(e){const r=maskCanvas.getBoundingClientRect();return {x:clamp((e.clientX-r.left)/r.width,0,1),y:clamp((e.clientY-r.top)/r.height,0,1)}}
maskStage.addEventListener('pointerdown',e=>{
  if(!maskSession||maskMode!=='draw'||maskGesture||e.button!==0)return;
  e.preventDefault();maskGesture={id:e.pointerId,start:maskPoint(e)};
  try{maskStage.setPointerCapture(e.pointerId)}catch{}
});
maskStage.addEventListener('pointermove',e=>{
  if(maskGesture?.id!==e.pointerId)return;
  e.preventDefault();const r=rectFromPoints(maskGesture.start,maskPoint(e));
  Object.assign(maskBox.style,{left:r.x*100+'%',top:r.y*100+'%',width:r.w*100+'%',height:r.h*100+'%'});maskBox.hidden=false;
});
function finishMask(e,cancel=false){
  if(maskGesture?.id!==e.pointerId)return;
  const r=rectFromPoints(maskGesture.start,maskPoint(e)),bounds=maskCanvas.getBoundingClientRect();
  maskGesture=null;maskBox.hidden=true;
  if(!cancel&&r.w*bounds.width>=3&&r.h*bounds.height>=3){maskSession.rects.push(r);renderMasks()}
}
maskStage.addEventListener('pointerup',e=>finishMask(e));
for(const evt of ['pointercancel','lostpointercapture'])maskStage.addEventListener(evt,e=>finishMask(e,true));
maskStage.addEventListener('contextmenu',e=>e.preventDefault());
$('maskDraw').onclick=()=>setMaskMode('draw');$('maskPan').onclick=()=>setMaskMode('pan');
$('maskZoom').onchange=e=>{maskStage.style.width=e.target.value+'%'};
$('maskUndo').onclick=()=>{maskSession.rects.pop();renderMasks()};
$('maskReset').onclick=()=>{maskSession.rects=[];renderMasks()};
$('maskCancel').onclick=()=>maskDialog.close();
maskDialog.addEventListener('close',()=>{maskSession=null;maskGesture=null;maskBox.hidden=true;document.body.classList.remove('mask-open');maskCanvas.width=maskCanvas.height=1});
$('maskSave').onclick=()=>{
  if(!maskSession)return;
  const {it,index,original,rects}=maskSession;
  try{
    let c=original;
    if(rects.length){c=document.createElement('canvas');c.width=original.width;c.height=original.height;const ctx=c.getContext('2d');ctx.drawImage(original,0,0);applyWhiteMasks(ctx,rects,c.width,c.height)}
    const edited={...it,original:rects.length?original:undefined,masks:rects,canvas:c,url:c.toDataURL('image/jpeg',.86)};
    if(index===null)addItem(edited);else{items[index]=edited;active=index;refresh();status('教材の編集を保存しました。')}
    maskDialog.close();
  }catch(e){$('maskCount').textContent='保存できませんでした。もう一度お試しください。'}
};
$('editPreview').onclick=()=>{const i=Number($('editTarget').value);if(items[i])openMask(items[i],i)};
setMode('crop'); clearBox(); draw();

// Local-only registration, no network upload.
const settingsIds=['paper','orient','n','cm','cut','gray','mixed','batch','students','spares'];
function storageMessage(t){$('storageStatus').textContent=t}
let shelfLoaded=null,editorSource=null,editorSaving=false;
function initShelf(){
  if(!shelfLoaded)shelfLoaded=shelf.list().then(all=>{catalog=all;renderShelf();return all}).catch(e=>{shelfLoaded=null;throw e});
  return shelfLoaded
}
async function autoStoreLower(source,f){
  try{
    await initShelf();
    const all=await shelf.list();
    // Reusing a prior registration preserves customized unit data and avoids a second 100+ MB copy.
    let existing=all.find(r=>r.fileName===f.name&&r.size===f.size&&r.lastModified===(f.lastModified||0));
    if(!existing&&source.known){
      for(const r of all.filter(x=>x.size===SIZE)){
        const stored=await shelf.read(r.id);if(!stored)continue;
        const head=Array.from(new Uint8Array(await stored.slice(0,32).arrayBuffer()),v=>v.toString(16).padStart(2,'0')).join('');
        if(head===HEAD){existing=r;break}
      }
    }
    if(existing){catalog=all;source.recordId=existing.id;source.name=existing.name;
      if(existing.units?.length){source.units=existing.units;source.presetPending=false}
      source.presetId=existing.presetId||source.presetId;source.presetFirstPage=existing.presetFirstPage||source.presetFirstPage;
    }else{
      if(source.outlinePromise)await source.outlinePromise;
      const id=source.known?'book:gakuto5-lower-original':'book:'+crypto.randomUUID();
      const record={id,name:'学校図書　5年下',fileName:f.name,size:f.size,lastModified:f.lastModified||0,count:source.count,
        units:source.presetPending?[]:source.units,presetId:'gakuto5-lower',presetFirstPage:source.presetFirstPage};
      try{catalog=await shelf.save(record,f);source.recordId=id;source.name=record.name}
      catch(e){
        // Another open tab may already have saved the deterministic original scan.
        const latest=await shelf.list(),same=source.known&&latest.find(r=>r.id===id);
        if(!same)throw e;catalog=latest;source.recordId=same.id;source.name=same.name;if(same.units?.length){source.units=same.units;source.presetPending=false}
      }
    }
    if(book===source){try{localStorage.setItem('sansu-last-book',source.recordId);localStorage.setItem('sansu-page:'+source.recordId,String(cur))}catch{}storageMessage('5年下を端末に保存しました。次回から自動で開きます。')}
    else renderShelf();
  }catch(e){if(book===source)storageMessage('自動保存できませんでした。PDFは表示できます。空き容量などを確認し、必要なら本棚に登録してください。')}
  finally{source.autoSaving=false;if(book===source)setBookControls();else renderShelf()}
}
$('quickLower').onclick=()=>{
  const lower=preferredLower(catalog,SIZE);
  if(lower){openSaved(lower.id);return}
  $('libraryPanel').open=true;$('file').click();
};
async function openSaved(id,resume=null){
  const request=++selectionVersion;
  try{
    const all=await shelf.list();if(request!==selectionVersion)return;catalog=all;
    const record=all.find(x=>x.id===id);if(!record)throw Error('登録済みの教科書が見つかりません');
    const saved=await shelf.read(id);if(request!==selectionVersion)return;
    if(!saved)throw Error('PDFデータが見つかりません');
    const f=saved instanceof File?saved:new File([saved],record.fileName||'教科書.pdf',{type:'application/pdf',lastModified:record.lastModified||0});
    let last=resume;try{last=Number(localStorage.getItem('sansu-page:'+id))||last}catch{}
    await openBook(f,{resume:last,record});
  }catch(e){if(request===selectionVersion){storageMessage('教科書を開けません：'+e.message);renderShelf()}}
}
$('savedBooks').onchange=e=>{if(e.target.value)openSaved(e.target.value)};
const bookDialog=$('bookEditor');
let editorPresetId=null,editorPresetFirst=null,previewToken=0,previewTask=null;
function setPresetInput(id,first=null){
  $('presetSelect').value=id||'';$('presetOffset').hidden=!UNIT_PRESETS[id];
  $('presetPreviewArea').hidden=true;++previewToken;if(previewTask){previewTask.cancel();previewTask=null}
  if(!UNIT_PRESETS[id])return;
  const [title,printed]=UNIT_PRESETS[id].entries[0];
  $('presetFirstPage').value=first??(printed+2);$('presetFirstPage').max=String(editorSource?.count||1);
  $('presetExplain').textContent='最初の単元「'+title+'」（教科書p.'+printed+'）がPDFの何ページ目か確認してください。初期値は表紙・目次など2ページ分のずれを仮定しています。';
}
function editorRows(){return [...$('unitRows').children].map(row=>({title:row.children[0].value,page:row.children[1].value}))}
$('presetSelect').onchange=e=>setPresetInput(e.target.value);
$('applyPreset').onclick=()=>{
  if(!editorSource)return;
  try{
    const id=$('presetSelect').value,first=Number($('presetFirstPage').value),units=presetUnits(id,first,editorSource.count);
    if(editorRows().some(r=>r.title.trim())&&!confirm('現在の単元一覧をこのひな形で置き換えますか？ 保存するまでは変更されません。'))return;
    $('unitRows').replaceChildren();for(const u of units)addUnitRow(u.title,u.page);
    editorPresetId=id;editorPresetFirst=first;$('bookEditStatus').textContent='単元と開始ページを反映しました。確認後に保存してください。';
  }catch(e){$('bookEditStatus').textContent=e.message}
};
$('previewPreset').onclick=async()=>{
  const source=editorSource,pn=Number($('presetFirstPage').value);if(!source||!Number.isInteger(pn)||pn<1||pn>source.count){$('bookEditStatus').textContent='有効なPDFページを入力してください。';return}
  const req=++previewToken;if(previewTask){previewTask.cancel();previewTask=null}
  $('presetPreviewArea').hidden=false;$('presetPreviewStatus').textContent='PDF '+pn+'ページを読み込み中…';const c=$('presetPreview');
  let p=null,url=null,t=null;
  try{
    if(source.known){const [off,len]=INDEX[pn-1];url=URL.createObjectURL(file.slice(off,off+len,'image/jpeg'));const im=new Image();im.src=url;await im.decode();if(req!==previewToken)return;c.width=600;c.height=Math.round(im.naturalHeight*600/im.naturalWidth);c.getContext('2d').drawImage(im,0,0,c.width,c.height)}
    else{p=await source.doc.getPage(pn);if(req!==previewToken)return;const base=p.getViewport({scale:1}),v=p.getViewport({scale:Math.min(700/base.width,900/base.height)});
      const tmp=document.createElement('canvas');tmp.width=Math.ceil(v.width);tmp.height=Math.ceil(v.height);t=p.render({canvasContext:tmp.getContext('2d'),viewport:v,background:'#fff'});previewTask=t;await t.promise;if(req!==previewToken)return;c.width=tmp.width;c.height=tmp.height;c.getContext('2d').drawImage(tmp,0,0);tmp.width=tmp.height=1;
    }
    $('presetPreviewStatus').textContent='PDF '+pn+'ページ。最初の単元の開始ページか確認してください。';
  }catch(e){if(req===previewToken)$('presetPreviewStatus').textContent='プレビューできません。本文でページを確認してください。'}
  finally{if(url)URL.revokeObjectURL(url);if(previewTask===t)previewTask=null;if(p)try{p.cleanup()}catch{}}
};
function addUnitRow(title='',page=''){
  const row=document.createElement('div');row.className='unit-row';
  const name=document.createElement('input');name.type='text';name.value=title;name.placeholder='単元名';name.setAttribute('aria-label','単元名');
  const pn=document.createElement('input');pn.type='number';pn.min='1';pn.max=String(editorSource?.count||1);pn.step='1';pn.value=String(page);pn.placeholder='ページ';pn.setAttribute('aria-label','PDFページ');
  const del=document.createElement('button');del.textContent='×';del.setAttribute('aria-label','この単元を削除');del.onclick=()=>row.remove();
  row.append(name,pn,del);$('unitRows').append(row);return name
}
async function openBookEditor(){
  if(!book||shelfBusy||editorSaving)return;const source=book;
  shelfBusy=true;setBookControls();
  try{
    await initShelf();
    if(source.outlinePromise)await source.outlinePromise;
    if(source.metadataPromise)await source.metadataPromise;
    if(book!==source)return;
    editorSource=source;$('bookTitle').value=source.name;$('unitRows').replaceChildren();
    for(const u of source.units)addUnitRow(u.title,u.page);
    editorPresetId=source.presetId;editorPresetFirst=source.presetFirstPage;setPresetInput(editorPresetId,editorPresetFirst);
    $('bookEditorTitle').textContent=source.recordId?'教科書名・単元を編集':'教科書を本棚に登録';
    $('saveBook').textContent=source.recordId?'変更を保存':'登録する';
    $('bookEditorHint').textContent=source.presetPending?'学校図書の単元を自動入力しました。PDFページは仮の値です。最初の単元を確認し、必要なら全単元に反映してください。':source.units.length?'単元名と開始ページを確認・編集できます。':'PDFにしおりがない場合は、単元名と開始ページを一度登録すると次回から選択できます。';
    $('bookEditStatus').textContent='';bookDialog.showModal();
  }catch(e){storageMessage('本棚を利用できません：'+e.message)}
  finally{shelfBusy=false;setBookControls()}
}
$('rememberPDF').onclick=openBookEditor;$('editBook').onclick=openBookEditor;
$('addUnit').onclick=()=>addUnitRow().focus();$('addCurrentUnit').onclick=()=>addUnitRow('',cur).focus();
$('cancelBook').onclick=()=>{if(!editorSaving)bookDialog.close()};
bookDialog.addEventListener('cancel',e=>{if(editorSaving)e.preventDefault()});
bookDialog.addEventListener('close',()=>{editorSource=null;++previewToken;if(previewTask){previewTask.cancel();previewTask=null}const c=$('presetPreview');c.width=c.height=1});
$('saveBook').onclick=async()=>{
  if(!editorSource||editorSaving)return;
  const source=editorSource,f=file,name=$('bookTitle').value.trim();
  if(editorPresetFirst!==null&&$('presetSelect').value===editorPresetId&&Number($('presetFirstPage').value)!==editorPresetFirst){$('bookEditStatus').textContent='開始ページを変更した場合は「全単元に反映」を押してから保存してください。';return}
  if(!name){$('bookEditStatus').textContent='教科書名を入力してください。';return}
  let units;
  try{units=normalizeUnits(editorRows(),source.count)}catch(e){$('bookEditStatus').textContent=e.message;return}
  const id=source.recordId||'book:'+crypto.randomUUID();
  const record={id,name,fileName:f.name,size:f.size,lastModified:f.lastModified||0,count:source.count,units,presetId:editorPresetId,presetFirstPage:editorPresetFirst};
  editorSaving=true;$('saveBook').disabled=$('cancelBook').disabled=true;$('bookEditStatus').textContent='端末内に保存中…';
  try{
    catalog=await shelf.save(record,source.recordId?null:f);
    if(book===source){source.recordId=id;source.name=name;source.units=units;source.unitsEdited=true;source.presetId=editorPresetId;source.presetFirstPage=editorPresetFirst;source.presetPending=false;try{localStorage.setItem('sansu-last-book',id);localStorage.setItem('sansu-page:'+id,String(cur))}catch{};setBookControls()}
    storageMessage('「'+name+'」を本棚に保存しました。');bookDialog.close();
  }catch(e){$('bookEditStatus').textContent='保存できません：'+(e.name==='QuotaExceededError'?'端末の空き容量が不足している可能性があります。':e.message)}
  finally{editorSaving=false;$('saveBook').disabled=$('cancelBook').disabled=false}
};
$('forgetPDF').onclick=async()=>{
  const source=book,id=source?.recordId;if(!id||shelfBusy)return;
  if(!confirm('「'+source.name+'」の本棚登録を解除しますか？ 元のPDFファイルや作成中の教材は削除されません。'))return;
  shelfBusy=true;setBookControls();
  try{catalog=await shelf.remove(id);if(book===source)source.recordId=null;try{if(localStorage.getItem('sansu-last-book')===id)localStorage.removeItem('sansu-last-book');localStorage.removeItem('sansu-page:'+id)}catch{};storageMessage('本棚から登録を解除しました。現在のPDFは引き続き使えます。')}
  catch(e){storageMessage('登録解除できません：'+e.message)}
  finally{shelfBusy=false;setBookControls()}
};
function saveSettings(){try{localStorage.setItem('sansu-settings',JSON.stringify(Object.fromEntries(settingsIds.map(id=>[id,$(id).type==='checkbox'?$(id).checked:$(id).value]))))}catch(e){}}
settingsIds.forEach(id=>$(id).addEventListener('input',saveSettings));
['board','hand'].forEach(id=>$(id).addEventListener('click',saveSettings));
async function restore(){
  let last=null,key=null,lastId=null;
  try{const a=JSON.parse(localStorage.getItem('sansu-settings')||'{}');for(const id of settingsIds){if(!(id in a))continue;if($(id).type==='checkbox')$(id).checked=!!a[id];else $(id).value=a[id]}
    last=Number(localStorage.getItem('sansu-page'))||null;key=localStorage.getItem('sansu-book-key');lastId=localStorage.getItem('sansu-last-book');draw()}catch(e){}
  try{
    await initShelf();if(selectionVersion)return;
    const r=startupRecord(catalog,SIZE,lastId);
    if(r){const matching=key===r.fileName+'|'+r.size+'|'+r.lastModified||(!key&&r.size===SIZE);await openSaved(r.id,matching?last:null)}
    else storageMessage('「学校図書 5年下のPDFを選択（初回のみ）」からPDFを選ぶと、自動保存します。');
  }catch(e){if(!selectionVersion)storageMessage('本棚を読み込めません。ファイルからPDFを選択してください。')}
}

restore();
if('serviceWorker' in navigator && (location.protocol==='https:'||location.hostname==='localhost'||location.hostname==='127.0.0.1')){
  navigator.serviceWorker.register('./sw.js',{updateViaCache:'none'}).then(reg=>{
    function showUpdate(){if(reg.waiting&&navigator.serviceWorker.controller)$('updateApp').hidden=false}
    showUpdate();reg.addEventListener('updatefound',()=>{reg.installing?.addEventListener('statechange',showUpdate)});
    $('updateApp').onclick=()=>{if(items.length&&!confirm('作成中の教材は更新で消えます。PDF保存済みですか？'))return;reg.waiting?.postMessage({type:'SKIP_WAITING'});};
    let reloading=false;navigator.serviceWorker.addEventListener('controllerchange',()=>{if(!$('updateApp').hidden&&!reloading){reloading=true;location.reload()}});
    reg.update().catch(()=>{});
    return navigator.serviceWorker.ready
  }).then(()=>{$('offlineStatus').textContent='オフライン利用の準備が完了しました。'}).catch(e=>{$('offlineStatus').textContent='オフライン準備ができません：'+e.message})
}else{$('offlineStatus').textContent='オフラインWebアプリとして利用するにはHTTPSで公開してください。'}
