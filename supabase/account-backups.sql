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
