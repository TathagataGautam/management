import { sb } from "./supabase";
import { todayISO } from "./utils";

// Role hamesha chhote aksharon me, bina khaali jagah ke milaya
// jayega — 'Admin', ' admin ' jaisi value bhi sahi pehchani
// jayegi, aur teacher/principal kabhi Admin nahi banega.
export const normalizeRole = (role: unknown): string =>
  typeof role === "string" ? role.trim().toLowerCase() : "";

export const isAdminRole = (role: unknown): boolean =>
  normalizeRole(role) === "admin";

// Save karte samay database se taaza role jaancho: screen par
// purana profile/cache ho to bhi pichhli tarikh ki upasthiti
// sirf asal Admin hi badal payega. Jaanch fail ho to rok
// (fail-closed) — galti se badlav nahi hoga.
export async function canEditAttendanceDate(
  date: string,
  profileId?: string | null
): Promise<boolean> {
  if (!date || date >= todayISO()) return true;
  if (!profileId) return false;
  try {
    const { data, error } = await sb
      .from("profiles")
      .select("role,active")
      .eq("id", profileId)
      .maybeSingle();
    if (error || !data) return false;
    return data.active === true && isAdminRole(data.role);
  } catch {
    return false;
  }
}
