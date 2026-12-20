export type Role = "admin" | "principal" | "teacher" | "staff" | "student";

export interface Profile {
  id: string;
  name: string;
  role: Role;
  active: boolean;
  email?: string | null;
  approved?: boolean | null;
  rejected?: boolean | null;
  created_at?: string;
}

export interface Batch {
  id: string;
  name: string;
  timing?: string | null;
  days?: string | null;
  fee_amount?: number | null;
  monthly_fee?: number | null;
  subjects?: Array<{ name: string; max: number }> | string[] | string | null;
  fee_cycle?: "monthly" | "yearly" | string;
  start_date?: string | null;
  active: boolean;
  deleted_at?: string | null;
}

export interface Student {
  id: string;
  name: string;
  parent_name?: string | null;
  father_name?: string | null;
  mother_name?: string | null;
  mobile?: string | null;
  father_mobile?: string | null;
  mother_mobile?: string | null;
  father_occupation?: string | null;
  mother_occupation?: string | null;
  portal_email?: string | null;
  class_name?: string | null;
  batch_id?: string | null;
  admission_no?: string | null;
  admission_date?: string | null;
  fee_amount?: number | null;
  discount?: number | null;
  address?: string | null;
  dob?: string | null;
  gender?: string | null;
  category?: string | null;
  religion?: string | null;
  left_reason?: string | null;
  left_date?: string | null;
  photo_url?: string | null;
  family_id?: string | null;
  active: boolean;
  deleted_at?: string | null;
  created_at?: string;
}

// Student gap (beech me band, phir wapas) — schema_student_gap.sql
// from_date = kis date se band, to_date = kis date se phir shuru
// (to_date khali = abhi band hai; ek student ka ek hi khula gap).
// fee_mode aadhe mahine ke liye: din ke hisab se / maaf / poori fees.
export type GapFeeMode = "days" | "waived" | "full";

export interface StudentGap {
  id: string;
  student_id: string;
  from_date: string;
  to_date?: string | null;
  reason?: string | null;
  fee_mode: GapFeeMode;
  created_by?: string | null;
  deleted_at?: string | null;
  created_at?: string;
  updated_at?: string;
}

// Student batch change — schema_batch_change.sql
// change_date = kis date se naya batch (attendance),
// fee_from_month ('YYYY-MM') = naye batch ki fees kis mahine se.
// from/to_batch_name naam ki copy hai, history ke liye.
export interface StudentBatchChange {
  id: string;
  student_id: string;
  from_batch_id?: string | null;
  to_batch_id?: string | null;
  from_batch_name?: string | null;
  to_batch_name?: string | null;
  change_date: string;
  fee_from_month: string;
  reason?: string | null;
  created_by?: string | null;
  deleted_at?: string | null;
  created_at?: string;
  updated_at?: string;
}

export interface Teacher {
  id: string;
  profile_id?: string | null;
  name: string;
  mobile?: string | null;
  email?: string | null;
  qualification?: string | null;
  experience?: string | null;
  dob?: string | null;
  gender?: string | null;
  address?: string | null;
  joining_date?: string | null;
  employment_type?: string | null;
  photo_url?: string | null;
  active: boolean;
  deleted_at?: string | null;
}

export interface StaffMember {
  id: string;
  profile_id?: string | null;
  name: string;
  post?: string | null;
  mobile?: string | null;
  email?: string | null;
  joining_date?: string | null;
  qualification?: string | null;
  experience?: string | null;
  dob?: string | null;
  gender?: string | null;
  address?: string | null;
  employment_type?: string | null;
  photo_url?: string | null;
  active: boolean;
  deleted_at?: string | null;
}

export interface FeePayment {
  id: string;
  student_id: string;
  month: string;
  amount_due?: number | null;
  amount_paid: number;
  late_fee?: number | null;
  late_fee_waived?: boolean | null;
  previous_balance?: number | null;
  advance_months?: number | null;
  advance_discount?: number | null;
  advance_group?: string | null;
  family_group?: string | null;
  heads?: Record<string, number> | null;
  paid_on: string;
  method: string;
  receipt_no?: string | null;
  note?: string | null;
  collected_by?: string | null;
  deleted_at?: string | null;
  created_at?: string;
}

