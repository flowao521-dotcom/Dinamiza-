import { getContext } from "@/lib/company";
import { PosClient } from "./PosClient";

export default async function VendaRapida() {
  const { sb, company } = await getContext();
  const [{ data: clientes }, { data: produtos }] = await Promise.all([
    sb.from("customers").select("id, name, is_final_consumer").eq("company_id", company.id).order("name"),
    sb.from("products").select("id, name, price, tax_rate").eq("company_id", company.id).eq("active", true).order("name"),
  ]);
  return (
    <div className="mx-auto max-w-6xl space-y-6">
      <header className="flex flex-wrap items-center gap-3">
        <h1 className="text-3xl font-extrabold text-violet-900">Venda rápida</h1>
        <span className="rounded-full bg-lavender px-3 py-1 text-xs font-semibold text-violet-900">Factura-recibo</span>
      </header>
      <PosClient
        clientes={(clientes ?? []).map((c) => ({ id: c.id, name: c.name, final: c.is_final_consumer }))}
        produtos={(produtos ?? []).map((p) => ({ id: p.id, name: p.name, price: Number(p.price), tax_rate: Number(p.tax_rate) }))}
      />
    </div>
  );
}
