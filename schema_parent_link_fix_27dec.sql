-- Parent link fix (27 Dec 2026)
-- Live jaanch me parent_view har token par database error de raha tha
-- (column "token" does not exist), isliye link khul hi nahi raha tha.
-- Ye file teeno resolve functions ko sahi latest definition se
-- dobara banati hai: parent_view + portal_payment_info (22 Dec wala
-- bakaya hisaab sahit) aur employee_view. Token 10 akshar (naya)
-- aur 32 akshar (purana) dono chalenge; purane bheje link bhi
-- chalenge, dobara bhejne ki zaroorat nahi (token hash wahi hai).
-- Supabase SQL Editor me poori file ek baar chalaiye. Dobara
-- chalane par bhi surakshit hai.

-- Tathagata PSC Academy — Bakaya hisaab sudhar (22 Dec 2026)
-- Supabase SQL Editor me poora paste karke ek baar Run karo.
-- Niyam (app ke studentTotalDue jaisa hi):
--   * Khata student ke pehle fees-entry mahine se shuru hota hai;
--     usse pehle ke mahine kabhi nahi gine jate.
--   * System se pehle ka bakaya sirf pehli entry ke
--     'purana bakaya' (previous_balance) field se aata hai.
--   * Entry wale mahine ki dey rakam entry se; bina entry wala
--     mahina sirf tab jab student us mahine sakriya/enrolled tha.
--     Band student (chhodne ki tithi darj nahi) ki khud se poori
--     fees nahi judti — sirf entry wala bakaya.
--   * Chaloo mahine ki fees sakriya student ki; vilamb shulk
--     (Rs 100) sirf chaloo mahine, 7 taareekh ke baad.

create or replace function public.student_fee_balance(p_student uuid)
returns numeric
language plpgsql stable security definer set search_path = public as $$
declare
  s public.students;
  v_month text := to_char(now() at time zone 'Asia/Kolkata', 'YYYY-MM');
  v_today date := (now() at time zone 'Asia/Kolkata')::date;
  v_first text;
  v_opening numeric := 0;
  v_prev numeric := 0;
  v_cur_expected numeric := 0;
  v_cur_fee numeric := 0;
  v_cur_paid numeric := 0;
  v_recorded_late numeric := 0;
  v_adv_disc numeric := 0;
  v_late numeric := 0;
begin
  select * into s from public.students where id = p_student;
  if not found then return 0; end if;

  select min(f.month) into v_first
    from public.fees_payments f
   where f.student_id = s.id and f.deleted_at is null and f.month < v_month;

  if v_first is not null then
    select coalesce(max(f.previous_balance), 0) into v_opening
      from public.fees_payments f
     where f.student_id = s.id and f.deleted_at is null and f.month = v_first;

    -- Pehle entry mahine se chaloo mahine se pehle tak ka khata
    select coalesce(sum(x.expected - x.paid), 0) into v_prev
    from (
      select
        case when e.own_due is not null
             then greatest(e.own_due - e.adv_disc, 0)
             else public.student_month_fee(s.id, m.ym)
        end as expected,
        coalesce(e.paid, 0) as paid
      from (
        select to_char(d, 'YYYY-MM') as ym
          from generate_series(
            (v_first || '-01')::date,
            (v_month || '-01')::date - interval '1 month',
            interval '1 month') d
      ) m
      left join (
        select f.month,
               max(f.amount_due - coalesce(f.previous_balance, 0)) as own_due,
               max(coalesce(f.advance_discount, 0)) as adv_disc,
               sum(f.amount_paid) as paid
          from public.fees_payments f
         where f.student_id = s.id and f.deleted_at is null
         group by f.month
      ) e on e.month = m.ym
    ) x;
    v_prev := v_opening + v_prev;
  end if;

  -- Chaloo mahina
  v_cur_fee := public.student_month_fee(s.id, v_month);
  select coalesce(sum(f.amount_paid), 0),
         coalesce(max(case when f.late_fee_waived then 0
                           else coalesce(f.late_fee, 0) end), 0),
         coalesce(max(coalesce(f.advance_discount, 0)), 0),
         coalesce(max(f.amount_due - coalesce(f.previous_balance, 0)), 0)
    into v_cur_paid, v_recorded_late, v_adv_disc, v_cur_expected
    from public.fees_payments f
   where f.student_id = s.id and f.deleted_at is null and f.month = v_month;
  v_cur_expected := greatest(v_cur_fee, v_cur_expected);

  if v_recorded_late = 0
     and extract(day from v_today) > 7
     and v_cur_fee > 0
     and v_cur_paid < v_cur_expected + greatest(v_prev, 0)
     and not (s.admission_date is not null
              and to_char(s.admission_date, 'YYYY-MM') = v_month
              and s.admission_date > (v_month || '-07')::date)
  then
    v_late := 100;
  end if;

  return greatest(v_cur_expected + v_prev + v_late - v_adv_disc - v_cur_paid, 0);