export interface FeeHead {
  id: string;
  batch_id?: string | null;
  head: string;
  amount: number;
  active: boolean;
}

export interface AttendanceRow {
  id?: string;
  student_id: string;
  batch_id: string;
  date: string;
  status: "present" | "absent" | "leave";
  remark?: string | null;
  marked_by?: string | null;
}

export interface LibrarySettings {
  id: number;
  total_seats: number | null;
  fee_amount: number | null;
  timing: string | null;
  fine_per_day?: number | null;
  fine_grace_days?: number | null;
}

export interface LibraryMember {
  id: string;
  name: string;
  mobile?: string | null;
  student_id?: string | null;
  seat_no?: number | null;
  start_date?: string | null;
  fee_amount?: number | null;
  active: boolean;
  deleted_at?: string | null;
}

export interface LibraryPayment {
  id: string;
  member_id: string;
  month: string;
  amount: number;
  paid_on: string;
  method: string;
  receipt_no?: string | null;
  kind?: string | null;
  book_issue_id?: string | null;
  deleted_at?: string | null;
}

export interface Book {
  id: string;
  title: string;
  author?: string | null;
  category?: string | null;
  copies: number;
  available: number;
  active: boolean;
  deleted_at?: string | null;
}

export interface BookIssue {
  id: string;
  book_id: string;
  member_id: string;
  issue_date: string;
  due_date: string;
  return_date?: string | null;
  status: "issued" | "returned";
  fine_amount?: number | null;
  fine_paid?: boolean | null;
  fine_waived?: boolean | null;
  deleted_at?: string | null;
}

// Vetan ki mad (head): bhatta (allowance) ya katauti (deduction).
// staff_payments.heads (jsonb) me yahi suchi save hoti hai.
export interface SalaryHead {
  head: string;
  amount: number;
  kind: "allowance" | "deduction";
}

// staff_payments — sirf Admin (RLS). amount = haath me di gayi
// shudh rakam. bonus/deduction khano me heads ka kul bhi juda
// hota hai, taaki purana baki-hisab (employee_view) sahi rahe;
// slip par shudh bonus/katauti heads ghata kar dikhaya jata hai.
export interface StaffPayment {
  id: string;
  teacher_id?: string | null;
  staff_id?: string | null;
  month: string;
  type: "salary" | "advance" | string;
  amount: number;
  base_amount?: number | null;
  bonus?: number | null;
  deduction?: number | null;
  absent_deduction?: number | null;
  advance_recovery?: number | null;
  advance_id?: string | null;
  advance_ledger_id?: string | null;
  heads?: SalaryHead[] | null;
  paid_on: string;
  method: string;
  receipt_no?: string | null;
  note?: string | null;
  paid_by?: string | null;
  deleted_at?: string | null;
  created_at?: string;
}

// employee_advances — advance/loan ledger, sirf Admin (RLS).
// Baki = amount − us advance par hui kul advance_recovery.
export interface EmployeeAdvance {
  id: string;
  teacher_id?: string | null;
  staff_id?: string | null;
  amount: number;
  given_on: string;
  monthly_recovery?: number | null;
  method?: string | null;
  note?: string | null;
  deleted_at?: string | null;
  created_at?: string;
}

export interface Session {
  id: string;
  name: string;
  start_date: string;
  end_date: string;
  is_current: boolean;
  active: boolean;
}

export interface IncomeEntry {
  id: string;
  date: string;
  category: string;
  amount: number;
  note?: string | null;
  method: string;
  session_id?: string | null;
  deleted_at?: string | null;
}

export interface ExpenseEntry {
  id: string;
  date: string;
  category: string;
  amount: number;
  paid_to?: string | null;
  method: string;
  note?: string | null;
  session_id?: string | null;
  recurring_id?: string | null;
  month?: string | null;
  deleted_at?: string | null;
}

