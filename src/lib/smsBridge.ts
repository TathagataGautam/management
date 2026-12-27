// Android SIM SMS app ka web bridge.
//
// App (android/ wala WebView) website me ye deta hai:
//   window.AndroidSms.sendSms(queueId, mobile, message)
//   window.AndroidSms.shareText(text)
//   window.AndroidSms.isApp()
// SMS gaya ya nahi, app wapas batata hai:
//   window.__smsResult(queueId, true/false, error)
//
// Kaam ka tareeka:
// * Fees/admission/reminder aadi ke SMS sms_queue me 'pending'
//   padte hain (chahe website se bane hon ya app se).
// * App khulne par (aur phir har minute / screen par wapas aane
//   par) pending SMS ek-ek karke SIM se bheje jate hain, basharte
//   is phone par swatah SMS chalu ho (Settings wala tick,
//   localStorage 'tpa_auto_sms').
// * Bhejne se pehle row par daava hota hai: status
//   'pending' -> 'sending'. Do phone/tab ek hi SMS do baar nahi
//   bhejenge — daava sirf ek ka lagega.
// * Jawab aane par status 'sent' (sent_via 'app') ya 'failed'
//   (error ke saath) ho jata hai. Jawab na aaye to row 'sending'
//   me rehti hai; 10 minute se purani 'sending' row agle chakkar
//   me phir uthayi jati hai, aur Settings ki suchi se haath se bhi
//   phir bheji ja sakti hai.
// * Aam browser me bridge nahi hota — wahan Settings ki suchi se
//   ek tap par phone ka sandesh app khulta hai (sent_via 'manual').
import { sb } from "./supabase";
import {
  renderSmsTemplate,
  smsMobile,
  type TemplateValues,
} from "./templates";

export interface AndroidSmsBridge {
  isApp?: () => boolean;
  smsPermission?: () => boolean;
  requestSmsPermission?: () => void;
  sendSms: (queueId: string, mobile: string, message: string) => void;
  shareText?: (text: string) => void;
  shareFile?: (base64: string, filename: string, mime: string) => boolean;
  saveFile?: (base64: string, filename: string, mime: string) => boolean;
}

declare global {
  interface Window {
    AndroidSms?: AndroidSmsBridge;
    __smsResult?: (queueId: string, ok: boolean, error?: string) => void;
  }
}

/** Settings wale swatah-SMS tick ki kunji (usi phone par rehti hai). */
export const AUTO_SMS_KEY = "tpa_auto_sms";

// Tathagata ka spasht nirdesh (23 Dec 2026): "Koi bhi sms Auto
// na jaye." Isliye swatah SMS hamesha band hai — Settings ka
// purana tick on ho tab bhi nahi chalega. SMS sirf tab jayega
// jab Tathagata khud button dabakar bhejein.
export const autoSmsEnabled = (): boolean => false;

/**
 * Tathagata ka niyam (27 Dec 2026): SMS sirf usi mobile se
 * jayega jisme Admin login ho. Bhejne se pehle database se
 * taaza role jaancha jata hai (fail-closed) — Principal/
 * teacher/staff ke phone se SIM SMS bhi nahi jayega aur
 * ek-tap SMS bhi nahi; unka SMS kataar me pada rahega aur
 * Admin login wale mobile se hi niklega.
 */
export const canSendSmsFromThisDevice = async (): Promise<boolean> => {
  try {
    const { data: auth } = await sb.auth.getUser();
    const uid = auth?.user?.id;
    if (!uid) return false;
    const { data, error } = await sb
      .from("profiles")
      .select("role,active")
      .eq("id", uid)
      .maybeSingle();
    if (error || !data) return false;
    return (
      data.active === true &&
      typeof data.role === "string" &&
      data.role.trim().toLowerCase() === "admin"
    );
  } catch {
    return false;
  }
};

/** App me SMS ki anumati mili hai ya nahi (purane app me null). */
export const smsPermissionGranted = (): boolean | null => {
  try {
    return window.AndroidSms?.smsPermission
      ? Boolean(window.AndroidSms.smsPermission())
      : null;
  } catch {
    return null;
  }
};

export const requestSmsPermission = (): void => {
  try {
    window.AndroidSms?.requestSmsPermission?.();
  } catch {
    // ignore
  }
};

