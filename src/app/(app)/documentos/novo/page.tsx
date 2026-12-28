import { getContext } from "@/lib/company";
import { NovoDocumentoForm } from "./NovoDocumentoForm";

export default async function NovoDocumento({ searchParams }: { searchParams: Promise<{ tipo?: string }> }) {
  const { sb, company } = await getContext();
  const { tipo } = await searchParams;
  const [{ data: clientes }, { data: produtos }, { data: armazens }] = await Promise.all([
    sb.from("customers").select("id, name, nif, is_final_consumer").eq("company_id", company.id).order("name"),
    sb.from("products").select("id, name, price, tax_rate").eq("company_id", company.id).eq("active", true).order("name"),
    sb.from("warehouses").select("id, name, is_default").eq("company_id", company.id).eq("active", true).order("is_default", { ascending: false }).order("name"),
  ]);
  return (
    <div className="mx-auto max-w-5xl space-y-6">
      <header>
        <h1 className="text-3xl font-extrabold text-violet-900">Novo documento</h1>
        <p className="mt-1 text-sm text-ink/70">Fica como rascunho até o emitir.</p>
      </header>
      <NovoDocumentoForm
        tipoInicial={tipo ?? "proforma"}
        armazens={armazens ?? []}
        clientes={(clientes ?? []).map((c) => ({ id: c.id, name: c.name, nif: c.nif, final: c.is_final_consumer }))}
        produtos={(produtos ?? []).map((p) => ({ id: p.id, name: p.name, price: Number(p.price), tax_rate: Number(p.tax_rate) }))}
      />
    </div>
  );
}
