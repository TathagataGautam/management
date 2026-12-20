import { sb } from "./supabase";
import type { ActivityLog } from "./types";
import { canEditAttendanceDate } from "./attendanceGuard";

const ATTENDANCE_TABLES = new Set([
  "attendance",
  "teacher_attendance",
  "staff_attendance",
  "library_attendance",
]);

// Undo/redo se bhi pichhli tarikh ki upasthiti sirf Admin badle.
async function guardPastAttendance(
  tableName: string,
  current: Record<string, unknown>
): Promise<void> {
  if (!ATTENDANCE_TABLES.has(tableName)) return;
  const date = typeof current.date === "string" ? current.date : "";
  const {
    data: { user },
  } = await sb.auth.getUser();
  if (!(await canEditAttendanceDate(date, user?.id))) {
    throw new Error(
      "Only the Admin can change attendance for a past date."
    );
  }
}

// ------------------------------------------------------------------
// Activity-log undo — sirf tab, jab before_data se purani sthiti
// surakshit roop se wapas rakhi ja sakti hai.
//
// Suraksha ke niyam:
//  * Sirf whitelist wali tables (id primary key wali). profiles,
//    app_settings, sms_queue, parent_links, activity_log kabhi nahi —
//    unme adhikar / mobile / link-hash hote hain.
//  * before_data ek plain object hona chahiye; usme id ho to woh
//    record_id se milna chahiye, warna undo nahi hoga.
//  * Sirf before_data me aaye column hi wapas likhe jate hain
//    (partial before_data = partial undo). id / created_at /
//    updated_at kabhi upar se nahi likhe jate.
//  * Pehle vartamaan record padha jata hai; record na mile to undo
//    ruk jata hai. Safal undo ke baad hi log par undone=true lagta
//    hai, aur ek naya log banta hai jiska before_data undo se pehle
//    ki sthiti hai — taaki undo ko bhi wapas liya ja sake.
// ------------------------------------------------------------------

export const UNDOABLE_TABLES = new Set([
  "students",
  "batches",
  "teachers",
  "staff",
  "sessions",
  "fees_payments",
  "fee_installments",
  "attendance",
  "teacher_attendance",
  "staff_attendance",
  "library_attendance",
  "library_members",
  "library_payments",
  "books",
  "book_issues",
  "enquiries",
  "notices",
  "inventory_items",
  "inventory_moves",
  "income_entries",
  "expenses",
  "recurring_expenses",
  "tests",
  "test_marks",
  "exam_sheets",
  "timetable",
  "student_gaps",
  "student_batch_changes",
  "student_behaviour_notes",
  "leave_requests",
  "visitors",
  "fee_heads",
  "families",
  "employee_advances",
  "staff_payments",
  "payroll_heads",
  "online_payment_requests",
]);

const STRIP_KEYS = new Set(["id", "created_at", "updated_at"]);
const KEY_RE = /^[a-z][a-z0-9_]*$/;

export type UndoBlockReason =
  | "already-undone"
  | "no-record"
  | "table-not-allowed"
  | "no-before-data"
  | "before-id-mismatch"
  | "empty-before-data";

export interface UndoCheck {
  ok: boolean;
  reason?: UndoBlockReason;
  /** Wapas likhe jaane wale column (before_data se, saaf kiye hue). */
  patch?: Record<string, unknown>;
  /** Bulk badlav: har record ki purani sthiti (id ke saath). */
  bulk?: Array<{ id: string; patch: Record<string, unknown> }>;
}

/** Bulk before_data (array) ko saaf panktio me badlo. */
export function bulkRows(
  log: ActivityLog
): Array<{ id: string; patch: Record<string, unknown> }> {
  if (!Array.isArray(log.before_data)) return [];
  const out: Array<{ id: string; patch: Record<string, unknown> }> = [];
  for (const item of log.before_data) {
    if (!isPlainObject(item) || item.id === undefined || item.id === null)
      continue;
    const patch: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(item)) {
      if (STRIP_KEYS.has(key) || !KEY_RE.test(key)) continue;
      if (value === undefined || typeof value === "function") continue;
      patch[key] = value;
    }
    if (Object.keys(patch).length > 0)
      out.push({ id: String(item.id), patch });
  }
  return out;
}

/**
 * Kya ye vyakti is badlav ko wapas le sakta hai?
 * Admin sabka; baaki sirf apna kiya hua badlav (actor = khud).
 */
export function canUndoLog(
  log: ActivityLog,
  profileId: string | null | undefined,
  isAdmin: boolean
): boolean {
  if (isAdmin) return true;
  return !!profileId && !!log.actor && String(log.actor) === String(profileId);
}

const isPlainObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);

