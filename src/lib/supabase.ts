import { createClient } from "@supabase/supabase-js";

const DEFAULT_SUPABASE_URL = "https://mcwevosxaiwuziseiqmw.supabase.co";
const DEFAULT_SUPABASE_KEY = "sb_publishable_eauuHDJoD-MyicP0rGRkMw_ABVD4Qgs";

export const SUPABASE_URL =
  import.meta.env.VITE_SUPABASE_URL || DEFAULT_SUPABASE_URL;
export const SUPABASE_ANON_KEY =
  import.meta.env.VITE_SUPABASE_ANON_KEY || DEFAULT_SUPABASE_KEY;

export const sb = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
  auth: {
    persistSession: true,
    autoRefreshToken: true,
    detectSessionInUrl: true,
  },
});

export function getAuthRedirectUrl(): string {
  if (typeof window !== "undefined" && window.location.origin) {
    return `${window.location.origin}${window.location.pathname}`;
  }
  return "https://management.tathagatapsc.in/";
}
