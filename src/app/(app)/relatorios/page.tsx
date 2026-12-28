import Link from "next/link";
import { getContext, kz } from "@/lib/company";
import { dataPt, r2 } from "@/lib/docs";
import { periodo } from "@/lib/periodo";
import { Field } from "@/components/Field";
import { input, btnGhost, card } from "@/lib/ui";

const MESES = ["Jan", "Fev", "Mar", "Abr", "Mai", "Jun", "Jul", "Ago", "Set", "Out", "Nov", "Dez"];
const ESTADOS: Record<string, { nome: string; cor: string }> = {
  paga: { nome: "Pagas", cor: "bg-paid" }, parcial: { nome: "Pagas em parte", cor: "bg-pending" },
  pendente: { nome: "Por pagar", cor: "bg-violet-500" }, vencida: { nome: "Vencidas", cor: "bg-overdue" },
  creditada: { nome: "Creditadas", cor: "bg-ink/40" },
};

type Resumo = { n_docs: number; v_subtotal: number; v_iva: number; v_total: number; v_recebido: number; v_iva_recebido: number; v_em_falta: number };
type Mes = { mes: string; n_docs: number; receita: number; iva: number; recebido: number };
type Est = { estado: string; n: number; valor: number; em_falta: number };
type Prod = { produto: string; qtd: number; vendas: number; custo: number | null; com_custo: boolean };

