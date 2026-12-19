import React, { useEffect, useState } from "react";
import { Plus, Megaphone, UserPlus, Package, MessageCircle } from "lucide-react";
import { sb } from "../lib/supabase";
import { useAppData } from "../lib/appContext";
import { formatDate, todayISO, whatsappUrl } from "../lib/utils";
import type { Enquiry, InventoryItem, Notice } from "../lib/types";
import {
  Button,
  Card,
  EmptyState,
  Field,
  Input,
  SectionHeader,
  SegmentedTabs,
  Select,
  Sheet,
  StatusText,
  Textarea,
  useToast,
} from "../components/ui/Primitives";

export const OperationsView: React.FC<{ initialSub?: string }> = ({ initialSub }) => {
  const { batches, isManager, refreshCore } = useAppData();
  const { toast } = useToast();

  const [tab, setTab] = useState(initialSub === "enquiries" ? "enquiries" : "notices");
  const [enquiries, setEnquiries] = useState<Enquiry[]>([]);
  const [notices, setNotices] = useState<Notice[]>([]);
  const [inventory, setInventory] = useState<InventoryItem[]>([]);

  const [newNotice, setNewNotice] = useState<Partial<Notice> | null>(null);
  const [newEnquiry, setNewEnquiry] = useState<Partial<Enquiry> | null>(null);
  const [saving, setSaving] = useState(false);

  const load = async () => {
    const [eRes, nRes, iRes] = await Promise.all([
      sb.from("enquiries").select("*").is("deleted_at", null).order("created_at", { ascending: false }),
      sb.from("notices").select("*").is("deleted_at", null).eq("active", true).order("created_at", { ascending: false }),
      sb.from("inventory_items").select("*").is("deleted_at", null).order("name"),
    ]);
    setEnquiries((eRes.data as Enquiry[]) || []);
    setNotices((nRes.data as Notice[]) || []);
    setInventory((iRes.data as InventoryItem[]) || []);
  };

  useEffect(() => {
    load();
  }, []);

  const saveNotice = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newNotice?.title?.trim()) return;
    setSaving(true);
    try {
      const { error } = await sb.from("notices").insert({
        title: newNotice.title.trim(),
        body: newNotice.body?.trim() || null,
        event_date: newNotice.event_date || todayISO(),
        audience: newNotice.audience || "all",
        active: true,
      });
      if (error) throw error;
      toast("Notice published", { tone: "success" });
      setNewNotice(null);
      await load();
    } catch (err) {
      toast(err instanceof Error ? err.message : "Failed to save notice", { tone: "error" });
    } finally {
      setSaving(false);
    }
  };

  const saveEnquiry = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newEnquiry?.name?.trim()) return;
    setSaving(true);
    try {
      const { error } = await sb.from("enquiries").insert({
        name: newEnquiry.name.trim(),
        mobile: newEnquiry.mobile?.trim() || null,
        batch_id: newEnquiry.batch_id || null,
        follow_up_date: newEnquiry.follow_up_date || todayISO(),
        status: newEnquiry.status || "new",
        note: newEnquiry.note?.trim() || null,
      });
      if (error) throw error;
      toast("Enquiry saved", { tone: "success" });
      setNewEnquiry(null);
      await load();
    } catch (err) {
      toast(err instanceof Error ? err.message : "Failed to save enquiry", { tone: "error" });
    } finally {
      setSaving(false);
    }
  };

  const convertToStudent = async (enq: Enquiry) => {
    try {
      const { data, error } = await sb
        .from("students")
        .insert({
          name: enq.name,
          mobile: enq.mobile,
          batch_id: enq.batch_id,
          admission_date: todayISO(),
          active: true,
        })
        .select()
        .single();
      if (error) throw error;
      await sb
        .from("enquiries")
        .update({ status: "admitted", student_id: data?.id })
        .eq("id", enq.id);
      toast(`${enq.name} converted to active student`, { tone: "success" });
      await refreshCore(true);
      await load();
    } catch (err) {
      toast(err instanceof Error ? err.message : "Conversion failed", { tone: "error" });
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <SegmentedTabs
          active={tab}
          onChange={setTab}
          tabs={[
            { id: "notices", label: "Notices", count: notices.length },
            { id: "enquiries", label: "Enquiries", count: enquiries.length },
            { id: "inventory", label: "Inventory", count: inventory.length },
          ]}
        />
        {isManager && tab === "notices" && (
          <Button size="sm" onClick={() => setNewNotice({ event_date: todayISO(), audience: "all" })}>
            <Plus size={14} /> New Notice
          </Button>
        )}
        {isManager && tab === "enquiries" && (
          <Button size="sm" onClick={() => setNewEnquiry({ follow_up_date: todayISO(), status: "new" })}>
            <Plus size={14} /> New Enquiry
          </Button>
        )}
      </div>

      {tab === "notices" && (
        <Card>
          <SectionHeader title="Academy Notice Board" />
          {notices.length === 0 ? (
            <EmptyState icon={<Megaphone size={20} />} title="No active notices" />
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-[#1A2940]">
              {notices.map((n) => (
                <div key={n.id} className="py-3.5 first:pt-0 last:pb-0">
                  <div className="flex items-start justify-between gap-2">
                    <h3 className="text-sm font-semibold text-slate-900 dark:text-white">{n.title}</h3>
                    <span className="text-xs text-slate-500 tabular-nums shrink-0">{formatDate(n.event_date)}</span>
                  </div>
                  {n.body && <p className="text-xs text-slate-600 dark:text-slate-300 mt-1 leading-relaxed">{n.body}</p>}
                </div>
              ))}
            </div>
          )}
        </Card>
      )}

      {tab === "enquiries" && (
        <Card>
          <SectionHeader title="Admission Enquiries" />
          {enquiries.length === 0 ? (
            <EmptyState icon={<UserPlus size={20} />} title="No enquiries recorded" />
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-[#1A2940]">
              {enquiries.map((e) => (
                <div key={e.id} className="py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="text-sm font-medium">{e.name}</span>
                      <StatusText tone={e.status === "admitted" ? "success" : "warning"}>
                        {e.status}
                      </StatusText>
                    </div>
                    <div className="text-xs text-slate-500 tabular-nums">
                      {[e.mobile, batches.find((b) => b.id === e.batch_id)?.name, e.follow_up_date ? `Follow-up ${formatDate(e.follow_up_date)}` : ""]
                        .filter(Boolean)
                        .join(" · ")}
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    {e.mobile && (
                      <a
                        href={whatsappUrl(e.mobile, `Hello ${e.name}, following up on your enquiry at Tathagata PSC Academy.`)}
                        target="_blank"
                        rel="noreferrer"
                        className="p-2 rounded-lg text-emerald-600 bg-emerald-50 dark:bg-emerald-950/40"
                      >
                        <MessageCircle size={15} />
                      </a>
                    )}
                    {isManager && e.status !== "admitted" && (
                      <Button size="sm" variant="secondary" onClick={() => convertToStudent(e)}>
                        Admit
                      </Button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </Card>
      )}

      {tab === "inventory" && (
        <Card>
          <SectionHeader title="Inventory & Stock" />
          {inventory.length === 0 ? (
            <EmptyState icon={<Package size={20} />} title="No inventory items tracked" />
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-[#1A2940]">
              {inventory.map((i) => {
                const low = i.low_stock != null && i.stock_qty <= i.low_stock;
                return (
                  <div key={i.id} className="py-3 flex items-center justify-between text-sm">
                    <div>
                      <div className="font-medium">{i.name}</div>
                      <div className="text-xs text-slate-500">{i.category || "General"}</div>
                    </div>
                    <StatusText tone={low ? "danger" : "success"}>
                      {i.stock_qty} {i.unit || "pcs"} {low ? "· Low" : ""}
                    </StatusText>
                  </div>
                );
              })}
            </div>
          )}
        </Card>
      )}

      <Sheet open={!!newNotice} onClose={() => setNewNotice(null)} title="Publish Notice" size="sm" footer={<Button type="submit" form="notice-form" disabled={saving}>Publish</Button>}>
        {newNotice && (
          <form id="notice-form" onSubmit={saveNotice} className="space-y-3.5">
            <Field label="Title" required><Input required value={newNotice.title || ""} onChange={(e) => setNewNotice({ ...newNotice, title: e.target.value })} /></Field>
            <Field label="Date"><Input type="date" value={newNotice.event_date || todayISO()} onChange={(e) => setNewNotice({ ...newNotice, event_date: e.target.value })} /></Field>
            <Field label="Details"><Textarea value={newNotice.body || ""} onChange={(e) => setNewNotice({ ...newNotice, body: e.target.value })} /></Field>
          </form>
        )}
      </Sheet>

      <Sheet open={!!newEnquiry} onClose={() => setNewEnquiry(null)} title="New Admission Enquiry" size="sm" footer={<Button type="submit" form="enq-form" disabled={saving}>Save</Button>}>
        {newEnquiry && (
          <form id="enq-form" onSubmit={saveEnquiry} className="space-y-3.5">
            <Field label="Name" required><Input required value={newEnquiry.name || ""} onChange={(e) => setNewEnquiry({ ...newEnquiry, name: e.target.value })} /></Field>
            <Field label="Mobile"><Input type="tel" value={newEnquiry.mobile || ""} onChange={(e) => setNewEnquiry({ ...newEnquiry, mobile: e.target.value })} /></Field>
            <Field label="Batch Interest">
              <Select value={newEnquiry.batch_id || ""} onChange={(e) => setNewEnquiry({ ...newEnquiry, batch_id: e.target.value })}>
                <option value="">Not decided</option>
                {batches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
              </Select>
            </Field>
            <Field label="Follow-Up Date"><Input type="date" value={newEnquiry.follow_up_date || todayISO()} onChange={(e) => setNewEnquiry({ ...newEnquiry, follow_up_date: e.target.value })} /></Field>
          </form>
        )}
      </Sheet>
    </div>
  );
};
export default OperationsView;
