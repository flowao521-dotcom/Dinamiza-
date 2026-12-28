import Link from "next/link";
import { getContext, kz } from "@/lib/company";
import { TIPOS_COBRAVEIS, hoje, r2 } from "@/lib/docs";

export default async function Painel() {
  const { sb, company, role } = await getContext();
  const dia = hoje();
  const inicioMes = dia.slice(0, 8) + "01";
  // Gera os rascunhos das avenças que já deviam existir
  if (role !== "contabilista") await sb.rpc("run_recurring", { p_company_id: company.id });

  const [rasc, abertas, pags, pedidos, baixo] = await Promise.all([
    sb.from("documents").select("id", { count: "exact", head: true }).eq("company_id", company.id).eq("status", "rascunho"),
    sb.from("documents").select("total, amount_paid, credited, due_date").eq("company_id", company.id).eq("status", "emitido").in("type", TIPOS_COBRAVEIS),
    sb.from("payments").select("amount, documents(total, tax_total)").eq("company_id", company.id).gte("paid_at", inicioMes),
    sb.from("accountant_requests").select("id", { count: "exact", head: true }).eq("company_id", company.id).eq("status", role === "contabilista" ? "respondido" : "aberto"),
    sb.rpc("low_stock", { p_company_id: company.id }),
  ]);

  const vencidas = (abertas.data ?? []).filter((d) => d.due_date && d.due_date < dia && Number(d.total) - Number(d.amount_paid) - Number(d.credited ?? 0) > 0.005);
  const valorVencido = r2(vencidas.reduce((s, d) => s + Number(d.total) - Number(d.amount_paid) - Number(d.credited ?? 0), 0));
  const ivaMes = r2((pags.data ?? []).reduce((s, p) => {
    const doc = p.documents as unknown as { total: number; tax_total: number } | null;
    return s + (doc && Number(doc.total) > 0 ? (Number(p.amount) * Number(doc.tax_total)) / Number(doc.total) : 0);
  }, 0));
  const nRasc = rasc.count ?? 0;

  const tarefas = [
    { href: "/documentos", titulo: "Rascunhos por emitir", detalhe: nRasc ? `${nRasc} documento(s) à espera de emissão.` : "Nenhum rascunho à espera.", cor: "bg-pending" },
    { href: "/a-receber?f=vencidas", titulo: "Facturas vencidas", detalhe: vencidas.length ? `${vencidas.length} em atraso, ${kz(valorVencido)} por receber.` : "Nenhuma factura em atraso.", cor: "bg-overdue" },
    { href: "/caixa", titulo: "IVA a entregar este mês", detalhe: `${kz(ivaMes)} de IVA sobre o dinheiro já recebido.`, cor: "bg-paid" },
    { href: "/configuracoes", titulo: "Dados fiscais", detalhe: company.fiscal_configured ? "Dados da empresa preenchidos." : "Complete a morada e a cidade da empresa.", cor: company.fiscal_configured ? "bg-paid" : "bg-violet-500" },
  ];
  const sem = (baixo.data ?? []) as { produto: string }[];
  if (sem.length > 0) {
    tarefas.push({
      href: "/stock", titulo: "Stock baixo", cor: "bg-overdue",
      detalhe: `${sem.length} produto(s) no mínimo ou abaixo: ${sem.slice(0, 3).map((x) => x.produto).join(", ")}${sem.length > 3 ? "…" : ""}.`,
    });
  }
  const nPed = pedidos.count ?? 0;
  if (nPed > 0) {
    tarefas.push({
      href: "/contabilista", titulo: "Pedidos do contabilista", cor: "bg-violet-500",
      detalhe: role === "contabilista" ? `${nPed} pedido(s) respondido(s) para rever.` : `${nPed} pedido(s) à espera da sua resposta.`,
    });
  }

  return (
    <div className="mx-auto max-w-5xl">
      <header className="mb-8 flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-3xl font-extrabold text-violet-900">O que fazer hoje</h1>
          <p className="mt-1 text-sm text-ink/70">Resumo das tarefas que precisam da sua atenção.</p>
        </div>
        {role !== "contabilista" && (
          <Link href="/documentos/novo" className="rounded-full bg-violet-500 px-6 py-3 text-sm font-semibold text-white shadow-soft hover:bg-violet-900">
            Novo documento
          </Link>
        )}
      </header>
      <ul className="grid gap-4 md:grid-cols-2">
        {tarefas.map((t) => (
          <li key={t.titulo}>
            <Link href={t.href} className="flex gap-4 rounded-3xl border border-line bg-white p-6 shadow-soft hover:border-violet-500">
              <span className={`mt-1.5 size-3 shrink-0 rounded-full ${t.cor}`} aria-hidden />
              <div>
                <h2 className="font-display text-lg font-bold">{t.titulo}</h2>
                <p className="mt-1 text-sm text-ink/70">{t.detalhe}</p>
              </div>
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}
