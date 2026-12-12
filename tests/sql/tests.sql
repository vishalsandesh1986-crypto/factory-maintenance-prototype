\set ON_ERROR_STOP 1
create or replace function public.expect_error(p_sql text, p_msg text) returns void language plpgsql as $$
begin
  begin execute p_sql;
  exception when others then
    if position(p_msg in sqlerrm) = 0 then raise exception 'expected % but got %', p_msg, sqlerrm; end if;
    return;
  end;
  raise exception 'expected error % for: %', p_msg, p_sql;
end $$;
grant execute on function public.expect_error to authenticated;
create or replace function public.assert_ok(p_ok boolean, p_what text) returns void language plpgsql as $$
begin if not coalesce(p_ok,false) then raise exception 'CHECK FAILED: %', p_what; end if; end $$;
grant execute on function public.assert_ok to authenticated;

-- ---- users signing up ----
update settings set owner_email = 'pankaj@staff.test.app';
insert into auth.users(id, email, raw_user_meta_data) values
 ('00000000-0000-0000-0000-00000000000a', 'stranger@gmail.com', '{}');
select assert_ok((select count(*) from staff) = 0, 'stranger gets no staff row');
insert into auth.users(id, email, raw_user_meta_data) values
 ('00000000-0000-0000-0000-000000000001', 'Pankaj@staff.test.app', '{"name":"Pankaj Shah"}');
select assert_ok((select role from staff where user_id = '00000000-0000-0000-0000-000000000001') = 'partner', 'owner becomes partner');
select assert_ok((select name from staff where user_id = '00000000-0000-0000-0000-000000000001') = 'Pankaj Shah', 'owner name');

-- partner creates staff + logins
set role authenticated; set request.jwt.claim.sub = '00000000-0000-0000-0000-000000000001';
select assert_ok(is_partner(), 'partner role');
insert into staff(id, name, role) values
 ('10000000-0000-0000-0000-000000000002', 'Jignesh', 'store'),
 ('10000000-0000-0000-0000-000000000003', 'Ramesh', 'worker'),
 ('10000000-0000-0000-0000-000000000004', 'Mahesh', 'worker');
select prepare_login('10000000-0000-0000-0000-000000000002', 'jignesh', 'jignesh@staff.test.app');
select prepare_login('10000000-0000-0000-0000-000000000003', 'ramesh', 'ramesh@staff.test.app');
select expect_error($$select prepare_login('10000000-0000-0000-0000-000000000004', 'ramesh', 'ramesh@staff.test.app')$$, 'username_taken');
select expect_error($$update staff set user_id = '00000000-0000-0000-0000-00000000000a' where name = 'Mahesh'$$, 'permission denied');
reset role;
insert into auth.users(id, email) values
 ('00000000-0000-0000-0000-000000000002', 'jignesh@staff.test.app'),
 ('00000000-0000-0000-0000-000000000003', 'ramesh@staff.test.app');
select assert_ok((select user_id from staff where name='Ramesh') = '00000000-0000-0000-0000-000000000003', 'login linked');
-- second person using the owner email cannot become partner again
insert into auth.users(id, email) values ('00000000-0000-0000-0000-0000000000bb', 'x@y.z');
select assert_ok((select count(*) from staff where role='partner') = 1, 'one partner');

-- masters (as partner)
set role authenticated; set request.jwt.claim.sub = '00000000-0000-0000-0000-000000000001';
insert into machines(id, code, type, no) values
 ('20000000-0000-0000-0000-000000000001', 'M-01', 'typeCircularLoom', 1),
 ('20000000-0000-0000-0000-000000000002', 'M-02', 'typeExtruder', 1);
select set_machine_workers('20000000-0000-0000-0000-000000000001', array['10000000-0000-0000-0000-000000000003'::uuid]);
insert into parts(id, name, rack, stock, min_stock, cost) values
 ('30000000-0000-0000-0000-000000000001', 'Shuttle', 'A-1', 5, 2, 850);
