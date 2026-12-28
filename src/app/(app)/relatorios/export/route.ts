import { getContext } from "@/lib/company";
import { periodo } from "@/lib/periodo";
import { TIPO_LABEL } from "@/lib/docs";

const esc = (v: unknown) => {
  const s = v === null || v === undefined ? "" : typeof v === "number" ? String(v).replace(".", ",") : String(v);
  return /[;"\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};
const csv = (cab: string[], linhas: unknown[][]) =>
  "\uFEFF" + [cab, ...linhas].map((l) => l.map(esc).join(";")).join("\r\n");

export async function GET(req: Request) {
  const url = new URL(req.url);
  const { de, ate } = periodo({ de: url.searchParams.get("de") ?? undefined, ate: url.searchParams.get("ate") ?? undefined });
  const tipo = url.searchParams.get("tipo");
  const { sb, company } = await getContext();
  const args = { p_company_id: company.id, p_from: de, p_to: ate };
  let corpo = "";

  if (tipo === "produtos") {
    const { data } = await sb.rpc("report_products", args);
    corpo = csv(["Produto", "Quantidade", "Vendas sem IVA", "Custo", "Margem"],
      (data ?? []).map((r: { produto: string; qtd: number; vendas: number; custo: number | null; com_custo: boolean }) =>
        [r.produto, Number(r.qtd), Number(r.vendas), r.com_custo ? Number(r.custo) : "", r.com_custo ? Number(r.vendas) - Number(r.custo) : ""]));
  } else if (tipo === "mensal") {
    const { data } = await sb.rpc("report_monthly", args);
    corpo = csv(["Mês", "Nº de documentos", "Receita sem IVA", "IVA", "Recebido"],
      (data ?? []).map((r: { mes: string; n_docs: number; receita: number; iva: number; recebido: number }) =>
        [r.mes.slice(0, 7), Number(r.n_docs), Number(r.receita), Number(r.iva), Number(r.recebido)]));
  } else if (tipo === "documentos") {
    type Doc = { full_number: string; type: string; issue_date: string; due_date: string | null; subtotal: number; tax_total: number; total: number; amount_paid: number; customers: { name: string; nif: string } | null };
    const linhas: unknown[][] = [];
    for (let i = 0; i < 20; i++) {
      const { data } = await sb.from("documents")
        .select("full_number, type, issue_date, due_date, subtotal, tax_total, total, amount_paid, customers(name, nif)")
        .eq("company_id", company.id).eq("status", "emitido").gte("issue_date", de).lte("issue_date", ate)
        .order("issue_date").order("number").range(i * 1000, i * 1000 + 999);
      const rows = (data ?? []) as unknown as Doc[];
      for (const d of rows) linhas.push([d.full_number, TIPO_LABEL[d.type], d.issue_date, d.due_date ?? "", d.customers?.name ?? "", d.customers?.nif ?? "",
        Number(d.subtotal), Number(d.tax_total), Number(d.total), Number(d.amount_paid)]);
      if (rows.length < 1000) break;
    }
    corpo = csv(["Número", "Tipo", "Data", "Vencimento", "Cliente", "NIF", "Subtotal", "IVA", "Total", "Pago"], linhas);
  } else if (tipo === "stock") {
    type B = { quantity: number; products: { name: string; code: string | null; cost: number | null; min_stock: number | null } | null; warehouses: { name: string } | null };
    const { data } = await sb.from("stock_balances").select("quantity, products(name, code, cost, min_stock), warehouses(name)").eq("company_id", company.id);
    corpo = csv(["Produto", "Código", "Armazém", "Quantidade", "Custo unitário", "Valor em stock", "Stock mínimo"],
      ((data ?? []) as unknown as B[]).map((b) => {
        const q = Number(b.quantity), c = b.products?.cost != null ? Number(b.products.cost) : null;
        return [b.products?.name, b.products?.code ?? "", b.warehouses?.name, q, c ?? "", c != null ? Math.round(q * c * 100) / 100 : "", b.products?.min_stock != null ? Number(b.products.min_stock) : ""];
      }));
  } else {
    return new Response("Tipo de relatório inválido.", { status: 400 });
  }

  return new Response(corpo, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="dinamiza-${tipo}-${de}_${ate}.csv"`,
    },
  });
}
