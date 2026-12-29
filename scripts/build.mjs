import {cp,rm,mkdir,readFile,writeFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
await rm('dist',{recursive:true,force:true}); await mkdir('dist');
const names=['index.html','main.js','core.js','book-index.js','style.css','manifest.webmanifest','sw.js','icon-192.png','icon-512.png'];
const hash=createHash('sha256');
for(const name of names){const bytes=await readFile('app/'+name); hash.update(bytes); await cp('app/'+name,'dist/'+name)}
const sw=await readFile('dist/sw.js','utf8');await writeFile('dist/sw.js',sw.replace('sansu-modern-v1','sansu-modern-'+hash.digest('hex').slice(0,12)));
console.log('Built '+names.length+' allowlisted files. No textbook PDFs included.');
