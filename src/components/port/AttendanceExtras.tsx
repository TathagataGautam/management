import React, { useEffect, useMemo, useState } from "react";
import { AlertTriangle, CalendarCheck, Download, Save, Send } from "lucide-react";
import { sb } from "../../lib/supabase";
import { useAppData } from "../../lib/appContext";
import { useI18n } from "../../lib/i18n";
import { logActivity } from "../../lib/activity";
import { cn, downloadFile, todayISO, toCSV } from "../../lib/utils";
import type { Batch, LibraryMember, Student } from "../../lib/types";
import { smsFirstName } from "../../lib/templates";
import { queueTemplateSms } from "../../lib/smsBridge";
import { canEditAttendanceDate } from "../../lib/attendanceGuard";
import {
  Button,
  Card,
  EmptyState,
  Input,
  SectionHeader,
  Select,
  TableSkeleton,
  useToast,
} from "../ui/Primitives";

/*
 * Web system se liye gaye hisse, management ke adhikar ke saath:
 * 1) Library member attendance — sirf library_attendance tick wale
 *    (Admin/Principal ko tick apne aap milta hai). Table na ho to
 *    saaf suchna, save band.
 * 2) 5+ din lagatar anupasthit report — chuni tithi-seema me
 *    upasthiti ka sar aur lagatar anupasthiti ki chetaavni.
 */

type Status = "present" | "absent" | "leave";

const MarkButtons: React.FC<{
  value: Status;
  onChange: (s: Status) => void;
  disabled?: boolean;
}> = ({ value, onChange, disabled }) => (
  <div className="flex items-center gap-1.5 shrink-0">
    {(["present", "absent", "leave"] as Status[]).map((opt) => (
      <button
        key={opt}
        type="button"
        disabled={disabled}
        onClick={() => onChange(opt)}
        className={cn(
          "w-11 h-11 shrink-0 inline-flex items-center justify-center rounded-lg border text-xs font-bold cursor-pointer disabled:cursor-not-allowed disabled:opacity-60",
          value === opt
            ? opt === "present"
              ? "bg-emerald-700 text-white border-emerald-700"
              : opt === "absent"
                ? "bg-rose-700 text-white border-rose-700"
                : "bg-amber-600 text-white border-amber-600"
            : "bg-white dark:bg-[#0D1626] border-slate-200 dark:border-[#243651] text-slate-600 dark:text-slate-300"
        )}
      >
        {opt === "present" ? "P" : opt === "absent" ? "A" : "L"}
      </button>
    ))}
  </div>
);

