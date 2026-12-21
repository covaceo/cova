-- The workspace contract (docs/workspace-production-proposal.sql) must already exist.
begin;
create schema cova_review_private;
revoke all on schema cova_review_private from public, anon, authenticated, service_role;

-- Release-controlled, never derived from the newest acceptance submitted by a user.
create table cova_review_private.required_policy (
  singleton boolean primary key check (singleton), terms text not null, privacy text not null
);
insert into cova_review_private.required_policy values (true, '2026-07-22', '2026-12-09');

-- A per-owner token, not a count for one trade. Survives parent/consent recreation,
-- prevents an old positive revision from aliasing a new parent's first review, and
-- forces concurrent saves under snapshot isolation to serialize or abort.
create table cova_review_private.revision_clock (
  owner_id uuid primary key references auth.users(id) on delete cascade,
  last_revision integer not null check(last_revision>0)
);
alter table cova_review_private.revision_clock enable row level security;

-- A confirmed removal leaves an immutable nickname tombstone. Only its exact
-- version may be treated as absent metadata for subsequent new trade IDs.
create table cova_review_private.confirmed_account_removals (
  owner_id uuid not null references public.workspace_settings(owner_id) on delete cascade,
  account_id text not null, revision bigint not null, deleted_at timestamptz not null,
  primary key (owner_id,account_id)
);
alter table cova_review_private.confirmed_account_removals enable row level security;

create table cova_review_private.reviews (
  owner_id uuid not null references public.workspace_settings(owner_id) on delete cascade,
  account_id text not null, trade_id text not null,
  trade_kind text not null default 'trade' check (trade_kind = 'trade'),
  revision integer not null check (revision > 0), review jsonb not null,
  -- Logical UTF-8 JSON size, not compressible TOAST size. No gallery detoast on quota checks.
  payload_bytes integer generated always as (octet_length(review::text)) stored,
  primary key (owner_id, account_id, trade_id),
  foreign key (owner_id,trade_kind,trade_id) references public.workspace_records(owner_id,kind,record_id) on delete cascade
);
create index cova_review_parent_trade on cova_review_private.reviews(owner_id,trade_id);
alter table cova_review_private.required_policy enable row level security;
alter table cova_review_private.reviews enable row level security;
revoke all on all tables in schema cova_review_private from public, anon, authenticated, service_role;

-- Mirrors src/lib/tradovateHistory.ts:tradeAccountKey on validated ledger payloads.
create function cova_review_private.trade_account(payload jsonb) returns text
language sql immutable strict security invoker set search_path = pg_catalog, pg_temp as $$
  select case
      when payload ? 'manual' and not (payload ? 'source') then payload#>>'{manual,accountKey}'
      when payload#>>'{source,provider}'='Tradovate' then 'Tradovate:'||(payload#>>'{source,accountId}')
      when payload#>>'{source,provider}'='Rithmic' then 'Rithmic:'||(payload#>>'{source,accountKey}')||':'||(payload#>>'{source,accountId}')
      when not (payload ?| array['manual','source']) then 'local' end;
$$;

-- Foreign keys cover hard deletion; tombstones and identity changes must also
-- physically erase child content, not merely hide it until the next revival.
create function cova_review_private.prune_parent() returns trigger
language plpgsql security definer set search_path = pg_catalog, pg_temp as $$
begin
  -- Account rows are optional display metadata, not the owner of a trade.
  if TG_OP='DELETE' then
    delete from cova_review_private.reviews where owner_id=old.owner_id and account_id=old.record_id;
    delete from cova_review_private.confirmed_account_removals where owner_id=old.owner_id and account_id=old.record_id;
    return old;
  end if;
  if (old.owner_id,old.kind,old.record_id,old.account_id,old.deleted_at) is distinct from
       (new.owner_id,new.kind,new.record_id,new.account_id,new.deleted_at)
     or (old.kind='trade' and ((old.payload->'id') is distinct from (new.payload->'id')
       or cova_review_private.trade_account(old.payload) is distinct from cova_review_private.trade_account(new.payload))) then
    if old.kind='trade' then
      delete from cova_review_private.reviews where owner_id=old.owner_id and trade_id=old.record_id;
    elsif old.kind='account' then
      delete from cova_review_private.reviews where owner_id=old.owner_id and account_id=old.record_id;
      delete from cova_review_private.confirmed_account_removals where owner_id=old.owner_id and account_id=old.record_id;
    end if;
  end if;
  return new;
