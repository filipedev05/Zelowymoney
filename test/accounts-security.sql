begin;
insert into auth.users(id) values ('aabe0000-0000-4000-8000-000000000001'),('aabe0000-0000-4000-8000-000000000002');
select set_config('request.jwt.claim.sub','aabe0000-0000-4000-8000-000000000001',true);
set local role authenticated;
do $test$
declare today date:=(now() at time zone 'America/Sao_Paulo')::date; r public.entries%rowtype; backup jsonb; result jsonb; n integer; payload jsonb;
begin
insert into public.entries(id,user_id,description,type,amount,category,date) values('aabe0000-0000-4000-8000-000000000003',auth.uid(),'Legado temporário','income',100000,'Outros',today);
select * into r from public.entries where id='aabe0000-0000-4000-8000-000000000003';
if r.payment_status<>'settled' or r.settled_date is not null then raise exception 'Legado não preservado';end if;
insert into public.entries(id,user_id,description,type,amount,category,date,payment_status) values('aabe0000-0000-4000-8000-000000000004',auth.uid(),'Conta temporária','expense',10000,'Outros',today-1,'pending');
r:=public.set_entry_payment('aabe0000-0000-4000-8000-000000000004','settled',today,12000);
if r.amount<>10000 or r.date<>today-1 or r.settled_amount<>12000 or r.settled_date<>today or r.payment_status<>'settled' then raise exception 'Perdeu previsão ou confirmação';end if;
perform public.set_entry_payment(r.id,'settled',today,12000);
select count(*) into n from public.entries where id=r.id;if n<>1 then raise exception 'Duplicou conta';end if;
r:=public.set_entry_payment(r.id,'pending');
if r.settled_date is not null or r.settled_amount is not null or r.amount<>10000 then raise exception 'Desfazer alterou previsão';end if;
begin
 perform public.set_entry_payment(r.id,'settled',today+1,10000);
 raise exception 'Data futura aceita' using errcode='P0002';
exception when sqlstate 'P0001' then null;end;
begin
 update public.entries set settled_amount=1 where id=r.id;
 raise exception 'Campos incompletos aceitos' using errcode='P0002';
exception when check_violation then null;end;
perform public.save_recurring_expense(jsonb_build_object('id','aabe0000-0000-4000-8000-000000000005','description','Recorrente temporária','amount',5000,'category','Outros','frequency','monthly','start_date',today,'end_date',today));
perform public.generate_recurring_expenses();
select count(*) into n from public.entries where recurring_id='aabe0000-0000-4000-8000-000000000005' and payment_status='pending';
if n<>1 then raise exception 'Recorrência não ficou pendente';end if;
payload:=jsonb_build_array(jsonb_build_object('id','aabe0000-0000-4000-8000-000000000006','description','Compra temporária','type','expense','amount',1000,'category','Outros','date',today,'credit',jsonb_build_object('purchase_id','aabe0000-0000-4000-8000-000000000007','number',1,'count',1,'cash_amount',1000,'total_amount',1000,'mode','none','rate',0,'first_date',today)));
perform public.save_credit_purchase('aabe0000-0000-4000-8000-000000000007',payload);
select * into r from public.entries where id='aabe0000-0000-4000-8000-000000000006';
if r.payment_status<>'pending' then raise exception 'Nova parcela não pendente';end if;
perform public.set_entry_payment(r.id,'settled',today,1100);
begin
 perform public.save_credit_purchase('aabe0000-0000-4000-8000-000000000007',payload,true);
 raise exception 'Recalculo apagou pagamento' using errcode='P0002';
exception when sqlstate 'P0001' then null;end;
select * into r from public.entries where id='aabe0000-0000-4000-8000-000000000006';
if r.settled_amount<>1100 then raise exception 'Pagamento da parcela alterado';end if;
backup:=public.export_account_backup();if backup->>'version'<>'3' then raise exception 'Backup desatualizado';end if;
delete from public.entries where user_id=auth.uid();
result:=public.restore_account_backup(backup);if result->>'entries_added'<>'4' then raise exception 'Restauração não recuperou contas';end if;
select * into r from public.entries where id='aabe0000-0000-4000-8000-000000000006';
if r.payment_status<>'settled' or r.settled_amount<>1100 then raise exception 'Backup perdeu realização';end if;
select count(*) into n from public.entries where user_id=auth.uid() and payment_status='pending';
if n<>2 then raise exception 'Backup perdeu pendências';end if;
result:=public.restore_account_backup(backup);if result->>'entries_added'<>'0' then raise exception 'Backup duplicou';end if;
perform set_config('request.jwt.claim.sub','aabe0000-0000-4000-8000-000000000002',true);
begin
 perform public.set_entry_payment('aabe0000-0000-4000-8000-000000000004','settled',today,1);
 raise exception 'Confirmou conta alheia' using errcode='P0002';
exception when sqlstate 'P0001' then null;end;
select count(*) into n from public.entries where id='aabe0000-0000-4000-8000-000000000004';
if n<>0 then raise exception 'Leu conta alheia';end if;
end $test$;
reset role;
select 'OK: legado, previsão, confirmação, desfazer, recorrências, parcelas, backup e isolamento' as resultado;
rollback;
