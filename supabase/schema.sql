-- =====================================================================
-- Factory Maintenance App — Supabase schema (free tier)
-- Run once in Supabase Dashboard -> SQL Editor -> New query -> Run.
-- Safe to re-run: uses IF NOT EXISTS / OR REPLACE where possible.
-- Before running: change the owner login in the INSERT INTO settings
-- line near the end (owner_email) to the owner's username@LOGIN_DOMAIN.
-- =====================================================================

create extension if not exists pgcrypto with schema extensions;

-- ---------------------------------------------------------------------
-- Tables
-- ---------------------------------------------------------------------
create table if not exists public.settings (
  id int primary key default 1 check (id = 1),
  factory_name text not null default 'My Factory',
  address text default '',
  shift_text text default 'Shift A · 8 AM – 8 PM',
  owner_email text,                       -- first login with this email becomes Partner
  updated_at timestamptz default now()
);

create table if not exists public.staff (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  role text not null default 'worker' check (role in ('partner','store','worker')),
  lang text not null default 'en' check (lang in ('en','hi','gu')),
  phone text default '',
  username text,
  login_email text unique,               -- username@LOGIN_DOMAIN, set when partner creates a login
  user_id uuid unique,                    -- auth.users.id once linked
  color text default '#8fd0c5',
  daily_wage numeric(10,2) default 0,
  active boolean not null default true,
  created_at timestamptz default now()
);

create table if not exists public.machines (
  id uuid primary key default gen_random_uuid(),
  code text not null unique,
  type text not null default 'typeCircularLoom',
  name text default '',
  no int default 1,
  status text not null default 'running' check (status in ('running','down','due')),
  location text default '',
  amc_agency text default '',
  amc_phone text default '',
  amc_last date,
  amc_due date,
  notes text default '',
  active boolean not null default true,
  created_at timestamptz default now()
);

create table if not exists public.machine_workers (
  machine_id uuid not null references public.machines(id) on delete cascade,
  staff_id uuid not null references public.staff(id) on delete cascade,
  primary key (machine_id, staff_id)
);

create table if not exists public.task_templates (
  id uuid primary key default gen_random_uuid(),
  machine_id uuid not null references public.machines(id) on delete cascade,
  title_key text,
  title text default '',
  freq text not null default 'daily' check (freq in ('daily','weekly','monthly')),
  weekday int check (weekday between 0 and 6),      -- weekly: 0=Sun..6=Sat
  monthday int check (monthday between 1 and 28),   -- monthly
  staff_id uuid references public.staff(id) on delete set null,
  active boolean not null default true,
  created_at timestamptz default now()
);

create table if not exists public.task_logs (
  id uuid primary key default gen_random_uuid(),
  template_id uuid not null references public.task_templates(id) on delete cascade,
  log_date date not null,
  done_by uuid references public.staff(id) on delete set null,
  done_at timestamptz default now(),
  note text default '',
  unique (template_id, log_date)
);

create table if not exists public.parts (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  rack text default '',
  stock int not null default 0 check (stock >= 0),
  min_stock int not null default 0,
  cost numeric(12,2) not null default 0,
  unit text default 'pc',
  active boolean not null default true,
  created_at timestamptz default now()
);

create table if not exists public.breakdowns (
  id uuid primary key default gen_random_uuid(),
  machine_id uuid not null references public.machines(id) on delete cascade,
  reported_at timestamptz not null default now(),
  report_date date not null default current_date,
  problem_key text,
  problem text default '',
  part_needed_id uuid references public.parts(id) on delete set null,
  photo_path text,
  status text not null default 'ongoing' check (status in ('ongoing','resolved')),
  reported_by uuid references public.staff(id) on delete set null,
  fixed_by uuid references public.staff(id) on delete set null,
  resolved_at timestamptz,
  fix_note text default '',
  downtime_hours numeric(8,1)
);

