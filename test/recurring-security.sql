begin;
insert into auth.users(id) values ('aacd0000-0000-4000-8000-000000000001'),('aacd0000-0000-4000-8000-000000000002');
select set_config('request.jwt.claim.sub','aacd0000-0000-4000-8000-000000000001',true);
set local role authenticated;
do $test$
declare today date:=(now() at time zone 'America/Sao_Paulo')::date; rule jsonb; r public.recurring_expenses%rowtype; result jsonb; backup jsonb; n integer;
begin
if public.recurring_due_date('2026-01-31','monthly',1)<>'2026-02-28' or public.recurring_due_date('2026-01-31','monthly',2)<>'2026-03-31' then raise exception 'Deriva mensal';end if;
if public.recurring_due_date('2024-02-29','yearly',4)<>'2028-02-29' then raise exception 'Ano bissexto';end if;
rule:=jsonb_build_object('id','aacd0000-0000-4000-8000-000000000003','description','Despesa temporária','amount',10000,'category','Assinaturas e serviços','frequency','weekly','start_date',today-14,'end_date',today,'active',true);
r:=public.save_recurring_expense(rule);
result:=public.generate_recurring_expenses();
if result->>'generated'<>'3' then raise exception 'Não gerou três vencimentos incluindo o término';end if;
result:=public.generate_recurring_expenses();if result->>'generated'<>'0' then raise exception 'Duplicou';end if;
delete from public.entries where recurring_id=r.id and recurring_date=today;
result:=public.generate_recurring_expenses();if result->>'generated'<>'0' then raise exception 'Recriou exclusão intencional';end if;
rule:=jsonb_set(rule,'{amount}','20000');perform public.save_recurring_expense(rule,true);
select count(*) into n from public.entries where recurring_id=r.id and amount=10000;if n<>2 then raise exception 'Alterou histórico';end if;
begin
 perform public.save_recurring_expense(jsonb_set(rule,'{frequency}','"monthly"'),true);
 raise exception 'Alteração indevida de frequência' using errcode='P0002';
exception when sqlstate 'P0001' then null;end;
backup:=public.export_account_backup();
if backup->>'version'<>'2' or jsonb_array_length(backup->'recurring')<>1 then raise exception 'Backup perdeu programação';end if;
delete from public.entries where recurring_id=r.id;
result:=public.restore_account_backup(backup);
if result->>'entries_added'<>'2' then raise exception 'Restauração não recuperou vínculos';end if;
result:=public.restore_account_backup(backup);if result->>'entries_added'<>'0' then raise exception 'Restauração duplicou';end if;
rule:=jsonb_build_object('id','aacd0000-0000-4000-8000-000000000004','description','Teste de pausa','amount',5000,'category','Outros','frequency','weekly','start_date',today-21,'end_date',null,'active',true);
perform public.save_recurring_expense(rule);
rule:=jsonb_set(rule,'{active}','false');perform public.save_recurring_expense(rule,true);
result:=public.generate_recurring_expenses();if result->>'generated'<>'0' then raise exception 'Gerou durante pausa';end if;
rule:=jsonb_set(rule,'{active}','true');perform public.save_recurring_expense(rule,true);
result:=public.generate_recurring_expenses();if result->>'generated'<>'1' then raise exception 'Retomada gerou vencimentos anteriores';end if;
perform set_config('request.jwt.claim.sub','aacd0000-0000-4000-8000-000000000002',true);
select count(*) into n from public.recurring_expenses where id=r.id;if n<>0 then raise exception 'Leitura entre contas';end if;
update public.recurring_expenses set amount=1 where id=r.id;get diagnostics n=row_count;if n<>0 then raise exception 'Edição entre contas';end if;
result:=public.generate_recurring_expenses();if result->>'generated'<>'0' then raise exception 'Gerou recorrência alheia';end if;
result:=public.export_account_backup();if jsonb_array_length(result->'recurring')<>0 then raise exception 'Backup expôs agenda';end if;
begin
 perform public.save_recurring_expense(rule,true);
 raise exception 'Editou agenda de outra conta' using errcode='P0002';
exception when sqlstate 'P0001' then null;end;
begin
 insert into public.entries(user_id,description,type,amount,category,date,recurring_id,recurring_date) values(auth.uid(),'Teste indevido','expense',1,'Outros',today,r.id,today);
 raise exception 'Vinculou agenda alheia' using errcode='P0002';
exception when foreign_key_violation then null;end;
end $test$;
reset role;
select 'OK: datas, geração, idempotência, exclusão, histórico, pausa, retomada, backup e isolamento' as resultado;
rollback;
