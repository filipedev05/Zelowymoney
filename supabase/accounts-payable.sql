begin;
-- Contas a pagar/receber. O DEFAULT mantém todos os lançamentos anteriores como realizados.
alter table public.entries add column if not exists payment_status text not null default 'settled';
alter table public.entries add column if not exists settled_date date;
alter table public.entries add column if not exists settled_amount bigint;
do $constraint$ begin
 if not exists(select 1 from pg_constraint where conrelid='public.entries'::regclass and conname='entries_payment_check') then
  alter table public.entries add constraint entries_payment_check check(
   payment_status in ('pending','settled') and
   ((settled_date is null and settled_amount is null) or
    (payment_status='settled' and settled_date is not null and settled_amount is not null and settled_date between date '0001-01-01' and date '9999-12-31' and settled_amount between 1 and 9007199254740991))
  );
 end if;
end $constraint$;
create index if not exists entries_pending_due_idx on public.entries(user_id,date) where payment_status='pending';
create or replace function public.set_entry_payment(p_id uuid,p_status text,p_date date default null,p_amount bigint default null)
returns public.entries language plpgsql security invoker set search_path=public,pg_temp as $$
declare result public.entries%rowtype; owner_id uuid:=auth.uid();
begin
 if owner_id is null then raise exception 'Autenticação necessária';end if;
 if p_status is null or p_status not in ('pending','settled') then raise exception 'Situação inválida';end if;
 if p_status='settled' and (p_date is null or p_date<date '0001-01-01' or p_date>(now() at time zone 'America/Sao_Paulo')::date or p_amount is null or p_amount<1 or p_amount>9007199254740991) then raise exception 'Data ou valor realizado inválido';end if;
 select * into result from public.entries where id=p_id and user_id=owner_id for update;
 if not found then raise exception 'Registro não encontrado';end if;
 update public.entries set payment_status=p_status,settled_date=case when p_status='settled' then p_date else null end,settled_amount=case when p_status='settled' then p_amount else null end
 where id=p_id and user_id=owner_id returning * into result;
 return result;
end; $$;
revoke all on function public.set_entry_payment(uuid,text,date,bigint) from public,anon;
grant execute on function public.set_entry_payment(uuid,text,date,bigint) to authenticated;

create or replace function public.generate_recurring_expenses()
returns jsonb language plpgsql security invoker set search_path=public,pg_temp as $$
declare owner_id uuid:=auth.uid(); r public.recurring_expenses%rowtype; due date; today date:=(now() at time zone 'America/Sao_Paulo')::date; generated integer:=0; processed integer:=0; inserted integer; remaining boolean:=false;
begin
 if owner_id is null then raise exception 'Autenticação necessária'; end if;
 perform pg_advisory_xact_lock(hashtextextended(owner_id::text||'recurring-expenses',0));
 for r in select * from public.recurring_expenses where user_id=owner_id and active order by id for update loop
  due:=public.recurring_due_date(r.start_date,r.frequency,r.next_index);
  while due is not null and due<=today and (r.end_date is null or due<=r.end_date) loop
   if processed>=2000 then remaining:=true;exit;end if;
   insert into public.entries(user_id,description,type,amount,category,date,recurring_id,recurring_date,payment_status)
   values(owner_id,r.description,'expense',r.amount,r.category,due,r.id,due,'pending')
   on conflict do nothing;
   get diagnostics inserted=row_count;
   generated:=generated+inserted;processed:=processed+1;r.next_index:=r.next_index+1;
   due:=public.recurring_due_date(r.start_date,r.frequency,r.next_index);
  end loop;
  update public.recurring_expenses set next_index=r.next_index where id=r.id and user_id=owner_id;
 end loop;
 return jsonb_build_object('generated',generated,'remaining',remaining);
end; $$;