export const LibraryAttendancePanel: React.FC<{ date: string }> = ({ date }) => {
  const { profile, hasRight, isAdmin } = useAppData();
  const { lang, tx } = useI18n();
  const hi = lang === "hi";
  const { toast } = useToast();
  const canLibAtt = hasRight("library_attendance");
  // Pichhli tarikh ki library upasthiti bhi sirf Admin badal sakta hai.
  const attendanceReadOnly = date < todayISO() && !isAdmin;
  const [members, setMembers] = useState<LibraryMember[]>([]);
  const [marks, setMarks] = useState<Record<string, Status>>({});
  const [loading, setLoading] = useState(true);
  const [loadFailed, setLoadFailed] = useState(false);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!canLibAtt) return;
    let alive = true;
    setLoading(true);
    void (async () => {
      const [mRes, aRes] = await Promise.all([
        sb
          .from("library_members")
          .select("*")
          .eq("active", true)
          .is("deleted_at", null)
          .order("seat_no", { ascending: true, nullsFirst: false }),
        sb
          .from("library_attendance")
          .select("member_id,status")
          .eq("date", date)
          .is("deleted_at", null),
      ]);
      if (!alive) return;
      if (mRes.error || aRes.error) {
        setLoadFailed(true);
        setMembers([]);
        setMarks({});
      } else {
        setLoadFailed(false);
        setMembers((mRes.data as LibraryMember[]) || []);
        const lm: Record<string, Status> = {};
        ((aRes.data || []) as Array<{ member_id: string; status: Status }>).forEach(
          (r) => {
            lm[r.member_id] = r.status;
          }
        );
        setMarks(lm);
      }
      setLoading(false);
    })();
    return () => {
      alive = false;
    };
  }, [canLibAtt, date]);

  const counts = useMemo(() => {
    let p = 0,
      a = 0,
      l = 0;
    members.forEach((m) => {
      const st = marks[m.id] || "present";
      if (st === "present") p++;
      else if (st === "absent") a++;
      else l++;
    });
    return { p, a, l };
  }, [members, marks]);

  if (!canLibAtt) return null;


  const save = async () => {
    if (attendanceReadOnly || !(await canEditAttendanceDate(date, profile?.id))) {
      return toast(
        tx(
          "Only the Admin can change attendance for a past date. You can mark or change only today's attendance.",
          "पिछली तारीख़ की उपस्थिति केवल Admin बदल सकता है। आप केवल आज की उपस्थिति लगा या बदल सकते हैं।"
        ),
        { tone: "error" }
      );
    }
    if (!members.length || loadFailed || saving) return;
    if (date > todayISO()) {
      return toast(
        tx(
          "Attendance cannot be saved for a future date.",
          "आने वाली तारीख़ की उपस्थिति सहेजी नहीं जा सकती।"
        ),
        { tone: "error" }
      );
    }
    setSaving(true);
    try {
      const rows = members.map((m) => ({
        member_id: m.id,
        date,
        status: marks[m.id] || "present",
        marked_by: profile?.id || null,
      }));
      const { error } = await sb
        .from("library_attendance")
        .upsert(rows, { onConflict: "member_id,date" });
      if (error) throw error;
      await logActivity({
        actor: profile,
        action: "attendance",
        tableName: "library_attendance",
        description: `Library attendance ${date} (${counts.p}P ${counts.a}A ${counts.l}L)`,
      });
      toast(
        hi
          ? `लाइब्रेरी उपस्थिति सहेज दी गई है (${counts.p} उपस्थित · ${counts.a} अनुपस्थित · ${counts.l} अवकाश)।`
          : `Library attendance saved (${counts.p} present · ${counts.a} absent · ${counts.l} leave).`,
        { tone: "success" }
      );
    } catch (err) {
      toast(
        tx("Library attendance could not be saved: ", "लाइब्रेरी उपस्थिति सहेजी नहीं जा सकी: ") +
          (err instanceof Error ? err.message : String(err)),
        { tone: "error" }
      );
    } finally {
      setSaving(false);
    }
  };

  return (
    <Card>
      <SectionHeader
        title={tx("Library Member Attendance", "लाइब्रेरी सदस्य उपस्थिति")}
        subtitle={
          hi
            ? `${members.length} सक्रिय सदस्य · ${counts.p} उपस्थित · ${counts.a} अनुपस्थित · ${counts.l} अवकाश`
            : `${members.length} active members · ${counts.p} present · ${counts.a} absent · ${counts.l} leave`
        }
        action={
          <Button size="sm" disabled={saving || loadFailed || !members.length || attendanceReadOnly} onClick={save}>
            <Save size={14} />
            {saving
              ? tx("Saving...", "सहेज रहे हैं...")
              : tx("Save Attendance", "उपस्थिति सहेजिए")}
          </Button>
        }
      />
      {attendanceReadOnly && (
        <p className="text-sm text-amber-700 dark:text-amber-400 mb-3">
          {tx(
            "Only the Admin can change attendance for a past date. You can mark or change only today's attendance.",
            "पिछली तारीख़ की उपस्थिति केवल Admin बदल सकता है। आप केवल आज की उपस्थिति लगा या बदल सकते हैं।"
          )}
        </p>
      )}
      {loadFailed ? (
        <p className="text-sm text-amber-700 dark:text-amber-400">
          {tx(
            "Library attendance could not be loaded. It may not be enabled yet — please ask the Admin.",
            "लाइब्रेरी उपस्थिति लोड नहीं हो सकी। संभव है यह सुविधा अभी चालू न हो — कृपया Admin से पूछिए।"
          )}
        </p>
      ) : loading ? (
        <TableSkeleton rows={5} />
      ) : members.length === 0 ? (
        <EmptyState
          icon={<CalendarCheck size={20} />}
          title={tx("No active library members", "कोई सक्रिय लाइब्रेरी सदस्य नहीं है")}
        />
      ) : (
        <div className="divide-y divide-slate-100 dark:divide-[#1A2940]">
          {members.map((m) => (
            <div key={m.id} className="py-2.5 flex items-center justify-between gap-3">
              <div className="min-w-0 flex-1">
                <div className="text-sm font-medium text-slate-900 dark:text-white truncate">
                  {m.name}
                </div>
                <div className="text-xs text-slate-500 tabular-nums">
                  {m.seat_no
                    ? hi
                      ? `सीट ${m.seat_no}`
                      : `Seat ${m.seat_no}`
                    : tx("No seat", "सीट नहीं है")}
                  {m.mobile ? ` · ${m.mobile}` : ""}
                </div>
              </div>
              <MarkButtons
                value={marks[m.id] || "present"}
                disabled={attendanceReadOnly}
                onChange={(s) => setMarks((x) => ({ ...x, [m.id]: s }))}
              />
            </div>
          ))}
        </div>
      )}
    </Card>
  );
};

