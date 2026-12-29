import {cp,rm,mkdir,readFile,writeFile,readdir} from 'node:fs/promises';
import {createHash} from 'node:crypto';
await rm('dist',{recursive:true,force:true}); await mkdir('dist');
const names=['index.html','main.js','core.js','shelf.js','book-index.js','style.css','manifest.webmanifest','sw.js','icon-192.png','icon-512.png'];
const hash=createHash('sha256');
hash.update(await readFile('scripts/build.mjs'));hash.update(await readFile('package-lock.json'));
for(const name of names){const bytes=await readFile('app/'+name);hash.update(bytes);await cp('app/'+name,'dist/'+name)}
const version=hash.digest('hex').slice(0,12),pdfDir='pdfjs-'+version;
const assets=['main.js','core.js','shelf.js','book-index.js','style.css'];
await mkdir('dist/'+pdfDir);
const pdfRoot='node_modules/pdfjs-dist/';
const libFiles=['legacy/build/pdf.mjs','legacy/build/pdf.worker.mjs','LICENSE'];
for(const name of libFiles)await cp(pdfRoot+name,'dist/'+pdfDir+'/'+name.split('/').at(-1));
for(const name of ['cmaps','standard_fonts','wasm','iccs'])await cp(pdfRoot+name,'dist/'+pdfDir+'/'+name,{recursive:true});
async function files(dir){const result=[];for(const file of await readdir('dist/'+dir,{withFileTypes:true})){const path=dir+'/'+file.name;if(file.isDirectory())result.push(...await files(path));else result.push('./'+path)}return result}
const libraryAssets=await files(pdfDir);
for(const name of ['index.html','main.js','sw.js']){
 let s=await readFile('dist/'+name,'utf8');
 for(const asset of assets)s=s.replaceAll('./'+asset,'./'+asset+'?v='+version);
 s=s.replaceAll('./pdfjs/','./'+pdfDir+'/');
 if(name==='sw.js')s=s.replace('sansu-modern-v1','sansu-modern-'+version).replace('/* PDFJS_ASSETS */','...'+JSON.stringify(libraryAssets));
 await writeFile('dist/'+name,s);
}
await cp('dist/index.html','dist/latest.html');
console.log('Built app and '+libraryAssets.length+' licensed PDF.js assets. No textbook PDFs included.');
