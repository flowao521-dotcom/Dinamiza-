"use server";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { getContext } from "@/lib/company";
import { TIPOS_NOVOS, METODOS, TIPO_LABEL } from "@/lib/docs";
import { normalizarTelefone } from "@/lib/telefone";
import { kz } from "@/lib/format";

export type LinhaDoc = {
  product_id: string | null; description: string; quantity: number;
  unit_price: number; discount_pct: number; tax_rate: number;
};
export type NovoDoc = {
  type: string; customer_id: string; issue_date: string;
  due_date: string | null; reference: string | null; lines: LinhaDoc[];
};

const r2 = (n: number) => Math.round(n * 100) / 100;

export async function criarDocumento(d: NovoDoc): Promise<{ erro: string } | void> {
  const { sb, company, role } = await getContext();
  if (role === "contabilista") return { erro: "O seu perfil só permite consultar." };
  if (!TIPOS_NOVOS.includes(d.type)) return { erro: "Tipo de documento inválido." };

  const lines = d.lines.filter((l) => l.description.trim() && l.quantity > 0);
  if (!lines.length) return { erro: "Adicione pelo menos uma linha com descrição e quantidade." };
  if (lines.some((l) => l.unit_price < 0 || l.discount_pct < 0 || l.discount_pct > 100 || l.tax_rate < 0))
    return { erro: "Verifique os preços, descontos e IVA das linhas." };

  const { data: cli } = await sb.from("customers").select("id")
    .eq("id", d.customer_id).eq("company_id", company.id).maybeSingle();
  if (!cli) return { erro: "Escolha um cliente válido." };

  let subtotal = 0, tax = 0;
  for (const l of lines) {
    const net = l.quantity * l.unit_price * (1 - l.discount_pct / 100);
    subtotal += r2(net);
    tax += r2((net * l.tax_rate) / 100);
  }

  const { data: doc, error } = await sb.from("documents").insert({
    company_id: company.id, customer_id: d.customer_id, type: d.type,
    issue_date: d.issue_date, due_date: d.due_date || null, reference: d.reference || null,
    subtotal: r2(subtotal), tax_total: r2(tax), total: r2(subtotal + tax),
  }).select("id").single();
  if (error || !doc) return { erro: "Não foi possível guardar o documento." };

  const { error: e2 } = await sb.from("document_lines").insert(
    lines.map((l, i) => ({ ...l, document_id: doc.id, position: i, description: l.description.trim() }))
  );
  if (e2) {
    await sb.from("documents").delete().eq("id", doc.id);
    return { erro: "Não foi possível guardar as linhas do documento." };
  }
  redirect(`/documentos/${doc.id}`);
}

export async function emitirDocumento(fd: FormData) {
  const { sb } = await getContext();
  const id = String(fd.get("id"));
  const { error } = await sb.rpc("emit_document", { p_document_id: id });
  if (error) redirect(`/documentos/${id}?erro=${encodeURIComponent(error.message)}`);
  redirect(`/documentos/${id}`);
}

export async function apagarRascunho(fd: FormData) {
  const { sb } = await getContext();
  const id = String(fd.get("id"));
  const { error } = await sb.from("documents").delete().eq("id", id).eq("status", "rascunho");
  if (error) redirect(`/documentos/${id}?erro=${encodeURIComponent("Não foi possível apagar o rascunho.")}`);
  redirect("/documentos");
}

export async function registarPagamento(fd: FormData) {
  const { sb } = await getContext();
  const id = String(fd.get("id"));
  const erro = (m: string) => redirect(`/documentos/${id}?erro=${encodeURIComponent(m)}`);
  const amount = parseFloat(String(fd.get("amount")).replace(",", "."));
  const method = String(fd.get("method"));
  if (!Number.isFinite(amount) || amount <= 0) erro("Indique um valor válido.");
  if (!(method in METODOS)) erro("Escolha um método de pagamento.");
  const { error } = await sb.rpc("register_payment", {
    p_document_id: id, p_amount: amount, p_method: method, p_date: String(fd.get("date")),
  });
  if (error) erro(error.message);
  redirect(`/documentos/${id}`);
}

// Cria (ou reutiliza) o link público do documento e devolve o endereço do WhatsApp com a mensagem pronta.
export async function criarLinkWhatsApp(id: string, telefone: string): Promise<{ erro: string } | { url: string }> {
  const { sb, company, role } = await getContext();
  if (role === "contabilista") return { erro: "O seu perfil só permite consultar." };
  const { data: d } = await sb.from("documents")
    .select("type, full_number, total, status, customers(name)").eq("id", id).eq("company_id", company.id).maybeSingle();
  if (!d) return { erro: "Documento não encontrado." };
  if (d.status !== "emitido") return { erro: "Emita o documento antes de o enviar." };
  const numero = normalizarTelefone(telefone);
  if (!numero) return { erro: "Número inválido. Use o formato 9XX XXX XXX." };

  const { data: token, error } = await sb.rpc("share_document", { p_document_id: id });
  if (error || !token) return { erro: error?.message ?? "Não foi possível criar a ligação." };

  const h = await headers();
  const origem = `${h.get("x-forwarded-proto") ?? "https"}://${h.get("host")}`;
  const nome = (d.customers as unknown as { name: string } | null)?.name ?? "";
  const texto = `Olá ${nome}, segue o documento ${TIPO_LABEL[d.type]} ${d.full_number} da ${company.name}, no valor de ${kz(Number(d.total))}:\n${origem}/d/${token}`;
  return { url: `https://wa.me/${numero}?text=${encodeURIComponent(texto)}` };
}
