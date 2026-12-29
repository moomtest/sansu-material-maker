// All file and catalog access stays in IndexedDB on this device.
export const KNOWN_UNITS=[
  ['分数のたし算とひき算',2],['分数と小数・整数',20],['割合 (1)',32],['図形の面積',46],
  ['正多角形と円',72],['体積',90],['割合 (2)',108],['いろいろなグラフ',119],
  ['立体',128],['データの活用',140],['5年のまとめ',144]
].map(([title,page])=>({title,page:page+2}));
// R6 schoolbook catalogue: publisher's official grade-5 scope/sequence (printed pages).
// https://gakuto.co.jp/docs/other/pdf/sho_sansu_hayawakari_gakunen.pdf#page=43
export const UNIT_PRESETS={
  'gakuto5-upper':{label:'学校図書 5年上（令和6年度版）',entries:[
    ['小数と整数',12],['合同な図形',20],['比例',36],['平均',44],['偶数と奇数・倍数と約数',56],
    ['単位量あたりの大きさ (1)',76],['小数のかけ算',94],['小数のわり算',110],
    ['倍の計算（小数倍）',128],['図形の角',132],['単位量あたりの大きさ (2)',145]
  ]},
  'gakuto5-lower':{label:'学校図書 5年下（令和6年度版）',entries:KNOWN_UNITS.map(u=>[u.title,u.page-2])}
};
export function detectPreset(...names){
  for(const n of names){const s=String(n||'').normalize('NFKC').replace(/[\s　]/g,'');
    if(!/学校図書|学図/.test(s)||/理科|国語|社会|生活|英語/.test(s))continue;
    const m=s.match(/5年([上下])/);if(m)return m[1]==='上'?'gakuto5-upper':'gakuto5-lower';
  }
  return null;
}
// Prefer the exact original scan, then a locally registered grade-five lower volume.
export function preferredLower(records,originalSize){
  const all=Array.isArray(records)?records:[];
  return all.find(r=>r.size===originalSize)||
    all.find(r=>r.presetId==='gakuto5-lower'||detectPreset(r.fileName,r.name)==='gakuto5-lower')||null;
}
export function startupRecord(records,originalSize,lastId){
  return preferredLower(records,originalSize)||records.find(r=>r.id===lastId)||records[0]||null;
}
export function shouldAutoSaveLower(known,presetId,count){
  return !!known||(presetId==='gakuto5-lower'&&!!automaticPreset(presetId,count));
}
export function presetUnits(id,firstPage,count){
  const p=UNIT_PRESETS[id];if(!p)throw Error('教科書のひな形を選択してください。');
  const first=Number(firstPage);
  if(!Number.isInteger(first)||first<1)throw Error('最初の単元のPDFページを入力してください。');
  const offset=first-p.entries[0][1];
  return normalizeUnits(p.entries.map(([title,printed])=>({title,page:printed+offset})),count);
}
export function automaticPreset(id,count){
  if(!UNIT_PRESETS[id])return null;
  const firstPage=UNIT_PRESETS[id].entries[0][1]+2;
  try{return {id,firstPage,units:presetUnits(id,firstPage,count)}}catch{return null}
}
export function normalizeUnits(rows,count){
  const result=[];
  for(const row of rows){
    const title=String(row.title??'').trim(),raw=String(row.page??'').trim();
    if(!title&&!raw)continue;
    const page=Number(raw);
    if(!title||!Number.isInteger(page)||page<1||page>count)throw Error('単元名と1〜'+count+'のPDFページ番号を入力してください。');
    if(!result.some(x=>x.title===title&&x.page===page))result.push({title,page});
  }
  return result.sort((a,b)=>a.page-b.page);
}
export async function outlineUnits(doc,limit=150){
  const outline=await doc.getOutline(),result=[];let visited=0;
  async function walk(entries){
    for(const entry of entries||[]){
      if(visited++>=limit)return;
      if(entry.dest&&String(entry.title||'').trim()){
        try{
          const dest=typeof entry.dest==='string'?await doc.getDestination(entry.dest):entry.dest;
          const ref=dest?.[0];
          const index=Number.isInteger(ref)?ref:ref&&typeof ref==='object'?await doc.getPageIndex(ref):-1;
          if(Number.isInteger(index)&&index>=0&&index<doc.numPages)result.push({title:entry.title,page:index+1});
        }catch{} // An invalid/external bookmark must not block the other entries.
      }
      if(entry.items?.length)await walk(entry.items);
    }
  }
  await walk(outline);
  return normalizeUnits(result,doc.numPages);
}
export function defaultName(f,known=false){return known?'学校図書　5年下':(f.name||'教科書').replace(/\.pdf$/i,'')}
export function createShelf(factory=globalThis.indexedDB,dbName='sansu-local-v1'){
  const catalogKey='catalog-v2',legacyKey='textbook';
  function open(){
    return new Promise((resolve,reject)=>{
      if(!factory){reject(Error('このブラウザは端末内保存に対応していません'));return}
      const r=factory.open(dbName,1);
      r.onupgradeneeded=()=>{if(!r.result.objectStoreNames.contains('books'))r.result.createObjectStore('books')};
      r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error);r.onblocked=()=>reject(Error('別の教材メーカー画面を閉じてください'));
    })
  }
  async function tx(mode,fn){
    const db=await open();
    try{return await new Promise((resolve,reject)=>{
      const t=db.transaction('books',mode),s=t.objectStore('books');let result,innerError;
      const fail=e=>{innerError=e;try{t.abort()}catch{}};
      t.oncomplete=()=>resolve(result);t.onabort=t.onerror=()=>reject(innerError||t.error||Error('端末内保存に失敗しました'));
      try{fn(s,v=>{result=v},fail)}catch(e){fail(e)}
    })}finally{db.close()}
  }
  // Upgrade the old single-file registration without duplicating or deleting that file.
  function list(){return tx('readwrite',(s,done)=>{
    const r=s.get(catalogKey);r.onsuccess=()=>{
      if(Array.isArray(r.result)){done(r.result);return}
      const old=s.get(legacyKey);old.onsuccess=()=>{
        const f=old.result;
        const all=f&&typeof f.size==='number'?[{id:legacyKey,name:defaultName(f),fileName:f.name||'教科書.pdf',size:f.size,lastModified:f.lastModified||0,count:0,units:null}]:[];
        s.put(all,catalogKey);done(all)
      }
    }
  })}
  function read(id){return tx('readonly',(s,done)=>{const r=s.get(id);r.onsuccess=()=>done(r.result)})}
  function save(record,f=null){return tx('readwrite',(s,done,fail)=>{
    const r=s.get(catalogKey);r.onsuccess=()=>{
      const all=Array.isArray(r.result)?r.result:[],index=all.findIndex(x=>x.id===record.id);
      if(f&&index!==-1){fail(Error('同じIDの教科書が存在します'));return}
      if(!f&&index===-1){fail(Error('登録が見つかりません。もう一度PDFを登録してください'));return}
      if(f)s.put(f,record.id);
      if(index===-1)all.push(record);else all[index]=record;
      s.put(all,catalogKey);done(all)
    }
  })}
  function remove(id){return tx('readwrite',(s,done)=>{
    const r=s.get(catalogKey);r.onsuccess=()=>{const all=(r.result||[]).filter(x=>x.id!==id);s.delete(id);s.put(all,catalogKey);done(all)}
  })}
  return {list,read,save,remove}
}
