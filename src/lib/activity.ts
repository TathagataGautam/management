import { sb } from "./supabase";
import type { Profile } from "./types";

export async function logActivity(params: {
  actor: Profile | null;
  action: "create" | "update" | "delete" | "restore" | "payment" | "attendance" | string;
  tableName: string;
  recordId?: string | null;
  description: string;
  beforeData?: unknown;
  afterData?: unknown;
}): Promise<void> {
  try {
    const { error } = await sb.from("activity_log").insert({
      actor: params.actor?.id || null,
      actor_name: params.actor?.name || "System",
      action: params.action,
      table_name: params.tableName,
      record_id: params.recordId || null,
      description: params.description,
      before_data: params.beforeData ?? null,
      after_data: params.afterData ?? null,
      undone: false,
    });
    if (error) console.warn("activity_log nahi likha gaya:", error.message);
  } catch {
    // Non-blocking audit log write
  }
}
