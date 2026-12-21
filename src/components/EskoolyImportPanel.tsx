import React, { useMemo, useRef, useState } from "react";
import { CheckCircle2, FileUp, TriangleAlert, Upload } from "lucide-react";
import { sb } from "../lib/supabase";
import { useAppData } from "../lib/appContext";
import { useI18n } from "../lib/i18n";
import { Button, Card, SectionHeader, StatusText, useToast } from "./ui/Primitives";

/*
 * eSkooly import — sirf Admin.
 * JSON file (eskooly-data.json) phone se chuni jati hai; data repo
 * me nahi rakha jata. Har hissa duplicate-safe hai: note pehchan
 * ('eSkooly import ...') par dobara nahi judta, attendance
 * on-conflict-do-nothing hai. Isliye import dobara chalane par
 * sirf bacha hua hissa judta hai, dohra nahi banta.
 */

type Row = Record<string, any>;

interface EskoolyData {
  fees?: Row[];
  income?: Row[];
  expenses?: Row[];
  salary?: Row[];
  monthlySalary?: Row[];
  staff?: Row[];
  teachers?: Row[];
  batches?: Row[];
  batchSubjects?: Row[];
  timetable?: Row[];
  studentsUpdate?: Row[];
  studentAttendance?: Row[];
  employeeAttendance?: Row[];
}

interface SectionResult {
  key: string;
  labelHi: string;
  labelEn: string;
  inserted: number;
  skipped: number;
  updated: number;
}

const lower = (v: unknown) => String(v ?? "").trim().toLowerCase();
const empty = (v: unknown) => v === null || v === undefined || String(v).trim() === "";

async function fetchAll(table: string, cols: string, filter?: (q: any) => any): Promise<Row[]> {
  const out: Row[] = [];
  for (let from = 0; ; from += 1000) {
    let q: any = (sb as any).from(table).select(cols).range(from, from + 999);
    if (filter) q = filter(q);
    const { data, error } = await q;
    if (error) throw new Error(`${table}: ${error.message}`);
    out.push(...((data as Row[]) || []));
    if (!data || data.length < 1000) break;
  }
  return out;
}

async function insertChunks(table: string, rows: Row[], size = 400): Promise<number> {
  let done = 0;
  for (let i = 0; i < rows.length; i += size) {
    const chunk = rows.slice(i, i + size);
    const { error } = await (sb as any).from(table).insert(chunk);
    if (error) throw new Error(`${table}: ${error.message}`);
    done += chunk.length;
  }
  return done;
}

async function upsertIgnoreChunks(
  table: string,
  rows: Row[],
  onConflict: string,
  size = 500
): Promise<number> {
  let done = 0;
  for (let i = 0; i < rows.length; i += size) {
    const chunk = rows.slice(i, i + size);
    const { error } = await (sb as any)
      .from(table)
      .upsert(chunk, { onConflict, ignoreDuplicates: true });
    if (error) throw new Error(`${table}: ${error.message}`);
    done += chunk.length;
  }
  return done;
}

function attRecords(rows: Row[] = []): number {
  return rows.reduce(
    (s, r) => s + String(r.s || "").split("").filter((c) => c !== ".").length,
    0
  );
}

function expandAtt(r: Row): Array<{ date: string; status: string }> {
  const out: Array<{ date: string; status: string }> = [];
  const start = new Date(`${r.start}T00:00:00Z`);
  const s = String(r.s || "");
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (c === ".") continue;
    const d = new Date(start.getTime() + i * 86400000);
    out.push({
      date: d.toISOString().slice(0, 10),
      status: c === "P" ? "present" : c === "A" ? "absent" : "leave",
    });
  }
  return out;
}

