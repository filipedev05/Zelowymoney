-- Execute no SQL Editor do SEU projeto Supabase. Não coloque chaves neste arquivo.
begin;
create table if not exists public.entries (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade default auth.uid(),
  description text not null check (char_length(btrim(description)) between 1 and 120),
  type text not null check (type in ('income','expense')),
  amount bigint not null check (amount > 0 and amount <= 9007199254740991),
  category text not null check (category in ('Alimentação','Moradia','Transporte','Saúde','Lazer','Salário','Investimentos','Outros','Supermercado','Restaurantes e delivery','Combustível','Manutenção do veículo','Educação','Assinaturas e serviços','Contas da casa','Compras pessoais','Pets','Viagens','Impostos e taxas','Dívidas e empréstimos','Renda extra','Freelance','Comissões','Vendas','Aluguéis recebidos','Rendimentos','Benefícios','Presentes recebidos')),
  date date not null check (date between date '0001-01-01' and date '9999-12-31'),
  created_at timestamptz not null default now()
);
alter table public.entries drop constraint if exists entries_category_check;
alter table public.entries add constraint entries_category_check
check (category in ('Alimentação','Moradia','Transporte','Saúde','Lazer','Salário','Investimentos','Outros','Supermercado','Restaurantes e delivery','Combustível','Manutenção do veículo','Educação','Assinaturas e serviços','Contas da casa','Compras pessoais','Pets','Viagens','Impostos e taxas','Dívidas e empréstimos','Renda extra','Freelance','Comissões','Vendas','Aluguéis recebidos','Rendimentos','Benefícios','Presentes recebidos'));
create index if not exists entries_user_date_idx on public.entries(user_id,date);
alter table public.entries enable row level security;
alter table public.entries force row level security;
revoke all on public.entries from anon;
revoke all on public.entries from authenticated;
grant select, insert, update, delete on public.entries to authenticated;
drop policy if exists entries_read_own on public.entries;
create policy entries_read_own on public.entries for select to authenticated using ((select auth.uid()) = user_id);
drop policy if exists entries_insert_own on public.entries;
create policy entries_insert_own on public.entries for insert to authenticated with check ((select auth.uid()) = user_id);
drop policy if exists entries_delete_own on public.entries;
create policy entries_delete_own on public.entries for delete to authenticated using ((select auth.uid()) = user_id);
drop policy if exists entries_update_own on public.entries;
create policy entries_update_own on public.entries for update to authenticated
using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
commit;

-- Execute no SQL Editor do Supabase. Não altera nem apaga lançamentos existentes.
begin;
create table if not exists public.goals (
 id uuid primary key default gen_random_uuid(),
 user_id uuid not null references auth.users(id) on delete cascade default auth.uid(),
 title text not null check (char_length(btrim(title)) between 1 and 100),
 kind text not null check (kind in ('spending','saving')),
 target_amount bigint not null check (target_amount > 0 and target_amount <= 9007199254740991),
 saved_amount bigint not null default 0 check (saved_amount between 0 and 9007199254740991),
 start_month text not null check (start_month ~ '^[0-9]{4}-(0[1-9]|1[0-2])$' and left(start_month,4) <> '0000'),
 end_month text not null check (end_month ~ '^[0-9]{4}-(0[1-9]|1[0-2])$' and left(end_month,4) <> '0000'),
 category text not null default '',
 description_filter text not null default '' check (char_length(description_filter) <= 120),
 created_at timestamptz not null default now(),
 check (end_month >= start_month),
 check (kind <> 'spending' or start_month = end_month),
 check (kind <> 'saving' or (category = '' and description_filter = '')),
 check (kind <> 'spending' or saved_amount = 0)
);
create index if not exists goals_user_period_idx on public.goals(user_id,start_month,end_month);
alter table public.goals enable row level security;
alter table public.goals force row level security;
revoke all on public.goals from anon, authenticated;
grant select, insert, delete on public.goals to authenticated;
grant update (title,kind,target_amount,saved_amount,start_month,end_month,category,description_filter) on public.goals to authenticated;
drop policy if exists goals_read_own on public.goals;
create policy goals_read_own on public.goals for select to authenticated using ((select auth.uid()) = user_id);
drop policy if exists goals_insert_own on public.goals;
create policy goals_insert_own on public.goals for insert to authenticated with check ((select auth.uid()) = user_id);
drop policy if exists goals_update_own on public.goals;
create policy goals_update_own on public.goals for update to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
drop policy if exists goals_delete_own on public.goals;
create policy goals_delete_own on public.goals for delete to authenticated using ((select auth.uid()) = user_id);
commit;