/** Kya website Android app ke andar khuli hai (SIM se SMS ja sakta hai)? */
export const isAndroidApp = (): boolean => {
  try {
    return Boolean(window.AndroidSms?.sendSms);
  } catch {
    return false;
  }
};

/**
 * Text sajha kijiye: app me share sheet, browser me navigator.share,
 * warna false (bulane wala copy karne ko kahega).
 */
export const shareText = async (text: string): Promise<boolean> => {
  try {
    if (window.AndroidSms?.shareText) {
      window.AndroidSms.shareText(text);
      return true;
    }
  } catch {
    // bridge fail ho to neeche wala rasta
  }
  try {
    if (navigator.share) {
      await navigator.share({ text });
      return true;
    }
  } catch {
    return false;
  }
  return false;
};

export interface SmsQueueRow {
  id: string;
  mobile: string;
  message: string;
  status: string;
  updated_at?: string | null;
  created_at?: string;
}

// queueId -> jawab ka intezaar karne wala
const waiters = new Map<
  string,
  (result: { ok: boolean; error: string }) => void
>();

const ensureResultHandler = () => {
  if (window.__smsResult) return;
  window.__smsResult = (queueId, ok, error) => {
    const resolve = waiters.get(queueId);
    if (resolve) {
      waiters.delete(queueId);
      resolve({ ok: Boolean(ok), error: error || "" });
    }
  };
};

const notifyQueueChanged = () => {
  try {
    window.dispatchEvent(new Event("tpa:sms-queue-changed"));
  } catch {
    // ignore
  }
};

/**
 * Row par daava: diye gaye status se 'sending' me le jao.
 * Daava laga to true; kisi aur ne pehle utha liya to false.
 */
const claimRow = async (
  id: string,
  fromStatuses: string[],
  expectedUpdatedAt?: string | null
): Promise<boolean> => {
  let q = sb
    .from("sms_queue")
    .update({
      status: "sending",
      error: null,
      updated_at: new Date().toISOString(),
    })
    .eq("id", id)
    .in("status", fromStatuses);
  // 'sending' se dobara uthane par updated_at ka milan zaroori hai,
  // warna do phone ek hi SMS bhej denge.
  if (fromStatuses.includes("sending") && expectedUpdatedAt)
    q = q.eq("updated_at", expectedUpdatedAt);
  const { data, error } = await q.select("id");
  return !error && Boolean(data && data.length > 0);
};

const markResult = async (
  id: string,
  ok: boolean,
  error: string,
  via: "app" | "manual"
) => {
  await sb
    .from("sms_queue")
    .update({
      status: ok ? "sent" : "failed",
      sent_at: ok ? new Date().toISOString() : null,
      sent_via: ok ? via : null,
      error: ok ? null : error || "SMS nahi gaya",
      updated_at: new Date().toISOString(),
    })
    .eq("id", id)
    .eq("status", "sending");
  notifyQueueChanged();
};

/**
 * Ek SMS SIM se bhejo (app ke andar). Daava pehle lagta hai, phir
 * bridge se bheja jata hai aur __smsResult ka intezaar hota hai.
 * Jawab na aaye (samay samapt) to row 'sending' me rehti hai aur
 * 'timeout' lautta hai — dobara bhejne ka faisla suchi se hoga,
 * taaki ek hi SMS do baar na jaye.
 */
export const sendSmsViaApp = async (
  row: SmsQueueRow,
  fromStatuses: string[] = ["pending"]
): Promise<
  "sent" | "failed" | "claimed-elsewhere" | "timeout" | "no-app" | "not-admin"
> => {
  if (!isAndroidApp()) return "no-app";
  if (!(await canSendSmsFromThisDevice())) return "not-admin";
  if (!(await claimRow(row.id, fromStatuses, row.updated_at))) return "claimed-elsewhere";
  ensureResultHandler();
  const result = await new Promise<{ ok: boolean; error: string } | null>(
    (resolve) => {
      const timer = window.setTimeout(() => {
        waiters.delete(row.id);
        resolve(null);
      }, 90000);
      waiters.set(row.id, (r) => {
        window.clearTimeout(timer);
        resolve(r);
      });
      try {
        window.AndroidSms?.sendSms(row.id, row.mobile, row.message);
      } catch (err) {
        window.clearTimeout(timer);
        waiters.delete(row.id);
        resolve({
          ok: false,
          error: err instanceof Error ? err.message : String(err),
        });
      }
    }
  );
  if (result === null) return "timeout";
  await markResult(row.id, result.ok, result.error, "app");
  return result.ok ? "sent" : "failed";
};