-- Parcelamento de cartão: mantém lançamentos anteriores e as políticas RLS existentes.
alter table public.entries add column if not exists credit jsonb;
create index if not exists entries_credit_purchase_idx on public.entries(user_id, ((credit->>'purchase_id'))) where credit is not null;
create or replace function public.save_credit_purchase(p_purchase_id uuid,p_entries jsonb,p_replace boolean default false)
returns setof public.entries
language plpgsql security invoker set search_path = public, pg_temp
as $$
declare v_owner uuid := auth.uid(); v_count integer; v_meta jsonb;
begin
 if v_owner is null then raise exception 'Autenticação necessária'; end if;
 if jsonb_typeof(p_entries) is distinct from 'array' then raise exception 'Parcelas inválidas'; end if;
 v_count:=jsonb_array_length(p_entries);
 if v_count<1 or v_count>60 or p_purchase_id is null then raise exception 'Parcelas inválidas'; end if;
 perform pg_advisory_xact_lock(hashtextextended(v_owner::text||p_purchase_id::text,0));
 v_meta:=p_entries->0->'credit';
 if v_meta is null or (v_meta->>'count')::integer is distinct from v_count or (v_meta->>'total_amount')::bigint<1 then raise exception 'Metadados inválidos'; end if;
 if exists(select 1 from jsonb_array_elements(p_entries) e
   where e->>'type' is distinct from 'expense' or e->'credit'->>'purchase_id' is distinct from p_purchase_id::text
   or ((e->'credit')-'number') is distinct from (v_meta-'number')
   or (e->'credit'->>'number')::integer not between 1 and v_count
   or e->>'description' is distinct from p_entries->0->>'description'
   or e->>'category' is distinct from p_entries->0->>'category')
 then raise exception 'Parcelas inconsistentes'; end if;
 if (select count(distinct (e->'credit'->>'number')::integer) from jsonb_array_elements(p_entries) e)<>v_count
 or (select sum((e->>'amount')::bigint) from jsonb_array_elements(p_entries) e)<>(v_meta->>'total_amount')::bigint
 then raise exception 'Total de parcelas inválido'; end if;
 if p_replace and exists(select 1 from public.entries where user_id=v_owner and credit->>'purchase_id'=p_purchase_id::text and payment_status='settled') then
   raise exception 'Desfaça os pagamentos desta compra antes de recalcular as parcelas';
 end if;
 if p_replace then
   if not exists(select 1 from public.entries where user_id=v_owner and credit->>'purchase_id'=p_purchase_id::text) then raise exception 'Compra não encontrada'; end if;
   delete from public.entries where user_id=v_owner and credit->>'purchase_id'=p_purchase_id::text;
 elsif exists(select 1 from public.entries where user_id=v_owner and credit->>'purchase_id'=p_purchase_id::text) then
   raise exception 'Compra já cadastrada. Atualize os registros.';
 end if;
 return query insert into public.entries(id,user_id,description,type,amount,category,date,credit,payment_status,settled_date,settled_amount)
 select r.id,v_owner,r.description,r.type,r.amount,r.category,r.date,r.credit,coalesce(r.payment_status,'pending'),r.settled_date,r.settled_amount
 from jsonb_to_recordset(p_entries) as r(id uuid,description text,type text,amount bigint,category text,date date,credit jsonb,payment_status text,settled_date date,settled_amount bigint)
 returning *;
end;
$$;
revoke all on function public.save_credit_purchase(uuid,jsonb,boolean) from public,anon;
grant execute on function public.save_credit_purchase(uuid,jsonb,boolean) to authenticated;
notify pgrst, 'reload schema';

-- Backup completo por conta, sem apagar ou substituir registros existentes.
-- As políticas RLS já restringem leitura e edição ao proprietário.
grant update on public.entries, public.goals to authenticated;
create or replace function public.export_account_backup()
returns jsonb language plpgsql security invoker set search_path=public,pg_temp
as $$
declare owner_id uuid:=auth.uid(); result jsonb;
begin
 if owner_id is null then raise exception 'Autenticação necessária'; end if;
 select jsonb_build_object('format','zelowy-account-backup','version',3,'user_id',owner_id,'exported_at',now(),
 'entries',coalesce((select jsonb_agg(jsonb_build_object('id',id,'description',description,'type',type,'amount',amount,'category',category,'date',date,'credit',credit,'recurring_id',recurring_id,'recurring_date',recurring_date,'payment_status',payment_status,'settled_date',settled_date,'settled_amount',settled_amount) order by id) from public.entries where user_id=owner_id),'[]'::jsonb),
 'recurring',coalesce((select jsonb_agg(jsonb_build_object('id',id,'description',description,'amount',amount,'category',category,'frequency',frequency,'start_date',start_date,'end_date',end_date,'active',active,'next_index',next_index) order by id) from public.recurring_expenses where user_id=owner_id),'[]'::jsonb),
 'goals',coalesce((select jsonb_agg(jsonb_build_object('id',id,'title',title,'kind',kind,'target_amount',target_amount,'saved_amount',saved_amount,'start_month',start_month,'end_month',end_month,'category',category,'description_filter',description_filter) order by id) from public.goals where user_id=owner_id),'[]'::jsonb)) into result;
 return result;