-- Parcelamento de cartão: mantém lançamentos anteriores e as políticas RLS existentes.
begin;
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
 if p_replace then
   if not exists(select 1 from public.entries where user_id=v_owner and credit->>'purchase_id'=p_purchase_id::text) then raise exception 'Compra não encontrada'; end if;
   delete from public.entries where user_id=v_owner and credit->>'purchase_id'=p_purchase_id::text;
 elsif exists(select 1 from public.entries where user_id=v_owner and credit->>'purchase_id'=p_purchase_id::text) then
   raise exception 'Compra já cadastrada. Atualize os registros.';
 end if;
 return query insert into public.entries(id,user_id,description,type,amount,category,date,credit)
 select r.id,v_owner,r.description,r.type,r.amount,r.category,r.date,r.credit
 from jsonb_to_recordset(p_entries) as r(id uuid,description text,type text,amount bigint,category text,date date,credit jsonb)
 returning *;
end;
$$;
revoke all on function public.save_credit_purchase(uuid,jsonb,boolean) from public,anon;
grant execute on function public.save_credit_purchase(uuid,jsonb,boolean) to authenticated;
notify pgrst, 'reload schema';
commit;

-- Backup completo por conta, sem apagar ou substituir registros existentes.
begin;
-- As políticas RLS já restringem leitura e edição ao proprietário.
grant update on public.entries, public.goals to authenticated;
create or replace function public.export_account_backup()
returns jsonb language plpgsql security invoker set search_path=public,pg_temp
as $$
declare owner_id uuid:=auth.uid(); result jsonb;
begin
 if owner_id is null then raise exception 'Autenticação necessária'; end if;
 select jsonb_build_object('format','zelowy-account-backup','version',1,'user_id',owner_id,'exported_at',now(),
 'entries',coalesce((select jsonb_agg(jsonb_build_object('id',id,'description',description,'type',type,'amount',amount,'category',category,'date',date,'credit',credit) order by id) from public.entries where user_id=owner_id),'[]'::jsonb),
 'goals',coalesce((select jsonb_agg(jsonb_build_object('id',id,'title',title,'kind',kind,'target_amount',target_amount,'saved_amount',saved_amount,'start_month',start_month,'end_month',end_month,'category',category,'description_filter',description_filter) order by id) from public.goals where user_id=owner_id),'[]'::jsonb)) into result;
 return result;