end $$;

-- Ek mahine ki din-hisab fees (pravesh/chhodna/gap sahit).
-- Pravesh se pehle, chhodne ke baad, poora gap, ya band hai par
-- chhodne ki tithi darj nahi — fees 0.
create or replace function public.student_month_fee(p_student uuid, p_month text)
returns numeric
language plpgsql stable security definer set search_path = public as $$
declare
  s public.students;
  v_start date := (p_month || '-01')::date;
  v_end date := (p_month || '-01')::date + interval '1 month';
  v_days int := extract(day from (v_end - interval '1 day'))::int;
  v_left date;
  v_from date;
  v_to date;
  v_enrolled int;
  v_gap_days int := 0;
  v_waived boolean := false;
  v_full boolean := false;
  v_chargeable int;
  v_batch uuid;
  v_base numeric;
begin
  select * into s from public.students where id = p_student;
  if not found then return 0; end if;

  if s.active then
    v_left := null;
  else
    v_left := s.left_date;
    if v_left is null then
      select g.from_date into v_left
        from public.student_gaps g
       where g.student_id = s.id and g.deleted_at is null and g.to_date is null
       limit 1;
    end if;
    if v_left is null then return 0; end if; -- band, tithi darj nahi
  end if;

  v_from := greatest(v_start, coalesce(s.admission_date, v_start));
  v_to := least(v_end, coalesce(v_left, v_end));
  v_enrolled := greatest(least(v_to - v_from, v_days), 0);
  if v_enrolled <= 0 then return 0; end if;

  select coalesce(sum(greatest(
           least(coalesce(g.to_date, v_to), v_to)
           - greatest(g.from_date, v_from), 0)), 0),
         coalesce(bool_or(g.fee_mode = 'waived'), false),
         coalesce(bool_or(g.fee_mode = 'full'), false)
    into v_gap_days, v_waived, v_full
    from public.student_gaps g
   where g.student_id = s.id and g.deleted_at is null
     and g.from_date < v_to and coalesce(g.to_date, v_to) > v_from;
  v_gap_days := least(v_gap_days, v_enrolled);

  if v_gap_days >= v_enrolled or v_waived then
    v_chargeable := 0;
  elsif v_full and not exists (
      select 1 from public.student_gaps g
       where g.student_id = s.id and g.deleted_at is null
         and g.fee_mode <> 'full'
         and g.from_date < v_to and coalesce(g.to_date, v_to) > v_from)
  then
    v_chargeable := v_enrolled;
  else
    v_chargeable := v_enrolled - v_gap_days;
  end if;
  if v_chargeable <= 0 then return 0; end if;

  -- Batch: fee_from_month ke hisab se
  select c.to_batch_id into v_batch
    from public.student_batch_changes c
   where c.student_id = s.id and c.deleted_at is null
     and c.fee_from_month <= p_month
   order by c.fee_from_month desc limit 1;
  if v_batch is null then
    select c.from_batch_id into v_batch
      from public.student_batch_changes c
     where c.student_id = s.id and c.deleted_at is null
     order by c.fee_from_month asc limit 1;
  end if;
  v_batch := coalesce(v_batch, s.batch_id);

  v_base := greatest(coalesce(s.fee_amount,
      (select b.monthly_fee from public.batches b where b.id = v_batch), 0)
      - coalesce(s.discount, 0), 0);
  return round(v_base * v_chargeable / v_days);
