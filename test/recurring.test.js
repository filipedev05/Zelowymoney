import test from 'node:test';
import assert from 'node:assert/strict';
import {recurringDate,validateRecurring,recurringState} from '../recurring.js';
import {validateEntry} from '../finance.js';
const id='aaee0000-0000-4000-8000-000000000001';
const rule={id,description:'Internet',amount:10000,category:'Assinaturas e serviços',frequency:'monthly',start_date:'2026-01-31',end_date:null,active:true,next_index:0};
test('mensal mantém dia de origem após mês curto',()=>{
 assert.deepEqual([0,1,2].map(i=>recurringDate(rule.start_date,'monthly',i)),['2026-01-31','2026-02-28','2026-03-31']);
});
test('anual preserva 29 de fevereiro no próximo ano bissexto',()=>{
 assert.equal(recurringDate('2024-02-29','yearly',1),'2025-02-28');
 assert.equal(recurringDate('2024-02-29','yearly',4),'2028-02-29');
 assert.equal(recurringDate('2026-12-29','weekly',1),'2027-01-05');
 assert.equal(recurringDate('9999-12-31','monthly',1),null);
});
test('validação descarta dono e rejeita campos inválidos',()=>{
 assert.deepEqual(validateRecurring({...rule,user_id:'outro'}),rule);
 for(const change of [{amount:0},{category:'Salário'},{frequency:'daily'},{start_date:'2026-02-30'},{start_date:'1999-12-31'},{end_date:'2025-01-01'},{next_index:-1}])assert.throws(()=>validateRecurring({...rule,...change}));
});
test('distingue pausa, término e vencimentos pendentes',()=>{
 assert.equal(recurringState(rule,'2026-02-01').label,'Lançamentos pendentes');
 assert.equal(recurringState({...rule,active:false},'2026-02-01').label,'Pausada');
 assert.equal(recurringState({...rule,end_date:'2026-01-31',next_index:1},'2026-02-01').label,'Concluída');
});
test('vínculo recorrente sobrevive à edição e rejeita receitas',()=>{
 const row={id:'id',description:'Internet',type:'expense',amount:10000,category:'Assinaturas e serviços',date:'2026-02-01',recurring_id:id,recurring_date:'2026-01-31'};
 assert.equal(validateEntry(row).recurring_date,'2026-01-31');
 assert.throws(()=>validateEntry({...row,type:'income'}));
 assert.throws(()=>validateEntry({...row,recurring_date:'2026-02-30'}));
});
