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
commit;