end $$;

revoke all on function public.student_fee_balance(uuid) from public;
revoke all on function public.student_month_fee(uuid, text) from public;

create or replace function public.parent_view(p_token text)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_link public.parent_links;
  v_students jsonb := '[]'::jsonb;
  v_member jsonb := null;
  v_month text := to_char(now() at time zone 'Asia/Kolkata', 'YYYY-MM');
begin
  if p_token is null or length(p_token) < 8 then
    return jsonb_build_object('ok', false, 'error', 'Link sahi nahi hai');
  end if;
  select * into v_link from public.parent_links
   where token_hash = encode(sha256(convert_to(p_token, 'utf8')), 'hex');
  if not found then
    return jsonb_build_object('ok', false, 'error', 'Link sahi nahi hai');
  end if;
  if v_link.revoked_at is not null then
    return jsonb_build_object('ok', false,
      'error', 'Ye link academy ne band kar diya hai. Naya link ke liye academy se sampark karein: 89594 83233');
  end if;
  if v_link.expires_at < now() then
    return jsonb_build_object('ok', false,
      'error', 'Ye link purana ho gaya hai. Naya link ke liye academy se sampark karein: 89594 83233');
  end if;
  update public.parent_links
     set view_count = view_count + 1, last_viewed_at = now()
   where id = v_link.id;

  -- Student (ek, ya family ke sab bachche)
  select coalesce(jsonb_agg(x order by x->>'name'), '[]'::jsonb) into v_students
  from (
    select jsonb_build_object(
      'id', s.id, 'name', s.name,
      'batch', (select b.name from public.batches b where b.id = s.batch_id),
      'class_name', s.class_name,
      'admission_no', s.admission_no,
      'admission_date', s.admission_date,
      'monthly_fee', greatest(coalesce(s.fee_amount,
          (select b.monthly_fee from public.batches b where b.id = s.batch_id), 0)
          - coalesce(s.discount, 0), 0),
      'month', v_month,
      'month_due', coalesce(
          (select max(f.amount_due + f.late_fee) from public.fees_payments f
            where f.student_id = s.id and f.month = v_month
              and f.deleted_at is null),
          greatest(coalesce(s.fee_amount,
            (select b.monthly_fee from public.batches b where b.id = s.batch_id), 0)
            - coalesce(s.discount, 0), 0)),
      'month_paid', coalesce(
          (select sum(f.amount_paid) from public.fees_payments f
            where f.student_id = s.id and f.month = v_month
              and f.deleted_at is null), 0),
      'total_balance', public.student_fee_balance(s.id),
      'upcoming_tests', coalesce((
          select jsonb_agg(jsonb_build_object(
              'title', t.title, 'test_date', t.test_date)
            order by t.test_date asc, t.created_at asc)
          from (select * from public.tests
                 where batch_id = s.batch_id and deleted_at is null
                   and test_date >= (now() at time zone 'Asia/Kolkata')::date
                 order by test_date asc, created_at asc limit 5) t), '[]'::jsonb),
      'payments', coalesce((
          select jsonb_agg(jsonb_build_object(
              'month', f.month, 'amount_due', f.amount_due,
              'amount_paid', f.amount_paid, 'late_fee', f.late_fee,
              'paid_on', f.paid_on, 'method', f.method,
              'receipt_no', f.receipt_no) order by f.paid_on desc, f.created_at desc)
          from (select * from public.fees_payments
                 where student_id = s.id and deleted_at is null
                 order by paid_on desc, created_at desc limit 24) f), '[]'::jsonb),
      'exam_sheets', coalesce((
          select jsonb_agg(jsonb_build_object(
              'title', e.title, 'rows', e.rows, 'note', e.note)
            order by e.created_at desc)
          from (select * from public.exam_sheets
                 where batch_id = s.batch_id and deleted_at is null
                 order by created_at desc limit 3) e), '[]'::jsonb),
      'behaviour_notes', coalesce((
          select jsonb_agg(jsonb_build_object(
              'note_date', n.note_date, 'kind', n.kind, 'note', n.note)
            order by n.note_date desc, n.created_at desc)
          from (select * from public.student_behaviour_notes
                 where student_id = s.id and show_to_parent
                   and deleted_at is null
                 order by note_date desc, created_at desc limit 20) n),
          '[]'::jsonb),
      'merit', (
          select jsonb_build_object(
              'title', t.title, 'test_date', t.test_date,
              'batch', (select b.name from public.batches b
                         where b.id = t.batch_id),
              'max', coalesce((select sum((x->>'max')::numeric)
                  from jsonb_array_elements(t.subjects) x), 0),
              'rows', coalesce((
                  select jsonb_agg(jsonb_build_object(
                      'rank', r.rk, 'name', r.name, 'total', r.total,
                      'me', r.student_id = s.id) order by r.rk, r.name)
                  from (select m.student_id, st.name, m.total,
                          rank() over (order by m.total desc) as rk
                        from public.test_marks m
                        join public.students st on st.id = m.student_id
                        where m.test_id = t.id and not m.absent
                          and m.deleted_at is null
                          and st.deleted_at is null) r), '[]'::jsonb),
              'absent', coalesce((
                  select jsonb_agg(st.name order by st.name)
                  from public.test_marks m
                  join public.students st on st.id = m.student_id
                  where m.test_id = t.id and m.absent
                    and m.deleted_at is null and st.deleted_at is null),
                  '[]'::jsonb))
          from public.tests t
          where t.batch_id = s.batch_id and t.deleted_at is null
            and exists (select 1 from public.test_marks m
                         where m.test_id = t.id and m.deleted_at is null)
          order by t.test_date desc, t.created_at desc limit 1),
      'active', s.active,
      'attendance_all', jsonb_build_object(
          'present', (select count(*) from public.attendance a
                       where a.student_id = s.id and a.status = 'present'
                         and a.deleted_at is null),
          'absent', (select count(*) from public.attendance a
                      where a.student_id = s.id and a.status = 'absent'
                        and a.deleted_at is null),
          'leave', (select count(*) from public.attendance a
                     where a.student_id = s.id and a.status = 'leave'
                       and a.deleted_at is null),
          'today', (select a.status from public.attendance a
                     where a.student_id = s.id and a.deleted_at is null
                       and a.date = (now() at time zone 'Asia/Kolkata')::date
                     limit 1),
          'yesterday', (select a.status from public.attendance a
                     where a.student_id = s.id and a.deleted_at is null
                       and a.date = (now() at time zone 'Asia/Kolkata')::date - 1
                     limit 1)),
      'tests', coalesce((
          select jsonb_agg(jsonb_build_object(
              'title', t.title, 'test_date', t.test_date,
              'subjects', t.subjects, 'marks', m.marks,
              'total', m.total, 'percentage', m.percentage,
              'absent', m.absent,
              'max', coalesce((select sum((x->>'max')::numeric)
                  from jsonb_array_elements(t.subjects) x), 0))
            order by t.test_date desc, t.created_at desc)
          from (select * from public.test_marks
                 where student_id = s.id and deleted_at is null
                 order by created_at desc limit 20) m
          join public.tests t on t.id = m.test_id and t.deleted_at is null),
          '[]'::jsonb),
      'notices', coalesce((
          select jsonb_agg(jsonb_build_object(
              'title', n.title, 'body', n.body, 'event_date', n.event_date)
            order by n.created_at desc)
          from (select * from public.notices
                 where deleted_at is null and active
                   and audience in ('all','students')
                 order by created_at desc limit 10) n), '[]'::jsonb),
      'timetable', coalesce((
          select jsonb_agg(jsonb_build_object(
              'day_of_week', tt.day_of_week,
              'start_time', tt.start_time, 'end_time', tt.end_time,
              'subject', tt.subject, 'note', tt.note,
              'teacher', (select te.name from public.teachers te
                           where te.id = tt.teacher_id))
            order by tt.day_of_week, tt.start_time)
          from public.timetable tt
          where tt.batch_id = s.batch_id and tt.deleted_at is null
            and tt.active), '[]'::jsonb),
      'attendance', jsonb_build_object(
          'month', v_month,
          'present', (select count(*) from public.attendance a
                       where a.student_id = s.id and a.status = 'present'
                         and to_char(a.date, 'YYYY-MM') = v_month),
          'absent', (select count(*) from public.attendance a
                      where a.student_id = s.id and a.status = 'absent'
                        and to_char(a.date, 'YYYY-MM') = v_month),
          'leave', (select count(*) from public.attendance a
                     where a.student_id = s.id and a.status = 'leave'
                       and to_char(a.date, 'YYYY-MM') = v_month)),
      'library', (
          select jsonb_build_object('name', m.name, 'seat_no', m.seat_no,
              'fee_amount', m.fee_amount, 'month', v_month,
              'month_paid', coalesce((select sum(p.amount)
                  from public.library_payments p
                  where p.member_id = m.id and p.month = v_month
                    and p.deleted_at is null), 0),
              'payments', coalesce((
                  select jsonb_agg(jsonb_build_object(
                      'month', p.month, 'amount', p.amount,
                      'paid_on', p.paid_on, 'method', p.method,
                      'receipt_no', p.receipt_no)
                    order by p.paid_on desc, p.created_at desc)
                  from (select * from public.library_payments
                         where member_id = m.id and deleted_at is null
                         order by paid_on desc, created_at desc limit 24) p),
                  '[]'::jsonb))
              ,'books', coalesce((
                  select jsonb_agg(jsonb_build_object(
                      'title', bk.title, 'author', bk.author,
                      'issue_date', i.issue_date, 'due_date', i.due_date)
                    order by i.due_date)
                  from public.book_issues i
                  join public.books bk on bk.id = i.book_id
                  where i.member_id = m.id and i.status = 'issued'
                    and i.deleted_at is null), '[]'::jsonb)
          from public.library_members m
          where m.student_id = s.id and m.deleted_at is null
          order by m.active desc, m.created_at desc limit 1)
    ) as x
    from public.students s
    where s.deleted_at is null
      and (s.id = v_link.student_id
           or (v_link.family_id is not null and s.family_id = v_link.family_id))
  ) t;

  -- Library member (bahar wala member, student nahi)
  if v_link.library_member_id is not null then
    select jsonb_build_object(
      'id', m.id, 'name', m.name, 'seat_no', m.seat_no,
      'fee_amount', m.fee_amount, 'start_date', m.start_date,
      'month', v_month,
      'month_paid', coalesce((select sum(p.amount)
          from public.library_payments p
          where p.member_id = m.id and p.month = v_month
            and p.deleted_at is null), 0),
      'payments', coalesce((
          select jsonb_agg(jsonb_build_object(
              'month', p.month, 'amount', p.amount,
              'paid_on', p.paid_on, 'method', p.method,
              'receipt_no', p.receipt_no)
            order by p.paid_on desc, p.created_at desc)
          from (select * from public.library_payments
                 where member_id = m.id and deleted_at is null
                 order by paid_on desc, created_at desc limit 24) p),
          '[]'::jsonb))
    into v_member
    from public.library_members m
    where m.id = v_link.library_member_id and m.deleted_at is null;
  end if;

  return jsonb_build_object('ok', true, 'month', v_month,
    'students', v_students, 'library_member', v_member,
    'expires_at', v_link.expires_at);