export function checkUndo(log: ActivityLog): UndoCheck {
  if (log.undone) return { ok: false, reason: "already-undone" };
  if (!log.table_name || !UNDOABLE_TABLES.has(log.table_name))
    return { ok: false, reason: "table-not-allowed" };
  // Bulk badlav: before_data ek suchi (array) hai, har panti me id.
  // Isme ek record_id nahi hota, isliye ye jaanch pehle hai.
  if (Array.isArray(log.before_data)) {
    const rows = bulkRows(log);
    return rows.length > 0
      ? { ok: true, bulk: rows }
      : { ok: false, reason: "empty-before-data" };
  }
  if (!log.record_id) return { ok: false, reason: "no-record" };
  if (!isPlainObject(log.before_data))
    return { ok: false, reason: "no-before-data" };
  const before = log.before_data;
  if (
    before.id !== undefined &&
    before.id !== null &&
    String(before.id) !== String(log.record_id)
  )
    return { ok: false, reason: "before-id-mismatch" };

  const patch: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(before)) {
    if (STRIP_KEYS.has(key) || !KEY_RE.test(key)) continue;
    // Sirf JSON-safe maan: number/string/boolean/null, ya unhi ka
    // array/object (jsonb column, jaise heads/subjects).
    if (value === undefined || typeof value === "function") continue;
    patch[key] = value;
  }
  if (Object.keys(patch).length === 0)
    return { ok: false, reason: "empty-before-data" };
  return { ok: true, patch };
}

export const undoBlockLabel = (
  reason: UndoBlockReason | undefined,
  hi: boolean
): string => {
  switch (reason) {
    case "already-undone":
      return hi ? "वापस लिया जा चुका है" : "Already undone";
    case "no-record":
      return hi
        ? "इस गतिविधि से कोई एक रिकॉर्ड जुड़ा नहीं है"
        : "No single record is linked to this activity";
    case "table-not-allowed":
      return hi
        ? "इस प्रकार के रिकॉर्ड को यहाँ से वापस नहीं लिया जा सकता"
        : "This kind of record cannot be undone from here";
    case "before-id-mismatch":
      return hi
        ? "पहले की जानकारी इस रिकॉर्ड से मेल नहीं खाती"
        : "The saved earlier data does not match this record";
    case "no-before-data":
    case "empty-before-data":
    default:
      return hi
        ? "पहले की जानकारी सहेजी नहीं गई थी, इसलिए वापस नहीं लिया जा सकता"
        : "The earlier data was not saved, so this cannot be undone";
  }
};

export interface UndoResult {
  /** Undo se pehle ki vartamaan sthiti (naye log ke before_data ke liye). */
  currentBeforeUndo: Record<string, unknown>;
}

/**
 * Ek activity log ko undo kijiye. Galti par Error fenkta hai;
 * aadha kaam nahi chhodta — record wapas rakhne ke baad hi
 * log par undone=true lagta hai.
 */
export async function undoActivity(log: ActivityLog): Promise<UndoResult> {
  const check = checkUndo(log);
  if (!check.ok || !log.table_name) {
    throw new Error(undoBlockLabel(check.reason, false));
  }
  // Bulk badlav: har record ki purani sthiti ek-ek karke wapas.
  if (check.bulk && check.bulk.length > 0) {
    const currents: Array<Record<string, unknown>> = [];
    for (const row of check.bulk) {
      const { data: current, error: readError } = await sb
        .from(log.table_name)
        .select("*")
        .eq("id", row.id)
        .maybeSingle();
      if (readError) throw readError;
      if (!current) continue;
      await guardPastAttendance(
        log.table_name,
        current as Record<string, unknown>
      );
      const { data: updated, error: updateError } = await sb
        .from(log.table_name)
        .update(row.patch)
        .eq("id", row.id)
        .select("id");
      if (updateError) throw updateError;
      if (updated && updated.length > 0)
        currents.push({
          id: row.id,
          ...Object.fromEntries(
            Object.keys(row.patch).map((k) => [
              k,
              (current as Record<string, unknown>)[k] ?? null,
            ])
          ),
        });
    }
    if (currents.length === 0)
      throw new Error(
        "None of those records exist any more, so this cannot be undone."
      );
    const { error: markError } = await sb
      .from("activity_log")
      .update({ undone: true, after_data: currents })
      .eq("id", log.id);
    if (markError)
      throw new Error(
        `The records were restored, but marking the log as undone failed: ${markError.message}`
      );
    return { currentBeforeUndo: { bulk: currents } };
  }
  if (!check.patch || !log.record_id) {
    throw new Error(undoBlockLabel(check.reason, false));
  }

  const { data: current, error: readError } = await sb
    .from(log.table_name)
    .select("*")
    .eq("id", log.record_id)
    .maybeSingle();
  if (readError) throw readError;
  if (!current) {
    throw new Error(
      "The record no longer exists, so this cannot be undone."
    );
  }
  await guardPastAttendance(log.table_name, current as Record<string, unknown>);

  const { data: updated, error: updateError } = await sb
    .from(log.table_name)
    .update(check.patch)
    .eq("id", log.record_id)
    .select("id");
  if (updateError) throw updateError;
  if (!updated || updated.length === 0)
    throw new Error("The record could not be changed, so this was not undone.");

  const { error: markError } = await sb
    .from("activity_log")
    .update({
      undone: true,
      after_data: Object.fromEntries(
        Object.keys(check.patch).map((k) => [
          k,
          (current as Record<string, unknown>)[k] ?? null,
        ])
      ),
    })
    .eq("id", log.id);
  if (markError) {
    // Record wapas rakh diya gaya hai, par log par nishan nahi laga.
    // Dobara undo dabane se wahi sthiti phir likhi jayegi (nuksan
    // nahi), phir bhi sach batana zaroori hai.
    throw new Error(
      `The record was restored, but marking the log as undone failed: ${markError.message}`
    );
  }

  return { currentBeforeUndo: current as Record<string, unknown> };
}

