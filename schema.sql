-- ===== تطبيق تسيير المدرسة: جداول المزامنة والمشاركة =====
-- نفّذ هذا السكربت مرة واحدة في Supabase ← SQL Editor.
-- لا يلمس أي جدول آخر. أسماء الجداول: schools و school_members.

create table if not exists public.schools (
  id         uuid primary key default gen_random_uuid(),
  name       text not null default 'مدرستي',
  owner      uuid not null default auth.uid() references auth.users(id) on delete cascade,
  data       jsonb not null default '{}'::jsonb,
  version    integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index if not exists schools_one_per_owner on public.schools(owner);

create table if not exists public.school_members (
  school_id  uuid not null references public.schools(id) on delete cascade,
  email      text not null,
  role       text not null default 'editor',
  created_at timestamptz not null default now(),
  primary key (school_id, email)
);

alter table public.schools        enable row level security;
alter table public.school_members enable row level security;

-- هل المستخدم الحالي مالك المدرسة أو مشارك مضاف ببريده؟
create or replace function public.is_school_member(sid uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.schools s where s.id = sid and s.owner = auth.uid())
      or exists (select 1 from public.school_members m
                 where m.school_id = sid
                   and lower(m.email) = lower(coalesce(auth.jwt() ->> 'email', '')));
$$;
create or replace function public.is_school_owner(sid uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.schools s where s.id = sid and s.owner = auth.uid());
$$;
revoke execute on function public.is_school_member(uuid) from public, anon;
revoke execute on function public.is_school_owner(uuid)  from public, anon;
grant  execute on function public.is_school_member(uuid) to authenticated;
grant  execute on function public.is_school_owner(uuid)  to authenticated;

-- الصلاحيات: لا شيء للزائر غير المسجَّل، وللمسجَّل أعمدة محددة فقط (لا يستطيع تغيير owner)
revoke all on public.schools, public.school_members from anon, authenticated;
grant select, delete on public.schools to authenticated;
grant insert (name, data) on public.schools to authenticated;
grant update (name, data, version, updated_at) on public.schools to authenticated;
grant select, insert, delete on public.school_members to authenticated;

drop policy if exists schools_select on public.schools;
drop policy if exists schools_insert on public.schools;
drop policy if exists schools_update on public.schools;
drop policy if exists schools_delete on public.schools;
create policy schools_select on public.schools for select to authenticated using (public.is_school_member(id));
create policy schools_insert on public.schools for insert to authenticated with check (owner = auth.uid());
create policy schools_update on public.schools for update to authenticated using (public.is_school_member(id)) with check (public.is_school_member(id));
create policy schools_delete on public.schools for delete to authenticated using (owner = auth.uid());

drop policy if exists members_select on public.school_members;
drop policy if exists members_insert on public.school_members;
drop policy if exists members_delete on public.school_members;
create policy members_select on public.school_members for select to authenticated using (public.is_school_member(school_id));
create policy members_insert on public.school_members for insert to authenticated with check (public.is_school_owner(school_id));
create policy members_delete on public.school_members for delete to authenticated using (public.is_school_owner(school_id));
