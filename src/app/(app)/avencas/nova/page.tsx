import { getContext } from "@/lib/company";
import { NovaAvencaForm } from "./NovaAvencaForm";

export default async function NovaAvenca() {
  const { sb, company } = await getContext();
  const [{ data: clientes }, { data: produtos }] = await Promise.all([
    sb.from("customers").select("id, name, nif, is_final_consumer").eq("company_id", company.id).order("name"),
    sb.from("products").select("id, name, price, tax_rate").eq("company_id", company.id).eq("active", true).order("name"),
  ]);
  return (
    <div className="mx-auto max-w-5xl space-y-6">
      <header>
        <h1 className="text-3xl font-extrabold text-violet-900">Nova avença</h1>
        <p className="mt-1 text-sm text-ink/70">Gera um rascunho em cada ciclo. Nada é emitido sem a sua confirmação.</p>
      </header>
      <NovaAvencaForm
        clientes={(clientes ?? []).map((c) => ({ id: c.id, name: c.name, nif: c.nif, final: c.is_final_consumer }))}
        produtos={(produtos ?? []).map((p) => ({ id: p.id, name: p.name, price: Number(p.price), tax_rate: Number(p.tax_rate) }))}
      />
    </div>
  );
}
