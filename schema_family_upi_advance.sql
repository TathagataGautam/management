-- ============================================================
-- Section 49 — Family/Sibling + Online UPI (portal) + Advance
-- fees + Fee Heads (19 Dec 2026)
-- Supabase SQL Editor me poora paste karke ek baar Run karo.
-- Pehle ke schema chale hone chahiye (families, students.family_id,
-- fees_payments advance_*/family_group/heads, fee_heads,
-- online_payment_requests, parent_links, app_settings,
-- is_admin = Admin+Principal, is_super_admin = sirf Admin).
--
-- Kya banta hai:
-- * Portal (parent link token) se UPI payment request bhejna:
--   submit_online_payment() — token jaanch kar, sirf usi link ke
--   student / usi family ke bhai-behen ke hisse kabul karta hai.
--   UTR zaroori hai; ek UTR do baar pending/confirmed nahi hoga
--   (purana unique index).
-- * portal_payment_info() — portal par family ka kul baki,
--   har student ka hissa, academy UPI (id/naam/mobile) aur
--   bheji hui requests ki sthiti.
-- * Online payment confirm/reject SIRF Admin (is_super_admin).
--   Principal fees jod sakta hai, par online pushti aur kul
--   sangrah sirf Admin ke paas rahega.
-- * Fee heads me apna head naam bhi chalega (purani band suchi
--   wala check hata kar lambai ki jaanch).
-- * Advance fees: advance_months 1-12 ki jaanch.
-- Migration na chala ho to app tootta nahi — portal par UPI
-- hissa nahi dikhega, baaki screen chalti rahegi.
-- ============================================================

-- ---------- Online request: reject ki jaankari ----------
alter table public.online_payment_requests
  add column if not exists rejected_by uuid references public.profiles(id) on delete set null;
alter table public.online_payment_requests
  add column if not exists rejected_at timestamptz;
alter table public.online_payment_requests
  add column if not exists reject_reason text;

-- ---------- Fee heads: apna naam bhi ----------
alter table public.fee_heads drop constraint if exists fee_heads_head_check;
do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'fee_heads_head_len_check'
      and conrelid = 'public.fee_heads'::regclass
  ) then
    alter table public.fee_heads
      add constraint fee_heads_head_len_check
      check (char_length(btrim(head)) between 1 and 60);
  end if;
end $$;

-- ---------- Advance fees: 1-12 mahine ----------
do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'fees_advance_months_check'
      and conrelid = 'public.fees_payments'::regclass
  ) then
    alter table public.fees_payments
      add constraint fees_advance_months_check
      check (advance_months is null or advance_months between 1 and 12);
  end if;
end $$;

-- ---------- Portal payment jaankari (token se) ----------
-- parent_view ko chhue bina alag function: family ka kul baki,
-- har student ka is mahine ka hissa, UPI settings, requests.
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
      'month_due', coalesce(
          (select max(f.amount_due) from public.fees_payments f
            where f.student_id = s.id and f.month = v_month
              and f.deleted_at is null),
          greatest(coalesce(s.fee_amount,
            (select b.monthly_fee from public.batches b where b.id = s.batch_id), 0)
            - coalesce(s.discount, 0), 0)),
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

-- ---------- Portal se UPI request bhejna (token se) ----------
-- Allocations: [{"student_id":..,"student_name":..,"month":"2026-12",
--   "amount_due":1500,"amount_paid":1500,"late_fee":0,
--   "previous_balance":0}, ...]
-- Har student link ke dayre me hona chahiye; kul rakam hisson ke
-- jod ke barabar hogi (server khud jodta hai, client ki kul rakam
-- par bharosa nahi).
create or replace function public.submit_online_payment(
  p_token text,
  p_month text,
  p_allocations jsonb,
  p_utr text,
  p_payer_name text default null,
  p_payer_mobile text default null,
  p_note text default null)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_link public.parent_links;
  v_item jsonb;
  v_sid uuid;
  v_total numeric := 0;
  v_count int := 0;
  v_family uuid;
  v_id uuid;
  v_utr text := btrim(coalesce(p_utr, ''));
  v_clean jsonb := '[]'::jsonb;
  v_name text;
  v_due numeric;
  v_paid numeric;
  v_share numeric;