create table if not exists public.part_moves (
  id uuid primary key default gen_random_uuid(),
  part_id uuid not null references public.parts(id) on delete cascade,
  kind text not null check (kind in ('issue','receive','adjust')),
  qty int not null,                       -- issue/receive: positive count; adjust: signed change
  unit_cost numeric(12,2) default 0,
  machine_id uuid references public.machines(id) on delete set null,
  issued_to uuid references public.staff(id) on delete set null,
  breakdown_id uuid references public.breakdowns(id) on delete set null,
  by_staff uuid references public.staff(id) on delete set null,
  move_date date not null default current_date,
  note text default '',
  created_at timestamptz default now()
);

create table if not exists public.amc_logs (
  id uuid primary key default gen_random_uuid(),
  machine_id uuid not null references public.machines(id) on delete cascade,
  done_date date not null,
  agency text default '',
  cost numeric(12,2) default 0,
  note text default '',
  by_staff uuid references public.staff(id) on delete set null,
  created_at timestamptz default now()
);

create table if not exists public.attendance (
  id uuid primary key default gen_random_uuid(),
  staff_id uuid not null references public.staff(id) on delete cascade,
  att_date date not null,
  status text not null check (status in ('P','A','H','L')),
  in_time time,
  out_time time,
  ot_hours numeric(4,1) default 0,
  marked_by uuid references public.staff(id) on delete set null,
  note text default '',
  updated_at timestamptz default now(),
  unique (staff_id, att_date)
);

create index if not exists task_logs_date_idx on public.task_logs(log_date);
create index if not exists part_moves_date_idx on public.part_moves(move_date);
create index if not exists breakdowns_date_idx on public.breakdowns(report_date);
create index if not exists attendance_date_idx on public.attendance(att_date);

-- ---------------------------------------------------------------------
-- Who am I helpers
-- ---------------------------------------------------------------------
create or replace function public.my_staff_id() returns uuid
language sql stable security definer set search_path = public as $$
  select id from public.staff where user_id = auth.uid() and active limit 1
$$;

create or replace function public.my_role() returns text
language sql stable security definer set search_path = public as $$
  select role from public.staff where user_id = auth.uid() and active limit 1
$$;

create or replace function public.is_member() returns boolean
language sql stable security definer set search_path = public as $$
  select public.my_staff_id() is not null
$$;

create or replace function public.is_manager() returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce(public.my_role() in ('partner','store'), false)
$$;

create or replace function public.is_partner() returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce(public.my_role() = 'partner', false)
$$;

create or replace function public.works_on(p_machine uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.machine_workers
                 where machine_id = p_machine and staff_id = public.my_staff_id())
$$;

create or replace function public.whoami() returns public.staff
language sql stable security definer set search_path = public as $$
  select * from public.staff where user_id = auth.uid() and active limit 1
$$;

-- ---------------------------------------------------------------------
-- Link a new login to its staff row (and make the owner a Partner)
-- ---------------------------------------------------------------------
create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_owner text;
begin
  update public.staff set user_id = new.id
   where user_id is null and active and lower(login_email) = lower(new.email);
  if not found then
    select lower(owner_email) into v_owner from public.settings where id = 1;
    if v_owner is not null and v_owner = lower(new.email)
       and not exists (select 1 from public.staff where role = 'partner' and user_id is not null) then
      insert into public.staff(name, role, lang, username, login_email, user_id, color)
      values (coalesce(new.raw_user_meta_data->>'name', split_part(new.email,'@',1)),
              'partner', coalesce(new.raw_user_meta_data->>'lang','en'),
              split_part(new.email,'@',1), lower(new.email), new.id, '#e9b949');
    end if;
  end if;
  return new;
end $$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created after insert on auth.users
  for each row execute function public.handle_new_user();

-- ---------------------------------------------------------------------
-- Row level security
-- ---------------------------------------------------------------------
alter table public.settings enable row level security;
alter table public.staff enable row level security;
alter table public.machines enable row level security;
alter table public.machine_workers enable row level security;
alter table public.task_templates enable row level security;
alter table public.task_logs enable row level security;
alter table public.parts enable row level security;
alter table public.part_moves enable row level security;
alter table public.breakdowns enable row level security;
alter table public.amc_logs enable row level security;
alter table public.attendance enable row level security;

