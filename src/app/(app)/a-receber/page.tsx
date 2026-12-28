import Link from "next/link";
import { getContext, kz } from "@/lib/company";
import { TIPO_LABEL, TIPOS_COBRAVEIS, dataPt, hoje, r2 } from "@/lib/docs";
import { card } from "@/lib/ui";

export default async function AReceber({ searchParams }: { searchParams: Promise<{ f?: string }> }) {
  const { sb, company } = await getContext();
  const { f } = await searchParams;
  const { data } = await sb.from("documents")
    .select("id, type, full_number, issue_date, due_date, total, amount_paid, credited, customers(name)")
    .eq("company_id", company.id).eq("status", "emitido").in("type", TIPOS_COBRAVEIS)
    .order("due_date", { ascending: true, nullsFirst: false });

  const dia = hoje();
  const todas = (data ?? [])
    .map((d) => ({ ...d, falta: r2(Number(d.total) - Number(d.amount_paid) - Number(d.credited ?? 0)), cli: (d.customers as unknown as { name: string } | null)?.name ?? "" }))
    .filter((d) => d.falta > 0);
  const vencida = (d: (typeof todas)[number]) => !!d.due_date && d.due_date < dia;
  const parcial = (d: (typeof todas)[number]) => Number(d.amount_paid) > 0;

  const lista = todas.filter((d) => (f === "vencidas" ? vencida(d) : f === "parciais" ? parcial(d) : f === "pendentes" ? !parcial(d) : true));
  const totalPend = r2(todas.reduce((s, d) => s + d.falta, 0));
  const totalVenc = r2(todas.filter(vencida).reduce((s, d) => s + d.falta, 0));

  const chip = (ativo: boolean) =>
    `rounded-full border px-4 py-1.5 text-sm font-medium ${ativo ? "border-ink bg-ink text-white" : "border-line bg-white hover:bg-lavender"}`;

  return (
    <div className="mx-auto max-w-5xl space-y-6">
      <header>
        <h1 className="text-3xl font-extrabold text-violet-900">A receber</h1>
        <p className="mt-1 text-sm text-ink/70">Facturas de clientes por receber. Depois de pagas, passam para o Fluxo de caixa.</p>
      </header>

      <div className="grid gap-4 md:grid-cols-2">
        <div className={card}><p className="text-sm text-ink/70">Total pendente</p><p className="font-display text-3xl font-extrabold">{kz(totalPend)}</p><p className="text-xs text-ink/60">{todas.length} documentos</p></div>
        <div className={card}><p className="text-sm text-ink/70">Vencido</p><p className="font-display text-3xl font-extrabold text-overdue">{kz(totalVenc)}</p><p className="text-xs text-ink/60">Já passou a data de vencimento</p></div>
      </div>

      <nav className="flex flex-wrap gap-2" aria-label="Filtrar">
        <Link href="/a-receber" className={chip(!f)}>Todas</Link>
        <Link href="/a-receber?f=vencidas" className={chip(f === "vencidas")}>Vencidas</Link>
        <Link href="/a-receber?f=parciais" className={chip(f === "parciais")}>Parciais</Link>
        <Link href="/a-receber?f=pendentes" className={chip(f === "pendentes")}>Pendentes</Link>
      </nav>

      <section className={`${card} !p-0 overflow-x-auto`}>
        {lista.length ? (
          <table className="w-full min-w-[640px] text-sm">
            <thead>
              <tr className="border-b border-line text-left text-ink/60">
                <th className="px-6 py-3 font-medium">Documento</th>
                <th className="px-4 py-3 font-medium">Cliente</th>
                <th className="px-4 py-3 font-medium">Vencimento</th>
                <th className="px-4 py-3 text-right font-medium">Total</th>
                <th className="px-6 py-3 text-right font-medium">Em falta</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {lista.map((d) => (
                <tr key={d.id} className="hover:bg-lavender/50">
                  <td className="px-6 py-4">
                    <Link href={`/documentos/${d.id}`} className="font-semibold text-violet-900 hover:underline">{d.full_number}</Link>
                    <p className="text-xs text-ink/60">{TIPO_LABEL[d.type]} · {dataPt(d.issue_date)}</p>
                  </td>
                  <td className="px-4 py-4">{d.cli}</td>
                  <td className={`px-4 py-4 ${vencida(d) ? "font-semibold text-overdue" : ""}`}>{d.due_date ? dataPt(d.due_date) : "—"}</td>
                  <td className="px-4 py-4 text-right">{kz(Number(d.total))}</td>
                  <td className="px-6 py-4 text-right font-semibold">{kz(d.falta)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : (
          <p className="p-6 text-sm text-ink/70">Não há facturas por receber{f ? " neste filtro" : ""}.</p>
        )}
      </section>
    </div>
  );
}