begin
  if p_token is null or length(p_token) < 8 then
    raise exception 'Link sahi nahi hai';
  end if;
  select * into v_link from public.parent_links
   where token_hash = encode(sha256(convert_to(p_token, 'utf8')), 'hex');
  if not found or v_link.revoked_at is not null or v_link.expires_at < now() then
    raise exception 'Link sahi nahi hai';
  end if;
  if p_month is null or p_month !~ '^[0-9]{4}-[0-9]{2}$' then
    raise exception 'Mahina sahi nahi hai';
  end if;
  if v_utr !~ '^[A-Za-z0-9]{6,30}$' then
    raise exception 'UTR sahi nahi hai — UPI app me dikha number bhariye';
  end if;
  if p_allocations is null
     or jsonb_typeof(p_allocations) <> 'array'
     or jsonb_array_length(p_allocations) = 0
     or jsonb_array_length(p_allocations) > 20 then
    raise exception 'Kisi student ka hissa nahi hai';
  end if;

  for v_item in select * from jsonb_array_elements(p_allocations) loop
    v_sid := (v_item ->> 'student_id')::uuid;
    if v_sid is null or not exists (
      select 1 from public.students s
      where s.id = v_sid and s.deleted_at is null and s.active
        and (s.id = v_link.student_id
             or (v_link.family_id is not null and s.family_id = v_link.family_id))) then
      raise exception 'Payment ka student is link se mel nahi khata';
    end if;
    v_share := coalesce((v_item ->> 'amount_paid')::numeric, 0);
    if v_share <= 0 then
      raise exception 'Har hisse ki rakam 0 se zyada honi chahiye';
    end if;
    -- Kul dey server khud nikalta hai (client ke amount_due par
    -- bharosa nahi): entry wala dey ya mahine ki fees, jo mile.
    select s.name,
           coalesce(
             (select max(f.amount_due) from public.fees_payments f
               where f.student_id = s.id and f.month = p_month
                 and f.deleted_at is null),
             greatest(coalesce(s.fee_amount,
               (select b.monthly_fee from public.batches b
                 where b.id = s.batch_id), 0)
               - coalesce(s.discount, 0), 0)),
           coalesce(
             (select sum(f.amount_paid) from public.fees_payments f
               where f.student_id = s.id and f.month = p_month
                 and f.deleted_at is null), 0)
      into v_name, v_due, v_paid
      from public.students s where s.id = v_sid;
    if v_share > greatest(v_due - v_paid, 0) + 0.01 then
      raise exception '% ka hissa bakaya se zyada hai', v_name;
    end if;
    v_clean := v_clean || jsonb_build_object(
      'student_id', v_sid, 'student_name', v_name, 'month', p_month,
      'amount_due', v_due, 'amount_paid', v_share,
      'late_fee', 0, 'previous_balance', 0);
    v_total := v_total + v_share;
    v_count := v_count + 1;
    if v_family is null then
      select s.family_id into v_family from public.students s where s.id = v_sid;
    end if;
  end loop;
  if v_link.family_id is not null then
    v_family := v_link.family_id;
  end if;

  begin
    insert into public.online_payment_requests
      (student_id, family_id, month, amount, allocations, utr,
       payer_name, payer_mobile, note, status)
    values
      (case when v_count = 1
            then (v_clean -> 0 ->> 'student_id')::uuid else null end,
       v_family, p_month, v_total, v_clean, v_utr,
       nullif(btrim(coalesce(p_payer_name, '')), ''),
       nullif(btrim(coalesce(p_payer_mobile, '')), ''),
       nullif(btrim(coalesce(p_note, '')), ''),
       'pending')
    returning id into v_id;
  exception when unique_violation then
    raise exception 'Ye UTR pehle se bheja ja chuka hai';
  end;

  return jsonb_build_object('ok', true, 'id', v_id, 'amount', v_total);
end $$;
revoke all on function public.submit_online_payment(text, text, jsonb, text, text, text, text)
  from public;
grant execute on function public.submit_online_payment(text, text, jsonb, text, text, text, text)
  to anon, authenticated;

