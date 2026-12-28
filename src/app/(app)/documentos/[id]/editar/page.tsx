import { notFound, redirect } from "next/navigation";
import { getContext } from "@/lib/company";
import { NovoDocumentoForm } from "../../novo/NovoDocumentoForm";

type Linha = { position: number; product_id: string | null; description: string; quantity: number; unit_price: number; discount_pct: number; tax_rate: number };

export default async function EditarRascunho({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { sb, company, role } = await getContext();
  const { data: d } = await sb.from("documents").select("*, document_lines(*)").eq("id", id).eq("company_id", company.id).maybeSingle();
  if (!d) notFound();
  if (d.status !== "rascunho" || d.type === "nota_credito" || role === "contabilista") redirect(`/documentos/${id}`);

  const [{ data: clientes }, { data: produtos }, { data: armazens }] = await Promise.all([
    sb.from("customers").select("id, name, nif, is_final_consumer").eq("company_id", company.id).order("name"),
    sb.from("products").select("id, name, price, tax_rate").eq("company_id", company.id).eq("active", true).order("name"),
    sb.from("warehouses").select("id, name, is_default").eq("company_id", company.id).eq("active", true).order("is_default", { ascending: false }).order("name"),
  ]);
  const linhas = ([...d.document_lines] as Linha[]).sort((a, b) => a.position - b.position);

  return (
    <div className="mx-auto max-w-5xl space-y-6">
      <header>
        <h1 className="text-3xl font-extrabold text-violet-900">Editar rascunho</h1>
        <p className="mt-1 text-sm text-ink/70">As alterações só ficam definitivas quando emitir o documento.</p>
      </header>
      <NovoDocumentoForm
        tipoInicial={d.type}
        armazens={armazens ?? []}
        clientes={(clientes ?? []).map((c) => ({ id: c.id, name: c.name, nif: c.nif, final: c.is_final_consumer }))}
        produtos={(produtos ?? []).map((p) => ({ id: p.id, name: p.name, price: Number(p.price), tax_rate: Number(p.tax_rate) }))}
        inicial={{
          id: d.id, warehouse_id: d.warehouse_id, customer_id: d.customer_id, issue_date: d.issue_date, due_date: d.due_date, reference: d.reference,
          lines: linhas.map((l) => ({
            product_id: l.product_id, description: l.description, quantity: String(Number(l.quantity)),
            unit_price: String(Number(l.unit_price)), discount_pct: String(Number(l.discount_pct)), tax_rate: String(Number(l.tax_rate)),
          })),
        }}
      />
    </div>
  );
}