// ------------------------------------------------------------------
// Redo — undo kiye hue badlav ko phir se lagana.
// Undo ke samay jo sthiti lagayi gayi thi woh log ke after_data me
// rakhi jati hai; redo usi ko ulta karta hai: asal badlav wali
// sthiti (undo se pehle wali) phir lagti hai aur log ka undone
// nishan hat jata hai. Purane undone log, jinme after_data nahi
// hai, redo nahi honge — saaf bata diya jayega.
// ------------------------------------------------------------------

export interface RedoCheck {
  ok: boolean;
  reason?: "not-undone" | "no-after-data" | UndoBlockReason;
  patch?: Record<string, unknown>;
  bulk?: Array<{ id: string; patch: Record<string, unknown> }>;
}

export function checkRedo(log: ActivityLog): RedoCheck {
  if (!log.undone) return { ok: false, reason: "not-undone" };
  if (!log.table_name || !UNDOABLE_TABLES.has(log.table_name))
    return { ok: false, reason: "table-not-allowed" };
  if (Array.isArray(log.after_data)) {
    const rows = bulkRows({ ...log, before_data: log.after_data });
    return rows.length > 0
      ? { ok: true, bulk: rows }
      : { ok: false, reason: "empty-before-data" };
  }
  if (!log.record_id) return { ok: false, reason: "no-record" };
  if (!isPlainObject(log.after_data))
    return { ok: false, reason: "no-after-data" };
  const after = log.after_data;
  if (
    after.id !== undefined &&
    after.id !== null &&
    String(after.id) !== String(log.record_id)
  )
    return { ok: false, reason: "before-id-mismatch" };
  const patch: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(after)) {
    if (STRIP_KEYS.has(key) || !KEY_RE.test(key)) continue;
    if (value === undefined || typeof value === "function") continue;
    patch[key] = value;
  }
  if (Object.keys(patch).length === 0)
    return { ok: false, reason: "empty-before-data" };
  return { ok: true, patch };
}

export const redoBlockLabel = (
  reason: RedoCheck["reason"],
  hi: boolean
): string => {
  if (reason === "not-undone")
    return hi ? "यह बदलाव वापस लिया ही नहीं गया है" : "This change was not undone";
  if (reason === "no-after-data" || reason === "empty-before-data")
    return hi
      ? "इस पुराने बदलाव की आगे की जानकारी सहेजी नहीं गई थी, इसलिए फिर से नहीं लगाया जा सकता"
      : "The later data of this older change was not saved, so it cannot be redone";
  return undoBlockLabel(reason as UndoBlockReason, hi);
};