-- ---------- Online confirm: SIRF Admin ----------
-- Purana function Admin+Principal dono ko deta tha; ab pushti
-- sirf Admin karega (kul sangrah wala niyam). Baaki hisaab wahi:
-- har allocation ki alag fees entry, family_group se judi hui.
create or replace function public.confirm_online_payment(p_request uuid)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_req public.online_payment_requests%rowtype;
  v_item jsonb;
  v_group uuid;
  v_ids uuid[] := '{}';
  v_fee_id uuid;
  v_total numeric := 0;
  v_sid uuid;
begin
  if not public.is_super_admin() then
    raise exception 'Online payment sirf Admin confirm kar sakta hai';
  end if;
  select * into v_req from public.online_payment_requests
   where id = p_request and deleted_at is null for update;
  if not found then
    raise exception 'Payment request nahi mili';
  end if;
  if v_req.status <> 'pending' then
    raise exception 'Ye payment pehle se % hai', v_req.status;
  end if;
  if jsonb_array_length(coalesce(v_req.allocations, '[]'::jsonb)) = 0 then
    raise exception 'Payment me kisi student ka hissa nahi hai';
  end if;
  v_group := case when jsonb_array_length(v_req.allocations) > 1
                  then gen_random_uuid() else null end;
  for v_item in select * from jsonb_array_elements(v_req.allocations) loop
    v_sid := (v_item ->> 'student_id')::uuid;
    if v_sid is null or not exists (
      select 1 from public.students s where s.id = v_sid
        and s.deleted_at is null
        and (s.id = v_req.student_id
             or (v_req.family_id is not null and s.family_id = v_req.family_id)
             or s.profile_id = v_req.submitted_by)) then
      raise exception 'Payment ka student request se mel nahi khata';
    end if;
    v_total := v_total + coalesce((v_item ->> 'amount_paid')::numeric, 0);
    insert into public.fees_payments
      (student_id, month, amount_due, amount_paid, late_fee,
       late_fee_waived, paid_on, method, collected_by, heads,
       previous_balance, family_group, payment_request_id, note)
    values
      (v_sid,
       coalesce(v_item ->> 'month', v_req.month),
       coalesce((v_item ->> 'amount_due')::numeric, 0),
       coalesce((v_item ->> 'amount_paid')::numeric, 0),
       coalesce((v_item ->> 'late_fee')::numeric, 0),
       false, current_date, 'upi', auth.uid(), '[]'::jsonb,
       coalesce((v_item ->> 'previous_balance')::numeric, 0),
       v_group, v_req.id,
       'Online UPI' || case when v_req.utr is not null and v_req.utr <> ''
                            then ' · UTR ' || v_req.utr else '' end)
    returning id into v_fee_id;
    v_ids := v_ids || v_fee_id;
  end loop;
  if abs(v_total - v_req.amount) > 0.01 then
    raise exception 'Hisson ka jod kul rakam se mel nahi khata';
  end if;
  update public.online_payment_requests
     set status = 'confirmed', confirmed_by = auth.uid(),
         confirmed_at = now(), family_group = v_group,
         updated_at = now()
   where id = v_req.id;
  return jsonb_build_object('fee_ids', to_jsonb(v_ids),
                            'family_group', v_group);
end $$;
revoke all on function public.confirm_online_payment(uuid)
  from public, anon;
grant execute on function public.confirm_online_payment(uuid)
  to authenticated;

-- ---------- Online reject: SIRF Admin ----------
create or replace function public.reject_online_payment(
  p_request uuid, p_reason text default null)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_req public.online_payment_requests%rowtype;
begin
  if not public.is_super_admin() then
    raise exception 'Online payment sirf Admin reject kar sakta hai';
  end if;
  select * into v_req from public.online_payment_requests
   where id = p_request and deleted_at is null for update;
  if not found then
    raise exception 'Payment request nahi mili';
  end if;
  if v_req.status <> 'pending' then
    raise exception 'Ye payment pehle se % hai', v_req.status;
  end if;
  update public.online_payment_requests
     set status = 'rejected', rejected_by = auth.uid(),
         rejected_at = now(),
         reject_reason = nullif(btrim(coalesce(p_reason, '')), ''),
         updated_at = now()
   where id = v_req.id;
  return jsonb_build_object('ok', true, 'id', v_req.id);
end $$;
revoke all on function public.reject_online_payment(uuid, text)
  from public, anon;
grant execute on function public.reject_online_payment(uuid, text)
  to authenticated;
