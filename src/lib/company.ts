import { cache } from "react";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { supabaseServer } from "@/lib/supabase/server";

export type Company = {
  id: string; name: string; nif: string; address: string | null; city: string | null;
  phone: string | null; email: string | null; logo_url: string | null;
  bank_name: string | null; iban: string | null; footer_note: string | null; fiscal_configured: boolean; block_negative_stock: boolean;
};

const CAMPOS = "role, companies(id, name, nif, address, city, phone, email, logo_url, bank_name, iban, footer_note, fiscal_configured, block_negative_stock)";

// Devolve o utilizador e a empresa activa. Sem sessão -> /entrar; sem empresa -> /empresa/nova.
export const getContext = cache(async () => {
  const sb = await supabaseServer();
  const { data: { user } } = await sb.auth.getUser();
  if (!user) redirect("/entrar");

  let { data: ms } = await sb.from("company_members").select(CAMPOS).eq("user_id", user.id).order("created_at");
  if (!ms?.length) {
    // Quem foi convidado como contabilista ganha acesso aqui
    await sb.rpc("accept_invites");
    ({ data: ms } = await sb.from("company_members").select(CAMPOS).eq("user_id", user.id).order("created_at"));
  }
  if (!ms?.length) redirect("/empresa/nova");

  const lista = ms.map((m) => ({ role: m.role as string, company: m.companies as unknown as Company }));
  const escolhida = (await cookies()).get("dz_company")?.value;
  const activa = lista.find((x) => x.company.id === escolhida) ?? lista[0];
  return { sb, user, company: activa.company, role: activa.role, empresas: lista };
});

export { kz } from "@/lib/format";