end;
$$;
create or replace function public.restore_account_backup(p_backup jsonb)
returns jsonb language plpgsql security invoker set search_path=public,pg_temp
as $$
declare owner_id uuid:=auth.uid(); added_entries integer; added_goals integer; purchase_id text;
begin
 if owner_id is null then raise exception 'Autenticação necessária'; end if;
 if p_backup->>'format' is distinct from 'zelowy-account-backup' or p_backup->>'version' is distinct from '1' or p_backup->>'user_id' is distinct from owner_id::text then raise exception 'Backup inválido ou pertencente a outra conta'; end if;
 if jsonb_typeof(p_backup->'entries') is distinct from 'array' or jsonb_typeof(p_backup->'goals') is distinct from 'array' then raise exception 'Backup inválido'; end if;
 if jsonb_array_length(p_backup->'entries')>10000 or jsonb_array_length(p_backup->'goals')>10000 then raise exception 'Backup excede o limite'; end if;
 perform pg_advisory_xact_lock(hashtextextended(owner_id::text||'restore-account-backup',0));
 if (select count(distinct e->>'id') from jsonb_array_elements(p_backup->'entries') e)<>jsonb_array_length(p_backup->'entries')
 or (select count(distinct g->>'id') from jsonb_array_elements(p_backup->'goals') g)<>jsonb_array_length(p_backup->'goals') then raise exception 'Identificadores repetidos ou ausentes'; end if;
 -- Usa o mesmo bloqueio da edição de compras para evitar restaurar uma versão antiga em paralelo.
 for purchase_id in select distinct e->'credit'->>'purchase_id' from jsonb_array_elements(p_backup->'entries') e where e->'credit'->>'purchase_id' is not null order by 1 loop
   perform pg_advisory_xact_lock(hashtextextended(owner_id::text||purchase_id,0));
 end loop;
 insert into public.entries(id,user_id,description,type,amount,category,date,credit)
 select r.id,owner_id,r.description,r.type,r.amount,r.category,r.date,r.credit
 from jsonb_to_recordset(p_backup->'entries') as r(id uuid,description text,type text,amount bigint,category text,date date,credit jsonb)
 where r.credit is null or not exists(select 1 from public.entries existing where existing.user_id=owner_id and existing.credit->>'purchase_id'=r.credit->>'purchase_id')
 on conflict(id) do nothing;
 get diagnostics added_entries=row_count;
 insert into public.goals(id,user_id,title,kind,target_amount,saved_amount,start_month,end_month,category,description_filter)
 select r.id,owner_id,r.title,r.kind,r.target_amount,r.saved_amount,r.start_month,r.end_month,r.category,r.description_filter
 from jsonb_to_recordset(p_backup->'goals') as r(id uuid,title text,kind text,target_amount bigint,saved_amount bigint,start_month text,end_month text,category text,description_filter text)
 on conflict(id) do nothing;
 get diagnostics added_goals=row_count;
 return jsonb_build_object('entries_added',added_entries,'goals_added',added_goals,'entries_skipped',jsonb_array_length(p_backup->'entries')-added_entries,'goals_skipped',jsonb_array_length(p_backup->'goals')-added_goals);
end;
$$;
revoke all on function public.export_account_backup() from public,anon;
revoke all on function public.restore_account_backup(jsonb) from public,anon;
grant execute on function public.export_account_backup(),public.restore_account_backup(jsonb) to authenticated;
notify pgrst,'reload schema';
commit;

