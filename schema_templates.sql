-- Saare template ek jagah (20 Dec 2026)
-- Supabase SQL Editor me poora paste karke ek baar Run karo.
--
-- Kya hota hai:
-- 1. app_settings me rakhe template (SMS, WhatsApp, patra/rasid,
--    sharten) sab sakriya login padh sakenge — taaki teacher ke
--    bheje absent SMS me bhi Admin ka badla sandesh jaye.
--    Badalna (insert/update/delete) sirf Admin (super admin) ka
--    rahega, jaise pehle tha.
-- 2. sms_queue ke prakar me 'absent_streak' (lagatar anupasthiti)
--    jud jayega; 'parent_link' aur 'library_link' bhi pakke ho
--    jayenge. Ye na chala ho to site purane prakar se bhejti hai,
--    SMS rukta nahi.
--
-- Template ki value app_settings me hi rehti hai; koi nayi table
-- nahi banti. Purani kunji (birthday_sms_template,
-- absent_sms_template, sms_tpl_absent, admission_terms,
-- joining_terms) bhi site padhti hai.

-- 1) Template padhna sab sakriya login ko, badalna sirf Admin ko
drop policy if exists app_settings_select on public.app_settings;
create policy app_settings_select on public.app_settings
  for select to authenticated
  using (
    public.is_admin()
    or (
      public.is_active_user()
      and (
        key in (
          'academy_logo', 'academy_upi_id', 'academy_upi_name',
          'academy_upi_mobile', 'parent_link_days',
          'admission_terms', 'admission_terms_hi', 'admission_terms_en',
          'joining_terms', 'joining_terms_hi', 'joining_terms_en'
        )
        or key like '%\_template' escape '\'
        or key like 'sms\_tpl\_%' escape '\'
      )
    )
  );

drop policy if exists app_settings_super_insert on public.app_settings;
create policy app_settings_super_insert on public.app_settings
  for insert to authenticated
  with check (public.is_super_admin());

drop policy if exists app_settings_super_update on public.app_settings;
create policy app_settings_super_update on public.app_settings
  for update to authenticated
  using (public.is_super_admin())
  with check (public.is_super_admin());

drop policy if exists app_settings_super_delete on public.app_settings;
create policy app_settings_super_delete on public.app_settings
  for delete to authenticated
  using (public.is_super_admin());

-- 2) SMS ke prakar: absent_streak naya, baaki sab pehle wale
alter table public.sms_queue drop constraint if exists sms_queue_kind_check;
alter table public.sms_queue add constraint sms_queue_kind_check check (kind in (
  'admission','fees_paid','fees_partial','fees_reminder',
  'library_admission','library_paid','library_partial','library_reminder',
  'salary_paid','salary_partial','advance_paid','birthday','absent_alert',
  'absent_streak','exam_sheet','holiday','book_return','admit_card',
  'installment_reminder','behaviour_note','merit_list','library_link',
  'parent_link'));

select 'templates ready' as status;