end $$;
create trigger cova_review_parent_lifecycle before update on public.workspace_records
  for each row when (old.kind in ('trade','account')) execute function cova_review_private.prune_parent();

create trigger cova_review_account_removal before delete on public.workspace_records
  for each row when (old.kind='account') execute function cova_review_private.prune_parent();

-- Both RPCs take exactly the workspace writer's owner transaction lock first.
-- Row locks also protect checks against non-cooperating parent/policy updates.
create function cova_review_private.lock_scope(p_account text, p_trade text) returns uuid
language plpgsql security invoker set search_path = pg_catalog, pg_temp as $$
declare u uuid := auth.uid(); named_parent record;
begin
  if u is null or p_account is null or length(p_account) not between 1 and 240 or p_account = 'all'
      or p_trade is null or length(p_trade) not between 1 and 240 or starts_with(p_trade,'demo-') then
    raise exception using errcode='42501', message='review_unavailable';
  end if;
  perform pg_advisory_xact_lock(hashtextextended(u::text,901));
  perform 1 from public.workspace_settings where owner_id=u and disclosure_version='workspace-cloud-v1'
    and consented_at is not null and pending_manifest is null for share;
  if not found then raise exception using errcode='42501', message='review_unavailable'; end if;
  perform 1 from cova_review_private.required_policy p join public.policy_acceptances a
    on a.user_id=u and a.terms_version=p.terms and a.privacy_version=p.privacy
    where p.singleton and a.source='web-signup' and a.accepted_at is not null for share of p,a;
  if not found then raise exception using errcode='42501', message='review_unavailable'; end if;
  -- Ordinary tombstones still deny. A confirmed reset certifies that no live
  -- trades survived; the workspace writer forbids reviving or moving old IDs.
  select account_id,revision,deleted_at,payload into named_parent from public.workspace_records where owner_id=u
    and kind='account' and record_id=p_account for share;
  if found and named_parent.account_id is distinct from p_account then
    raise exception using errcode='42501', message='review_unavailable';
  end if;
  if found and named_parent.deleted_at is not null then
    perform 1 from cova_review_private.confirmed_account_removals r
      where r.owner_id=u and r.account_id=p_account and r.revision=named_parent.revision
        and r.deleted_at=named_parent.deleted_at and named_parent.payload='{}'::jsonb for share;
    if not found then raise exception using errcode='42501', message='review_unavailable'; end if;
  end if;
  perform 1 from public.workspace_records where owner_id=u and kind='trade'
    and record_id=p_trade and account_id=p_account and deleted_at is null and payload->>'id'=p_trade
    and p_account = cova_review_private.trade_account(payload) for share;
  if not found then raise exception using errcode='42501', message='review_unavailable'; end if;
  -- PostgREST reads transaction-local response headers after either RPC returns.
  perform set_config('response.headers','[{"Cache-Control":"private, no-store"}]',true);
  return u;
end $$;

create function public.cova_trade_review_read(p_account text,p_trade text) returns jsonb
language plpgsql volatile security definer set search_path = pg_catalog, pg_temp as $$
declare u uuid; result jsonb;
begin
  u := cova_review_private.lock_scope(p_account,p_trade);
  select jsonb_build_object('revision',revision,'review',review) into result from cova_review_private.reviews
    where owner_id=u and account_id=p_account and trade_id=p_trade;
  return coalesce(result,'{"revision":0,"review":{"saw":"","did":"","change":"","images":[]}}'::jsonb);
end $$;
-- Validate a bounded baseline, single-scan browser JPEG stream. This is a structural
-- validator, not a pixel decoder. Only JFIF and a single ICC color profile may carry metadata.
create function cova_review_private.jpeg_ok(b bytea) returns boolean
language plpgsql immutable strict security invoker set search_path = pg_catalog, pg_temp as $$
declare n integer := octet_length(b); pos integer := 2; marker integer; len integer; s integer; stop integer;
  k integer; j integer; symbols integer; comps integer; c integer; key integer; qmask integer:=0; hmask integer:=0;
  frame_ids integer[]:='{}'; scan_ids integer[]:='{}'; required_q integer:=0;
  jfif boolean:=false; icc boolean:=false; h integer; w integer;
