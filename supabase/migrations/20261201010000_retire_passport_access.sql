-- Retire PostgREST/RPC ingress, not its data. No table, policy, foreign key or row changes.
-- Apply only as a separately authorized database release.
revoke all privileges on table public.passport_rule_plans, public.passport_session_reviews,
  public.passport_reward_days from public, anon, authenticated, service_role;
revoke all privileges on function public.passport_save_plan(uuid,jsonb),
  public.passport_commit_review(uuid,date,text,text,integer,text,text,timestamptz,integer),
  public.passport_progress_snapshot(uuid) from public, anon, authenticated, service_role;
