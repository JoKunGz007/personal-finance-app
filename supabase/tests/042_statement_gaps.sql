begin;
create extension if not exists pgtap with schema extensions;
select plan(17);

-- Statement gaps (migration 069). Every account, date and balance here is invented.
--
-- What this proves: statements whose balances join raise nothing; a difference is `missing` with
-- the last known day and the next start; matching balances around uncovered days are `unchanged`;
-- overlaps, a period end past the real rows, mid-day copies, rowless statements and same-start
-- statements are judged on their rows; only the owner sees anything.

set local session_replication_role = replica;
delete from public.import_batch_rows;
delete from public.import_batches;
delete from public.import_artifacts;
delete from public.source_components;
delete from public.source_transactions;
delete from public.statement_mail_arrivals;
delete from public.account_coverage_settings;
delete from public.accounts;
delete from auth.mfa_factors where user_id = '11111111-1111-4111-8111-111111111111';

insert into auth.mfa_factors(id, user_id, friendly_name, factor_type, status, secret, created_at, updated_at)
values ('aaaaaaaa-0000-4000-8000-000000000421', '11111111-1111-4111-8111-111111111111',
        'gaps TOTP', 'totp', 'verified', 'SYNTHETICGAPS', '2026-10-25T00:00:00Z', '2026-10-25T00:00:00Z');

-- One account per case, named by its last two digits.
create function pg_temp.acct(p_case int) returns uuid language sql immutable as
  $$select ('cccccccc-0000-4000-8000-0000000042' || lpad(p_case::text, 2, '0'))::uuid$$;
insert into public.accounts(id, owner_id, bank_code, label, account_type, last_four, currency, timezone)
select pg_temp.acct(n), '11111111-1111-4111-8111-111111111111', 'KTB', 'Invented ' || n, 'savings',
       lpad((4200 + n)::text, 4, '0'), 'THB', 'Asia/Bangkok'
  from generate_series(1, 12) n;

-- A statement: its period, opening and closing balance, and rows as [date, balance after] in order.
-- A row already stored for the account (same date and balance) is linked, as confirm_import does.
create function pg_temp.stmt(p_case int, p_start date, p_end date, p_open bigint, p_close bigint, p_rows jsonb, p_status text default 'confirmed')
returns void language plpgsql as $fn$
declare v_owner uuid := '11111111-1111-4111-8111-111111111111'; v_art uuid := gen_random_uuid();
  v_batch uuid := gen_random_uuid(); v_row jsonb; v_i int := 0; v_tx uuid; v_linked boolean;
begin
  insert into public.import_artifacts(id, owner_id, artifact_digest, contract_version)
    values (v_art, v_owner, encode(extensions.digest(v_art::text, 'sha256'), 'hex'), 'krungthai-layout-v1');
  insert into public.import_batches(id, owner_id, account_id, artifact_id, idempotency_key, payload_digest, status,
      period_start, period_end, opening_balance_minor, closing_balance_minor, currency)
    values (v_batch, v_owner, pg_temp.acct(p_case), v_art, gen_random_uuid(), repeat('a', 64), p_status,
      p_start, p_end, p_open, p_close, 'THB');
  for v_row in select * from jsonb_array_elements(p_rows) loop
    v_i := v_i + 1;
    select id into v_tx from public.source_transactions
      where account_id = pg_temp.acct(p_case) and source_date = (v_row->>0)::date and post_balance_minor = (v_row->>1)::bigint;
    v_linked := found;
    if not v_linked then
      v_tx := gen_random_uuid();
      insert into public.source_transactions(id, owner_id, account_id, fingerprint_version, fingerprint, source_date,
          effective_date, transaction_label, description, post_balance_minor, currency)
        values (v_tx, v_owner, pg_temp.acct(p_case), 'fingerprint-v1', encode(extensions.digest(v_tx::text, 'sha256'), 'hex'),
          (v_row->>0)::date, (v_row->>0)::date, 'Invented', 'Invented', (v_row->>1)::bigint, 'THB');
    end if;
    insert into public.import_batch_rows(owner_id, batch_id, transaction_id, source_index, page, row_number, linked_existing)
      values (v_owner, v_batch, v_tx, v_i, 1, v_i, v_linked);
  end loop;