/** Undo kiye hue log ko redo kijiye; galti par Error. */
export async function redoActivity(log: ActivityLog): Promise<UndoResult> {
  const check = checkRedo(log);
  if (!check.ok || !log.table_name) {
    throw new Error(redoBlockLabel(check.reason, false));
  }
  if (check.bulk && check.bulk.length > 0) {
    let done = 0;
    for (const row of check.bulk) {
      const { data: current, error: readError } = await sb
        .from(log.table_name)
        .select("*")
        .eq("id", row.id)
        .maybeSingle();
      if (readError) throw readError;
      if (!current) continue;
      await guardPastAttendance(
        log.table_name,
        current as Record<string, unknown>
      );
      const { data: updated, error: updateError } = await sb
        .from(log.table_name)
        .update(row.patch)
        .eq("id", row.id)
        .select("id");
      if (updateError) throw updateError;
      if (updated && updated.length > 0) done += 1;
    }
    if (done === 0)
      throw new Error(
        "None of those records exist any more, so this cannot be redone."
      );
    const { error: markError } = await sb
      .from("activity_log")
      .update({ undone: false })
      .eq("id", log.id);
    if (markError)
      throw new Error(
        `The change was re-applied, but clearing the undone mark failed: ${markError.message}`
      );
    return { currentBeforeUndo: {} };
  }
  if (!check.patch || !log.record_id) {
    throw new Error(redoBlockLabel(check.reason, false));
  }
  const { data: current, error: readError } = await sb
    .from(log.table_name)
    .select("*")
    .eq("id", log.record_id)
    .maybeSingle();
  if (readError) throw readError;
  if (!current)
    throw new Error("The record no longer exists, so this cannot be redone.");
  await guardPastAttendance(log.table_name, current as Record<string, unknown>);
  const { data: updated, error: updateError } = await sb
    .from(log.table_name)
    .update(check.patch)
    .eq("id", log.record_id)
    .select("id");
  if (updateError) throw updateError;
  if (!updated || updated.length === 0)
    throw new Error("The record could not be changed, so this was not redone.");
  const { error: markError } = await sb
    .from("activity_log")
    .update({ undone: false })
    .eq("id", log.id);
  if (markError) {
    throw new Error(
      `The change was re-applied, but clearing the undone mark failed: ${markError.message}`
    );
  }
  return { currentBeforeUndo: current as Record<string, unknown> };
}

// Create ka undo: naya record kachre me (deleted_at) jayega, asal
// delete nahi hoga — trash se wapas aa sakega. Sirf whitelist table.
export function checkUndoCreate(log: ActivityLog): boolean {
  if (log.undone || log.action !== "create" || !log.table_name) return false;
  if (!UNDOABLE_TABLES.has(log.table_name)) return false;
  if (log.record_id) return true;
  // Bulk create: after_data/before_data me naye record ki id suchi.
  return bulkCreateIds(log).length > 0;
}

/** Bulk create ke naye record ki id — after_data ya before_data se. */
export function bulkCreateIds(log: ActivityLog): string[] {
  const ids: string[] = [];
  for (const src of [log.after_data, log.before_data]) {
    if (!Array.isArray(src)) continue;
    for (const item of src) {
      if (typeof item === "string" && item) ids.push(item);
      else if (isPlainObject(item) && item.id != null)
        ids.push(String(item.id));
    }
    if (ids.length > 0) break;
  }
  return Array.from(new Set(ids));
}

export async function undoCreate(log: ActivityLog): Promise<UndoResult> {
  if (!checkUndoCreate(log) || !log.table_name)
    throw new Error("This creation cannot be undone from here.");
  // Bulk create: saare naye record kachre me (deleted_at).
  if (!log.record_id) {
    const ids = bulkCreateIds(log);
    let done = 0;
    for (const id of ids) {
      const { data: updated, error } = await sb
        .from(log.table_name)
        .update({ deleted_at: new Date().toISOString() })
        .eq("id", id)
        .select("id");
      if (error) throw error;
      if (updated && updated.length > 0) done += 1;
    }
    if (done === 0)
      throw new Error("Those records no longer exist, so this cannot be undone.");
    const { error: markError } = await sb
      .from("activity_log")
      .update({ undone: true })
      .eq("id", log.id);
    if (markError)
      throw new Error(
        `The records were moved to trash, but marking the log as undone failed: ${markError.message}`
      );
    return { currentBeforeUndo: {} };
  }
  const { data: current, error: readError } = await sb
    .from(log.table_name)
    .select("*")
    .eq("id", log.record_id)
    .maybeSingle();
  if (readError) throw readError;
  if (!current)
    throw new Error("The record no longer exists, so this cannot be undone.");
  if (!("deleted_at" in (current as Record<string, unknown>)))
    throw new Error(
      "This kind of record has no trash, so its creation cannot be undone from here."
    );
  const { data: updated, error: updateError } = await sb
    .from(log.table_name)
    .update({ deleted_at: new Date().toISOString() })
    .eq("id", log.record_id)
    .select("id");
  if (updateError) throw updateError;
  if (!updated || updated.length === 0)
    throw new Error("The record could not be moved to trash.");
  const { error: markError } = await sb
    .from("activity_log")
    .update({
      undone: true,
      after_data: {
        deleted_at:
          (current as Record<string, unknown>).deleted_at ?? null,
      },
    })
    .eq("id", log.id);
  if (markError)
    throw new Error(
      `The record was moved to trash, but marking the log as undone failed: ${markError.message}`
    );
  return { currentBeforeUndo: current as Record<string, unknown> };
}
