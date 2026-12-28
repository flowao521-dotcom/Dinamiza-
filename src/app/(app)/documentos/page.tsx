import Link from "next/link";
import { getContext, kz } from "@/lib/company";
import { TIPO_LABEL, ESTADO, dataPt } from "@/lib/docs";
import { btnPrimary, card } from "@/lib/ui";

export default async function Documentos({ searchParams }: { searchParams: Promise<{ tipo?: string }> }) {
  const { sb, company, role } = await getContext();
  const { tipo } = await searchParams;
  let q = sb.from("documents")
    .select("id, type, status, full_number, issue_date, total, customers(name)")
    .eq("company_id", company.id).order("created_at", { ascending: false }).limit(100);
  if (tipo && tipo in TIPO_LABEL) q = q.eq("type", tipo);
  const { data: docs } = await q;

  const chip = (ativo: boolean) =>
    `rounded-full border px-4 py-1.5 text-sm font-medium ${ativo ? "border-ink bg-ink text-white" : "border-line bg-white hover:bg-lavender"}`;

  return (
    <div className="mx-auto max-w-5xl space-y-6">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-3xl font-extrabold text-violet-900">Documentos</h1>
          <p className="mt-1 text-sm text-ink/70">Proformas, orçamentos e facturas.</p>
        </div>
        {role !== "contabilista" && <Link href="/documentos/novo" className={btnPrimary}>Novo documento</Link>}
      </header>

      <nav className="flex flex-wrap gap-2" aria-label="Filtrar por tipo">
        <Link href="/documentos" className={chip(!tipo)}>Todos</Link>
        {["proforma", "orcamento", "factura", "factura_recibo", "nota_credito"].map((t) => (
          <Link key={t} href={`/documentos?tipo=${t}`} className={chip(tipo === t)}>{TIPO_LABEL[t]}</Link>
        ))}
      </nav>

      <section className={`${card} !p-0 overflow-x-auto`}>
        {docs?.length ? (
          <table className="w-full min-w-[640px] text-sm">
            <thead>
              <tr className="border-b border-line text-left text-ink/60">
                <th className="px-6 py-3 font-medium">Documento</th>
                <th className="px-4 py-3 font-medium">Cliente</th>
                <th className="px-4 py-3 font-medium">Data</th>
                <th className="px-4 py-3 text-right font-medium">Total</th>
                <th className="px-6 py-3 font-medium">Estado</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {docs.map((d) => {
                const cli = d.customers as unknown as { name: string } | null;
                const est = ESTADO[d.status];
                return (
                  <tr key={d.id} className="hover:bg-lavender/50">
                    <td className="px-6 py-4">
                      <Link href={`/documentos/${d.id}`} className="font-semibold text-violet-900 hover:underline">
                        {d.full_number ?? "Rascunho"}
                      </Link>
                      <p className="text-xs text-ink/60">{TIPO_LABEL[d.type]}</p>
                    </td>
                    <td className="px-4 py-4">{cli?.name}</td>
                    <td className="px-4 py-4">{dataPt(d.issue_date)}</td>
                    <td className="px-4 py-4 text-right font-semibold">{kz(Number(d.total))}</td>
                    <td className="px-6 py-4">
                      <span className={`rounded-full px-3 py-1 text-xs font-semibold ${est.cls}`}>{est.label}</span>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        ) : (
          <p className="p-6 text-sm text-ink/70">Ainda não há documentos{tipo ? " deste tipo" : ""}. Crie o primeiro.</p>
        )}
      </section>
    </div>
  );
}