export const EskoolyImportPanel: React.FC = () => {
  const { isAdmin, refreshCore } = useAppData();
  const { lang } = useI18n();
  const hi = lang === "hi";
  const { toast } = useToast();
  const fileRef = useRef<HTMLInputElement>(null);
  const [data, setData] = useState<EskoolyData | null>(null);
  const [fileName, setFileName] = useState("");
  const [running, setRunning] = useState(false);
  const [step, setStep] = useState("");
  const [doneUnits, setDoneUnits] = useState(0);
  const [results, setResults] = useState<SectionResult[]>([]);
  const [errors, setErrors] = useState<string[]>([]);

  const preview = useMemo(() => {
    if (!data) return null;
    const items: Array<[string, string, number]> = [
      ["बैच", "Batches", data.batches?.length || 0],
      ["शिक्षक", "Teachers", data.teachers?.length || 0],
      ["कर्मचारी", "Staff", data.staff?.length || 0],
      ["बैच विषय", "Batch subjects", data.batchSubjects?.length || 0],
      ["समय-सारणी", "Timetable", data.timetable?.length || 0],
      ["विद्यार्थी जानकारी", "Student details", data.studentsUpdate?.length || 0],
      ["मासिक वेतन", "Monthly salary", data.monthlySalary?.length || 0],
      ["फीस", "Fees", data.fees?.length || 0],
      ["आय", "Income", data.income?.length || 0],
      ["ख़र्च", "Expenses", data.expenses?.length || 0],
      ["वेतन भुगतान", "Salary payments", data.salary?.length || 0],
      ["विद्यार्थी उपस्थिति", "Student attendance", attRecords(data.studentAttendance)],
      ["कर्मचारी उपस्थिति", "Employee attendance", attRecords(data.employeeAttendance)],
    ];
    return { items, total: items.reduce((s, x) => s + x[2], 0) };
  }, [data]);

  if (!isAdmin) return null;

  const onFile = async (f: File | undefined) => {
    if (!f) return;
    try {
      const parsed = JSON.parse(await f.text()) as EskoolyData;
      if (!parsed || typeof parsed !== "object" || !Array.isArray(parsed.fees)) {
        throw new Error("bad file");
      }
      setData(parsed);
      setFileName(f.name);
      setResults([]);
      setErrors([]);
      setDoneUnits(0);
      setStep("");
    } catch {
      toast(
        hi
          ? "यह सही eSkooly data फ़ाइल नहीं है। eskooly-data.json चुनिए।"
          : "This is not a valid eSkooly data file. Please choose eskooly-data.json.",
        { tone: "error" }
      );
    }
  };

  const runImport = async () => {
    if (!data || running) return;
    setRunning(true);
    setResults([]);
    setErrors([]);
    setDoneUnits(0);
    const errs: string[] = [];
    const out: SectionResult[] = [];
    let units = 0;
    const bump = (n: number) => {
      units += n;
      setDoneUnits(units);
    };
    const section = async (
      key: string,
      labelHi: string,
      labelEn: string,
      total: number,
      fn: () => Promise<{ inserted?: number; skipped?: number; updated?: number }>
    ) => {
      setStep(hi ? labelHi : labelEn);
      try {
        const r = await fn();
        out.push({
          key,
          labelHi,
          labelEn,
          inserted: r.inserted || 0,
          skipped: r.skipped || 0,
          updated: r.updated || 0,
        });
      } catch (e) {
        errs.push(`${hi ? labelHi : labelEn}: ${e instanceof Error ? e.message : String(e)}`);
        out.push({ key, labelHi, labelEn, inserted: 0, skipped: total, updated: 0 });
      }
      bump(total);
      setResults([...out]);
      setErrors([...errs]);
    };

    try {
      // Maujooda record ek baar le aao — naam/admission number se milan hoga.
      setStep(hi ? "मौजूदा जानकारी देखी जा रही है" : "Checking existing records");
      const [batchRows, teacherRows, staffRows, studentRows, sessionRows] = await Promise.all([
        fetchAll("batches", "id,name,subjects", (q) => q.is("deleted_at", null)),
        fetchAll("teachers", "id,name", (q) => q.is("deleted_at", null)),
        fetchAll("staff", "id,name,post", (q) => q.is("deleted_at", null)),
        fetchAll(
          "students",
          "id,admission_no,batch_id,father_name,mother_name,father_mobile,mother_mobile,father_occupation,mother_occupation,parent_name,mobile,class_name,gender,religion,category,dob,admission_date",
          (q) => q.is("deleted_at", null)
        ),
        fetchAll("sessions", "id,is_current", (q) => q.is("deleted_at", null)),
      ]);
      const sessionId = sessionRows.find((s) => s.is_current)?.id || null;
      const batchByName = new Map(batchRows.map((b) => [lower(b.name), b]));
      const teacherByName = new Map(teacherRows.map((t) => [lower(t.name), t]));
      const staffByName = new Map(staffRows.map((s) => [lower(s.name), s]));
      const studentByAdm = new Map(studentRows.map((s) => [String(s.admission_no), s]));

      const matchPerson = (rows: Row[], byName: Map<string, Row>, name: string) => {
        const exact = byName.get(lower(name));
        if (exact) return exact;
        const first = lower(name).split(" ")[0];
        return rows.find((r) => lower(r.name).startsWith(first));
      };

      // 1) Batches
      await section("batches", "बैच", "Batches", data.batches?.length || 0, async () => {
        const missing = (data.batches || []).filter((b) => !batchByName.has(lower(b.name)));
        if (missing.length) {
          const { data: ins, error } = await (sb as any)
            .from("batches")
            .insert(missing.map((b) => ({ name: b.name, active: true })))
            .select("id,name,subjects");
          if (error) throw new Error(error.message);
          for (const b of ins || []) batchByName.set(lower(b.name), b);
        }
        return { inserted: missing.length, skipped: (data.batches?.length || 0) - missing.length };
      });

      // 2) Teachers
      await section("teachers", "शिक्षक", "Teachers", data.teachers?.length || 0, async () => {
        const missing = (data.teachers || []).filter((t) => !teacherByName.has(lower(t.name)));
        if (missing.length) {
          const { data: ins, error } = await (sb as any)
            .from("teachers")
            .insert(missing.map((t) => ({ name: t.name, active: true })))
            .select("id,name");
          if (error) throw new Error(error.message);
          for (const t of ins || []) {
            teacherByName.set(lower(t.name), t);
            teacherRows.push(t);
          }
        }
        return { inserted: missing.length, skipped: (data.teachers?.length || 0) - missing.length };
      });

      // 3) Staff (+ post khali ho to bharo)
      await section("staff", "कर्मचारी", "Staff", data.staff?.length || 0, async () => {
        const missing = (data.staff || []).filter((s) => !staffByName.has(lower(s.name)));
        if (missing.length) {
          const { data: ins, error } = await (sb as any)
            .from("staff")
            .insert(missing.map((s) => ({ name: s.name, post: s.post, active: true })))
            .select("id,name,post");
          if (error) throw new Error(error.message);
          for (const s of ins || []) {
            staffByName.set(lower(s.name), s);
            staffRows.push(s);
          }
        }
        let updated = 0;
        for (const s of data.staff || []) {
          const cur = staffByName.get(lower(s.name));
          if (cur && empty(cur.post) && !empty(s.post)) {
            const { error } = await (sb as any).from("staff").update({ post: s.post }).eq("id", cur.id);
            if (!error) {
              cur.post = s.post;
              updated++;
            }
          }
        }
        return { inserted: missing.length, skipped: (data.staff?.length || 0) - missing.length - updated, updated };
      });

      // 4) Batch subjects
      await section("subjects", "बैच विषय", "Batch subjects", data.batchSubjects?.length || 0, async () => {
        let updated = 0;
        let skipped = 0;
        for (const b of data.batchSubjects || []) {
          const cur = batchByName.get(lower(b.name));
          if (!cur) {
            skipped++;
            continue;
          }
          const { error } = await (sb as any)
            .from("batches")
            .update({ subjects: b.subjects })
            .eq("id", cur.id);
          if (error) throw new Error(error.message);
          updated++;
        }
        return { updated, skipped };
      });

      // 5) Timetable
      await section("timetable", "समय-सारणी", "Timetable", data.timetable?.length || 0, async () => {
        const existing = await fetchAll("timetable", "batch_id,day_of_week,start_time", (q) =>
          q.is("deleted_at", null)
        );
        const normTime = (t: unknown) => String(t || "").slice(0, 5);
        const keys = new Set(
          existing.map((t) => `${t.batch_id}|${t.day_of_week}|${normTime(t.start_time)}`)
        );
        const rows: Row[] = [];
        let skipped = 0;
        for (const t of data.timetable || []) {
          const batch = batchByName.get(lower(t.batch));
          if (!batch) {
            skipped++;
            continue;
          }
          const key = `${batch.id}|${t.day}|${normTime(t.start_time)}`;
          if (keys.has(key)) {
            skipped++;
            continue;
          }
          keys.add(key);
          rows.push({
            batch_id: batch.id,
            day_of_week: t.day,
            start_time: t.start_time,
            end_time: t.end_time,
            subject: t.subject,
            teacher_id: teacherByName.get(lower(t.teacher))?.id || null,
            note: t.note,
            active: true,
          });
        }
        const inserted = await insertChunks("timetable", rows);
        return { inserted, skipped };
      });

      // 6) Students update — sirf khali fields
      await section("students", "विद्यार्थी जानकारी", "Student details", data.studentsUpdate?.length || 0, async () => {
        const fields = [
          "father_name", "mother_name", "father_mobile", "mother_mobile",
          "father_occupation", "mother_occupation", "parent_name", "mobile",
          "class_name", "gender", "religion", "category", "dob", "admission_date",
        ];
        let updated = 0;
        let skipped = 0;
        for (const s of data.studentsUpdate || []) {
          const cur = studentByAdm.get(String(s.adm));
          if (!cur) {
            skipped++;
            continue;
          }
          const patch: Row = {};
          for (const f of fields) {
            if (empty(cur[f]) && !empty(s[f])) patch[f] = s[f];
          }
          if (!cur.batch_id) {
            const batch = batchByName.get(lower(s.batch));
            if (batch) patch.batch_id = batch.id;
          }
          if (!Object.keys(patch).length) {
            skipped++;
            continue;
          }
          const { error } = await (sb as any).from("students").update(patch).eq("id", cur.id);
          if (error) throw new Error(error.message);
          Object.assign(cur, patch);
          updated++;
        }
        return { updated, skipped };
      });

      // 7) Monthly salary
      await section("monthlySalary", "मासिक वेतन", "Monthly salary", data.monthlySalary?.length || 0, async () => {
        let updated = 0;
        let skipped = 0;
        for (const m of data.monthlySalary || []) {
          const teacher = teacherByName.get(lower(m.name));
          const staff = staffByName.get(lower(m.name));
          if (teacher) {
            const { error } = await (sb as any)
              .from("teacher_private")
              .upsert(
                { teacher_id: teacher.id, monthly_salary: m.amount },
                { onConflict: "teacher_id" }
              );
            if (error) throw new Error(error.message);
            updated++;
          } else if (staff) {
            const { error } = await (sb as any)
              .from("staff_private")
              .upsert(
                { staff_id: staff.id, monthly_salary: m.amount },
                { onConflict: "staff_id" }
              );
            if (error) throw new Error(error.message);
            updated++;
          } else skipped++;
        }
        return { updated, skipped };
      });

      // Note pehchan — fees/income/expenses/salary dobara na jude
      const noteSet = async (table: string) => {
        const rows = await fetchAll(table, "note", (q) =>
          q.like("note", "eSkooly import%").is("deleted_at", null)
        );
        return new Set(rows.map((r) => String(r.note)));
      };
      const [feeNotes, incomeNotes, expenseNotes, salaryNotes] = await Promise.all([
        noteSet("fees_payments"),
        noteSet("income_entries"),
        noteSet("expenses"),
        noteSet("staff_payments"),
      ]);

      // 8) Fees
      await section("fees", "फीस", "Fees", data.fees?.length || 0, async () => {
        const rows: Row[] = [];
        let skipped = 0;
        for (const f of data.fees || []) {
          const student = studentByAdm.get(String(f.adm));
          if (!student || feeNotes.has(String(f.note))) {
            skipped++;
            continue;
          }
          rows.push({
            student_id: student.id,
            month: f.month,
            amount_due: f.due,
            amount_paid: f.paid,
            paid_on: f.paid_on,
            method: "cash",
            note: f.note,
          });
        }
        const inserted = await insertChunks("fees_payments", rows);
        return { inserted, skipped };
      });

      // 9) Income
      await section("income", "आय", "Income", data.income?.length || 0, async () => {
        const rows = (data.income || [])
          .filter((i) => !incomeNotes.has(String(i.note)))
          .map((i) => ({
            date: i.d,
            category: i.category,
            amount: i.amount,
            method: "cash",
            note: i.note,
            session_id: sessionId,
          }));
        const inserted = await insertChunks("income_entries", rows);
        return { inserted, skipped: (data.income?.length || 0) - rows.length };
      });

      // 10) Expenses
      await section("expenses", "ख़र्च", "Expenses", data.expenses?.length || 0, async () => {
        const rows = (data.expenses || [])
          .filter((e) => !expenseNotes.has(String(e.note)))
          .map((e) => ({
            date: e.d,
            category: e.category,
            amount: e.amount,
            method: "cash",
            note: e.note,
            session_id: sessionId,
            month: e.month,
          }));
        const inserted = await insertChunks("expenses", rows);
        return { inserted, skipped: (data.expenses?.length || 0) - rows.length };
      });

      // 11) Salary — teacher/staff mile to payment, na mile to expense (double nahi)
      await section("salary", "वेतन भुगतान", "Salary payments", data.salary?.length || 0, async () => {
        const payments: Row[] = [];
        const fallback: Row[] = [];
        let skipped = 0;
        for (const p of data.salary || []) {
          const alreadyExpense = [...expenseNotes].some((n) =>
            n.startsWith(`eSkooly import salary ${p.n} `)
          );
          if (salaryNotes.has(String(p.note)) || alreadyExpense) {
            skipped++;
            continue;
          }
          const teacher = matchPerson(teacherRows, teacherByName, p.name);
          const staff = teacher ? null : matchPerson(staffRows, staffByName, p.name);
          if (teacher || staff) {
            payments.push({
              teacher_id: teacher?.id || null,
              staff_id: staff?.id || null,
              month: p.month,
              type: "salary",
              amount: p.amount,
              base_amount: p.base,
              bonus: p.bonus,
              deduction: p.ded,
              paid_on: p.paid_on,
              method: "cash",
              note: p.note,
            });
          } else {
            fallback.push({
              date: p.paid_on,
              category: "salary",
              amount: p.amount,
              paid_to: p.name,
              method: "cash",
              note: `${p.note} (no record)`,
              session_id: sessionId,
              month: p.month,
            });
          }
        }
        const inserted =
          (await insertChunks("staff_payments", payments)) +
          (await insertChunks("expenses", fallback));
        return { inserted, skipped };
      });

      // 12) Student attendance
      await section(
        "studentAttendance",
        "विद्यार्थी उपस्थिति",
        "Student attendance",
        attRecords(data.studentAttendance),
        async () => {
          const existing = await fetchAll("attendance", "student_id,date");
          const keys = new Set(existing.map((a) => `${a.student_id}|${a.date}`));
          const rows: Row[] = [];
          let skipped = 0;
          for (const r of data.studentAttendance || []) {
            const student = studentByAdm.get(String(r.adm));
            const recs = expandAtt(r);
            if (!student) {
              skipped += recs.length;
              continue;
            }
            for (const rec of recs) {
              const key = `${student.id}|${rec.date}`;
              if (keys.has(key)) {
                skipped++;
                continue;
              }
              keys.add(key);
              rows.push({
                student_id: student.id,
                batch_id: student.batch_id || null,
                date: rec.date,
                status: rec.status,
              });
            }
          }
          const inserted = await upsertIgnoreChunks("attendance", rows, "student_id,date");
          return { inserted, skipped };
        }
      );

      // 13) Employee attendance — teacher me bhi, staff me bhi (jisme record hoga)
      await section(
        "employeeAttendance",
        "कर्मचारी उपस्थिति",
        "Employee attendance",
        attRecords(data.employeeAttendance),
        async () => {
          const [tExisting, sExisting] = await Promise.all([
            fetchAll("teacher_attendance", "teacher_id,date"),
            fetchAll("staff_attendance", "staff_id,date"),
          ]);
          const tKeys = new Set(tExisting.map((a) => `${a.teacher_id}|${a.date}`));
          const sKeys = new Set(sExisting.map((a) => `${a.staff_id}|${a.date}`));
          const tRows: Row[] = [];
          const sRows: Row[] = [];
          let matched = 0;
          let skipped = 0;
          for (const r of data.employeeAttendance || []) {
            const teacher = teacherByName.get(lower(r.name));
            const staff = staffByName.get(lower(r.name));
            const recs = expandAtt(r);
            if (!teacher && !staff) {
              skipped += recs.length;
              continue;
            }
            matched += recs.length;
            for (const rec of recs) {
              if (teacher) {
                const key = `${teacher.id}|${rec.date}`;
                if (tKeys.has(key)) skipped++;
                else {
                  tKeys.add(key);
                  tRows.push({ teacher_id: teacher.id, date: rec.date, status: rec.status });
                }
              }
              if (staff) {
                const key = `${staff.id}|${rec.date}`;
                if (sKeys.has(key)) skipped++;
                else {
                  sKeys.add(key);
                  sRows.push({ staff_id: staff.id, date: rec.date, status: rec.status });
                }
              }
            }
          }
          const inserted =
            (await upsertIgnoreChunks("teacher_attendance", tRows, "teacher_id,date")) +
            (await upsertIgnoreChunks("staff_attendance", sRows, "staff_id,date"));
          // Ek vyakti dono table me ho sakta hai; ginti asal jude record ki hai.
          void matched;
          return { inserted, skipped };
        }
      );

      setStep("");
      await refreshCore(true);
      toast(
        errs.length
          ? hi
            ? "Import पूरा हुआ, पर कुछ हिस्सों में दिक़्क़त आई — नीचे देखिए। दोबारा चलाने पर सिर्फ़ बचा हुआ जुड़ेगा।"
            : "Import finished with some problems — see below. Running it again adds only what is left."
          : hi
            ? "eSkooly import पूरा हो गया।"
            : "eSkooly import is complete.",
        { tone: errs.length ? "error" : "success" }
      );
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      setErrors([msg]);
      toast(
        hi ? "Import शुरू नहीं हो सका — नीचे कारण देखिए।" : "Import could not start — see the reason below.",
        { tone: "error" }
      );
    } finally {
      setRunning(false);
    }
  };

  const pct = preview && preview.total ? Math.min(100, Math.round((doneUnits / preview.total) * 100)) : 0;

  return (
    <Card>
      <SectionHeader
        title={hi ? "eSkooly Import" : "eSkooly Import"}
        subtitle={
          hi
            ? "केवल एडमिन के लिए। eskooly-data.json फ़ाइल चुनिए — फीस, आय, ख़र्च, वेतन, कर्मचारी, बैच, विषय, समय-सारणी, विद्यार्थी जानकारी और उपस्थिति जुड़ जाएगी। दोबारा चलाने पर दोहरा नहीं बनेगा।"
            : "Admin only. Choose the eskooly-data.json file — fees, income, expenses, salary, employees, batches, subjects, timetable, student details and attendance will be added. Running it again will not create duplicates."
        }
      />
      <div className="space-y-4">
        <input
          ref={fileRef}
          type="file"
          accept=".json,application/json"
          className="hidden"
          onChange={(e) => void onFile(e.target.files?.[0])}
        />
        <div className="flex flex-wrap gap-2">
          <Button variant="secondary" disabled={running} onClick={() => fileRef.current?.click()}>
            <FileUp size={15} /> {hi ? "JSON फ़ाइल चुनिए" : "Choose JSON File"}
          </Button>
          <Button disabled={!data || running} onClick={() => void runImport()}>
            <Upload size={15} />
            {running
              ? hi
                ? "Import चल रहा है…"
                : "Importing…"
              : hi
                ? "Import शुरू कीजिए"
                : "Start Import"}
          </Button>
        </div>
        {fileName && (
          <p className="text-sm text-slate-600 dark:text-slate-300">
            {hi ? "चुनी हुई फ़ाइल" : "Chosen file"}: <span className="font-semibold">{fileName}</span>
          </p>
        )}

        {preview && (
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
            {preview.items.map(([labelHi, labelEn, n]) => (
              <div
                key={labelEn}
                className="rounded-lg border border-slate-200 dark:border-slate-700 px-3 py-2"
              >
                <div className="text-xs text-slate-500 dark:text-slate-400">{hi ? labelHi : labelEn}</div>
                <div className="text-base font-semibold text-slate-900 dark:text-white">
                  {n.toLocaleString(hi ? "hi-IN" : "en-IN")}
                </div>
              </div>
            ))}
          </div>
        )}

        {(running || doneUnits > 0) && preview && (
          <div>
            <div className="flex justify-between text-xs text-slate-500 dark:text-slate-400 mb-1">
              <span>{step || (hi ? "पूरा हुआ" : "Done")}</span>
              <span>
                {doneUnits.toLocaleString(hi ? "hi-IN" : "en-IN")} /{" "}
                {preview.total.toLocaleString(hi ? "hi-IN" : "en-IN")} ({pct}%)
              </span>
            </div>
            <div className="h-2 rounded-full bg-slate-200 dark:bg-slate-700 overflow-hidden">
              <div
                className="h-full bg-emerald-600 rounded-full transition-all"
                style={{ width: `${pct}%` }}
              />
            </div>
          </div>
        )}

        {results.length > 0 && (
          <div className="space-y-1.5">
            {results.map((r) => (
              <div key={r.key} className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-sm">
                <span className="font-semibold text-slate-800 dark:text-slate-100 min-w-36">
                  {hi ? r.labelHi : r.labelEn}
                </span>
                <StatusText tone="success">
                  {hi ? "जुड़ा" : "Added"}: {r.inserted.toLocaleString(hi ? "hi-IN" : "en-IN")}
                </StatusText>
                {r.updated > 0 && (
                  <StatusText tone="gold">
                    {hi ? "सुधरा" : "Updated"}: {r.updated.toLocaleString(hi ? "hi-IN" : "en-IN")}
                  </StatusText>
                )}
                <StatusText tone="neutral">
                  {hi ? "पहले से था / छूटा" : "Already there / skipped"}:{" "}
                  {r.skipped.toLocaleString(hi ? "hi-IN" : "en-IN")}
                </StatusText>
              </div>
            ))}
          </div>
        )}

        {errors.length > 0 && (
          <div className="rounded-lg border border-rose-200 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/40 px-3 py-2 space-y-1">
            {errors.map((e, i) => (
              <p key={i} className="text-sm text-rose-700 dark:text-rose-300 flex gap-1.5">
                <TriangleAlert size={15} className="shrink-0 mt-0.5" /> {e}
              </p>
            ))}
            <p className="text-xs text-rose-600 dark:text-rose-400">
              {hi
                ? "दोबारा Import चलाइए — जो जुड़ गया है वह दोबारा नहीं जुड़ेगा, सिर्फ़ बचा हुआ आएगा।"
                : "Run the import again — what is already added will not be added twice; only what is left will come in."}
            </p>
          </div>
        )}

        {results.length > 0 && !running && errors.length === 0 && (
          <p className="text-sm text-emerald-700 dark:text-emerald-400 flex gap-1.5 items-center">
            <CheckCircle2 size={16} />
            {hi ? "सब हिस्से पूरे हो गए।" : "All sections are complete."}
          </p>
        )}
      </div>
    </Card>
  );
};
