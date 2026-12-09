import {validateRecurring} from './recurring.js';
import {validateEntry} from './finance.js';
import {validateGoal} from './goals.js';
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export function validateBackup(value,userId) {
  if (!value || value.format!=='zelowy-account-backup' || ![1,2].includes(value.version) || value.user_id!==userId || !uuid.test(userId)) throw new Error('Backup inválido ou pertencente a outra conta. Entre na conta que criou o arquivo.');
  if (!value.exported_at || !Number.isFinite(Date.parse(value.exported_at))) throw new Error('Data do backup inválida.');
  function rows(data,validate) {
    if(!Array.isArray(data)||data.length>10000)throw new Error('Backup inválido: máximo de 10.000 registros por tipo.');
    const ids=new Set();
    return data.map(row=>{
      if(!row||!uuid.test(row.id)||ids.has(row.id))throw new Error('Backup com identificadores inválidos ou repetidos.');
      ids.add(row.id);return validate(row);
    });
  }
  const entries=rows(value.entries,validateEntry),goals=rows(value.goals,validateGoal);
  const recurring=value.version===2?rows(value.recurring,validateRecurring):[];
  const ruleIds=new Set(recurring.map(r=>r.id));
  if(entries.some(e=>e.recurring_id&&!ruleIds.has(e.recurring_id)))throw new Error('Backup sem a agenda das despesas recorrentes.');
  return {format:value.format,version:value.version,user_id:userId,exported_at:value.exported_at,entries,goals,...(value.version===2?{recurring}:{})};
}
const iterations=310000;
function bytesToBase64(bytes) {
  let text='';for(let offset=0;offset<bytes.length;offset+=8192)text+=String.fromCharCode(...bytes.subarray(offset,offset+8192));
  return btoa(text);
}
function base64ToBytes(value,max) {
  if(typeof value!=='string'||value.length>max||!/^[A-Za-z0-9+/]*={0,2}$/.test(value))throw new Error('Arquivo de backup inválido.');
  return Uint8Array.from(atob(value),c=>c.charCodeAt(0));
}
async function keyFor(password,salt,usage) {
  if(typeof password!=='string'||password.length<10||password.length>1024)throw new Error('Use uma senha de backup com 10 a 1.024 caracteres.');
  const material=await crypto.subtle.importKey('raw',new TextEncoder().encode(password),'PBKDF2',false,['deriveKey']);
  return crypto.subtle.deriveKey({name:'PBKDF2',hash:'SHA-256',salt,iterations},material,{name:'AES-GCM',length:256},false,[usage]);
}
export async function encryptBackup(backup,password) {
  const salt=crypto.getRandomValues(new Uint8Array(16)),iv=crypto.getRandomValues(new Uint8Array(12));
  const key=await keyFor(password,salt,'encrypt');
  const plain=new TextEncoder().encode(JSON.stringify(backup));
  if(plain.byteLength>7*1024*1024)throw new Error('Backup muito grande para exportar pela interface.');
  const encrypted=await crypto.subtle.encrypt({name:'AES-GCM',iv},key,plain);
  return JSON.stringify({format:'zelowy-encrypted-backup',version:1,kdf:'PBKDF2-SHA256',iterations,cipher:'AES-256-GCM',salt:bytesToBase64(salt),iv:bytesToBase64(iv),data:bytesToBase64(new Uint8Array(encrypted))});
}
export async function decryptBackup(raw,password) {
  if(typeof raw!=='string'||raw.length>10*1024*1024)throw new Error('Arquivo muito grande (máximo de 10 MB).');
  let envelope;
  try { envelope=JSON.parse(raw); } catch { throw new Error('Arquivo de backup inválido.'); }
  if(!envelope||envelope.format!=='zelowy-encrypted-backup'||envelope.version!==1||envelope.kdf!=='PBKDF2-SHA256'||envelope.iterations!==iterations||envelope.cipher!=='AES-256-GCM')throw new Error('Selecione um backup completo protegido da Zelowy Money.');
  const salt=base64ToBytes(envelope.salt,24),iv=base64ToBytes(envelope.iv,16),data=base64ToBytes(envelope.data,10*1024*1024);
  if(salt.length!==16||iv.length!==12||data.length<16)throw new Error('Arquivo de backup inválido.');
  const key=await keyFor(password,salt,'decrypt');
  let plain;
  try { plain=await crypto.subtle.decrypt({name:'AES-GCM',iv},key,data); }
  catch { throw new Error('Não foi possível abrir o backup. Confira a senha e a integridade do arquivo.'); }
  try { return JSON.parse(new TextDecoder().decode(plain)); }catch { throw new Error('Conteúdo do backup inválido.'); }
}
