import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { getContext } from "@/lib/company";
import { TIPO_LABEL } from "@/lib/docs";
import { NotaCreditoForm } from "./NotaCreditoForm";
import { card } from "@/lib/ui";

type Linha = { id: string; product_id: string | null; position: number; description: string; quantity: number; unit_price: number; discount_pct: number; tax_rate: number };

export default async function NovaNotaCredito({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { sb, company, role } = await getContext();
  const { data: o } = await sb.from("documents").select("*, document_lines(*)").eq("id", id).eq("company_id", company.id).maybeSingle();
  if (!o) notFound();
  if (role === "contabilista" || o.status !== "emitido" || !["factura", "factura_recibo"].includes(o.type)) redirect(`/documentos/${id}`);

  const linhas = ([...o.document_lines] as Linha[]).sort((a, b) => a.position - b.position);
  const { data: cred } = await sb.from("document_lines")
    .select("credited_line_id, quantity, documents!inner(status)")
    .in("credited_line_id", linhas.map((l) => l.id)).eq("documents.status", "emitido");
  const creditado = new Map<string, number>();
  for (const c of (cred ?? []) as { credited_line_id: string; quantity: number }[])
    creditado.set(c.credited_line_id, (creditado.get(c.credited_line_id) ?? 0) + Number(c.quantity));

  const dados = linhas.map((l) => {
    const ja = creditado.get(l.id) ?? 0;
    return {
      id: l.id, description: l.description, quantity: Number(l.quantity), creditado: ja,
      resta: Math.max(Math.round((Number(l.quantity) - ja) * 1000) / 1000, 0),
      unit_price: Number(l.unit_price), discount_pct: Number(l.discount_pct), tax_rate: Number(l.tax_rate),
    };
  });
  const tudoCreditado = dados.every((l) => l.resta <= 0);
  const ids = linhas.map((l) => l.product_id).filter((x): x is string => !!x);
  const { data: ctrl } = ids.length ? await sb.from("products").select("id").in("id", ids).eq("track_stock", true) : { data: [] };
  const temStock = (ctrl ?? []).length > 0;

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <Link href={`/documentos/${id}`} className="text-sm font-semibold text-violet-500 hover:underline">Voltar ao documento</Link>
      <header>
        <h1 className="text-3xl font-extrabold text-violet-900">Nova nota de crédito</h1>
        <p className="mt-1 text-sm text-ink/70">Corrige a {TIPO_LABEL[o.type].toLowerCase()} {o.full_number}. Fica como rascunho até a emitir.</p>
      </header>
      {tudoCreditado ? (
        <p className={`${card} text-sm`}>Esta factura já está totalmente creditada.</p>
      ) : (
        <NotaCreditoForm originalId={o.id} numero={o.full_number} linhas={dados} temStock={temStock} />
      )}
    </div>
  );
}