export const AbsentStreakPanel: React.FC<{
  students: Student[];
  batches: Batch[];
}> = ({ students, batches }) => {
  const { settings, profile } = useAppData();
  const { lang, tx } = useI18n();
  const hi = lang === "hi";
  const { toast } = useToast();
  const [from, setFrom] = useState(() => `${todayISO().slice(0, 7)}-01`);
  const [to, setTo] = useState(todayISO());
  const [batchId, setBatchId] = useState("all");
  const [rows, setRows] = useState<
    Array<{ student_id: string; date: string; status: string }>
  >([]);
  const [loading, setLoading] = useState(false);
  const [loadFailed, setLoadFailed] = useState(false);
  const [sendingSmsId, setSendingSmsId] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    setLoading(true);
    void (async () => {
      // Paginated: ek baar me 1000 se zyada record nahi aata.
      const all: Array<{ student_id: string; date: string; status: string }> = [];
      let failed = false;
      for (let start = 0; start < 20000; start += 1000) {
        const { data, error } = await sb
          .from("attendance")
          .select("student_id,date,status")
          .gte("date", from)
          .lte("date", to)
          .is("deleted_at", null)
          .order("date", { ascending: true })
          .range(start, start + 999);
        if (!alive) return;
        if (error) {
          failed = true;
          break;
        }
        const page = (data || []) as typeof all;
        all.push(...page);
        if (page.length < 1000) break;
      }
      if (!alive) return;
      setLoadFailed(failed);
      setRows(failed ? [] : all);
      setLoading(false);
    })();
    return () => {
      alive = false;
    };
  }, [from, to]);

  const summary = useMemo(() => {
    const byStu = new Map<
      string,
      { p: number; a: number; l: number; list: Array<{ date: string; status: string }> }
    >();
    rows.forEach((r) => {
      const cur = byStu.get(r.student_id) || { p: 0, a: 0, l: 0, list: [] };
      if (r.status === "present") cur.p++;
      else if (r.status === "absent") cur.a++;
      else cur.l++;
      cur.list.push({ date: r.date, status: r.status });
      byStu.set(r.student_id, cur);
    });
    return students
      .filter((s) => s.active && (batchId === "all" || s.batch_id === batchId))
      .map((s) => {
        const g = byStu.get(s.id) || { p: 0, a: 0, l: 0, list: [] };
        const total = g.p + g.a + g.l;
        const pct = total > 0 ? Math.round((g.p / total) * 100) : 0;
        // Lagatar anupasthiti: sabse haal ke din se peeche ginna.
        const sorted = [...g.list].sort((x, y) => y.date.localeCompare(x.date));
        let streak = 0;
        for (const r of sorted) {
          if (r.status === "absent") streak++;
          else break;
        }
        return { student: s, p: g.p, a: g.a, l: g.l, total, pct, streak };
      })
      .sort((x, y) => y.streak - x.streak || x.student.name.localeCompare(y.student.name));
  }, [rows, students, batchId]);

  const streakRows = summary.filter((r) => r.streak >= 5);

  const sendStreakSms = async (r: (typeof streakRows)[number]) => {
    if (sendingSmsId) return;
    setSendingSmsId(r.student.id);
    const ok = await queueTemplateSms(settings, "absent_streak_sms", {
      kind: "absent_streak",
      mobile:
        r.student.father_mobile || r.student.mother_mobile || r.student.mobile,
      studentId: r.student.id,
      month: todayISO().slice(0, 7),
      dedupeKey: `absent-streak:${r.student.id}:${todayISO()}:${r.streak}`,
      manual: true,
      createdBy: profile?.id || null,
      values: {
        name: smsFirstName(r.student.name),
        naam: r.student.name,
        days: r.streak,
        batch: batches.find((b) => b.id === r.student.batch_id)?.name || "",
        class_name: r.student.class_name || "",
      },
    });
    setSendingSmsId(null);
    toast(
      ok
        ? tx("SMS added to the queue.", "SMS कतार में डाल दिया गया है।")
        : tx(
            "SMS could not be queued — please check the mobile number, or it may already be queued today.",
            "SMS कतार में नहीं गया — कृपया मोबाइल नंबर देखिए, या आज पहले से कतार में हो सकता है।"
          ),
      { tone: ok ? "success" : "error" }
    );
  };

  const exportCsv = () => {
    downloadFile(
      `attendance-report-${from}-to-${to}.csv`,
      toCSV(
        summary.map((r) => ({
          student: r.student.name,
          batch: batches.find((b) => b.id === r.student.batch_id)?.name || "",
          present: r.p,
          absent: r.a,
          leave: r.l,
          rate_percent: r.total > 0 ? r.pct : "",
          absent_streak_days: r.streak,
        }))
      )
    );
    toast(tx("Report downloaded.", "रिपोर्ट डाउनलोड हो गई है।"), { tone: "success" });
  };

  return (
    <Card>
      <SectionHeader
        title={tx("Attendance Report & Absent Streaks", "उपस्थिति रिपोर्ट और लगातार अनुपस्थिति")}
        subtitle={tx(
          "Students absent for 5 or more recorded days in a row are highlighted. Please contact their parents.",
          "लगातार 5 या अधिक दर्ज दिनों से अनुपस्थित विद्यार्थी अलग से दिखाए गए हैं। कृपया उनके अभिभावकों से संपर्क कीजिए।"
        )}
        action={
          <Button size="sm" variant="secondary" onClick={exportCsv}>
            <Download size={14} /> {tx("Export CSV", "CSV डाउनलोड कीजिए")}
          </Button>
        }
      />
      <div className="flex flex-wrap items-center gap-2 mb-4">
        <Input
          type="date"
          value={from}
          onChange={(e) => setFrom(e.target.value)}
          className="w-auto tabular-nums"
          aria-label={tx("From date", "कब से")}
        />
        <span className="text-xs text-slate-500">{tx("to", "से")}</span>
        <Input
          type="date"
          value={to}
          onChange={(e) => setTo(e.target.value)}
          className="w-auto tabular-nums"
          aria-label={tx("To date", "कब तक")}
        />
        <Select
          value={batchId}
          onChange={(e) => setBatchId(e.target.value)}
          className="w-auto"
          aria-label={tx("Choose batch", "बैच चुनिए")}
        >
          <option value="all">{tx("All my batches", "मेरे सभी बैच")}</option>
          {batches.map((b) => (
            <option key={b.id} value={b.id}>
              {b.name}
            </option>
          ))}
        </Select>
      </div>

      {loadFailed ? (
        <p className="text-sm text-rose-700 dark:text-rose-400">
          {tx(
            "Attendance could not be loaded. Please try again.",
            "उपस्थिति लोड नहीं हो सकी। कृपया फिर प्रयास कीजिए।"
          )}
        </p>
      ) : loading ? (
        <TableSkeleton rows={5} />
      ) : (
        <>
          {streakRows.length > 0 && (
            <div className="mb-4 p-3 rounded-xl bg-rose-50 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-900/60 text-sm text-rose-800 dark:text-rose-200 flex items-start gap-2">
              <AlertTriangle size={16} className="shrink-0 mt-0.5" />
              <div>
                <strong>
                  {tx("Absent for 5+ days in a row: ", "लगातार 5 या अधिक दिन अनुपस्थित: ")}
                </strong>
                {streakRows
                  .map((r) =>
                    hi
                      ? `${r.student.name} (${r.streak} दिन)`
                      : `${r.student.name} (${r.streak} days)`
                  )
                  .join(", ")}
              </div>
            </div>
          )}
          {summary.length === 0 ? (
            <EmptyState
              icon={<CalendarCheck size={20} />}
              title={tx("No active students in this selection", "इस चयन में कोई सक्रिय विद्यार्थी नहीं है")}
            />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-[#1F2F47] text-left text-xs font-medium text-slate-500">
                    <th className="py-2 pr-3">{tx("Student", "विद्यार्थी")}</th>
                    <th className="py-2 px-3 text-right">{tx("Present", "उपस्थित")}</th>
                    <th className="py-2 px-3 text-right">{tx("Absent", "अनुपस्थित")}</th>
                    <th className="py-2 px-3 text-right">{tx("Leave", "अवकाश")}</th>
                    <th className="py-2 pl-3 text-right">{tx("Rate", "उपस्थिति दर")}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-[#1A2940]">
                  {summary.map((r) => (
                    <tr key={r.student.id}>
                      <td className="py-2.5 pr-3 font-medium text-slate-900 dark:text-white">
                        {r.student.name}
                        {r.streak >= 5 && (
                          <span className="ml-2 text-[11px] text-rose-600 font-semibold">
                            {hi
                              ? `${r.streak} दिन से अनुपस्थित`
                              : `absent ${r.streak} days`}
                          </span>
                        )}
                        <span className="block text-xs font-normal text-slate-500">
                          {batches.find((b) => b.id === r.student.batch_id)?.name || ""}
                        </span>
                        {r.streak >= 5 && (
                          <Button
                            size="sm"
                            variant="secondary"
                            className="mt-1.5"
                            disabled={sendingSmsId === r.student.id}
                            onClick={() => void sendStreakSms(r)}
                          >
                            <Send size={13} />{" "}
                            {sendingSmsId === r.student.id
                              ? tx("Sending...", "भेज रहे हैं...")
                              : tx("SMS to Parent", "अभिभावक को SMS")}
                          </Button>
                        )}
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono tabular-nums text-emerald-700">
                        {r.p}
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono tabular-nums text-rose-700">
                        {r.a}
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono tabular-nums text-amber-700">
                        {r.l}
                      </td>
                      <td className="py-2.5 pl-3 text-right font-mono font-semibold tabular-nums">
                        {r.total > 0 ? `${r.pct}%` : "—"}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </>
      )}
    </Card>
  );
};
