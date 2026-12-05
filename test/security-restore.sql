begin;
insert into auth.users(id) values ('f5bb0000-0000-4000-8000-000000000001'),('f5bb0000-0000-4000-8000-000000000002');
select set_config('request.jwt.claim.sub','f5bb0000-0000-4000-8000-000000000001',true);
set local role authenticated;
do $test$
declare backup jsonb; result jsonb; n integer; saved_card jsonb; payload jsonb;
begin
insert into public.entries(id,user_id,description,type,amount,category,date) values ('f5bb0000-0000-4000-8000-000000000003',auth.uid(),'Teste temporário','income',1000,'Outros','2026-12-05');
insert into public.goals(id,user_id,title,kind,target_amount,saved_amount,start_month,end_month,category,description_filter) values ('f5bb0000-0000-4000-8000-000000000004',auth.uid(),'Meta temporária','saving',5000,0,'2026-12','2026-12','','');
update public.entries set amount=2000 where id='f5bb0000-0000-4000-8000-000000000003';
get diagnostics n=row_count; if n<>1 then raise exception 'Edição própria falhou';end if;
update public.goals set saved_amount=100 where id='f5bb0000-0000-4000-8000-000000000004';
get diagnostics n=row_count; if n<>1 then raise exception 'Edição de meta falhou';end if;
backup:=public.export_account_backup();
if jsonb_array_length(backup->'entries')<>1 or jsonb_array_length(backup->'goals')<>1 then raise exception 'Exportação incorreta';end if;
delete from public.entries where id='f5bb0000-0000-4000-8000-000000000003';
delete from public.goals where id='f5bb0000-0000-4000-8000-000000000004';
result:=public.restore_account_backup(backup);
if result->>'entries_added'<>'1' or result->>'goals_added'<>'1' then raise exception 'Restauração falhou';end if;
result:=public.restore_account_backup(backup);
if result->>'entries_added'<>'0' or result->>'goals_added'<>'0' then raise exception 'Duplicação';end if;
delete from public.entries where id='f5bb0000-0000-4000-8000-000000000003';
begin
 perform public.restore_account_backup(jsonb_set(backup,'{goals,0,title}','""'));
 raise exception 'Backup inválido aceito' using errcode='P0002';
exception when check_violation then null; end;
select count(*) into n from public.entries where id='f5bb0000-0000-4000-8000-000000000003';
if n<>0 then raise exception 'Restauração parcial';end if;
perform public.restore_account_backup(backup);
begin
 update public.entries set user_id='f5bb0000-0000-4000-8000-000000000002' where id='f5bb0000-0000-4000-8000-000000000003';
 raise exception 'Transferência indevida' using errcode='P0002';
exception when insufficient_privilege then null; end;
payload:='[{"id":"f5bb0000-0000-4000-8000-000000000005","description":"Compra temporária","type":"expense","amount":1000,"category":"Outros","date":"2026-12-05","credit":{"purchase_id":"f5bb0000-0000-4000-8000-000000000006","number":1,"count":1,"cash_amount":1000,"total_amount":1000,"mode":"none","rate":0,"first_date":"2026-12-05"}}]';
perform public.save_credit_purchase('f5bb0000-0000-4000-8000-000000000006',payload);
saved_card:=public.export_account_backup();
payload:=jsonb_set(jsonb_set(jsonb_set(jsonb_set(payload,'{0,id}','"f5bb0000-0000-4000-8000-000000000007"'),'{0,amount}','3000'),'{0,credit,cash_amount}','3000'),'{0,credit,total_amount}','3000');
perform public.save_credit_purchase('f5bb0000-0000-4000-8000-000000000006',payload,true);
perform public.restore_account_backup(saved_card);
select sum(amount)::integer into n from public.entries where credit->>'purchase_id'='f5bb0000-0000-4000-8000-000000000006';
if n<>3000 then raise exception 'Compra editada duplicada';end if;
perform set_config('request.jwt.claim.sub','f5bb0000-0000-4000-8000-000000000002',true);
select count(*) into n from public.entries where id='f5bb0000-0000-4000-8000-000000000003';if n<>0 then raise exception 'Leitura de outra conta';end if;
update public.entries set amount=1 where id='f5bb0000-0000-4000-8000-000000000003';get diagnostics n=row_count;if n<>0 then raise exception 'Edição de outra conta';end if;
delete from public.goals where id='f5bb0000-0000-4000-8000-000000000004';get diagnostics n=row_count;if n<>0 then raise exception 'Exclusão de outra conta';end if;
result:=public.export_account_backup();if jsonb_array_length(result->'entries')<>0 or jsonb_array_length(result->'goals')<>0 then raise exception 'Backup vazou dados';end if;
begin
 perform public.restore_account_backup(backup);
 raise exception 'Backup de outra conta aceito' using errcode='P0002';
exception when sqlstate 'P0001' then null;end;
end $test$;
reset role;
select 'OK: RLS, edição, exportação, restauração, idempotência, atomicidade e compras editadas' as resultado;
rollback;