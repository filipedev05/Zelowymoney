import {createReadStream,createWriteStream} from 'node:fs';
import {open,rm,stat,appendFile,rename} from 'node:fs/promises';
import {randomBytes,pbkdf2Sync,createCipheriv,createDecipheriv,createHash} from 'node:crypto';
import {pipeline} from 'node:stream/promises';
import {Writable} from 'node:stream';
import {pathToFileURL} from 'node:url';
const iterations=310000;
function derive(password,salt){
 if(typeof password!=='string'||password.length<16||password.length>1024)throw new Error('Senha do backup: use de 16 a 1024 caracteres.');
 return pbkdf2Sync(password,salt,iterations,32,'sha256');
}
export async function encryptFile(input,output,password){
 const temp=output+'.partial';
 let created=false;
 try{
  const salt=randomBytes(16),iv=randomBytes(12);
  const header={format:'zelowy-admin-backup',version:1,cipher:'AES-256-GCM',kdf:'PBKDF2-SHA256',iterations,salt:salt.toString('hex'),iv:iv.toString('hex')};
  const out=await open(temp,'wx',0o600);created=true;
  try{await out.writeFile(JSON.stringify(header)+'\n')}finally{await out.close()}
  const cipher=createCipheriv('aes-256-gcm',derive(password,salt),iv);
  await pipeline(createReadStream(input),cipher,createWriteStream(temp,{flags:'a'}));
  await appendFile(temp,cipher.getAuthTag());
  const expected=createHash('sha256');
  await pipeline(createReadStream(input),new Writable({write(chunk,enc,done){expected.update(chunk);done()}}));
  const actual=await verifyFile(temp,password);
  if(actual!==expected.digest('hex'))throw new Error('Verificacao do arquivo falhou.');
  // Destino exclusivo: nao substitui arquivos existentes.
  const {copyFile,constants}=await import('node:fs/promises').then(async f=>({...f,constants:(await import('node:fs')).constants}));
  await copyFile(temp,output,constants.COPYFILE_EXCL);
 }finally{if(created)await rm(temp,{force:true})}
}
async function readHeader(input){
 const handle=await open(input,'r');
 try{
  const size=(await handle.stat()).size,buffer=Buffer.alloc(1024);
  const {bytesRead}=await handle.read(buffer,0,buffer.length,0);
  const split=buffer.subarray(0,bytesRead).indexOf(10);
  if(split<0||size<=split+1+16)throw new Error('Arquivo invalido.');
  const h=JSON.parse(buffer.subarray(0,split).toString('utf8'));
  if(h.format!=='zelowy-admin-backup'||h.version!==1||h.cipher!=='AES-256-GCM'||h.kdf!=='PBKDF2-SHA256'||h.iterations!==iterations||!/^[a-f0-9]{32}$/.test(h.salt)||!/^[a-f0-9]{24}$/.test(h.iv))throw new Error('Formato invalido.');
  const tag=Buffer.alloc(16);await handle.read(tag,0,16,size-16);
  return {h,start:split+1,end:size-17,tag};
 }finally{await handle.close()}
}
async function decryptTo(input,password,sink){
 const {h,start,end,tag}=await readHeader(input);
 const decipher=createDecipheriv('aes-256-gcm',derive(password,Buffer.from(h.salt,'hex')),Buffer.from(h.iv,'hex'));
 decipher.setAuthTag(tag);
 await pipeline(createReadStream(input,{start,end}),decipher,sink);
}
export async function verifyFile(input,password){
 const hash=createHash('sha256');
 await decryptTo(input,password,new Writable({write(chunk,enc,done){hash.update(chunk);done()}}));
 return hash.digest('hex');
}
export async function decryptFile(input,output,password){
 const temp=output+'.partial';let created=false;
 try{
  const handle=await open(temp,'wx',0o600);created=true;await handle.close();
  await decryptTo(input,password,createWriteStream(temp,{flags:'w'}));
  const {copyFile}=await import('node:fs/promises'),{constants}=await import('node:fs');
  await copyFile(temp,output,constants.COPYFILE_EXCL);
 }finally{if(created)await rm(temp,{force:true})}
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 const [mode,input,output]=process.argv.slice(2),password=process.env.ZELOWY_BACKUP_PASSWORD;
 delete process.env.ZELOWY_BACKUP_PASSWORD;
 try{
  if(mode==='encrypt'&&input&&output)await encryptFile(input,output,password);
  else if(mode==='verify'&&input)await verifyFile(input,password);
  else if(mode==='decrypt'&&input&&output)await decryptFile(input,output,password);
  else throw new Error('Argumentos invalidos.');
 }catch{console.error('Falha no arquivo de backup: confira senha, espaco em disco e integridade.');process.exitCode=1}
}