end;
$$;
create or replace function public.restore_account_backup(p_backup jsonb)
returns jsonb language plpgsql security invoker set search_path=public,pg_temp
as $$
declare owner_id uuid:=auth.uid(); added_entries integer; added_goals integer; added_rules integer:=0; purchase_id text;
begin
 if owner_id is null then raise exception 'Autenticação necessária'; end if;
 if p_backup->>'format' is distinct from 'zelowy-account-backup' or coalesce(p_backup->>'version','') not in ('1','2','3') or p_backup->>'user_id' is distinct from owner_id::text then raise exception 'Backup inválido ou pertencente a outra conta'; end if;
 if jsonb_typeof(p_backup->'entries') is distinct from 'array' or jsonb_typeof(p_backup->'goals') is distinct from 'array' then raise exception 'Backup inválido'; end if;
 if jsonb_array_length(p_backup->'entries')>10000 or jsonb_array_length(p_backup->'goals')>10000 then raise exception 'Backup excede o limite'; end if;
 perform pg_advisory_xact_lock(hashtextextended(owner_id::text||'restore-account-backup',0));
 perform pg_advisory_xact_lock(hashtextextended(owner_id::text||'recurring-expenses',0));
 if p_backup->>'version' in ('2','3') then
  if jsonb_typeof(p_backup->'recurring') is distinct from 'array' then raise exception 'Agenda de recorrências inválida';end if;
  if jsonb_array_length(p_backup->'recurring')>10000 then raise exception 'Agenda excede o limite';end if;
  if (select count(distinct e->>'id') from jsonb_array_elements(p_backup->'recurring') e)<>jsonb_array_length(p_backup->'recurring') then raise exception 'Recorrências repetidas';end if;
  insert into public.recurring_expenses(id,user_id,description,amount,category,frequency,start_date,end_date,active,next_index)
  select r.id,owner_id,r.description,r.amount,r.category,r.frequency,r.start_date,r.end_date,r.active,r.next_index
  from jsonb_to_recordset(p_backup->'recurring') as r(id uuid,description text,amount bigint,category text,frequency text,start_date date,end_date date,active boolean,next_index integer)
  on conflict do nothing;
  get diagnostics added_rules=row_count;
 end if;
 if (select count(distinct e->>'id') from jsonb_array_elements(p_backup->'entries') e)<>jsonb_array_length(p_backup->'entries')
 or (select count(distinct g->>'id') from jsonb_array_elements(p_backup->'goals') g)<>jsonb_array_length(p_backup->'goals') then raise exception 'Identificadores repetidos ou ausentes'; end if;
 -- Usa o mesmo bloqueio da edição de compras para evitar restaurar uma versão antiga em paralelo.
 for purchase_id in select distinct e->'credit'->>'purchase_id' from jsonb_array_elements(p_backup->'entries') e where e->'credit'->>'purchase_id' is not null order by 1 loop
   perform pg_advisory_xact_lock(hashtextextended(owner_id::text||purchase_id,0));
 end loop;
 insert into public.entries(id,user_id,description,type,amount,category,date,credit,recurring_id,recurring_date,payment_status,settled_date,settled_amount)
 select r.id,owner_id,r.description,r.type,r.amount,r.category,r.date,r.credit,r.recurring_id,r.recurring_date,coalesce(r.payment_status,'settled'),r.settled_date,r.settled_amount
 from jsonb_to_recordset(p_backup->'entries') as r(id uuid,description text,type text,amount bigint,category text,date date,credit jsonb,recurring_id uuid,recurring_date date,payment_status text,settled_date date,settled_amount bigint)
 where r.credit is null or not exists(select 1 from public.entries existing where existing.user_id=owner_id and existing.credit->>'purchase_id'=r.credit->>'purchase_id')
 on conflict do nothing;
 get diagnostics added_entries=row_count;
 insert into public.goals(id,user_id,title,kind,target_amount,saved_amount,start_month,end_month,category,description_filter)
 select r.id,owner_id,r.title,r.kind,r.target_amount,r.saved_amount,r.start_month,r.end_month,r.category,r.description_filter
 from jsonb_to_recordset(p_backup->'goals') as r(id uuid,title text,kind text,target_amount bigint,saved_amount bigint,start_month text,end_month text,category text,description_filter text)
 on conflict do nothing;
 get diagnostics added_goals=row_count;
 return jsonb_build_object('recurring_added',added_rules,'entries_added',added_entries,'goals_added',added_goals,'entries_skipped',jsonb_array_length(p_backup->'entries')-added_entries,'goals_skipped',jsonb_array_length(p_backup->'goals')-added_goals);
end;
$$;
revoke all on function public.export_account_backup() from public,anon;
revoke all on function public.restore_account_backup(jsonb) from public,anon;
grant execute on function public.export_account_backup(),public.restore_account_backup(jsonb) to authenticated;
notify pgrst,'reload schema';

notify pgrst,'reload schema';

commit;
