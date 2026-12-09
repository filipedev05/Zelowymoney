import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,writeFile,readFile,rm,readdir} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {encryptFile,decryptFile,verifyFile} from '../scripts/windows-backup/crypto.mjs';
test('backup administrativo: criptografia, verificacao e restauracao de arquivo',async()=>{
 const dir=await mkdtemp(join(tmpdir(),'zelowy-admin-'));
 try{
  const input=join(dir,'input.zip'),out=join(dir,'out.zmb'),restored=join(dir,'restored.zip');
  const content=Buffer.from('Exemplo sensivel de dados financeiros. '.repeat(10000));
  await writeFile(input,content);
  await encryptFile(input,out,'senha de backup muito forte 123!');
  const encrypted=await readFile(out);assert.ok(!encrypted.includes(Buffer.from('financeiros')));
  await verifyFile(out,'senha de backup muito forte 123!');
  await decryptFile(out,restored,'senha de backup muito forte 123!');
  assert.deepEqual(await readFile(restored),content);
  await assert.rejects(encryptFile(input,out,'senha de backup muito forte 123!'));
  assert.deepEqual(await readFile(out),encrypted);
 }finally{await rm(dir,{recursive:true,force:true})}
});
test('arquivo adulterado e senha errada nao publicam ZIP decifrado',async()=>{
 const dir=await mkdtemp(join(tmpdir(),'zelowy-admin-'));
 try{
  const input=join(dir,'i'),out=join(dir,'o'),restored=join(dir,'r');
  await writeFile(input,'segredo de teste');
  await encryptFile(input,out,'senha de backup muito forte 123!');
  await assert.rejects(decryptFile(out,restored,'outra senha com tamanho valido'));
  assert.ok(!(await readdir(dir)).includes('r'));
  const bytes=await readFile(out);bytes[bytes.length-20]^=1;await writeFile(out,bytes);
  await assert.rejects(verifyFile(out,'senha de backup muito forte 123!'));
  await assert.rejects(decryptFile(out,restored,'senha de backup muito forte 123!'));
  assert.ok(!(await readdir(dir)).some(x=>x.endsWith('.partial')));
 }finally{await rm(dir,{recursive:true,force:true})}
});
