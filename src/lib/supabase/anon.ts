import { createClient } from "@supabase/supabase-js";

// Cliente sem sessão, para as páginas públicas de partilha.
export const supabaseAnon = () =>
  createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