do $$
declare r record;
begin
  for r in select policyname, tablename from pg_policies where schemaname = 'public' loop
    execute format('drop policy %I on public.%I', r.policyname, r.tablename);
  end loop;
end $$;

-- read: every active staff member (workers see only their own breakdowns/attendance)
create policy read_settings on public.settings for select to authenticated using (public.is_member());
create policy read_staff on public.staff for select to authenticated using (public.is_member());
create policy read_machines on public.machines for select to authenticated using (public.is_member());
create policy read_mw on public.machine_workers for select to authenticated using (public.is_member());
create policy read_tt on public.task_templates for select to authenticated using (public.is_member());
create policy read_tl on public.task_logs for select to authenticated using (public.is_member());
create policy read_parts on public.parts for select to authenticated using (public.is_member());
create policy read_moves on public.part_moves for select to authenticated using (public.is_member());
create policy read_amc on public.amc_logs for select to authenticated using (public.is_member());
create policy read_bd on public.breakdowns for select to authenticated
  using (public.is_manager() or public.works_on(machine_id));
create policy read_att on public.attendance for select to authenticated
  using (public.is_manager() or staff_id = public.my_staff_id());

-- write (direct): masters editable by partner / store manager
create policy w_settings on public.settings for update to authenticated using (public.is_partner()) with check (public.is_partner());
create policy w_staff_ins on public.staff for insert to authenticated with check (public.is_partner());
create policy w_staff_upd on public.staff for update to authenticated using (public.is_partner()) with check (public.is_partner());
create policy w_machines_ins on public.machines for insert to authenticated with check (public.is_manager());
create policy w_machines_upd on public.machines for update to authenticated using (public.is_manager()) with check (public.is_manager());
create policy w_mw_ins on public.machine_workers for insert to authenticated with check (public.is_manager());
create policy w_mw_del on public.machine_workers for delete to authenticated using (public.is_manager());
create policy w_tt_ins on public.task_templates for insert to authenticated with check (public.is_manager());
create policy w_tt_upd on public.task_templates for update to authenticated using (public.is_manager()) with check (public.is_manager());
create policy w_parts_ins on public.parts for insert to authenticated with check (public.is_manager());
create policy w_parts_upd on public.parts for update to authenticated using (public.is_manager()) with check (public.is_manager());
-- task_logs, part_moves, breakdowns, amc_logs, attendance: only through the functions below.

-- stock can only change through move_stock(); other part columns stay editable
revoke update on public.parts from authenticated, anon;
grant update (name, rack, min_stock, cost, unit, active) on public.parts to authenticated;
revoke insert, update, delete on public.task_logs, public.part_moves, public.breakdowns,
  public.amc_logs, public.attendance from authenticated, anon;
revoke all on public.settings, public.staff, public.machines, public.machine_workers,
  public.task_templates, public.task_logs, public.parts, public.part_moves, public.breakdowns,
  public.amc_logs, public.attendance from anon;
-- users can never write the login columns of staff directly
revoke update on public.staff from authenticated;
grant update (name, role, lang, phone, username, color, daily_wage, active) on public.staff to authenticated;