/**
 * Ek tap SMS (aam browser): phone ka sandesh app bhara hua khulta
 * hai; row 'manual' bheja hua man li jati hai, jaise purane tantra
 * me hota tha. Suchi me ye saaf likha rehta hai ki wahan "भेजिए"
 * dabana hai.
 */
export const sendSmsOneTap = async (
  row: SmsQueueRow,
  fromStatuses: string[] = ["pending", "failed", "sending"]
): Promise<boolean> => {
  if (!(await canSendSmsFromThisDevice())) return false;
  if (!(await claimRow(row.id, fromStatuses, row.updated_at))) return false;
  const href = `sms:${row.mobile}?&body=${encodeURIComponent(row.message)}`;
  window.location.href = href;
  await markResult(row.id, true, "", "manual");
  return true;
};


/**
 * Button dabakar bheja gaya ek SMS usi samay SIM se bhejo (sirf
 * app ke andar). Browser me kuch nahi hoga — SMS kataar me
 * rahega aur Settings ki suchi se ek tap par jayega. Kataar me
 * pehle se pade doosre SMS isse kabhi nahi jayenge.
 */
export const sendQueuedSmsNow = async (row: {
  id: string;
  mobile: string;
  message: string;
}): Promise<void> => {
  if (!isAndroidApp()) return;
  await sendSmsViaApp(
    { id: row.id, mobile: row.mobile, message: row.message, status: "pending" },
    ["pending"]
  );
};

/**
 * Button dabakar kataar me dala gaya SMS uski dedupe kunji se
 * dhoondhkar usi samay bhejo (sirf app me). Jo SMS pehle se
 * kataar me pada tha aur bheja ja chuka hai, woh dobara nahi
 * jayega — sirf 'pending' wali panti uthegi.
 */
export const sendQueuedSmsNowByDedupe = async (
  dedupeKey: string
): Promise<void> => {
  if (!isAndroidApp() || !dedupeKey) return;
  const { data } = await sb
    .from("sms_queue")
    .select("id,mobile,message,status,updated_at")
    .eq("dedupe_key", dedupeKey)
    .eq("status", "pending")
    .maybeSingle();
  if (data?.id)
    await sendSmsViaApp(data as SmsQueueRow, ["pending"]);
};

export interface QueueSmsInput {
  kind: string;
  mobile?: string | null;
  message: string;
  studentId?: string | null;
  libraryMemberId?: string | null;
  familyId?: string | null;
  parentLinkId?: string | null;
  teacherId?: string | null;
  staffId?: string | null;
  month?: string | null;
  dedupeKey?: string | null;
  createdBy?: string | null;
  // Sirf tab true jab Tathagata ne khud button dabakar bheja ho.
  // Bina iske SMS kataar me bhi nahi padega (auto band hai).
  manual?: boolean;
}

/**
 * Ek SMS pending kataar me dalo. Mobile sahi na ho ya wahi SMS
 * pehle se kataar me ho to false — bulane wala mukhya kaam
 * (pravesh/fees) isse kabhi nahi rokega.
 */
