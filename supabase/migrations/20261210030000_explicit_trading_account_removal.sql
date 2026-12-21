-- Explicit confirmed trading-account removal, including buckets without an account row.
-- Ordinary workspace writes never emit this top-level receipt. Use the same transaction
-- and owner lock as trade/setup writers, without granting access to the private table.
begin;
create function cova_review_private.finish_account_removal() returns trigger
language plpgsql security definer set search_path = pg_catalog, pg_temp as $$
declare removed text := new.receipt->>'removedTradingAccount';
begin
  perform 1 from cova_review_private.required_policy p join public.policy_acceptances a
    on a.user_id=new.owner_id and a.terms_version=p.terms and a.privacy_version=p.privacy
    where p.singleton and a.source='web-signup' and a.accepted_at is not null for share of p,a;
  if not found then raise exception using errcode='42501',message='removal_unavailable'; end if;
  -- Under the writer's owner lock, certify the exact nickname tombstone only
  -- after every old trade is gone. No clock ordering or nickname revival.
  if exists(select 1 from public.workspace_records where owner_id=new.owner_id
      and kind='trade' and account_id=removed and deleted_at is null) then
    raise exception using errcode='PT409',message='revision_conflict';
  end if;
  insert into cova_review_private.confirmed_account_removals(owner_id,account_id,revision,deleted_at)
    select owner_id,account_id,revision,deleted_at from public.workspace_records
    where owner_id=new.owner_id and kind='account' and record_id=removed and account_id=removed
      and deleted_at is not null and payload='{}'::jsonb
    on conflict (owner_id,account_id) do update set revision=excluded.revision,deleted_at=excluded.deleted_at;
  delete from cova_review_private.trade_setups where owner_id=new.owner_id and account_id=removed;
  return new;
end $$;
revoke all on function cova_review_private.finish_account_removal() from public,anon,authenticated,service_role;
create trigger cova_finish_account_removal after insert on public.workspace_operations for each row
  when (new.receipt ? 'removedTradingAccount') execute function cova_review_private.finish_account_removal();

create function public.cova_remove_trading_account(p_owner uuid,p_account text,p_revision bigint,p_operation uuid)
returns jsonb language plpgsql security invoker set search_path=pg_catalog,pg_temp as $$
declare prior public.workspace_operations; receipt jsonb; fingerprint text; changes jsonb; v bigint;
begin
  if p_owner is null or p_operation is null or p_revision is null or p_revision<0 or p_account is null
      or length(p_account) not between 1 and 240 or p_account='all' then
    raise exception using errcode='22023',message='invalid_operation';
  end if;
  -- The purge after a lock wait must see setup creates committed by the prior holder.
  if current_setting('transaction_isolation') not in ('read committed','read uncommitted') then
    raise exception using errcode='25000',message='removal_requires_read_committed';
  end if;
  -- A paused workspace writer must also pause metadata-only / zero-row removals.
  if not has_function_privilege(current_user,'public.cova_apply_workspace_plan(uuid,uuid,text,jsonb,integer,jsonb)','execute')
    or not has_function_privilege(current_user,'public.cova_apply_workspace(uuid,uuid,text,jsonb,integer,jsonb)','execute') then
    raise exception using errcode='42501',message='removal_unavailable';
  end if;
  perform pg_advisory_xact_lock(hashtextextended(p_owner::text,901));
  select revision into v from public.workspace_settings where owner_id=p_owner and consented_at is not null
    and disclosure_version='workspace-cloud-v1' and pending_manifest is null for update;
  if not found then raise exception using errcode='42501',message='removal_unavailable'; end if;
  receipt:=jsonb_build_object('removedTradingAccount',p_account,'expectedRevision',p_revision,'operationId',p_operation);
  fingerprint:=encode(sha256(convert_to(receipt::text,'UTF8')),'hex');
  select * into prior from public.workspace_operations where owner_id=p_owner and operation_id=p_operation;
  if found then
    if prior.receipt<>receipt then raise exception using errcode='PT409',message='operation_id_reused'; end if;
    return receipt;
  end if;
  if v<>p_revision then raise exception using errcode='PT409',message='revision_conflict'; end if;
  if exists(select 1 from public.workspace_records where owner_id=p_owner and kind='account' and deleted_at is null
      and p_account in (record_id,account_id) and record_id<>account_id) then
    raise exception using errcode='PT409',message='revision_conflict';
  end if;
  -- Derive writes from this exact acknowledged workspace. Never create metadata;
  -- reset an existing default CSV name and detach links without deleting shared notes.
  select jsonb_agg(jsonb_build_object('kind',r.kind,'recordId',r.record_id,'accountId',r.account_id,
    'schemaVersion',r.schema_version,'expectedRevision',r.revision,'deleted',r.account_id=p_account and not (r.kind='account' and p_account='local'),
    'payload',case when r.account_id<>p_account then r.payload||'{"tradeId":null}'::jsonb
      when r.kind='account' and p_account='local' then '{"name":"Manual account"}'::jsonb else '{}'::jsonb end)
    order by r.kind,r.record_id) into changes
  from public.workspace_records r where r.owner_id=p_owner and r.deleted_at is null and
    ((r.account_id=p_account and r.kind in ('trade','account','daily_note','broker_cash')) or
      (r.kind='daily_note' and exists(select 1 from public.workspace_records t where t.owner_id=p_owner and t.kind='trade'
        and t.record_id=r.payload->>'tradeId' and t.account_id=p_account and t.deleted_at is null)));
  if changes is not null then
    perform public.cova_apply_workspace_plan(p_owner,md5('account removal:'||p_operation::text)::uuid,fingerprint,changes,null,null);
  else
    update public.workspace_settings set revision=revision+1 where owner_id=p_owner;
  end if;
  insert into public.workspace_operations(owner_id,operation_id,content_hash,receipt) values(p_owner,p_operation,fingerprint,receipt);
  return receipt;
end $$;
revoke all on function public.cova_remove_trading_account(uuid,text,bigint,uuid) from public,anon,authenticated,service_role;
grant execute on function public.cova_remove_trading_account(uuid,text,bigint,uuid) to service_role;
commit;
