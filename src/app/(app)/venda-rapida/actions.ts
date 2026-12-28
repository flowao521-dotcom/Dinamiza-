"use server";
import { redirect } from "next/navigation";
import { getContext } from "@/lib/company";
import { METODOS } from "@/lib/docs";

export type VendaItem = { product_id: string; quantity: number };

export async function finalizarVenda(d: {
  customer_id: string; method: string; items: VendaItem[]; warehouse_id?: string | null;
}): Promise<{ erro: string } | void> {
  const { sb, company, role } = await getContext();
  if (role === "contabilista") return { erro: "O seu perfil só permite consultar." };
  if (!(d.method in METODOS)) return { erro: "Escolha um método de pagamento." };
  if (!d.items.length) return { erro: "O carrinho está vazio." };
  if (d.items.some((i) => !Number.isFinite(i.quantity) || i.quantity <= 0))
    return { erro: "Verifique as quantidades." };

  const { data, error } = await sb.rpc("pos_sale", {
    p_company_id: company.id, p_customer_id: d.customer_id, p_method: d.method, p_items: d.items, p_warehouse_id: d.warehouse_id || null,
  });
  if (error || !data) return { erro: error?.message ?? "Não foi possível concluir a venda." };
  redirect(`/documentos/${(data as { id: string }).id}`);
}