export const queueSmsMessage = async (
  input: QueueSmsInput
): Promise<boolean> => {
  // Auto SMS band hai: fees/admission aadi par apne aap bane SMS
  // kataar me bhi nahi padenge. Sirf haath se bheja gaya SMS
  // (manual) hi aage jayega.
  if (!input.manual) return false;
  const mobile = smsMobile(input.mobile);
  if (!mobile || !input.message.trim()) return false;
  const row: Record<string, unknown> = {
    kind: input.kind,
    mobile,
    message: input.message,
    student_id: input.studentId || null,
    library_member_id: input.libraryMemberId || null,
    family_id: input.familyId || null,
    parent_link_id: input.parentLinkId || null,
    teacher_id: input.teacherId || null,
    staff_id: input.staffId || null,
    month: input.month || null,
    dedupe_key: input.dedupeKey || null,
    status: "pending",
  };
  if (input.createdBy) row.created_by = input.createdBy;
  const { data, error } = await sb
    .from("sms_queue")
    .insert(row)
    .select("id")
    .single();
  if (!error) {
    notifyQueueChanged();
    // Button dabakar bheja hai, isliye app me usi samay SIM se
    // bhej do. Browser me kataar me rahega — Settings ki suchi
    // se ek tap par jayega.
    if (data?.id) await sendQueuedSmsNow({ id: data.id, mobile, message: input.message });
    return true;
  }
  // Naya kind database me na ho (migration baki) to purane kind se
  // bhej do, taaki SMS chup-chaap ruke nahi. Dedupe takraav
  // (23505) par dobara nahi — woh SMS pehle se kataar me hai.
  if (error.code !== "23505" && input.kind !== "fees_reminder") {
    const retry = await sb
      .from("sms_queue")
      .insert({ ...row, kind: "fees_reminder" })
      .select("id")
      .single();
    if (!retry.error) {
      notifyQueueChanged();
      if (retry.data?.id)
        await sendQueuedSmsNow({ id: retry.data.id, mobile, message: input.message });
      return true;
    }
  }
  return false;
};

/** Settings wale template se SMS bana kar kataar me dalo. */
export const queueTemplateSms = async (
  settings: Record<string, string> | undefined,
  templateId: string,
  input: Omit<QueueSmsInput, "message"> & {
    values: TemplateValues;
    respectLength?: boolean;
  }
): Promise<boolean> => {
  const { values, respectLength, ...rest } = input;
  return queueSmsMessage({
    ...rest,
    message: renderSmsTemplate(settings, templateId, values, {
      respectLength,
    }),
  });
};

let running = false;

/**
 * Pending SMS SIM se bhejo — app khulne par aur samay-samay par.
 * Sirf app ke andar, swatah SMS chalu hone par. Ek baar me adhik
 * se adhik 100; ek-ek karke, taaki SIM par bojh na pade aur har
 * ka jawab mil jaye.
 */
export const runPendingSms = async (): Promise<{
  sent: number;
  failed: number;
}> => {
  const tally = { sent: 0, failed: 0 };
  // Auto SMS band hai (23 Dec 2026): kataar me pade purane SMS
  // bhi apne aap nahi jayenge. Ve Settings ki suchi se ek-ek
  // karke haath se bheje ja sakte hain.
  return tally;
  if (running || !isAndroidApp() || !autoSmsEnabled()) return tally;
  running = true;
  try {
    const staleBefore = new Date(Date.now() - 10 * 60 * 1000).toISOString();
    const attempted = new Set<string>();
    for (let i = 0; i < 100; i++) {
      const { data, error } = await sb
        .from("sms_queue")
        .select("id,mobile,message,status,updated_at,created_at")
        .or(
          `status.eq.pending,and(status.eq.sending,updated_at.lt.${staleBefore})`
        )
        .order("created_at", { ascending: true })
        .limit(1);
      if (error || !data || data.length === 0) break;
      const row = data[0] as SmsQueueRow;
      if (attempted.has(row.id)) break;
      attempted.add(row.id);
      const from =
        row.status === "sending" ? ["sending"] : ["pending"];
      const outcome = await sendSmsViaApp(row, from);
      if (outcome === "sent") tally.sent += 1;
      else if (outcome === "failed") tally.failed += 1;
      // timeout / daava kahin aur: woh row 'sending' me rahegi,
      // baaki pending SMS is chakkar me bhi jayen — ek atka SMS
      // poori kataar na roke.
      else if (outcome === "no-app") break;
      await new Promise((r) => window.setTimeout(r, 300));
    }
  } catch {
    // Network aadi ki galti par chup-chaap ruk jao; agla chakkar
    // phir koshish karega. Pending suchi Settings me dikhti hai.
  } finally {
    running = false;
  }
  return tally;
};

/**
 * App khulne par pending SMS bhejna shuru karo aur chalte raho:
 * har minute, screen par wapas aane par, aur network aane par.
 * Band karne ke liye lautaya gaya function bulao.
 */