-- ---------------------------------------------------------------------
-- Actions (security definer: they check the caller's role themselves)
-- ---------------------------------------------------------------------
create or replace function public.toggle_task(p_id uuid, p_template uuid, p_date date, p_done boolean)
returns void language plpgsql security definer set search_path = public as $$
declare v_me uuid := public.my_staff_id(); v_owner uuid;
begin
  if v_me is null then raise exception 'not_member'; end if;
  select staff_id into v_owner from public.task_templates where id = p_template;
  if not found then raise exception 'not_found'; end if;
  if not public.is_manager() and v_owner is distinct from v_me then raise exception 'not_allowed'; end if;
  if p_done then
    insert into public.task_logs(id, template_id, log_date, done_by)
    values (coalesce(p_id, gen_random_uuid()), p_template, p_date, v_me)
    on conflict (template_id, log_date) do nothing;
  else
    delete from public.task_logs where template_id = p_template and log_date = p_date;
  end if;
end $$;

create or replace function public.report_breakdown(p_id uuid, p_machine uuid, p_problem_key text,
  p_problem text, p_part_needed uuid, p_photo_path text, p_date date)
returns void language plpgsql security definer set search_path = public as $$
declare v_me uuid := public.my_staff_id();
begin
  if v_me is null then raise exception 'not_member'; end if;
  if not public.is_manager() and not public.works_on(p_machine) then raise exception 'not_allowed'; end if;
  if exists (select 1 from public.breakdowns where id = p_id) then return; end if;
  insert into public.breakdowns(id, machine_id, report_date, problem_key, problem, part_needed_id,
                                photo_path, status, reported_by)
  values (p_id, p_machine, coalesce(p_date, current_date), p_problem_key, coalesce(p_problem,''),
          p_part_needed, p_photo_path, 'ongoing', v_me);
  update public.machines set status = 'down' where id = p_machine;
end $$;

create or replace function public.move_stock(p_id uuid, p_part uuid, p_kind text, p_qty int,
  p_machine uuid, p_to uuid, p_breakdown uuid, p_note text, p_date date)
returns int language plpgsql security definer set search_path = public as $$
declare v_me uuid := public.my_staff_id(); v_part public.parts; v_delta int;
begin
  if v_me is null then raise exception 'not_member'; end if;
  if exists (select 1 from public.part_moves where id = p_id) then
    select stock into v_delta from public.parts where id = p_part; return v_delta;
  end if;
  if p_kind = 'issue' then
    -- workers may record parts they fitted while fixing a breakdown on their own machine
    if not public.is_manager() and not (p_breakdown is not null and public.works_on(p_machine)) then
      raise exception 'not_allowed'; end if;
    if p_qty is null or p_qty < 1 then raise exception 'bad_qty'; end if;
    v_delta := -p_qty;
  elsif p_kind = 'receive' then
    if not public.is_manager() then raise exception 'not_allowed'; end if;
    if p_qty is null or p_qty < 1 then raise exception 'bad_qty'; end if;
    v_delta := p_qty;
  elsif p_kind = 'adjust' then
    if not public.is_manager() then raise exception 'not_allowed'; end if;
    if p_qty is null or p_qty = 0 then raise exception 'bad_qty'; end if;
    v_delta := p_qty;
  else raise exception 'bad_kind'; end if;
  select * into v_part from public.parts where id = p_part for update;
  if not found then raise exception 'not_found'; end if;
  if v_part.stock + v_delta < 0 then raise exception 'not_enough_stock'; end if;
  update public.parts set stock = stock + v_delta where id = p_part;
  insert into public.part_moves(id, part_id, kind, qty, unit_cost, machine_id, issued_to, breakdown_id,
                                by_staff, move_date, note)
  values (p_id, p_part, p_kind, p_qty, v_part.cost, p_machine, p_to, p_breakdown, v_me,
          coalesce(p_date, current_date), coalesce(p_note,''));
  return v_part.stock + v_delta;
end $$;

create or replace function public.resolve_breakdown(p_id uuid, p_fixed_by uuid, p_fix_note text, p_parts jsonb, p_date date)
returns void language plpgsql security definer set search_path = public as $$
declare v_me uuid := public.my_staff_id(); v_bd public.breakdowns; x jsonb;
begin
  if v_me is null then raise exception 'not_member'; end if;
  select * into v_bd from public.breakdowns where id = p_id for update;
  if not found then raise exception 'not_found'; end if;
  if not public.is_manager() and not public.works_on(v_bd.machine_id) then raise exception 'not_allowed'; end if;
  if v_bd.status = 'resolved' then return; end if;
  for x in select * from jsonb_array_elements(coalesce(p_parts, '[]'::jsonb)) loop
    perform public.move_stock((x->>'move_id')::uuid, (x->>'part_id')::uuid, 'issue', (x->>'qty')::int,
                              v_bd.machine_id, coalesce(p_fixed_by, v_me), p_id, '', p_date);
  end loop;
  update public.breakdowns set status = 'resolved', fixed_by = coalesce(p_fixed_by, v_me),
         fix_note = coalesce(p_fix_note,''), resolved_at = now(),
         downtime_hours = round(extract(epoch from (now() - reported_at)) / 3600.0, 1)
   where id = p_id;
  if not exists (select 1 from public.breakdowns where machine_id = v_bd.machine_id and status = 'ongoing') then
    update public.machines set status = 'running' where id = v_bd.machine_id;
  end if;
end $$;

create or replace function public.set_machine_status(p_machine uuid, p_status text)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.is_manager() then raise exception 'not_allowed'; end if;
  update public.machines set status = p_status where id = p_machine;
end $$;

create or replace function public.amc_done(p_id uuid, p_machine uuid, p_date date, p_cost numeric,
  p_note text, p_next_due date)
returns void language plpgsql security definer set search_path = public as $$
declare v_me uuid := public.my_staff_id(); v_m public.machines;
begin
  if not public.is_manager() then raise exception 'not_allowed'; end if;
  if exists (select 1 from public.amc_logs where id = p_id) then return; end if;
  select * into v_m from public.machines where id = p_machine;
  if not found then raise exception 'not_found'; end if;
  insert into public.amc_logs(id, machine_id, done_date, agency, cost, note, by_staff)
  values (p_id, p_machine, p_date, v_m.amc_agency, coalesce(p_cost,0), coalesce(p_note,''), v_me);
  update public.machines set amc_last = p_date,
         amc_due = coalesce(p_next_due, (p_date + interval '1 year')::date),
         status = case when status = 'due' then 'running' else status end
   where id = p_machine;
end $$;

create or replace function public.mark_attendance(p_id uuid, p_staff uuid, p_date date, p_status text,
  p_in time, p_out time, p_ot numeric, p_note text)
returns void language plpgsql security definer set search_path = public as $$
declare v_me uuid := public.my_staff_id();
begin
  if v_me is null then raise exception 'not_member'; end if;
  if not public.is_manager() then
    -- workers: only their own row, only today (India time), only present / check in-out
    if p_staff <> v_me or p_date <> (now() at time zone 'Asia/Kolkata')::date or p_status <> 'P' then
      raise exception 'not_allowed'; end if;
  end if;
  if p_status not in ('P','A','H','L') then raise exception 'bad_status'; end if;
  insert into public.attendance(id, staff_id, att_date, status, in_time, out_time, ot_hours, marked_by, note, updated_at)
  values (coalesce(p_id, gen_random_uuid()), p_staff, p_date, p_status, p_in, p_out,
          case when public.is_manager() then coalesce(p_ot,0) else 0 end, v_me,
          case when public.is_manager() then coalesce(p_note,'') else '' end, now())
  on conflict (staff_id, att_date) do update
    set status = excluded.status,
        in_time = case when public.is_manager() then coalesce(excluded.in_time, public.attendance.in_time)
                       else coalesce(public.attendance.in_time, excluded.in_time) end,
        out_time = case when public.is_manager() then coalesce(excluded.out_time, public.attendance.out_time)
                        else coalesce(public.attendance.out_time, excluded.out_time) end,
        ot_hours = case when public.is_manager() then excluded.ot_hours else public.attendance.ot_hours end,
        note = case when public.is_manager() then excluded.note else public.attendance.note end,
        marked_by = excluded.marked_by, updated_at = now();
end $$;

create or replace function public.clear_attendance(p_staff uuid, p_date date)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.is_manager() then raise exception 'not_allowed'; end if;
  delete from public.attendance where staff_id = p_staff and att_date = p_date;
end $$;

create or replace function public.set_my_lang(p_lang text)
returns void language plpgsql security definer set search_path = public as $$
begin
  if p_lang not in ('en','hi','gu') then raise exception 'bad_lang'; end if;
  update public.staff set lang = p_lang where user_id = auth.uid();
end $$;

create or replace function public.set_machine_workers(p_machine uuid, p_staff uuid[])
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.is_manager() then raise exception 'not_allowed'; end if;
  delete from public.machine_workers where machine_id = p_machine;
  insert into public.machine_workers(machine_id, staff_id)
  select p_machine, unnest(coalesce(p_staff, '{}'));
end $$;

-- Partner prepares a login for a staff member (the app then signs it up).
create or replace function public.prepare_login(p_staff uuid, p_username text, p_email text)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.is_partner() then raise exception 'not_allowed'; end if;
  if exists (select 1 from public.staff where lower(login_email) = lower(p_email) and id <> p_staff) then
    raise exception 'username_taken'; end if;
  update public.staff set username = p_username, login_email = lower(p_email) where id = p_staff;
  -- link at once if that auth user already exists (e.g. re-created)
  update public.staff s set user_id = u.id from auth.users u
   where s.id = p_staff and s.user_id is null and lower(u.email) = lower(p_email)
     and not exists (select 1 from public.staff s2 where s2.user_id = u.id);
end $$;

-- Partner resets a staff member's PIN / password (no email needed).
create or replace function public.admin_set_password(p_staff uuid, p_password text)
returns void language plpgsql security definer set search_path = public, extensions as $$
declare v_uid uuid;
begin
  if not public.is_partner() then raise exception 'not_allowed'; end if;
  if length(coalesce(p_password,'')) < 6 then raise exception 'short_password'; end if;
  select user_id into v_uid from public.staff where id = p_staff;
  if v_uid is null then raise exception 'no_login'; end if;
  update auth.users set encrypted_password = extensions.crypt(p_password, extensions.gen_salt('bf')),
                        updated_at = now()
   where id = v_uid;
end $$;

-- Partner turns off someone's access (keeps their history).
create or replace function public.remove_login(p_staff uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.is_partner() then raise exception 'not_allowed'; end if;
  if p_staff = public.my_staff_id() then raise exception 'not_allowed'; end if;
  update public.staff set user_id = null, login_email = null where id = p_staff;
end $$;

revoke all on function public.toggle_task, public.report_breakdown, public.move_stock,
  public.resolve_breakdown, public.set_machine_status, public.amc_done, public.mark_attendance,
  public.clear_attendance, public.set_my_lang, public.set_machine_workers, public.prepare_login,
  public.admin_set_password, public.remove_login from public, anon;
grant execute on function public.toggle_task, public.report_breakdown, public.move_stock,
  public.resolve_breakdown, public.set_machine_status, public.amc_done, public.mark_attendance,
  public.clear_attendance, public.set_my_lang, public.set_machine_workers, public.prepare_login,
  public.admin_set_password, public.remove_login, public.whoami, public.my_staff_id, public.my_role,
  public.is_member, public.is_manager, public.is_partner, public.works_on to authenticated;

-- ---------------------------------------------------------------------
-- Photo storage (private bucket, 2 MB max per photo)
-- ---------------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('photos', 'photos', false, 2097152, array['image/jpeg','image/png','image/webp'])
on conflict (id) do nothing;

drop policy if exists photos_read on storage.objects;
drop policy if exists photos_write on storage.objects;
create policy photos_read on storage.objects for select to authenticated
  using (bucket_id = 'photos' and public.is_member());
create policy photos_write on storage.objects for insert to authenticated
  with check (bucket_id = 'photos' and public.is_member());

-- ---------------------------------------------------------------------
-- Live updates between phones (Supabase Realtime)
-- ---------------------------------------------------------------------
do $$
declare t text;
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    foreach t in array array['machines','task_logs','parts','part_moves','breakdowns','attendance',
                             'staff','task_templates','machine_workers','amc_logs','settings'] loop
      begin
        execute format('alter publication supabase_realtime add table public.%I', t);
      exception when duplicate_object then null;
      end;
    end loop;
  end if;
end $$;

-- ---------------------------------------------------------------------
-- Factory settings row. CHANGE owner_email before running!
-- It must be: owner_username@LOGIN_DOMAIN (LOGIN_DOMAIN is in config.js)
-- ---------------------------------------------------------------------
insert into public.settings (id, factory_name, address, owner_email)
values (1, 'Green Net & Tarpaulin', 'GIDC Estate, Gujarat', 'pankaj@staff.pankajfactory.app')
on conflict (id) do nothing;
