import { redirect } from "next/navigation";
import { supabaseServer } from "@/lib/supabase/server";

export type Company = { id: string; name: string; nif: string };

// Devolve o utilizador e a empresa activa. Sem sessão -> /entrar; sem empresa -> /empresa/nova.
export async function getContext() {
  const sb = await supabaseServer();
  const { data: { user } } = await sb.auth.getUser();
  if (!user) redirect("/entrar");
  const { data: m } = await sb
    .from("company_members")
    .select("role, companies(id, name, nif)")
    .eq("user_id", user.id)
    .limit(1)
    .maybeSingle();
  if (!m || !m.companies) redirect("/empresa/nova");
  return { sb, user, company: m.companies as unknown as Company, role: m.role as string };
}

export const kz = (n: number) =>
  new Intl.NumberFormat("pt-PT", { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(n) + " Kz";