insert into task_templates(id, machine_id, title_key, freq, staff_id) values
 ('40000000-0000-0000-0000-000000000001', '20000000-0000-0000-0000-000000000001', 'taskCleaning', 'daily', '10000000-0000-0000-0000-000000000003'),
 ('40000000-0000-0000-0000-000000000002', '20000000-0000-0000-0000-000000000002', 'taskOil', 'daily', '10000000-0000-0000-0000-000000000004');

-- ---- worker Ramesh ----
set request.jwt.claim.sub = '00000000-0000-0000-0000-000000000003';
select assert_ok(my_role() = 'worker', 'worker role');
select toggle_task(null, '40000000-0000-0000-0000-000000000001', '2026-12-10', true);
select assert_ok((select count(*) from task_logs) = 1, 'worker marked own task');
select toggle_task(null, '40000000-0000-0000-0000-000000000001', '2026-12-10', true);
select assert_ok((select count(*) from task_logs) = 1, 'toggle twice idempotent');
select expect_error($$select toggle_task(null, '40000000-0000-0000-0000-000000000002', '2026-12-10', true)$$, 'not_allowed');
select expect_error($$insert into task_logs(template_id, log_date) values ('40000000-0000-0000-0000-000000000002','2026-12-10')$$, 'permission denied');
update machines set status='down' where code='M-01';  -- silently 0 rows? policy blocks update
select assert_ok((select status from machines where code='M-01') = 'running', 'worker cannot change machine directly');
select expect_error($$update parts set stock = 100$$, 'permission denied');
select expect_error($$select move_stock(gen_random_uuid(), '30000000-0000-0000-0000-000000000001', 'issue', 1, '20000000-0000-0000-0000-000000000001', null, null, '', '2026-12-10')$$, 'not_allowed');
select expect_error($$select report_breakdown(gen_random_uuid(), '20000000-0000-0000-0000-000000000002', null, 'x', null, null, '2026-12-10')$$, 'not_allowed');
select report_breakdown('50000000-0000-0000-0000-000000000001', '20000000-0000-0000-0000-000000000001', 'probShuttle', '', '30000000-0000-0000-0000-000000000001', 'bd/1.jpg', '2026-12-10');
select report_breakdown('50000000-0000-0000-0000-000000000001', '20000000-0000-0000-0000-000000000001', 'probShuttle', '', null, null, '2026-12-10');
select assert_ok((select count(*) from breakdowns) = 1, 'report idempotent');
select assert_ok((select status from machines where code='M-01') = 'down', 'machine down after report');
-- worker fixes it and fits a shuttle
select resolve_breakdown('50000000-0000-0000-0000-000000000001', null, 'changed shuttle',
  '[{"part_id":"30000000-0000-0000-0000-000000000001","qty":1,"move_id":"60000000-0000-0000-0000-000000000001"}]', '2026-12-10');
select assert_ok((select status from breakdowns) = 'resolved', 'resolved');
select assert_ok((select stock from parts) = 4, 'stock deducted on resolve');
select assert_ok((select status from machines where code='M-01') = 'running', 'machine running again');
select assert_ok((select downtime_hours from breakdowns) is not null, 'downtime computed');
-- attendance self check-in rules
select expect_error($$select mark_attendance(null, '10000000-0000-0000-0000-000000000004', (now() at time zone 'Asia/Kolkata')::date, 'P', '08:00', null, 0, '')$$, 'not_allowed');
select expect_error($$select mark_attendance(null, '10000000-0000-0000-0000-000000000003', '2026-01-01', 'P', '08:00', null, 0, '')$$, 'not_allowed');
select expect_error($$select mark_attendance(null, '10000000-0000-0000-0000-000000000003', (now() at time zone 'Asia/Kolkata')::date, 'A', null, null, 0, '')$$, 'not_allowed');
select mark_attendance(null, '10000000-0000-0000-0000-000000000003', (now() at time zone 'Asia/Kolkata')::date, 'P', '08:05', null, 5, '');
select mark_attendance(null, '10000000-0000-0000-0000-000000000003', (now() at time zone 'Asia/Kolkata')::date, 'P', '09:30', '20:00', 5, '');
select assert_ok((select in_time from attendance) = '08:05', 'worker cannot move own in-time');
select assert_ok((select out_time from attendance) = '20:00', 'worker checked out');
select assert_ok((select ot_hours from attendance) = 0, 'worker cannot set OT');
select assert_ok((select count(*) from attendance) = 1, 'worker sees own attendance');
select assert_ok((select count(*) from staff) = 4, 'worker can read staff list');
select expect_error($$select admin_set_password('10000000-0000-0000-0000-000000000003', '123456')$$, 'not_allowed');
select set_my_lang('gu');
select assert_ok((select lang from staff where name='Ramesh') = 'gu', 'own lang');
update staff set role='partner' where name='Ramesh';
select assert_ok(my_role() = 'worker', 'worker cannot promote self');