end $$;
revoke all on function public.parent_view(text) from public;
grant execute on function public.parent_view(text) to anon, authenticated;


create or replace function public.portal_payment_info(p_token text)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_link public.parent_links;
  v_month text := to_char(now() at time zone 'Asia/Kolkata', 'YYYY-MM');
  v_students jsonb := '[]'::jsonb;
  v_requests jsonb := '[]'::jsonb;
  v_upi jsonb;
begin
  if p_token is null or length(p_token) < 8 then
    return jsonb_build_object('ok', false, 'error', 'Link sahi nahi hai');
  end if;
  select * into v_link from public.parent_links
   where token_hash = encode(sha256(convert_to(p_token, 'utf8')), 'hex');
  if not found or v_link.revoked_at is not null or v_link.expires_at < now() then
    return jsonb_build_object('ok', false, 'error', 'Link sahi nahi hai');
  end if;

  select coalesce(jsonb_agg(x order by x->>'name'), '[]'::jsonb) into v_students
  from (
    select jsonb_build_object(
      'id', s.id, 'name', s.name, 'family_id', s.family_id,
      'batch', (select b.name from public.batches b where b.id = s.batch_id),
      'monthly_fee', greatest(coalesce(s.fee_amount,
          (select b.monthly_fee from public.batches b where b.id = s.batch_id), 0)
          - coalesce(s.discount, 0), 0),
      'month', v_month,
      'month_due', public.student_fee_balance(s.id) + coalesce(
          (select sum(f.amount_paid) from public.fees_payments f
            where f.student_id = s.id and f.month = v_month
              and f.deleted_at is null), 0),
      'month_paid', coalesce(
          (select sum(f.amount_paid) from public.fees_payments f
            where f.student_id = s.id and f.month = v_month
              and f.deleted_at is null), 0)
    ) as x
    from public.students s
    where s.deleted_at is null and s.active
      and (s.id = v_link.student_id
           or (v_link.family_id is not null and s.family_id = v_link.family_id))
  ) t;

  select coalesce(jsonb_agg(jsonb_build_object(
      'id', r.id, 'month', r.month, 'amount', r.amount,
      'utr', r.utr, 'status', r.status,
      'reject_reason', r.reject_reason,
      'allocations', r.allocations,
      'created_at', r.created_at) order by r.created_at desc), '[]'::jsonb)
    into v_requests
  from (
    select * from public.online_payment_requests r
    where r.deleted_at is null
      and (r.student_id = v_link.student_id
           or (v_link.family_id is not null and r.family_id = v_link.family_id)
           or r.student_id in (
                select s.id from public.students s
                where v_link.family_id is not null
                  and s.family_id = v_link.family_id))
    order by r.created_at desc limit 10
  ) r;

  select jsonb_build_object(
      'upi_id', (select value from public.app_settings where key = 'academy_upi_id'),
      'upi_name', (select value from public.app_settings where key = 'academy_upi_name'),
      'upi_mobile', (select value from public.app_settings where key = 'academy_upi_mobile'))
    into v_upi;

  return jsonb_build_object(
    'ok', true, 'month', v_month,
    'family_id', v_link.family_id,
    'students', v_students,
    'total_due', coalesce((
      select sum(greatest((x->>'month_due')::numeric
                          - (x->>'month_paid')::numeric, 0))
      from jsonb_array_elements(v_students) x), 0),
    'upi', v_upi,
    'requests', v_requests);