end;
$fn$;

-- 1: joined, no day uncovered.
select pg_temp.stmt(1, '2026-01-01', '2026-01-31', 10000, 9000, '[["2026-01-10",9500],["2026-01-20",9000]]');
select pg_temp.stmt(1, '2026-02-01', '2026-02-28', 9000, 8000, '[["2026-02-10",8000]]');
-- 2: February is missing and money moved.
select pg_temp.stmt(2, '2026-01-01', '2026-01-31', 10000, 9000, '[["2026-01-20",9000]]');
select pg_temp.stmt(2, '2026-03-01', '2026-03-31', 7000, 6000, '[["2026-03-10",6000]]');
-- 3: February is missing and the balance is the same.
select pg_temp.stmt(3, '2026-01-01', '2026-01-31', 10000, 9000, '[["2026-01-20",9000]]');
select pg_temp.stmt(3, '2026-03-01', '2026-03-31', 9000, 6000, '[["2026-03-10",6000]]');
-- 4: overlapping statements; the opening is the first one's balance mid-way, not its closing.
select pg_temp.stmt(4, '2026-01-01', '2026-02-15', 10000, 7000, '[["2026-01-20",9000],["2026-02-05",8000],["2026-02-14",7000]]');
select pg_temp.stmt(4, '2026-02-01', '2026-02-28', 9000, 6500, '[["2026-02-05",8000],["2026-02-14",7000],["2026-02-20",6500]]');
-- 5: a period end past the rows really covered hides nothing.
select pg_temp.stmt(5, '2026-01-01', '2026-02-28', 10000, 9000, '[["2026-01-20",9000]]');
select pg_temp.stmt(5, '2026-02-10', '2026-03-31', 7000, 6000, '[["2026-03-10",6000]]');
-- 6: a hole in the middle, filled by a statement imported afterwards.
select pg_temp.stmt(6, '2026-01-01', '2026-01-31', 10000, 9000, '[["2026-01-20",9000]]');
select pg_temp.stmt(6, '2026-03-01', '2026-03-31', 7000, 6000, '[["2026-03-10",6000]]');
select pg_temp.stmt(6, '2026-02-01', '2026-02-28', 9000, 7000, '[["2026-02-10",7000]]');
-- 7: the first copy stops mid-day on the 31st, a second one completes that day.
select pg_temp.stmt(7, '2026-01-01', '2026-01-31', 10000, 9000, '[["2026-01-31",9000]]');
select pg_temp.stmt(7, '2026-01-15', '2026-01-31', 10000, 8500, '[["2026-01-31",9000],["2026-01-31",8500]]');
select pg_temp.stmt(7, '2026-02-01', '2026-02-28', 8500, 8000, '[["2026-02-10",8000]]');
-- 8: only the mid-day copy is stored.
select pg_temp.stmt(8, '2026-01-01', '2026-01-31', 10000, 9000, '[["2026-01-31",9000]]');
select pg_temp.stmt(8, '2026-02-01', '2026-02-28', 8500, 8000, '[["2026-02-10",8000]]');
-- 9: an older statement closing at the same balance does not excuse the newer difference.
select pg_temp.stmt(9, '2026-01-01', '2026-01-31', 5000, 0, '[["2026-01-20",0]]');
select pg_temp.stmt(9, '2026-02-01', '2026-02-28', 0, 5000, '[["2026-02-10",5000]]');
select pg_temp.stmt(9, '2026-04-01', '2026-04-30', 0, 100, '[["2026-04-10",100]]');
-- 10: a statement without rows still carries the balance forward; two statements start together.
select pg_temp.stmt(10, '2026-01-01', '2026-01-31', 10000, 9000, '[["2026-01-20",9000]]');
select pg_temp.stmt(10, '2026-02-01', '2026-02-28', 9000, 9000, '[]');
select pg_temp.stmt(10, '2026-05-01', '2026-05-10', 7000, 6000, '[["2026-05-05",6000]]');
select pg_temp.stmt(10, '2026-05-01', '2026-05-31', 7000, 6000, '[["2026-05-05",6000]]');
-- 11: a single statement, and an unconfirmed one that must be ignored.
select pg_temp.stmt(11, '2026-01-01', '2026-01-31', -500, -900, '[["2026-01-20",-900]]');
select pg_temp.stmt(11, '2026-03-01', '2026-03-31', 7000, 7000, '[]', 'failed');
-- 12: balances below zero join and differ like any other.
select pg_temp.stmt(12, '2026-01-01', '2026-01-31', 0, -900, '[["2026-01-20",-900]]');
select pg_temp.stmt(12, '2026-02-01', '2026-02-28', -900, -1000, '[["2026-02-03",-1000]]');
select pg_temp.stmt(12, '2026-03-01', '2026-03-31', 1000, 900, '[["2026-03-03",900]]');
set local session_replication_role = origin;

