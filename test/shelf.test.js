import test from 'node:test';
import assert from 'node:assert/strict';
import { IDBFactory } from 'fake-indexeddb';
import { createShelf, normalizeUnits, outlineUnits, KNOWN_UNITS } from '../app/shelf.js';
const makeFile=(name,content)=>new File([content],name,{type:'application/pdf',lastModified:123});
const meta=(id,name,file,units=[])=>({id,name,fileName:file.name,size:file.size,lastModified:file.lastModified,count:25,units});
test('multiple PDF files and distinct chapter metadata persist independently',async()=>{
 const db=new IDBFactory(),s=createShelf(db);assert.deepEqual(await s.list(),[]);
 const a=makeFile('a.pdf','first original'),b=makeFile('b.pdf','second original');
 await Promise.all([s.save(meta('book:a','学校図書 5年上',a,[{title:'小数',page:4}]),a),s.save(meta('book:b','別教科書',b,[{title:'体積',page:20}]),b)]);
 const reopened=createShelf(db),list=await reopened.list();assert.equal(list.length,2);
 assert.deepEqual(list.find(x=>x.id==='book:a').units,[{title:'小数',page:4}]);
 assert.deepEqual(list.find(x=>x.id==='book:b').units,[{title:'体積',page:20}]);
 assert.equal(await (await reopened.read('book:a')).text(),'first original');assert.equal(await (await reopened.read('book:b')).text(),'second original');
 await reopened.save({...list.find(x=>x.id==='book:a'),name:'新しい表示名',units:[{title:'小数',page:5}]});
 assert.equal((await reopened.list()).find(x=>x.id==='book:a').name,'新しい表示名');
 assert.equal(await (await reopened.read('book:a')).text(),'first original');
 await reopened.remove('book:b');assert.equal(await reopened.read('book:b'),undefined);assert.equal((await reopened.list()).length,1);
 assert.equal(await (await reopened.read('book:a')).text(),'first original');
});
test('legacy single-file registration is migrated without deleting its PDF',async()=>{
 const db=new IDBFactory(),file=makeFile('old.pdf','original PDF bytes');
 await new Promise((resolve,reject)=>{const r=db.open('sansu-local-v1',1);r.onupgradeneeded=()=>r.result.createObjectStore('books');r.onsuccess=()=>{const conn=r.result,t=conn.transaction('books','readwrite');t.objectStore('books').put(file,'textbook');t.oncomplete=()=>{conn.close();resolve()};t.onerror=reject};r.onerror=reject});
 const s=createShelf(db),list=await s.list();assert.equal(list.length,1);assert.equal(list[0].id,'textbook');
 assert.equal(await (await s.read('textbook')).text(),'original PDF bytes');
 await s.save({...list[0],name:'旧教科書',count:80,units:[{title:'単元',page:10}]});
 assert.equal((await s.list()).length,1);assert.equal(await (await s.read('textbook')).text(),'original PDF bytes');
});
test('unit starts use actual PDF pages, validation and chronological order',()=>{
 assert.deepEqual(normalizeUnits([{title:' B ',page:'8'},{title:'A',page:2},{title:'A',page:2}],10),[{title:'A',page:2},{title:'B',page:8}]);
 assert.throws(()=>normalizeUnits([{title:'X',page:11}],10));assert.throws(()=>normalizeUnits([{title:'',page:2}],10));
 assert.deepEqual(KNOWN_UNITS.find(x=>x.title==='体積'),{title:'体積',page:92});
});
test('PDF bookmark extraction handles explicit, named and nested destinations',async()=>{
 const doc={numPages:20,getOutline:async()=>[{title:'章2',dest:[9],items:[{title:'節',dest:'chapter3'}]},{title:'外部リンク',url:'https://example.invalid'},{title:'章1',dest:[{num:5,gen:0}]},{title:'無効',dest:[99]}],getDestination:async()=>[14],getPageIndex:async()=>1};
 assert.deepEqual(await outlineUnits(doc),[{title:'章1',page:2},{title:'章2',page:10},{title:'節',page:15}]);
 assert.deepEqual(await outlineUnits({...doc,getOutline:async()=>null}),[]);
});

import { detectPreset, automaticPreset, presetUnits } from '../app/shelf.js';
test('recognizes the actual grade-5 upper filename and fills all units locally',()=>{
 const id=detectPreset('C学校図書 小学校算数5年上.pdf');assert.equal(id,'gakuto5-upper');
 assert.equal(detectPreset('学校図書　算数５年上'),id);
 assert.equal(detectPreset('学校図書　理科５年上'),null);
 assert.equal(detectPreset('他社 算数5年上.pdf'),null);
 const candidate=automaticPreset(id,180);assert.equal(candidate.units.length,11);assert.deepEqual(candidate.units[0],{title:'小数と整数',page:14});
 assert.deepEqual(candidate.units.find(x=>x.title==='図形の角'),{title:'図形の角',page:134});
});
test('one confirmed first-unit page recalibrates every unit without guessing individual offsets',()=>{
 const id='gakuto5-upper',adjusted=presetUnits(id,16,180);
 assert.equal(adjusted[0].page,16);assert.equal(adjusted.find(x=>x.title==='図形の角').page,136);
 assert.equal(adjusted.at(-1).page,149);
 assert.equal(automaticPreset(id,100),null);
 assert.throws(()=>presetUnits(id,'',180));assert.throws(()=>presetUnits(id,50,150));
 assert.equal(automaticPreset('gakuto5-lower',178).units.find(x=>x.title==='体積').page,92);
});

import { preferredLower, startupRecord, shouldAutoSaveLower } from '../app/shelf.js';
test('startup prioritizes original grade-five lower scan over previously opened upper book',()=>{
 const all=[{id:'upper',name:'学校図書 5年上',size:10},{id:'lower-other',name:'学校図書 5年下',size:20},{id:'old',name:'old scan',size:123}];
 assert.equal(preferredLower(all,123).id,'old');
 assert.equal(startupRecord(all,123,'upper').id,'old');
 assert.equal(startupRecord(all.slice(0,2),123,'upper').id,'lower-other');
 assert.equal(startupRecord(all.slice(0,1),123,'upper').id,'upper');
 assert.equal(startupRecord([],123,null),null);
});
test('only grade-five lower volumes qualify for one-time automatic local registration',()=>{
 assert.equal(shouldAutoSaveLower(true,null,178),true);
 assert.equal(shouldAutoSaveLower(false,'gakuto5-lower',178),true);
 assert.equal(shouldAutoSaveLower(false,'gakuto5-lower',10),false);
 assert.equal(shouldAutoSaveLower(false,'gakuto5-upper',180),false);
 assert.equal(shouldAutoSaveLower(false,null,180),false);
});