begin
  if n not between 32 and 358400 or substr(b,1,2)<>'\xffd8'::bytea or substr(b,n-1,2)<>'\xffd9'::bytea then return false; end if;
  while pos+4 < n-2 loop
    if get_byte(b,pos)<>255 then return false; end if;
    marker:=get_byte(b,pos+1); len:=256*get_byte(b,pos+2)+get_byte(b,pos+3);
    s:=pos+4; stop:=pos+2+len;
    if len<2 or stop>n-2 then return false; end if;
    case marker
      when 224 then -- APP0 JFIF, no embedded thumbnail
        if jfif or len<>16 or substr(b,s+1,5)<>'\x4a46494600'::bytea or substr(b,stop-1,2)<>'\x0000'::bytea then return false; end if;
        jfif:=true;
      when 226 then -- APP2 ICC, one bounded segment with a matching profile header
        if icc or len not between 148 and 32768 or substr(b,s+1,14)<>'\x4943435f50524f46494c45000101'::bytea
          or substr(b,s+15,2)<>'\x0000'::bytea or 256*get_byte(b,s+16)+get_byte(b,s+17)<>len-16
          or substr(b,s+51,4)<>'\x61637370'::bytea then return false; end if;
        icc:=true;
      when 219 then -- DQT: a table number plus 64 nonzero 8-bit quantizers
        if s=stop or (stop-s)%65<>0 then return false; end if;
        while s<stop loop
          key:=get_byte(b,s);
          if key>3 or position('\x00'::bytea in substr(b,s+2,64))>0 then return false; end if;
          qmask:=qmask | (1<<key); s:=s+65;
        end loop;
      when 196 then -- DHT: table class/number and 16 code-length populations
        if s=stop then return false; end if;
        while s<stop loop
          if s+17>stop then return false; end if;
          key:=get_byte(b,s);
          if key not in (0,1,2,3,16,17,18,19) then return false; end if;
          symbols:=0; for j in 1..16 loop symbols:=symbols+get_byte(b,s+j); end loop;
          if symbols not between 1 and 256 or s+17+symbols>stop then return false; end if;
          hmask:=hmask | (1<<key); s:=s+17+symbols;
        end loop;
      when 192 then -- SOF0 (8-bit baseline, grayscale or three components)
        if comps is not null or len<11 or get_byte(b,s)<>8 then return false; end if;
        h:=256*get_byte(b,s+1)+get_byte(b,s+2); w:=256*get_byte(b,s+3)+get_byte(b,s+4); comps:=get_byte(b,s+5);
        if h not between 1 and 1800 or w not between 1 and 1800 or comps not in (1,3) or len<>8+3*comps then return false; end if;
        for k in 0..comps-1 loop
          j:=s+6+3*k; c:=get_byte(b,j); key:=get_byte(b,j+2);
          if c=any(frame_ids) or get_byte(b,j+1) not in (17,18,20,33,34,36,65,66,68) or key>3 then return false; end if;
          frame_ids:=array_append(frame_ids,c); required_q:=required_q | (1<<key);
        end loop;
      when 218 then -- SOS and exactly one nonempty entropy-coded scan ending at the terminal EOI
        if comps is null or len<>6+2*comps or get_byte(b,s)<>comps or (qmask & required_q)<>required_q
           or stop>=n-2 or substr(b,stop-2,3)<>'\x003f00'::bytea then return false; end if;
        for k in 0..comps-1 loop
          j:=s+1+2*k; c:=get_byte(b,j); key:=get_byte(b,j+1);
          if not (c=any(frame_ids)) or c=any(scan_ids) or (key>>4)>3 or (key & 15)>3 then return false; end if;
          if (hmask & (1<<(key>>4)))=0 or (hmask & (1<<(16+(key & 15))))=0 then return false; end if;
          scan_ids:=array_append(scan_ids,c);
        end loop;
        -- Match complete byte pairs; an FF inside entropy must be escaped as FF00.
        return encode(substr(b,stop+1,n-stop-2),'hex') ~ '^([0-9a-e][0-9a-f]|f[0-9a-e]|ff00)+$';
      else return false;
    end case;
    pos:=stop;
  end loop;
  return false;
end $$;

create function cova_review_private.validate_review(v jsonb) returns void
language plpgsql immutable security invoker set search_path = pg_catalog, pg_temp as $$
declare prompts constant text[] := array['saw','did','change']; k text; item jsonb;
  prefix constant text := 'data:image/jpeg;base64,'; encoded text; bytes bytea; ids uuid[] := '{}'; id uuid;
