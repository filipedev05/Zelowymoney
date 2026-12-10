import test from 'node:test';
import assert from 'node:assert/strict';
import {isSettled,validatePayment,paymentSummary,filterAccounts,realizedEntries} from '../payments.js';
import {validateEntry,summarize,categoryTotals,monthlyEvolution} from '../finance.js';
import {goalProgress} from '../goals.js';
const row={id:'one',description:'Internet',type:'expense',amount:10000,category:'Assinaturas e serviços',date:'2026-12-15'};
const pending={...row,payment_status:'pending',settled_date:null,settled_amount:null};
const paid={...row,payment_status:'settled',settled_date:'2027-01-03',settled_amount:12000};
test('legado continua realizado e não ganha campos ao validar',()=>{
 assert.equal(isSettled(row),true);assert.deepEqual(validateEntry(row),row);
 assert.deepEqual(validatePayment(row),{});
});
test('valor previsto permanece distinto do realizado',()=>{
 const result=validateEntry(paid);
 assert.equal(result.amount,10000);assert.equal(result.settled_amount,12000);
 assert.equal(realizedEntries([pending,paid]).length,1);
 assert.equal(realizedEntries([paid])[0].date,'2027-01-03');
 assert.equal(realizedEntries([paid])[0].amount,12000);
});
test('resumo separa realizado, pendências e previsão do mês sem duplicar',()=>{
 const income={...row,id:'income',type:'income',amount:100000,date:'2026-12-01'};
 const receivable={...pending,id:'receivable',type:'income',amount:5000};
 const summary=paymentSummary([income,pending,receivable,paid],'2026-12','2026-12-20');
 assert.equal(summary.balance,100000);assert.equal(summary.payable,10000);assert.equal(summary.receivable,5000);assert.equal(summary.forecast,95000);
 assert.equal(summary.overdueCount,2);
 const january=paymentSummary([paid],'2027-01','2027-01-04');
 assert.equal(january.expense,12000);assert.equal(january.payable,0);
});
test('gráficos e metas usam valores realizados na data efetiva',()=>{
 assert.equal(summarize([pending,paid]).expense,12000);
 assert.equal(categoryTotals([pending,paid],'expense')[0].amount,12000);
 const months=monthlyEvolution([pending,paid],'2027-01');
 assert.equal(months.find(m=>m.month==='2026-12').expense,0);
 assert.equal(months.find(m=>m.month==='2027-01').expense,12000);
 const goal={kind:'spending',target_amount:20000,start_month:'2027-01',end_month:'2027-01',category:'',description_filter:''};
 assert.equal(goalProgress(goal,[pending,paid],'2027-01').current,12000);
});
test('filtros mostram vencidas de todos os meses e próximos vencimentos',()=>{
 const older={...pending,id:'older',date:'2026-11-30'};
 const future={...pending,id:'future',date:'2026-12-22'};
 const params={month:'2026-12',today:'2026-12-20'};
 assert.deepEqual(filterAccounts([older,future,paid],{...params,status:'overdue'}).map(e=>e.id),['older']);
 assert.deepEqual(filterAccounts([older,future,paid],{...params,status:'upcoming'}).map(e=>e.id),['future']);
 assert.equal(filterAccounts([paid],{...params,month:'2027-01',status:'settled'}).length,1);
 assert.equal(filterAccounts([pending],{...params,type:'income'}).length,0);
});
test('rejeita estado incompatível, pares incompletos e valores inválidos',()=>{
 for(const change of [{payment_status:'other'},{payment_status:'pending',settled_date:'2026-12-01',settled_amount:100},{payment_status:'settled',settled_date:'2026-12-01'},{payment_status:'settled',settled_amount:100},{payment_status:'settled',settled_date:'2026-02-30',settled_amount:100},{payment_status:'settled',settled_date:'2026-12-01',settled_amount:0}])assert.throws(()=>validateEntry({...row,...change}));
});
