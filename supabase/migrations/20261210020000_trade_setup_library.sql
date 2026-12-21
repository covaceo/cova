-- Apply after private trade journal reviews; reuse its exact owner/parent/consent/policy gate.
begin;
create table cova_review_private.trade_setups (
  owner_id uuid not null references public.workspace_settings(owner_id) on delete cascade,
  account_id text not null, name text not null, criteria text not null, invalidation text not null,
  name_key text collate "C" generated always as
    (normalize(upper(lower(normalize(name) collate pg_catalog."und-x-icu")))) stored,
  slot smallint not null check (slot between 1 and 256),
  unique (owner_id,account_id,slot),
  primary key (owner_id, account_id, name_key)
);
alter table cova_review_private.trade_setups enable row level security;
revoke all on cova_review_private.trade_setups from public, anon, authenticated, service_role;

-- Account records are optional metadata. Erase on an explicit account lifecycle
-- change; neither assigning/unassigning a setup nor deleting a trade owns the library.
create function cova_review_private.prune_setup_account() returns trigger
language plpgsql security definer set search_path = pg_catalog, pg_temp as $$
begin
  delete from cova_review_private.trade_setups where owner_id=old.owner_id and account_id=old.record_id;
  if TG_OP='DELETE' then return old; end if;
  return new;
end $$;
revoke all on function cova_review_private.prune_setup_account() from public, anon, authenticated, service_role;
create trigger cova_setup_account_update before update on public.workspace_records for each row
  when (old.kind='account' and (old.owner_id,old.kind,old.record_id,old.account_id,old.deleted_at)
    is distinct from (new.owner_id,new.kind,new.record_id,new.account_id,new.deleted_at)) execute function cova_review_private.prune_setup_account();
create trigger cova_setup_account_delete before delete on public.workspace_records for each row
  when (old.kind='account') execute function cova_review_private.prune_setup_account();

create function public.cova_trade_setup_list(p_account text, p_trade text) returns jsonb
language plpgsql volatile security definer set search_path = pg_catalog, pg_temp as $$
declare u uuid; result jsonb;
begin
  u := cova_review_private.lock_scope(p_account, p_trade);
  select jsonb_agg(jsonb_build_object('name',name,'criteria',criteria,'invalidation',invalidation) order by name_key)
    into result from cova_review_private.trade_setups where owner_id=u and account_id=p_account;
  return coalesce(result, '[]'::jsonb);
end $$;
create function public.cova_trade_setup_create(p_account text, p_trade text, p_setup jsonb) returns jsonb
language plpgsql volatile security definer set search_path = pg_catalog, pg_temp as $$
declare u uuid; n text; c text; i text; v text; next_slot integer;
  -- ECMAScript String.trim whitespace and line terminators, independent of OS locale.
  whitespace constant text := U&'\0009\000A\000B\000C\000D\0020\00A0\1680\2000\2001\2002\2003\2004\2005\2006\2007\2008\2009\200A\2028\2029\202F\205F\3000\FEFF';
begin
  u := cova_review_private.lock_scope(p_account, p_trade);
  if p_setup is null or jsonb_typeof(p_setup)<>'object' or p_setup-array['name','criteria','invalidation']<>'{}'::jsonb
      or jsonb_typeof(p_setup->'name') is distinct from 'string'
      or (p_setup ? 'criteria' and jsonb_typeof(p_setup->'criteria')<>'string')
      or (p_setup ? 'invalidation' and jsonb_typeof(p_setup->'invalidation')<>'string') then
    raise exception using errcode='22023',message='invalid_setup';
  end if;
  n := btrim(p_setup->>'name', whitespace); c := coalesce(p_setup->>'criteria',''); i := coalesce(p_setup->>'invalidation','');
  if n='' or char_length(n)>120 or char_length(c)>600 or char_length(i)>600 then
    raise exception using errcode='22023',message='invalid_setup';
  end if;
  -- Native HTML maxlength and JS string.length count supplementary characters twice.
  if char_length(n)+char_length(regexp_replace(n,U&'[^\+010000-\+10FFFF]','','g'))>120 then
    raise exception using errcode='22023',message='invalid_setup';
  end if;
  foreach v in array array[c,i] loop
    if char_length(v)+char_length(regexp_replace(v,U&'[^\+010000-\+10FFFF]','','g'))>600 then
      raise exception using errcode='22023',message='invalid_setup';
    end if;
  end loop;
  -- There are only creates or whole-account purges. A fixed unique slot is a
  -- structural bound even if an old transaction snapshot cannot see another writer.
  select coalesce(max(slot),0)+1 into next_slot from cova_review_private.trade_setups where owner_id=u and account_id=p_account;
  if next_slot>256 then
    if exists(select 1 from cova_review_private.trade_setups where owner_id=u and account_id=p_account
        and name_key=normalize(upper(lower(normalize(n) collate pg_catalog."und-x-icu"))) collate "C") then
      raise exception using errcode='PT409',message='duplicate_setup';
    end if;
    raise exception using errcode='PT413',message='setup_limit';
  end if;
  insert into cova_review_private.trade_setups(owner_id, account_id, name, criteria, invalidation, slot)
    values(u,p_account,n,c,i,next_slot) on conflict (owner_id,account_id,name_key) do nothing;
  if not found then raise exception using errcode='PT409',message='duplicate_setup'; end if;
  return jsonb_build_object('name',n,'criteria',c,'invalidation',i);
end $$;
revoke all on function public.cova_trade_setup_list(text,text), public.cova_trade_setup_create(text,text,jsonb) from public, anon, authenticated, service_role;
grant execute on function public.cova_trade_setup_list(text,text), public.cova_trade_setup_create(text,text,jsonb) to authenticated;
commit;
