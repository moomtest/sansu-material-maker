import {cp,rm,mkdir,readFile,writeFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
await rm('dist',{recursive:true,force:true}); await mkdir('dist');
const names=['index.html','main.js','core.js','book-index.js','style.css','manifest.webmanifest','sw.js','icon-192.png','icon-512.png'];
const hash=createHash('sha256');
hash.update(await readFile('scripts/build.mjs'));
for(const name of names){const bytes=await readFile('app/'+name);hash.update(bytes);await cp('app/'+name,'dist/'+name)}
const version=hash.digest('hex').slice(0,12);
const assets=['main.js','core.js','book-index.js','style.css'];
for(const name of ['index.html','main.js','sw.js']){
 let s=await readFile('dist/'+name,'utf8');
 for(const asset of assets)s=s.replaceAll('./'+asset,'./'+asset+'?v='+version);
 if(name==='sw.js')s=s.replace('sansu-modern-v1','sansu-modern-'+version);
 await writeFile('dist/'+name,s);
}
console.log('Built '+names.length+' allowlisted files. No textbook PDFs included.');