-- ---- store manager ----
set request.jwt.claim.sub = '00000000-0000-0000-0000-000000000002';
select move_stock('60000000-0000-0000-0000-000000000002', '30000000-0000-0000-0000-000000000001', 'receive', 10, null, null, null, 'bill 12', '2026-12-10');
select assert_ok((select stock from parts) = 14, 'receive adds');
select expect_error($$select move_stock(gen_random_uuid(), '30000000-0000-0000-0000-000000000001', 'issue', 99, '20000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000003', null, '', '2026-12-10')$$, 'not_enough_stock');
select move_stock('60000000-0000-0000-0000-000000000003', '30000000-0000-0000-0000-000000000001', 'issue', 2, '20000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000003', null, '', '2026-12-10');
select move_stock('60000000-0000-0000-0000-000000000003', '30000000-0000-0000-0000-000000000001', 'issue', 2, '20000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000003', null, '', '2026-12-10');
select assert_ok((select stock from parts) = 12, 'issue idempotent by id');
select amc_done('70000000-0000-0000-0000-000000000001', '20000000-0000-0000-0000-000000000002', '2026-12-01', 4500, '', null);
select assert_ok((select amc_due from machines where code='M-02') = '2027-12-01', 'amc next due +1 year');
select mark_attendance(null, '10000000-0000-0000-0000-000000000004', '2026-12-09', 'H', null, null, 0, 'half');
select assert_ok((select count(*) from attendance) = 2, 'manager sees all attendance');
select expect_error($$insert into staff(name) values ('x')$$, 'row-level security');
update settings set factory_name='x';
select assert_ok((select factory_name from settings) <> 'x', 'store cannot edit settings');

-- ---- partner ----
set request.jwt.claim.sub = '00000000-0000-0000-0000-000000000001';
select admin_set_password('10000000-0000-0000-0000-000000000003', '654321');
reset role;
select assert_ok((select encrypted_password from auth.users where email='ramesh@staff.test.app') = extensions.crypt('654321', (select encrypted_password from auth.users where email='ramesh@staff.test.app')), 'password set');
set role authenticated; set request.jwt.claim.sub = '00000000-0000-0000-0000-000000000001';
select remove_login('10000000-0000-0000-0000-000000000003');
set request.jwt.claim.sub = '00000000-0000-0000-0000-000000000003';
select assert_ok(not is_member(), 'removed login has no access');
select assert_ok((select count(*) from machines) = 0, 'removed login sees nothing');
-- stranger
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
select assert_ok((select count(*) from staff) = 0, 'stranger sees no staff');
select assert_ok((select count(*) from parts) = 0, 'stranger sees no parts');
select expect_error($$select report_breakdown(gen_random_uuid(), '20000000-0000-0000-0000-000000000001', null, 'x', null, null, null)$$, 'not_member');
-- anon
reset role; set role anon;
select expect_error($$select * from machines$$, 'permission denied');
reset role;
\echo ALL SQL TESTS PASSED