-- Despesas recorrentes: geração por acesso, SECURITY INVOKER e isolamento por conta.
begin;
create table if not exists public.recurring_expenses(
 id uuid primary key default gen_random_uuid(),
 user_id uuid not null references auth.users(id) on delete cascade default auth.uid(),
 description text not null check(char_length(btrim(description)) between 1 and 120),
 amount bigint not null check(amount between 1 and 9007199254740991),
 category text not null check(category in ('Alimentação','Moradia','Transporte','Saúde','Lazer','Supermercado','Restaurantes e delivery','Combustível','Manutenção do veículo','Educação','Assinaturas e serviços','Contas da casa','Compras pessoais','Pets','Viagens','Impostos e taxas','Dívidas e empréstimos','Investimentos','Outros')),
 frequency text not null check(frequency in ('weekly','monthly','yearly')),
 start_date date not null check(start_date between date '2000-01-01' and date '9999-12-31'),
 end_date date check(end_date between start_date and date '9999-12-31'),
 active boolean not null default true,
 next_index integer not null default 0 check(next_index between 0 and 521722),
 unique(user_id,id)
);
create index if not exists recurring_expenses_user_idx on public.recurring_expenses(user_id);
alter table public.recurring_expenses enable row level security;
alter table public.recurring_expenses force row level security;
revoke all on public.recurring_expenses from anon,authenticated;
grant select,insert,update on public.recurring_expenses to authenticated;
do $policy$ begin if not exists(select 1 from pg_policies where schemaname='public' and tablename='recurring_expenses' and policyname='recurring_read_own') then create policy recurring_read_own on public.recurring_expenses for select to authenticated using((select auth.uid())=user_id); end if;end $policy$;
do $policy$ begin if not exists(select 1 from pg_policies where schemaname='public' and tablename='recurring_expenses' and policyname='recurring_insert_own') then create policy recurring_insert_own on public.recurring_expenses for insert to authenticated with check((select auth.uid())=user_id); end if;end $policy$;
do $policy$ begin if not exists(select 1 from pg_policies where schemaname='public' and tablename='recurring_expenses' and policyname='recurring_update_own') then create policy recurring_update_own on public.recurring_expenses for update to authenticated using((select auth.uid())=user_id) with check((select auth.uid())=user_id); end if;end $policy$;
alter table public.entries add column if not exists recurring_id uuid;
alter table public.entries add column if not exists recurring_date date;
do $constraint$ begin if not exists(select 1 from pg_constraint where conrelid='public.entries'::regclass and conname='entries_recurring_owner_fk') then alter table public.entries add constraint entries_recurring_owner_fk foreign key(user_id,recurring_id) references public.recurring_expenses(user_id,id);end if;end $constraint$;
do $constraint$ begin if not exists(select 1 from pg_constraint where conrelid='public.entries'::regclass and conname='entries_recurring_pair_check') then alter table public.entries add constraint entries_recurring_pair_check check((recurring_id is null and recurring_date is null) or (recurring_id is not null and recurring_date is not null and type='expense' and credit is null));end if;end $constraint$;
create unique index if not exists entries_recurring_occurrence_idx on public.entries(user_id,recurring_id,recurring_date) where recurring_id is not null;

create or replace function public.recurring_due_date(p_start date,p_frequency text,p_index integer)
returns date language plpgsql immutable security invoker set search_path=public,pg_temp as $$
declare result date;
begin
 if p_start is null or p_index is null or p_index<0 or p_index>521722 or p_frequency not in ('weekly','monthly','yearly') or p_frequency is null then raise exception 'Agenda inválida'; end if;
 result:=case p_frequency when 'weekly' then p_start+p_index*7 when 'monthly' then (p_start+make_interval(months=>p_index))::date else (p_start+make_interval(years=>p_index))::date end;
 if result>date '9999-12-31' then return null; end if;
 return result;
end; $$;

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
   insert into public.entries(user_id,description,type,amount,category,date,recurring_id,recurring_date)
   values(owner_id,r.description,'expense',r.amount,r.category,due,r.id,due)
   on conflict do nothing;
   get diagnostics inserted=row_count;
   generated:=generated+inserted;processed:=processed+1;r.next_index:=r.next_index+1;
   due:=public.recurring_due_date(r.start_date,r.frequency,r.next_index);
  end loop;
  update public.recurring_expenses set next_index=r.next_index where id=r.id and user_id=owner_id;
 end loop;
 return jsonb_build_object('generated',generated,'remaining',remaining);
end; $$;