export const startSmsRunner = (): (() => void) => {
  // Auto SMS band hai: app khulne par koi SMS apne aap nahi
  // jayega, na har minute, na kataar me naya padne par.
  return () => {};
  if (!isAndroidApp()) return () => {};
  ensureResultHandler();
  const kick = () => {
    void runPendingSms();
  };
  kick();
  const timer = window.setInterval(kick, 60000);
  const onVisible = () => {
    if (document.visibilityState === "visible") kick();
  };
  document.addEventListener("visibilitychange", onVisible);
  window.addEventListener("online", kick);
  // Naya SMS kataar me padte hi turant bhejo — minute bhar ka
  // intezaar nahi (fees/admission SMS usi samay jaye).
  window.addEventListener("tpa:sms-queue-changed", kick);
  return () => {
    window.clearInterval(timer);
    document.removeEventListener("visibilitychange", onVisible);
    window.removeEventListener("online", kick);
    window.removeEventListener("tpa:sms-queue-changed", kick);
  };
};

/**
 * Baki SMS radd kijiye — sirf 'pending' wali panti. Jo SMS bheja
 * ja raha hai (sending) ya ja chuka hai, woh radd nahi hoga.
 * Radd hua to true.
 */
export const cancelPendingSms = async (id: string): Promise<boolean> => {
  const { data, error } = await sb
    .from("sms_queue")
    .update({ status: "cancelled", updated_at: new Date().toISOString() })
    .eq("id", id)
    .eq("status", "pending")
    .select("id");
  if (!error && data && data.length > 0) {
    notifyQueueChanged();
    return true;
  }
  return false;
};

/**
 * Kai SMS ek saath kataar me daliye. Ek hi mobile par ek hi
 * sandesh do baar nahi jayega (bhai-behen ke ek hi abhibhavak
 * number par ek hi SMS). Ginti lautata hai: kitne gaye, kitne
 * pehle se the (dedupe), kitne nahi ja sake.
 */
export const queueSmsBatch = async (
  inputs: QueueSmsInput[]
): Promise<{ queued: number; already: number; failed: number; skipped: number }> => {
  const tally = { queued: 0, already: 0, failed: 0, skipped: 0 };
  const seenMobiles = new Set<string>();
  for (const input of inputs) {
    const mobile = smsMobile(input.mobile);
    if (!mobile || !input.message.trim()) {
      tally.skipped += 1;
      continue;
    }
    // Ek number, ek sandesh — wahi sandesh dobara na jaye.
    const seenKey = `${mobile}|${input.message}`;
    if (seenMobiles.has(seenKey)) {
      tally.skipped += 1;
      continue;
    }
    seenMobiles.add(seenKey);
    const row: Record<string, unknown> = {
      kind: input.kind,
      mobile,
      message: input.message,
      student_id: input.studentId || null,
      library_member_id: input.libraryMemberId || null,
      family_id: input.familyId || null,
      parent_link_id: input.parentLinkId || null,
      teacher_id: input.teacherId || null,
      staff_id: input.staffId || null,
      month: input.month || null,
      dedupe_key: input.dedupeKey || null,
      status: "pending",
    };
    if (input.createdBy) row.created_by = input.createdBy;
    const { data, error } = await sb
      .from("sms_queue")
      .insert(row)
      .select("id")
      .single();
    if (!error) {
      tally.queued += 1;
      // Ye samooh hamesha button dabane par banta hai (anupasthiti,
      // janmadin, smaran aadi), isliye app me usi samay bhejo.
      if (data?.id)
        await sendQueuedSmsNow({ id: data.id, mobile, message: input.message });
    }
    else if (error.code === "23505") tally.already += 1;
    else if (input.kind !== "fees_reminder") {
      const retry = await sb
        .from("sms_queue")
        .insert({ ...row, kind: "fees_reminder" })
        .select("id")
        .single();
      if (!retry.error) {
        tally.queued += 1;
        if (retry.data?.id)
          await sendQueuedSmsNow({ id: retry.data.id, mobile, message: input.message });
      }
      else if (retry.error.code === "23505") tally.already += 1;
      else tally.failed += 1;
    } else tally.failed += 1;
  }
  if (tally.queued > 0) notifyQueueChanged();
  return tally;
};
