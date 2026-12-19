-- तथागत PSC Academy — फ़ोटो (गोल crop) + पूर्व विद्यार्थी (alumni)
-- + एक साथ प्रवेश (bulk admission) + नया सत्र (bulk batch move)
-- Supabase SQL Editor में पूरा paste करके एक बार Run कीजिए।
-- यह फ़ाइल दोबारा चलाने पर भी सुरक्षित है (idempotent)।
-- पहले के schema चले होने चाहिए (profiles, students, teachers, staff,
-- sessions, is_admin = Admin+Principal, is_active_user)।
--
-- क्या पक्का होता है:
-- * students/teachers/staff.photo_url — private `photos` bucket का रास्ता।
--   फ़ोटो app में गोल कटकर 300x300 JPEG, 30KB से कम होकर चढ़ती है।
--   देखना: सक्रिय login वाला (signed URL)। चढ़ाना/बदलना: Admin+Principal,
--   और admission tick वाला विद्यार्थी की फ़ोटो। हटाना: Admin+Principal।
-- * पूर्व विद्यार्थी (alumni): students.left_date + left_reason,
--   active = false। अलग सूची app में; वापस सक्रिय भी वहीं से।
-- * एक साथ प्रवेश और नया सत्र app के काम हैं — नई तालिका नहीं चाहिए।
--   प्रवेश क्रमांक का unique नियम पहले से है, वही दोहराव रोकता है।

-- ---------- फ़ोटो के column ----------
alter table public.students add column if not exists photo_url text;
alter table public.teachers add column if not exists photo_url text;
alter table public.staff    add column if not exists photo_url text;

-- ---------- पूर्व विद्यार्थी (alumni) के column ----------
alter table public.students add column if not exists left_reason text;
alter table public.students add column if not exists left_date date;

create index if not exists idx_students_alumni
  on public.students(left_date)
  where left_date is not null and deleted_at is null;

-- ---------- Storage bucket `photos` (private) ----------
-- Logo भी इसी bucket में जाता है, इसलिए सीमा 200KB रखी है;
-- व्यक्ति की फ़ोटो app 30KB से कम करके ही भेजता है।
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('photos', 'photos', false, 204800, array['image/jpeg'])
on conflict (id) do update
  set public = false,
      file_size_limit = 204800,
      allowed_mime_types = array['image/jpeg'];

-- देखना: सक्रिय login वाला (app signed URL बनाता है)
drop policy if exists photos_select on storage.objects;
create policy photos_select on storage.objects
  for select to authenticated
  using (bucket_id = 'photos' and public.is_active_user());

-- चढ़ाना/बदलना: Admin+Principal; admission tick हो तो वह भी
-- (has_right function न बना हो तो सिर्फ़ Admin+Principal)
do $$
begin
  drop policy if exists photos_insert on storage.objects;
  drop policy if exists photos_update on storage.objects;
  if to_regprocedure('public.has_right(text)') is not null then
    execute $p$
      create policy photos_insert on storage.objects
        for insert to authenticated
        with check (bucket_id = 'photos'
          and (public.is_admin() or public.has_right('admission')))
    $p$;
    execute $p$
      create policy photos_update on storage.objects
        for update to authenticated
        using (bucket_id = 'photos'
          and (public.is_admin() or public.has_right('admission')))
        with check (bucket_id = 'photos'
          and (public.is_admin() or public.has_right('admission')))
    $p$;
  else
    execute $p$
      create policy photos_insert on storage.objects
        for insert to authenticated
        with check (bucket_id = 'photos' and public.is_admin())
    $p$;
    execute $p$
      create policy photos_update on storage.objects
        for update to authenticated
        using (bucket_id = 'photos' and public.is_admin())
        with check (bucket_id = 'photos' and public.is_admin())
    $p$;
  end if;
end $$;

-- हटाना: सिर्फ़ Admin+Principal
drop policy if exists photos_delete on storage.objects;
create policy photos_delete on storage.objects
  for delete to authenticated
  using (bucket_id = 'photos' and public.is_admin());