export interface RecurringExpense {
  id: string;
  name: string;
  category: string;
  amount: number;
  day_of_month: number;
  paid_to?: string | null;
  method: string;
  note?: string | null;
  active: boolean;
}

// Operations — schema_pro_features.sql (notices / enquiries /
// leave_requests / visitors / inventory_items / inventory_moves).
// Rights (RLS): enquiry, visitor, stock = Admin+Principal (isManager);
// notice sab login wale dekhen, likhna manager; leave apni khud,
// manzoori manager.
export type NoticeAudience = "all" | "students" | "teachers" | "staff";

export interface Notice {
  id: string;
  title: string;
  body?: string | null;
  event_date?: string | null;
  audience?: NoticeAudience | string | null;
  active: boolean;
  deleted_at?: string | null;
  created_at?: string;
  updated_at?: string;
}

export type EnquiryStatus =
  | "new"
  | "contacted"
  | "visit"
  | "admitted"
  | "not_interested";

export interface Enquiry {
  id: string;
  name: string;
  mobile?: string | null;
  batch_id?: string | null;
  follow_up_date?: string | null;
  status: EnquiryStatus | string;
  note?: string | null;
  student_id?: string | null;
  deleted_at?: string | null;
  created_at?: string;
  updated_at?: string;
}

export type LeaveStatus = "pending" | "approved" | "rejected";

export interface LeaveRequest {
  id: string;
  teacher_id?: string | null;
  staff_id?: string | null;
  profile_id?: string | null;
  from_date: string;
  to_date: string;
  reason?: string | null;
  status: LeaveStatus | string;
  decided_by?: string | null;
  decided_at?: string | null;
  deleted_at?: string | null;
  created_at?: string;
  updated_at?: string;
}

export interface Visitor {
  id: string;
  name: string;
  mobile?: string | null;
  purpose?: string | null;
  person_to_meet?: string | null;
  visit_date: string;
  in_time?: string | null;
  out_time?: string | null;
  deleted_at?: string | null;
  created_at?: string;
  updated_at?: string;
}

export interface InventoryItem {
  id: string;
  name: string;
  category?: string | null;
  unit?: string | null;
  stock_qty: number;
  low_stock?: number | null;
  deleted_at?: string | null;
  created_at?: string;
  updated_at?: string;
}

export interface InventoryMove {
  id: string;
  item_id: string;
  type: "in" | "out" | string;
  qty: number;
  note?: string | null;
  move_date: string;
  created_by?: string | null;
  deleted_at?: string | null;
  created_at?: string;
  updated_at?: string;
}

export interface TestItem {
  id: string;
  batch_id: string;
  title: string;
  test_date: string;
  subjects?: Array<{ name: string; max: number }> | null;
  note?: string | null;
  created_by?: string | null;
  deleted_at?: string | null;
  created_at?: string;
}

export interface TestMark {
  id?: string;
  test_id: string;
  student_id: string;
  marks?: Record<string, number> | null;
  absent: boolean;
  total: number;
  percentage: number;
  created_by?: string | null;
  deleted_at?: string | null;
}

export interface TimetableSlot {
  id: string;
  batch_id: string;
  /** DB int: 0 = Sunday ... 6 = Saturday (JS getDay()). String tolerated from older data. */
  day_of_week: number | string;
  start_time: string;
  end_time: string;
  subject: string;
  teacher_id?: string | null;
  note?: string | null;
  active: boolean;
}

export interface ActivityLog {
  id: string;
  actor?: string | null;
  actor_name?: string | null;
  action: string;
  table_name?: string | null;
  record_id?: string | null;
  description?: string | null;
  before_data?: unknown;
  after_data?: unknown;
  undone?: boolean;
  created_at: string;
}

export interface AppRoute {
  id:
    | "dashboard"
    | "students"
    | "attendance"
    | "fees"
    | "library"
    | "academics"
    | "staff"
    | "accounts"
    | "operations"
    | "reports"
    | "settings";
  sub?: string;
}
