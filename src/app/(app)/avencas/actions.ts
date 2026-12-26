"use server";
import { redirect } from "next/navigation";
import { getContext } from "@/lib/company";
import { FREQUENCIAS } from "@/lib/docs";
import type { LinhaDoc } from "../documentos/actions";

export type NovaAvenca = {
  name: string; customer_id: string; doc_type: string; frequency: string;
  start_date: string; end_date: string | null; due_days: number; reference: string | null; lines: LinhaDoc[];
};

export async function criarAvenca(d: NovaAvenca): Promise<{ erro: string } | void> {
  const { sb, company, role } = await getContext();
  if (role === "contabilista") return { erro: "O seu perfil só permite consultar." };
  if (!d.name.trim()) return { erro: "Dê um nome à avença." };
  if (!["factura", "proforma"].includes(d.doc_type)) return { erro: "Tipo de documento inválido." };
  if (!(d.frequency in FREQUENCIAS)) return { erro: "Escolha a periodicidade." };
  if (!d.start_date) return { erro: "Indique a data de início." };
  if (d.end_date && d.end_date < d.start_date) return { erro: "A data de fim é anterior à de início." };
  if (!Number.isInteger(d.due_days) || d.due_days < 0 || d.due_days > 365) return { erro: "Os dias para vencimento devem estar entre 0 e 365." };

  const lines = d.lines.filter((l) => l.description.trim() && l.quantity > 0);
  if (!lines.length) return { erro: "Adicione pelo menos uma linha com descrição e quantidade." };
  if (lines.some((l) => l.unit_price < 0 || l.discount_pct < 0 || l.discount_pct > 100 || l.tax_rate < 0))
    return { erro: "Verifique os preços, descontos e IVA das linhas." };

  const { data: cli } = await sb.from("customers").select("id")
    .eq("id", d.customer_id).eq("company_id", company.id).maybeSingle();
  if (!cli) return { erro: "Escolha um cliente válido." };

  const { data: t, error } = await sb.from("recurring_templates").insert({
    company_id: company.id, customer_id: d.customer_id, name: d.name.trim(), doc_type: d.doc_type,
    frequency: d.frequency, next_run: d.start_date, end_date: d.end_date || null,
    due_days: d.due_days, reference: d.reference || null,
  }).select("id").single();
  if (error || !t) return { erro: "Não foi possível guardar a avença." };

  const { error: e2 } = await sb.from("recurring_template_lines").insert(
    lines.map((l, i) => ({ ...l, template_id: t.id, position: i, description: l.description.trim() }))
  );
  if (e2) {
    await sb.from("recurring_templates").delete().eq("id", t.id);
    return { erro: "Não foi possível guardar as linhas da avença." };
  }
  redirect("/avencas");
}
