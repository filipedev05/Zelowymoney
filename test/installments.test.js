import test from 'node:test';
import assert from 'node:assert/strict';
import {calculateInstallments,buildCreditEntries} from '../installments.js';
import {validateEntry} from '../finance.js';
const base={cashAmount:10000,count:3,firstDate:'2026-12-31'};
test('divide centavos sem duplicar o total e preserva dia de vencimento',()=>{
 const p=calculateInstallments(base);
 assert.deepEqual(p.amounts,[3333,3333,3334]);
 assert.deepEqual(p.dates,['2026-12-31','2027-01-31','2027-02-28']);
 assert.equal(p.amounts.reduce((a,b)=>a+b,0),10000);
});
test('juros mensais Price e valor final informado pela loja',()=>{
 const p=calculateInstallments({...base,cashAmount:100000,count:12,mode:'rate',rate:2});
 assert.equal(p.total,113472);assert.equal(p.interest,13472);
 const q=calculateInstallments({...base,mode:'total',finalAmount:12000});
 assert.deepEqual(q.amounts,[4000,4000,4000]);assert.equal(q.interest,2000);
});
test('ano bissexto e retorno ao dia original',()=>{
 const p=calculateInstallments({...base,firstDate:'2028-01-31'});
 assert.deepEqual(p.dates,['2028-01-31','2028-02-29','2028-03-31']);
});
test('rejeita valores, taxas, datas e quantidades inválidas',()=>{
 for(const changes of [{cashAmount:0},{count:0},{count:61},{count:1.5},{firstDate:'2026-02-30'},{mode:'rate',rate:-1},{mode:'rate',rate:101},{mode:'total',finalAmount:9999}])assert.throws(()=>calculateInstallments({...base,...changes}));
});
test('valida parcelas e rejeita alteração incoerente de valor',()=>{
 const rows=buildCreditEntries(calculateInstallments(base),{purchaseId:'11111111-1111-4111-8111-111111111111',description:'Compra',category:'Outros'},()=> '22222222-2222-4222-8222-222222222222');
 for(const row of rows)assert.equal(validateEntry(row).credit.count,3);
 assert.throws(()=>validateEntry({...rows[0],amount:1}));
});