create function pg_temp.gaps(p_case int) returns text language sql stable as $$
  select coalesce(string_agg(kind || ' ' || from_date || ' ' || to_date, '; ' order by from_date, to_date), 'none')
    from public.list_statement_gaps() where account_id = pg_temp.acct(p_case)
$$;

select ok(
  has_function_privilege('authenticated', 'public.list_statement_gaps()', 'execute')
    and not has_function_privilege('anon', 'public.list_statement_gaps()', 'execute'),
  'authenticated may execute the function; anon may not'
);
select is(
  (select prosecdef from pg_proc where oid = 'public.list_statement_gaps()'::regprocedure), false,
  'the function runs with the caller''s rights'
);

select set_config('request.jwt.claims',
  '{"sub":"11111111-1111-4111-8111-111111111111","role":"authenticated","aal":"aal2"}', true);
set local role authenticated;
select is(pg_temp.gaps(1), 'none', 'joined statements raise nothing');
select is(pg_temp.gaps(2), 'missing 2026-01-20 2026-03-01', 'a different balance is missing, from the last known day');
select is(pg_temp.gaps(3), 'unchanged 2026-02-01 2026-02-28', 'the same balance is unchanged, over the uncovered days');
select is(pg_temp.gaps(4), 'none', 'an overlap joins at the balance before the second start');
select is(pg_temp.gaps(5), 'missing 2026-01-20 2026-02-10', 'a period end past the rows does not hide a difference');
select is(pg_temp.gaps(6), 'none', 'a later import of the missing statement clears it');
select is(pg_temp.gaps(7), 'none', 'one of two copies ending the same day is enough');
select is(pg_temp.gaps(8), 'missing 2026-01-31 2026-02-01', 'rows missing after a mid-day copy are found on touching dates');
select is(pg_temp.gaps(9), 'missing 2026-02-10 2026-04-01', 'an older matching balance does not excuse a newer difference');
select is(pg_temp.gaps(10), 'missing 2026-01-31 2026-05-01', 'a rowless statement carries the balance; same-start statements report once');
select is(pg_temp.gaps(11), 'none', 'a first statement is not judged and an unconfirmed one is ignored');
select is(pg_temp.gaps(12), 'missing 2026-02-03 2026-03-01', 'balances below zero are compared exactly');

select set_config('request.jwt.claims',
  '{"sub":"11111111-1111-4111-8111-111111111111","role":"authenticated","aal":"aal1"}', true);
select is((select count(*)::int from public.list_statement_gaps()), 0, 'the owner without a second factor sees nothing');
select set_config('request.jwt.claims',
  '{"sub":"22222222-2222-4222-8222-222222222222","role":"authenticated","aal":"aal2"}', true);
select is((select count(*)::int from public.list_statement_gaps()), 0, 'another user sees nothing');
reset role;
set local role anon;
select throws_ok('select * from public.list_statement_gaps()', '42501', null, 'anon is refused');
reset role;

select * from finish();
rollback;
