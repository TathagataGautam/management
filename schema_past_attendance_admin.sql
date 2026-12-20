-- ============================================================
-- Pichhli tarikh ki upasthiti sirf Admin badal sakta hai
-- (20 Dec 2026)
-- Supabase SQL Editor me poora paste karke ek baar Run karo.
--
-- Niyam:
-- * Vidyarthi, shikshak, staff aur library — chaaro upasthiti
--   par lagu.
-- * Admin (super admin) kisi bhi tarikh ki upasthiti laga /
--   badal sakta hai.
-- * Principal, teacher, staff sirf aaj ki (Asia/Kolkata)
--   upasthiti laga / badal sakte hain. Pichhli tarikh par
--   nayi entry bhi nahi hogi aur purani badlegi bhi nahi.
-- * Upasthiti dekhna pehle jaisa hi rahega. Hatana (delete)
--   pehle ki tarah sirf Admin ka rahega.
-- * Site par bhi yahi rok hai; ye file database-star ki rok hai,
--   taaki site se bahar se bhi pichhli upasthiti na badle.
-- * Backup restore Admin karta hai, isliye purani upasthiti
--   restore me wapas aa jayegi.
-- ============================================================

-- Pakka karo ki Admin pehchan wala helper hai
-- (is_admin = Admin + Principal hai, isliye yahan
--  is_super_admin = sirf Admin use hoga).
create or replace function public.is_super_admin() returns boolean
language sql security definer stable set search_path = public as $$
  select exists (select 1 from public.profiles
                 where id = auth.uid() and role = 'admin' and active);
$$;

create or replace function public.is_active_user() returns boolean
language sql security definer stable set search_path = public as $$
  select exists (select 1 from public.profiles
                 where id = auth.uid() and active);
$$;

-- ---------- Vidyarthi upasthiti ----------
drop policy if exists attendance_insert on public.attendance;
create policy attendance_insert on public.attendance
  for insert to authenticated
  with check (
    public.is_active_user()
    and (
      public.is_super_admin()
      or date = (now() at time zone 'Asia/Kolkata')::date
    )
  );

drop policy if exists attendance_update on public.attendance;
create policy attendance_update on public.attendance
  for update to authenticated
  using (
    public.is_active_user()
    and (
      public.is_super_admin()
      or date = (now() at time zone 'Asia/Kolkata')::date
    )
  )
  with check (
    public.is_active_user()
    and (
      public.is_super_admin()
      or date = (now() at time zone 'Asia/Kolkata')::date
    )
  );

drop policy if exists attendance_super_delete on public.attendance;
create policy attendance_super_delete on public.attendance
  for delete to authenticated
  using (public.is_super_admin());

-- ---------- Shikshak upasthiti ----------
drop policy if exists teacher_attendance_insert on public.teacher_attendance;
create policy teacher_attendance_insert on public.teacher_attendance
  for insert to authenticated
  with check (
    public.is_active_user()
    and (
      public.is_super_admin()
      or date = (now() at time zone 'Asia/Kolkata')::date
    )
  );

drop policy if exists teacher_attendance_update on public.teacher_attendance;
create policy teacher_attendance_update on public.teacher_attendance
  for update to authenticated
  using (
    public.is_active_user()
    and (
      public.is_super_admin()
      or date = (now() at time zone 'Asia/Kolkata')::date
    )
  )
  with check (
    public.is_active_user()
    and (
      public.is_super_admin()
      or date = (now() at time zone 'Asia/Kolkata')::date
    )
  );

drop policy if exists teacher_attendance_super_delete on public.teacher_attendance;
create policy teacher_attendance_super_delete on public.teacher_attendance
  for delete to authenticated
  using (public.is_super_admin());

-- ---------- Staff upasthiti ----------
drop policy if exists staff_attendance_insert on public.staff_attendance;
create policy staff_attendance_insert on public.staff_attendance
  for insert to authenticated
  with check (
    public.is_active_user()
    and (
      public.is_super_admin()
      or date = (now() at time zone 'Asia/Kolkata')::date
    )
  );

drop policy if exists staff_attendance_update on public.staff_attendance;
create policy staff_attendance_update on public.staff_attendance
  for update to authenticated
  using (
    public.is_active_user()
    and (
      public.is_super_admin()
      or date = (now() at time zone 'Asia/Kolkata')::date
    )
  )
  with check (
    public.is_active_user()
    and (
      public.is_super_admin()
      or date = (now() at time zone 'Asia/Kolkata')::date
    )
  );

drop policy if exists staff_attendance_super_delete on public.staff_attendance;
create policy staff_attendance_super_delete on public.staff_attendance
  for delete to authenticated
  using (public.is_super_admin());

-- ---------- Library upasthiti ----------
-- Tick wala teacher/staff aur Principal bhi sirf aaj ki
-- library upasthiti badal sakenge; pichhli sirf Admin.
drop policy if exists library_attendance_insert on public.library_attendance;
create policy library_attendance_insert on public.library_attendance
  for insert to authenticated
  with check (
    public.has_right('library_attendance')
    and (
      public.is_super_admin()
      or date = (now() at time zone 'Asia/Kolkata')::date
    )
  );

drop policy if exists library_attendance_update on public.library_attendance;
create policy library_attendance_update on public.library_attendance
  for update to authenticated
  using (
    public.has_right('library_attendance')
    and (
      public.is_super_admin()
      or date = (now() at time zone 'Asia/Kolkata')::date
    )
  )
  with check (
    public.has_right('library_attendance')
    and (
      public.is_super_admin()
      or date = (now() at time zone 'Asia/Kolkata')::date
    )
  );

drop policy if exists library_attendance_super_delete on public.library_attendance;
create policy library_attendance_super_delete on public.library_attendance
  for delete to authenticated
  using (public.is_super_admin());

select 'past_attendance_admin ready' as status;
