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
