-- Link a re-printed bank row that has no source time (D-324).
--
-- Since D-323 a KBANK row may print an effective date in place of its time. The identity
-- match (migrations 054 and 059) required a source time, so two differently worded prints of
-- such a row were both stored. A row with no time now matches a stored row with no time on
-- date, effective date, post balance and ordered components. A timed row never matches a
-- blank-time one. The effective date is not compared for timed rows, as before.
--
-- confirm_import and count_existing_import_rows both call this function and are unchanged,
-- as are the claimed-once guard and the oldest-first order.

create or replace function private.existing_source_row(
  p_owner uuid, p_account_id uuid, p_row jsonb, p_claimed uuid[]
) returns uuid
language plpgsql stable set search_path = public, private, pg_temp
as $$
declare v_tx uuid; v_row_components text[]; v_time time := nullif(p_row->>'sourceTime','')::time;
begin
  -- 1. Exact fingerprint: the same print of the same row.
  select id into v_tx from public.source_transactions
    where owner_id=p_owner and account_id=p_account_id and fingerprint=p_row->>'fingerprint';
  if v_tx is not null then return v_tx; end if;
  -- 2. Identity match: the same bank row printed differently.
  select array_agg((c.value->>'kind')||':'||(c.value#>>'{amount,minor}') order by c.ordinality)
    into v_row_components from jsonb_array_elements(p_row->'components') with ordinality c(value,ordinality);
  select t.id into v_tx from public.source_transactions t
    where t.owner_id=p_owner and t.account_id=p_account_id
      and t.source_date=(p_row->>'sourceDate')::date
      and (t.source_time=v_time
        or (v_time is null and t.source_time is null and t.effective_date=(p_row->>'effectiveDate')::date))
      and t.post_balance_minor=(p_row#>>'{postBalance,minor}')::bigint
      and (select array_agg(sc.kind||':'||sc.amount_minor order by sc.position)
             from public.source_components sc where sc.transaction_id=t.id) = v_row_components
      and t.id <> all(coalesce(p_claimed,'{}'::uuid[]))
    order by t.created_at, t.id limit 1;
  return v_tx;
end;
$$;
revoke all on function private.existing_source_row(uuid,uuid,jsonb,uuid[]) from public,anon,authenticated;
