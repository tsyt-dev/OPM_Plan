-- =========================================================
-- OPM_Plan: Supabase Hardened Schema (RLS + Anti-Spoofing + Size Limits)
-- =========================================================

-- 1. ตารางเก็บข้อมูลไอเทมและแผนสุ่มส่วนตัว (แยกตาม user_id)
create table if not exists public.user_plans (
  user_id uuid primary key references auth.users(id) on delete cascade,
  username text not null,
  plan_data jsonb not null,
  updated_at timestamptz not null default now()
);

alter table public.user_plans enable row level security;
alter table public.user_plans force row level security;

-- ปิดสิทธิ์ทั้งหมดของ anon บนตารางข้อมูลส่วนตัว (ต้องล็อกอินเท่านั้น)
revoke all on table public.user_plans from anon;
grant select, insert, update, delete on table public.user_plans to authenticated;

drop policy if exists "Users can view own plan" on public.user_plans;
drop policy if exists "Users can insert own plan" on public.user_plans;
drop policy if exists "Users can update own plan" on public.user_plans;
drop policy if exists "Users can delete own plan" on public.user_plans;

create policy "Users can view own plan"
  on public.user_plans for select
  to authenticated
  using (auth.uid() = user_id);

create policy "Users can insert own plan"
  on public.user_plans for insert
  to authenticated
  with check (auth.uid() = user_id);

create policy "Users can update own plan"
  on public.user_plans for update
  to authenticated
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

create policy "Users can delete own plan"
  on public.user_plans for delete
  to authenticated
  using (auth.uid() = user_id);

-- จำกัดขนาดข้อมูล JSON ไม่เกิน 200KB ป้องกันการยิงข้อมูลขยะ
alter table public.user_plans drop constraint if exists chk_user_plans_size;
alter table public.user_plans add constraint chk_user_plans_size
  check (pg_column_size(plan_data) <= 200000);

-- 2. ตารางเก็บ Tier List สาธารณะ (Public Tier Lists)
create table if not exists public.public_tier_lists (
  user_id uuid primary key references auth.users(id) on delete cascade,
  username text not null,
  title text not null default 'Tier List ของฉัน',
  tiers jsonb not null,
  is_public boolean not null default false,
  updated_at timestamptz not null default now()
);

alter table public.public_tier_lists enable row level security;
alter table public.public_tier_lists force row level security;

-- anon อ่านได้อย่างเดียว (เฉพาะแถวที่ is_public = true) ห้ามเขียน/ลบ
revoke all on table public.public_tier_lists from anon;
grant select on table public.public_tier_lists to anon;
grant select, insert, update, delete on table public.public_tier_lists to authenticated;

drop policy if exists "Anyone can view published tier lists" on public.public_tier_lists;
drop policy if exists "Users can insert own tier list" on public.public_tier_lists;
drop policy if exists "Users can update own tier list" on public.public_tier_lists;
drop policy if exists "Users can delete own tier list" on public.public_tier_lists;

create policy "Anyone can view published tier lists"
  on public.public_tier_lists for select
  using (is_public = true or auth.uid() = user_id);

create policy "Users can insert own tier list"
  on public.public_tier_lists for insert
  to authenticated
  with check (auth.uid() = user_id);

create policy "Users can update own tier list"
  on public.public_tier_lists for update
  to authenticated
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

create policy "Users can delete own tier list"
  on public.public_tier_lists for delete
  to authenticated
  using (auth.uid() = user_id);

-- จำกัดความยาวชื่อและขนาด JSON ของ Tier List
alter table public.public_tier_lists drop constraint if exists chk_tier_title_len;
alter table public.public_tier_lists add constraint chk_tier_title_len
  check (char_length(title) <= 80);

alter table public.public_tier_lists drop constraint if exists chk_tier_json_size;
alter table public.public_tier_lists add constraint chk_tier_json_size
  check (pg_column_size(tiers) <= 50000);

-- 3. Trigger อัปเดตเวลา + บังคับ username ให้ตรงกับบัญชีจริง (ป้องกันการปลอมชื่อผ่าน API)
create or replace function public.handle_updated_at()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  real_username text;
begin
  new.updated_at = now();
  select coalesce(raw_user_meta_data->>'username', split_part(email, '@', 1))
    into real_username
    from auth.users
    where id = new.user_id;
  if real_username is not null and real_username <> '' then
    new.username = real_username;
  end if;
  return new;
end;
$$;

drop trigger if exists set_user_plans_updated_at on public.user_plans;
create trigger set_user_plans_updated_at
  before insert or update on public.user_plans
  for each row execute function public.handle_updated_at();

drop trigger if exists set_public_tier_lists_updated_at on public.public_tier_lists;
create trigger set_public_tier_lists_updated_at
  before insert or update on public.public_tier_lists
  for each row execute function public.handle_updated_at();