end $$;
revoke all on function public.portal_payment_info(text) from public;
grant execute on function public.portal_payment_info(text) to anon, authenticated;

-- ---------- Salary link (employee_view) ----------
create or replace function public.employee_view(p_token text)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_link public.parent_links;
  v_emp jsonb := null;
  v_month text;
  v_salary numeric := 0;
begin
  if p_token is null or length(p_token) < 8 then
    return jsonb_build_object('ok', false, 'error', 'Link sahi nahi hai');
  end if;
  select * into v_link from public.parent_links
   where token_hash = encode(sha256(convert_to(p_token, 'utf8')), 'hex');
  if not found or (v_link.teacher_id is null and v_link.staff_id is null) then
    return jsonb_build_object('ok', false, 'error', 'Salary link nahi hai');
  end if;
  if v_link.revoked_at is not null then
    return jsonb_build_object('ok', false,
      'error', 'Ye link academy ne band kar diya hai. Naya link ke liye academy se sampark karein: 89594 83233');
  end if;
  if v_link.expires_at < now() then
    return jsonb_build_object('ok', false,
      'error', 'Ye link purana ho gaya hai. Naya link ke liye academy se sampark karein: 89594 83233');
  end if;
  v_month := coalesce(v_link.month,
    to_char(now() at time zone 'Asia/Kolkata', 'YYYY-MM'));
  v_salary := case when v_link.teacher_id is not null
    then coalesce((select monthly_salary from public.teacher_private
                    where teacher_id = v_link.teacher_id), 0)
    else coalesce((select monthly_salary from public.staff_private
                    where staff_id = v_link.staff_id), 0) end;

  select jsonb_build_object(
    'kind', case when v_link.teacher_id is not null then 'teacher' else 'staff' end,
    'name', coalesce(
      (select name from public.teachers where id = v_link.teacher_id),
      (select name from public.staff where id = v_link.staff_id)),
    'label', case when v_link.teacher_id is not null then 'Teaching Staff'
      else 'Non-Teaching Staff' || coalesce(
        ' · ' || nullif((select post from public.staff
                          where id = v_link.staff_id), ''), '') end,
    'monthly_salary', v_salary,
    'month', v_month,
    'month_paid', coalesce((select sum(amount) from public.staff_payments
        where type = 'salary' and month = v_month and deleted_at is null
          and ((v_link.teacher_id is not null and teacher_id = v_link.teacher_id)
            or (v_link.staff_id is not null and staff_id = v_link.staff_id))), 0),
    'month_baki', greatest(v_salary + coalesce((
        select sum(coalesce(bonus,0) - coalesce(deduction,0)
                   - coalesce(absent_deduction,0)
                   - coalesce(advance_recovery,0) - amount)
        from public.staff_payments
        where type = 'salary' and month = v_month and deleted_at is null
          and ((v_link.teacher_id is not null and teacher_id = v_link.teacher_id)
            or (v_link.staff_id is not null and staff_id = v_link.staff_id))), 0), 0),
    'advance_balance', greatest(coalesce((
        select sum(amount) from public.employee_advances
        where deleted_at is null
          and ((v_link.teacher_id is not null and teacher_id = v_link.teacher_id)
            or (v_link.staff_id is not null and staff_id = v_link.staff_id))), 0)
      - coalesce((
        select sum(p.advance_recovery) from public.staff_payments p
        join public.employee_advances a on a.id = p.advance_id
        where p.type = 'salary' and p.deleted_at is null
          and ((v_link.teacher_id is not null and a.teacher_id = v_link.teacher_id)
            or (v_link.staff_id is not null and a.staff_id = v_link.staff_id))), 0), 0),
    'payments', coalesce((
        select jsonb_agg(jsonb_build_object(
            'month', f.month, 'type', f.type, 'amount', f.amount,
            'base_amount', f.base_amount, 'bonus', f.bonus,
            'deduction', f.deduction,
            'absent_deduction', f.absent_deduction,
            'advance_recovery', f.advance_recovery, 'heads', f.heads,
            'paid_on', f.paid_on, 'method', f.method,
            'receipt_no', f.receipt_no, 'note', f.note)
          order by f.paid_on desc, f.created_at desc)
        from (select * from public.staff_payments
               where deleted_at is null
                 and ((v_link.teacher_id is not null and teacher_id = v_link.teacher_id)
                   or (v_link.staff_id is not null and staff_id = v_link.staff_id))
               order by paid_on desc, created_at desc limit 24) f), '[]'::jsonb)
  ) into v_emp;

  return jsonb_build_object('ok', true, 'employee', v_emp,
    'expires_at', v_link.expires_at);
end $$;
revoke all on function public.employee_view(text) from public;
grant execute on function public.employee_view(text) to anon, authenticated;