begin
  if v is null or jsonb_typeof(v)<>'object' or not (v ?& (prompts || array['images']))
      or v - (prompts || array['images']) <> '{}'::jsonb or jsonb_typeof(v->'images') <> 'array' then
    raise exception using errcode='22023', message='invalid_review';
  end if;
  foreach k in array prompts loop
    -- HTML maxlength / JS string.length use UTF-16 units; non-BMP points count twice.
    if jsonb_typeof(v->k)<>'string' or char_length(v->>k)>1200
        or char_length(v->>k)+char_length(regexp_replace(v->>k,U&'[^\+010000-\+10FFFF]','','g'))>1200 then
      raise exception using errcode='22023', message='invalid_review';
    end if;
  end loop;
  if jsonb_array_length(v->'images')>3 then raise exception using errcode='22023', message='invalid_review'; end if;
  for item in select value from jsonb_array_elements(v->'images') loop
    if jsonb_typeof(item)<>'object' or not (item ?& array['id','data']) or item-array['id','data']<>'{}'::jsonb
       or jsonb_typeof(item->'id')<>'string' or (item->>'id') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'
       or jsonb_typeof(item->'data')<>'string' or not starts_with(item->>'data',prefix)
       or octet_length(item->>'data')>length(prefix)+4*((358400+2)/3) then
      raise exception using errcode='22023', message='invalid_review';
    end if;
    id:=(item->>'id')::uuid;
    if id=any(ids) then raise exception using errcode='22023', message='invalid_review'; end if;
    ids:=array_append(ids,id); encoded:=substr(item->>'data',length(prefix)+1);
    begin bytes:=decode(encoded,'base64');
    exception when data_exception then raise exception using errcode='22023', message='invalid_review'; end;
    if octet_length(bytes)>358400 or translate(encode(bytes,'base64'),chr(10),'')<>encoded
        or not cova_review_private.jpeg_ok(bytes) then raise exception using errcode='22023', message='invalid_review'; end if;
  end loop;
end $$;

create function public.cova_trade_review_save(p_account text,p_trade text,p_expected integer,p_review jsonb) returns jsonb
language plpgsql volatile security definer set search_path = pg_catalog, pg_temp as $$
declare u uuid; previous integer; next_revision integer; others integer; other_bytes bigint;
begin
  u := cova_review_private.lock_scope(p_account,p_trade);
  if p_expected is null or p_expected<0 then raise exception using errcode='22023', message='invalid_review'; end if;
  select revision into previous from cova_review_private.reviews where owner_id=u and account_id=p_account and trade_id=p_trade for update;
  if coalesce(previous,0)<>p_expected or p_expected=2147483647 then
    raise exception using errcode='PT409', message='revision_conflict';
  end if;
  perform cova_review_private.validate_review(p_review);
  select count(*),coalesce(sum(payload_bytes),0) into others,other_bytes from cova_review_private.reviews
    where owner_id=u and (account_id,trade_id)<>(p_account,p_trade);
  if others>=256 or other_bytes+octet_length(p_review::text)>67108864 then
    raise exception using errcode='PT413', message='review_quota_exceeded';
  end if;
  insert into cova_review_private.revision_clock as clock(owner_id,last_revision) values(u,1)
    on conflict (owner_id) do update set last_revision=clock.last_revision+1 where clock.last_revision<2147483647
    returning last_revision into next_revision;
  if not found then raise exception using errcode='PT409', message='revision_conflict'; end if;
  if previous is null then
    insert into cova_review_private.reviews(owner_id,account_id,trade_id,revision,review)
      values (u,p_account,p_trade,next_revision,p_review);
  else
    update cova_review_private.reviews set revision=next_revision, review=p_review
      where owner_id=u and account_id=p_account and trade_id=p_trade and revision=p_expected;
    if not found then raise exception using errcode='PT409', message='revision_conflict'; end if;
  end if;
  return jsonb_build_object('revision',next_revision,'review',p_review);
end $$;
revoke all on function public.cova_trade_review_save(text,text,integer,jsonb) from public, anon, authenticated, service_role;
grant execute on function public.cova_trade_review_save(text,text,integer,jsonb) to authenticated;
revoke all on all functions in schema cova_review_private from public, anon, authenticated, service_role;
revoke all on function public.cova_trade_review_read(text,text) from public, anon, authenticated, service_role;
grant execute on function public.cova_trade_review_read(text,text) to authenticated;
commit;