create or replace function public.save_recurring_expense(p_rule jsonb,p_edit boolean default false)
returns public.recurring_expenses language plpgsql security invoker set search_path=public,pg_temp as $$
declare owner_id uuid:=auth.uid(); old public.recurring_expenses%rowtype; result public.recurring_expenses%rowtype; new_index integer; today date:=(now() at time zone 'America/Sao_Paulo')::date;
begin
 if owner_id is null then raise exception 'Autenticação necessária';end if;
 perform pg_advisory_xact_lock(hashtextextended(owner_id::text||'recurring-expenses',0));
 if not p_edit then
  if (select count(*) from public.recurring_expenses where user_id=owner_id)>=100 then raise exception 'Limite de 100 recorrências por conta';end if;
  insert into public.recurring_expenses(id,user_id,description,amount,category,frequency,start_date,end_date,active)
  values((p_rule->>'id')::uuid,owner_id,p_rule->>'description',(p_rule->>'amount')::bigint,p_rule->>'category',p_rule->>'frequency',(p_rule->>'start_date')::date,(p_rule->>'end_date')::date,true) returning * into result;
 else
  select * into old from public.recurring_expenses where id=(p_rule->>'id')::uuid and user_id=owner_id for update;
  if not found then raise exception 'Recorrência não encontrada';end if;
  if p_rule->>'frequency' is distinct from old.frequency or (p_rule->>'start_date')::date is distinct from old.start_date then raise exception 'Para mudar início ou frequência, pause esta recorrência e crie outra';end if;
  new_index:=old.next_index;
  if not old.active and (p_rule->>'active')::boolean then
   new_index:=greatest(old.next_index,case old.frequency
    when 'weekly' then greatest(0,ceil((today-old.start_date)::numeric/7)::integer)
    when 'monthly' then greatest(0,(extract(year from today)::integer-extract(year from old.start_date)::integer)*12+extract(month from today)::integer-extract(month from old.start_date)::integer)
    else greatest(0,extract(year from today)::integer-extract(year from old.start_date)::integer) end);
   if public.recurring_due_date(old.start_date,old.frequency,new_index)<today then new_index:=new_index+1;end if;
  end if;
  update public.recurring_expenses set description=p_rule->>'description',amount=(p_rule->>'amount')::bigint,category=p_rule->>'category',
   end_date=(p_rule->>'end_date')::date,active=(p_rule->>'active')::boolean,next_index=new_index
  where id=old.id and user_id=owner_id returning * into result;
 end if;
 return result;
end; $$;
revoke all on function public.recurring_due_date(date,text,integer),public.generate_recurring_expenses(),public.save_recurring_expense(jsonb,boolean) from public,anon;
grant execute on function public.recurring_due_date(date,text,integer),public.generate_recurring_expenses(),public.save_recurring_expense(jsonb,boolean) to authenticated;
notify pgrst,'reload schema';
commit;

-- Backup completo por conta, sem apagar ou substituir registros existentes.
begin;
-- As políticas RLS já restringem leitura e edição ao proprietário.
grant update on public.entries, public.goals to authenticated;
create or replace function public.export_account_backup()
returns jsonb language plpgsql security invoker set search_path=public,pg_temp
as $$
declare owner_id uuid:=auth.uid(); result jsonb;
begin
 if owner_id is null then raise exception 'Autenticação necessária'; end if;
 select jsonb_build_object('format','zelowy-account-backup','version',2,'user_id',owner_id,'exported_at',now(),
 'entries',coalesce((select jsonb_agg(jsonb_build_object('id',id,'description',description,'type',type,'amount',amount,'category',category,'date',date,'credit',credit,'recurring_id',recurring_id,'recurring_date',recurring_date) order by id) from public.entries where user_id=owner_id),'[]'::jsonb),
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
 if p_backup->>'format' is distinct from 'zelowy-account-backup' or coalesce(p_backup->>'version','') not in ('1','2') or p_backup->>'user_id' is distinct from owner_id::text then raise exception 'Backup inválido ou pertencente a outra conta'; end if;
 if jsonb_typeof(p_backup->'entries') is distinct from 'array' or jsonb_typeof(p_backup->'goals') is distinct from 'array' then raise exception 'Backup inválido'; end if;
 if jsonb_array_length(p_backup->'entries')>10000 or jsonb_array_length(p_backup->'goals')>10000 then raise exception 'Backup excede o limite'; end if;
 perform pg_advisory_xact_lock(hashtextextended(owner_id::text||'restore-account-backup',0));
 perform pg_advisory_xact_lock(hashtextextended(owner_id::text||'recurring-expenses',0));
 if p_backup->>'version'='2' then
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
 insert into public.entries(id,user_id,description,type,amount,category,date,credit,recurring_id,recurring_date)
 select r.id,owner_id,r.description,r.type,r.amount,r.category,r.date,r.credit,r.recurring_id,r.recurring_date
 from jsonb_to_recordset(p_backup->'entries') as r(id uuid,description text,type text,amount bigint,category text,date date,credit jsonb,recurring_id uuid,recurring_date date)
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
commit;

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
