-- =========================================================
-- OPM_Plan: Supabase Database Schema (รันครั้งเดียวใน SQL Editor)
-- =========================================================

-- 1. สร้างตารางเก็บข้อมูลไอเทมและแผนสุ่มแยกตามผู้ใช้
create table if not exists public.user_plans (
  user_id uuid primary key references auth.users(id) on delete cascade,
  username text not null,
  plan_data jsonb not null,
  updated_at timestamptz not null default now()
);

-- 2. เปิด Row Level Security (RLS) เพื่อความปลอดภัย
-- ผู้ใช้แต่ละคนจะอ่าน/แก้ไขได้เฉพาะข้อมูลของบัญชีตัวเองเท่านั้น
alter table public.user_plans enable row level security;

-- 3. ลบ Policy เดิมถ้ามี (กัน error ถ้ารันซ้ำ)
drop policy if exists "Users can view own plan" on public.user_plans;
drop policy if exists "Users can insert own plan" on public.user_plans;
drop policy if exists "Users can update own plan" on public.user_plans;
drop policy if exists "Users can delete own plan" on public.user_plans;

-- 4. สร้าง Policy ให้เข้าถึงเฉพาะแถวที่ user_id ตรงกับผู้ล็อกอิน
create policy "Users can view own plan"
  on public.user_plans for select
  using (auth.uid() = user_id);

create policy "Users can insert own plan"
  on public.user_plans for insert
  with check (auth.uid() = user_id);

create policy "Users can update own plan"
  on public.user_plans for update
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

create policy "Users can delete own plan"
  on public.user_plans for delete
  using (auth.uid() = user_id);

-- 5. อัปเดตเวลา updated_at อัตโนมัติทุกครั้งที่มีการแก้ไข
create or replace function public.handle_updated_at()
returns trigger as $$
begin
  new.updated_at = now();
  return new;
end;
$$ language plpgsql;

drop trigger if exists set_user_plans_updated_at on public.user_plans;
create trigger set_user_plans_updated_at
  before update on public.user_plans
  for each row execute function public.handle_updated_at();

-- =========================================================
-- 6. ตารางเก็บ Tier List สาธารณะ (Public Tier Lists)
-- =========================================================
create table if not exists public.public_tier_lists (
  user_id uuid primary key references auth.users(id) on delete cascade,
  username text not null,
  title text not null default 'Tier List ของฉัน',
  tiers jsonb not null,
  is_public boolean not null default false,
  updated_at timestamptz not null default now()
);

alter table public.public_tier_lists enable row level security;

drop policy if exists "Anyone can view published tier lists" on public.public_tier_lists;
drop policy if exists "Users can insert own tier list" on public.public_tier_lists;
drop policy if exists "Users can update own tier list" on public.public_tier_lists;
drop policy if exists "Users can delete own tier list" on public.public_tier_lists;

create policy "Anyone can view published tier lists"
  on public.public_tier_lists for select
  using (is_public = true or auth.uid() = user_id);

create policy "Users can insert own tier list"
  on public.public_tier_lists for insert
  with check (auth.uid() = user_id);

create policy "Users can update own tier list"
  on public.public_tier_lists for update
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

create policy "Users can delete own tier list"
  on public.public_tier_lists for delete
  using (auth.uid() = user_id);

drop trigger if exists set_public_tier_lists_updated_at on public.public_tier_lists;
create trigger set_public_tier_lists_updated_at
  before update on public.public_tier_lists
  for each row execute function public.handle_updated_at();