export default async function Relatorios({ searchParams }: { searchParams: Promise<{ de?: string; ate?: string }> }) {
  const { sb, company } = await getContext();
  const { de, ate, presets } = periodo(await searchParams);
  const args = { p_company_id: company.id, p_from: de, p_to: ate };

  const [rs, rm, re, rp] = await Promise.all([
    sb.rpc("report_summary", args), sb.rpc("report_monthly", args),
    sb.rpc("report_status", args), sb.rpc("report_products", args),
  ]);
  const erroSql = rs.error || rm.error || re.error || rp.error;
  const resumo = ((rs.data ?? [])[0] ?? {}) as Partial<Resumo>;
  const meses = (rm.data ?? []) as Mes[];
  const estados = (re.data ?? []) as Est[];
  const produtos = (rp.data ?? []) as Prod[];

  const maxMes = Math.max(1, ...meses.map((m) => Math.abs(Number(m.receita))));
  const qs = `de=${de}&ate=${ate}`;
  const chip = (ativo: boolean) =>
    `rounded-full border px-4 py-1.5 text-sm font-medium ${ativo ? "border-ink bg-ink text-white" : "border-line bg-white hover:bg-lavender"}`;
  const cartao = (titulo: string, valor: number, nota?: string) => (
    <div className={card}>
      <p className="text-sm text-ink/70">{titulo}</p>
      <p className="font-display text-2xl font-extrabold">{kz(Number(valor ?? 0))}</p>
      {nota && <p className="text-xs text-ink/60">{nota}</p>}
    </div>
  );

  return (
    <div className="mx-auto max-w-5xl space-y-8">
      <header>
        <h1 className="text-3xl font-extrabold text-violet-900">Relatórios</h1>
        <p className="mt-1 text-sm text-ink/70">Facturação, IVA, estado das facturas e margem por produto.</p>
      </header>

      <section className="space-y-3">
        <nav className="flex flex-wrap gap-2" aria-label="Período">
          {presets.map((p) => (
            <Link key={p.nome} href={`/relatorios?de=${p.de}&ate=${p.ate}`} className={chip(p.de === de && p.ate === ate)}>{p.nome}</Link>
          ))}
        </nav>
        <form className="flex flex-wrap items-end gap-3">
          <Field label="De"><input type="date" name="de" defaultValue={de} required className={input} /></Field>
          <Field label="Até"><input type="date" name="ate" defaultValue={ate} required className={input} /></Field>
          <button className={btnGhost}>Ver período</button>
        </form>
        <p className="text-sm text-ink/70">Período: {dataPt(de)} a {dataPt(ate)}</p>
      </section>

      {erroSql && (
        <p role="alert" className="rounded-xl bg-red-50 px-4 py-3 text-sm text-overdue">
          Não foi possível calcular os relatórios. Confirme que executou o 0009_relatorios.sql no Supabase.
        </p>
      )}

      <section className="grid gap-4 md:grid-cols-3">
        {cartao("Facturado sem IVA", resumo.v_subtotal ?? 0, `${resumo.n_docs ?? 0} documentos emitidos`)}
        {cartao("IVA facturado", resumo.v_iva ?? 0)}
        {cartao("Total facturado", resumo.v_total ?? 0)}
        {cartao("Recebido no período", resumo.v_recebido ?? 0)}
        {cartao("IVA sobre o recebido", resumo.v_iva_recebido ?? 0, "O que terá de entregar sobre o dinheiro já recebido")}
        {cartao("Por receber", resumo.v_em_falta ?? 0, "Das facturas deste período")}
      </section>

      <section className={`${card} space-y-4`}>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="font-display text-lg font-bold">Facturação mensal</h2>
          <a href={`/relatorios/export?tipo=mensal&${qs}`} className={btnGhost}>Exportar CSV</a>
        </div>
        {meses.some((m) => Number(m.receita) !== 0 || Number(m.recebido) !== 0) ? (
          <ul className="space-y-3">
            {meses.map((m) => {
              const [a, mm] = m.mes.split("-");
              const rec = Number(m.receita), pago = Number(m.recebido);
              return (
                <li key={m.mes} className="grid items-center gap-3 text-sm md:grid-cols-[80px_1fr_220px]">
                  <span className="font-semibold">{MESES[Number(mm) - 1]} {a}</span>
                  <div className="space-y-1" aria-hidden>
                    <div className="h-3 rounded-full bg-violet-500" style={{ width: `${Math.max(2, (Math.abs(rec) / maxMes) * 100)}%` }} />
                    <div className="h-2 rounded-full bg-paid/70" style={{ width: `${Math.max(1, (pago / maxMes) * 100)}%` }} />
                  </div>
                  <span className="text-ink/70 md:text-right">
                    {kz(rec)} <span className="text-xs">facturado</span><br />{kz(pago)} <span className="text-xs">recebido</span>
                  </span>
                </li>
              );
            })}
          </ul>
        ) : (
          <p className="rounded-2xl bg-lavender px-4 py-6 text-center text-sm text-ink/70">Sem facturação emitida neste período.</p>
        )}
        <p className="text-xs text-ink/60">Barra roxa: facturado sem IVA. Barra verde: dinheiro recebido.</p>
      </section>

      <section className={`${card} space-y-4`}>
        <h2 className="font-display text-lg font-bold">Estado das facturas</h2>
        {estados.length ? (
          <ul className="divide-y divide-line text-sm">
            {["paga", "parcial", "pendente", "vencida", "creditada"].map((k) => {
              const e = estados.find((x) => x.estado === k);
              if (!e) return null;
              return (
                <li key={k} className="flex flex-wrap items-center justify-between gap-2 py-3">
                  <span className="flex items-center gap-3"><span className={`size-3 rounded-full ${ESTADOS[k].cor}`} aria-hidden />{ESTADOS[k].nome} ({Number(e.n)})</span>
                  <span>{kz(Number(e.valor))}{k !== "paga" && <span className="text-ink/60"> · em falta {kz(Number(e.em_falta))}</span>}</span>
                </li>
              );
            })}
          </ul>
        ) : (
          <p className="rounded-2xl bg-lavender px-4 py-6 text-center text-sm text-ink/70">Ainda não há facturas neste período.</p>
        )}
      </section>

      <section className={`${card} space-y-4`}>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="font-display text-lg font-bold">Margem e lucro por produto</h2>
          <a href={`/relatorios/export?tipo=produtos&${qs}`} className={btnGhost}>Exportar CSV</a>
        </div>
        {produtos.length ? (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[560px] text-sm">
              <thead>
                <tr className="border-b border-line text-left text-ink/60">
                  <th className="py-2 font-medium">Produto</th>
                  <th className="py-2 text-right font-medium">Qtd.</th>
                  <th className="py-2 text-right font-medium">Vendas sem IVA</th>
                  <th className="py-2 text-right font-medium">Custo</th>
                  <th className="py-2 text-right font-medium">Margem</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {produtos.map((p) => {
                  const vendas = Number(p.vendas), custo = Number(p.custo ?? 0);
                  const margem = r2(vendas - custo);
                  return (
                    <tr key={p.produto}>
                      <td className="py-3 font-semibold">{p.produto}</td>
                      <td className="py-3 text-right">{Number(p.qtd)}</td>
                      <td className="py-3 text-right">{kz(vendas)}</td>
                      <td className="py-3 text-right">{p.com_custo ? kz(custo) : <span className="text-ink/50">Sem custo definido</span>}</td>
                      <td className="py-3 text-right font-semibold">
                        {p.com_custo ? `${kz(margem)} (${vendas > 0 ? Math.round((margem / vendas) * 100) : 0}%)` : "—"}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        ) : (
          <p className="rounded-2xl bg-lavender px-4 py-6 text-center text-sm text-ink/70">Sem vendas neste período.</p>
        )}
        <p className="text-xs text-ink/60">A margem usa o custo actual de cada produto. Defina o custo em Produtos e serviços.</p>
      </section>

      <section className={`${card} flex flex-wrap items-center justify-between gap-3`}>
        <div>
          <h2 className="font-display text-lg font-bold">Lista de documentos emitidos</h2>
          <p className="text-sm text-ink/70">Para o seu contabilista, em formato aberto no Excel.</p>
        </div>
        <a href={`/relatorios/export?tipo=documentos&${qs}`} className={btnGhost}>Exportar CSV</a>
      </section>
    </div>
  );
}
