import test from 'node:test';
import assert from 'node:assert/strict';
import {validateBackup,encryptBackup,decryptBackup} from '../backup.js';
const user='aabb0000-0000-4000-8000-000000000001';
const entry={id:'aabb0000-0000-4000-8000-000000000002',description:'Salário',type:'income',amount:10000,category:'Salário',date:'2026-12-05'};
const goal={id:'aabb0000-0000-4000-8000-000000000003',title:'Viagem',kind:'saving',target_amount:50000,saved_amount:100,start_month:'2026-12',end_month:'2027-01',category:'',description_filter:''};
const backup={format:'zelowy-account-backup',version:1,user_id:user,exported_at:'2026-12-05T12:00:00Z',entries:[entry],goals:[goal]};
test('backup completo preserva registros e metas com campos permitidos',()=>{
 const result=validateBackup({...backup,entries:[{...entry,user_id:'outro'}]},user);
 assert.deepEqual(result.entries,[entry]);assert.deepEqual(result.goals,[goal]);
});
test('backup rejeita outra conta, versão incompatível, IDs repetidos e dados inválidos',()=>{
 for(const value of [{...backup,user_id:'outro'},{...backup,version:2},{...backup,entries:[entry,entry]},{...backup,goals:[{...goal,target_amount:0}]},{...backup,entries:null}])assert.throws(()=>validateBackup(value,user));
});
test('criptografia protege conteúdo, varia salt e IV e restaura exatamente o original',async()=>{
 const password='Uma senha de backup 123!';
 const first=await encryptBackup(backup,password),second=await encryptBackup(backup,password);
 assert.ok(!first.includes('Salário'));assert.ok(!first.includes(user));
 assert.notEqual(first,second);
 assert.deepEqual(await decryptBackup(first,password),backup);
 const a=JSON.parse(first),b=JSON.parse(second);
 assert.notEqual(a.salt,b.salt);assert.notEqual(a.iv,b.iv);
});
test('senha incorreta e arquivo adulterado não recuperam dados',async()=>{
 const password='Uma senha de backup 123!';
 const raw=await encryptBackup(backup,password);
 await assert.rejects(decryptBackup(raw,'Outra senha qualquer'),/senha/);
 const changed=JSON.parse(raw);changed.data=(changed.data[0]==='A'?'B':'A')+changed.data.slice(1);
 await assert.rejects(decryptBackup(JSON.stringify(changed),password),/integridade/);
});
test('limita trabalho criptográfico e recusa formatos incompatíveis',async()=>{
 await assert.rejects(encryptBackup(backup,'curta'),/10/);
 const raw=JSON.parse(await encryptBackup(backup,'Senha suficiente 123!'));
 raw.iterations=999999999;
 await assert.rejects(decryptBackup(JSON.stringify(raw),'Senha suficiente 123!'),/backup completo/);
 await assert.rejects(decryptBackup('{}','Senha suficiente 123!'));
});

test('backup v2 inclui agenda e vínculo e continua aceitando v1',()=>{
 const rule={id:'aabb0000-0000-4000-8000-000000000005',description:'Internet',amount:10000,category:'Assinaturas e serviços',frequency:'monthly',start_date:'2026-12-05',end_date:null,active:true,next_index:1};
 const row={...entry,type:'expense',category:'Assinaturas e serviços',recurring_id:rule.id,recurring_date:'2026-12-05'};
 const value={...backup,version:2,entries:[row],recurring:[rule]};
 const result=validateBackup(value,user);
 assert.equal(result.recurring.length,1);assert.equal(result.entries[0].recurring_id,rule.id);
 assert.throws(()=>validateBackup({...value,recurring:[]},user));
 assert.equal(validateBackup(backup,user).version,1);
});

test('backup v3 preserva pendências e valores efetivamente realizados',()=>{
 const entries=[{...entry,payment_status:'pending',settled_date:null,settled_amount:null},{...entry,id:'aabb0000-0000-4000-8000-000000000009',payment_status:'settled',settled_date:'2026-12-06',settled_amount:12000}];
 const result=validateBackup({...backup,version:3,entries,recurring:[]},user);
 assert.equal(result.entries[0].payment_status,'pending');assert.equal(result.entries[1].settled_amount,12000);
 assert.equal(validateBackup(backup,user).version,1);
});
