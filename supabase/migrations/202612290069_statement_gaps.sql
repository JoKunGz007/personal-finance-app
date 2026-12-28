-- Migration 069 — where an account's stored statements do not join up (D-326).
--
-- For each confirmed statement, its opening balance is compared with the last balance an earlier
-- statement of the account gives before it starts. Statements overlap, so "last" is the newest day
-- any earlier statement has a balance for; if several have that day, one match is enough (a copy
-- requested during the day ends mid-day, a later one completes it).
--
--   missing    the balances differ: rows are missing between the two days (both days included,
--              because the first may be only partly covered).
--   unchanged  the balances match but the days between belong to no statement. Usually nothing
--              happened; money in and out again in full would look the same.
--
-- A Krungthai period end is the requested range, not coverage, so `missing` never reads
-- period_end; `unchanged` does, and can miss a stretch after a Krungthai statement.
-- Read only: no table, no ledger write.

begin;

-- Security invoker: RLS on the three tables decides what the caller sees. The day-end balances are
-- materialized so each stored row is read (and its policy checked) once.
create function public.list_statement_gaps()
returns table (account_id uuid, kind text, from_date date, to_date date)
language sql stable security invoker set search_path = public, pg_temp
as $$
  with batches as materialized (
    select b.id, b.owner_id, b.account_id, b.period_start, b.period_end, b.opening_balance_minor
      from public.import_batches b
     where b.status = 'confirmed' and b.period_start is not null
  ), known as materialized (
    -- The balance at the end of each day a statement has rows for, and before its first day.
    -- The laterals (`offset 0`) fix the join order: statement, its rows by batch id, each stored row by
    -- primary key. Left to the planner, tables without statistics (after a restore) are read whole
    -- once per statement, policy check included: 14 s against 0.4 s for 108 statements.
    (select distinct on (r.batch_id, t.source_date)
            b.owner_id, b.account_id, b.period_start, t.source_date as as_of, t.post_balance_minor as balance_minor
       from batches b
       cross join lateral (
         select x.batch_id, x.transaction_id, x.source_index
           from public.import_batch_rows x where x.batch_id = b.id offset 0) r
       cross join lateral (
         select y.source_date, y.post_balance_minor
           from public.source_transactions y where y.id = r.transaction_id offset 0) t
      order by r.batch_id, t.source_date, r.source_index desc)
    union all
    select b.owner_id, b.account_id, b.period_start, b.period_start - 1, b.opening_balance_minor from batches b
  ), judged as (
    select n.account_id, n.period_start, last_known.as_of,
           (select max(p.period_end) from batches p
             where p.owner_id = n.owner_id and p.account_id = n.account_id
               and p.period_start < n.period_start) as covered_to,
           exists (select 1 from known k
                    where k.owner_id = n.owner_id and k.account_id = n.account_id
                      and k.period_start < n.period_start and k.as_of = last_known.as_of
                      and k.balance_minor = n.opening_balance_minor) as joins_up
      from batches n
      cross join lateral (
        select max(k.as_of) as as_of from known k
         where k.owner_id = n.owner_id and k.account_id = n.account_id
           and k.period_start < n.period_start and k.as_of < n.period_start
      ) last_known
     where last_known.as_of is not null
  )
  select distinct j.account_id, 'missing'::text, j.as_of, j.period_start
    from judged j where not j.joins_up
  union all
  select distinct j.account_id, 'unchanged'::text, j.covered_to + 1, j.period_start - 1
    from judged j where j.joins_up and j.covered_to < j.period_start - 1
  order by 1, 3, 4;
$$;
revoke all on function public.list_statement_gaps() from public, anon;
grant execute on function public.list_statement_gaps() to authenticated;

commit;
