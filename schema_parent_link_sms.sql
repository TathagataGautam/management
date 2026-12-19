-- Abhibhavak ko haath se student dashboard link bhejne ka SMS prakar.
-- Management site ke "Link bhejiye" button se sms_queue me
-- kind = 'parent_link' jata hai. Ye chalane se pehle site purane
-- kind (fees_reminder) se bhejti hai, taaki link rukey nahi.
alter table public.sms_queue drop constraint if exists sms_queue_kind_check;
alter table public.sms_queue add constraint sms_queue_kind_check check (kind in (
  'admission','fees_paid','fees_partial','fees_reminder',
  'library_admission','library_paid','library_partial','library_reminder',
  'salary_paid','salary_partial','advance_paid','birthday','absent_alert',
  'exam_sheet','holiday','book_return','admit_card','installment_reminder',
  'behaviour_note','merit_list','library_link','parent_link'));
