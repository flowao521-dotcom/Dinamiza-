import Link from "next/link";
import { notFound } from "next/navigation";
import { getContext, kz } from "@/lib/company";
import { TIPO_LABEL, ESTADO, SEM_VALOR_FISCAL, METODOS, TIPOS_COBRAVEIS, dataPt, hoje, r2, calcFalta } from "@/lib/docs";
import { Field } from "@/components/Field";
import { emitirDocumento, apagarRascunho, registarPagamento } from "../actions";
import { SubmitButton } from "@/components/SubmitButton";
import { PrintButton } from "@/components/PrintButton";
import { EnviarWhatsApp } from "./EnviarWhatsApp";
import { EnviarEmail } from "./EnviarEmail";
import { input, btnPrimary, btnGhost, card } from "@/lib/ui";

type Linha = { id: string; position: number; description: string; quantity: number; unit_price: number; discount_pct: number; tax_rate: number; line_net: number; line_tax: number };
type Pag = { id: string; amount: number; method: string; paid_at: string };
type Cli = { name: string; nif: string; address: string | null; phone: string | null; email: string | null };

export default async function Documento({
  params, searchParams,
}: { params: Promise<{ id: string }>; searchParams: Promise<{ erro?: string }> }) {
  const { id } = await params;
  const { erro } = await searchParams;
  const { sb, company, role } = await getContext();
  const { data: d } = await sb.from("documents")
    .select("*, customers(name, nif, address, phone, email), document_lines(*)")
    .eq("id", id).eq("company_id", company.id).maybeSingle();
  if (!d) notFound();

  const cli = d.customers as unknown as Cli;
  const linhas = ([...d.document_lines] as Linha[]).sort((a, b) => a.position - b.position);
  const est = ESTADO[d.status];
  const rascunho = d.status === "rascunho";
  const podeEditar = role !== "contabilista";
  const semFiscal = SEM_VALOR_FISCAL.includes(d.type);
  const pagavel = TIPOS_COBRAVEIS.includes(d.type) && d.status === "emitido";
  const total = Number(d.total), pago = Number(d.amount_paid), creditado = Number(d.credited ?? 0);
  const falta = calcFalta(total, pago, creditado);
  const reembolso = r2(pago + creditado - total);   // dinheiro a devolver ao cliente, se já pagou e foi creditado
  const totalmenteCreditada = creditado > 0 && creditado >= total - 0.05;
  const podeCreditar = d.status === "emitido" && podeEditar && ["factura", "factura_recibo"].includes(d.type) && !totalmenteCreditada;
  const { data: notas } = d.type === "nota_credito" ? { data: [] } : await sb.from("documents")
    .select("id, full_number, status, total").eq("related_document_id", d.id).order("created_at");
  const { data: origem } = d.related_document_id
    ? await sb.from("documents").select("id, full_number").eq("id", d.related_document_id).maybeSingle()
    : { data: null };
  const pagamentos: Pag[] = pagavel
    ? ((await sb.from("payments").select("id, amount, method, paid_at").eq("document_id", d.id).order("paid_at")).data ?? [])
    : [];

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3 print:hidden">
        <Link href="/documentos" className="text-sm font-semibold text-violet-500 hover:underline">Voltar aos documentos</Link>
        <div className="flex flex-wrap gap-2">
          <PrintButton className={btnGhost} />
          <a href={`/documentos/${d.id}/pdf?download=1`} className={btnGhost}>Descarregar PDF</a>
          {rascunho && podeEditar && d.type !== "nota_credito" && <Link href={`/documentos/${d.id}/editar`} className={btnGhost}>Editar</Link>}
          {podeCreditar && <Link href={`/documentos/${d.id}/nota-credito`} className={btnGhost}>Criar nota de crédito</Link>}
          {rascunho && podeEditar && (
            <>
              <form action={apagarRascunho}>
                <input type="hidden" name="id" value={d.id} />
                <SubmitButton className={btnGhost} pendingText="A apagar…">Apagar rascunho</SubmitButton>
              </form>
              <form action={emitirDocumento}>
                <input type="hidden" name="id" value={d.id} />
                <SubmitButton className={btnPrimary} pendingText="A emitir…">Emitir</SubmitButton>
              </form>
            </>
          )}
        </div>
      </div>
      {erro && <p role="alert" className="rounded-xl bg-red-50 px-4 py-3 text-sm text-overdue print:hidden">{erro}</p>}

      <article className={`${card} space-y-8 print:border-0 print:shadow-none`}>
        <header className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-0.5">
            {company.logo_url && <img src={company.logo_url} alt="" className="mb-2 h-14 w-auto max-w-48 object-contain" />}
            <p className="font-display text-xl font-extrabold">{company.name}</p>
            <p className="text-sm text-ink/70">NIF {company.nif}</p>
            {(company.address || company.city) && <p className="text-sm text-ink/70">{[company.address, company.city].filter(Boolean).join(", ")}</p>}
            {(company.phone || company.email) && <p className="text-sm text-ink/70">{[company.phone, company.email].filter(Boolean).join(" · ")}</p>}
          </div>
          <div className="text-right">
            <p className="font-display text-2xl font-extrabold text-violet-900">{TIPO_LABEL[d.type]}</p>
            <p className="text-sm font-semibold">{d.full_number ?? "Rascunho (sem número)"}</p>
            <span className={`mt-1 inline-block rounded-full px-3 py-1 text-xs font-semibold ${est.cls}`}>{est.label}</span>
          </div>
        </header>

        <section className="grid gap-6 text-sm md:grid-cols-2">
          <div>
            <p className="mb-1 text-ink/60">Cliente</p>
            <p className="font-semibold">{cli.name}</p>
            <p>NIF {cli.nif}</p>
            {cli.address && <p>{cli.address}</p>}
            {(cli.phone || cli.email) && <p>{[cli.phone, cli.email].filter(Boolean).join(" · ")}</p>}
          </div>
          <div className="md:text-right">
            <p><span className="text-ink/60">Data: </span>{dataPt(d.issue_date)}</p>
            {d.due_date && <p><span className="text-ink/60">Vencimento: </span>{dataPt(d.due_date)}</p>}
            {d.reference && <p><span className="text-ink/60">Ref.: </span>{d.reference}</p>}
          </div>
        </section>

        {d.type === "nota_credito" && (
          <section className="space-y-1 text-sm">
            {origem && <p><span className="text-ink/60">Documento de origem: </span><Link href={`/documentos/${origem.id}`} className="font-semibold text-violet-900 hover:underline print:no-underline">{origem.full_number}</Link></p>}
            {d.reason && <p><span className="text-ink/60">Motivo: </span>{d.reason}</p>}
          </section>
        )}

        <div className="overflow-x-auto">
          <table className="w-full min-w-[560px] text-sm">
            <thead>
              <tr className="border-b border-line text-left text-ink/60">
                <th className="py-2 font-medium">Descrição</th>
                <th className="py-2 text-right font-medium">Qtd.</th>
                <th className="py-2 text-right font-medium">Preço</th>
                <th className="py-2 text-right font-medium">Desc.</th>
                <th className="py-2 text-right font-medium">IVA</th>
                <th className="py-2 text-right font-medium">Total</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {linhas.map((l) => (
                <tr key={l.id}>
                  <td className="py-3">{l.description}</td>
                  <td className="py-3 text-right">{Number(l.quantity)}</td>
                  <td className="py-3 text-right">{kz(Number(l.unit_price))}</td>
                  <td className="py-3 text-right">{Number(l.discount_pct)}%</td>
                  <td className="py-3 text-right">{Number(l.tax_rate)}%</td>
                  <td className="py-3 text-right font-semibold">{kz(Number(l.line_net))}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <dl className="ml-auto max-w-xs space-y-1 text-sm">
          <div className="flex justify-between"><dt className="text-ink/70">Subtotal</dt><dd>{kz(Number(d.subtotal))}</dd></div>
          <div className="flex justify-between"><dt className="text-ink/70">IVA</dt><dd>{kz(Number(d.tax_total))}</dd></div>
          <div className="flex justify-between border-t border-line pt-2 font-display text-xl font-extrabold"><dt>Total</dt><dd>{kz(Number(d.total))}</dd></div>
          {creditado > 0 && <div className="flex justify-between"><dt className="text-ink/70">Creditado</dt><dd>{kz(creditado)}</dd></div>}
        </dl>

        <footer className="space-y-1 border-t border-line pt-4 text-xs text-ink/60">
          {company.iban && <p>Dados bancários: {[company.bank_name, `IBAN ${company.iban}`].filter(Boolean).join(" · ")}</p>}
          {company.footer_note && <p className="whitespace-pre-line">{company.footer_note}</p>}
          {semFiscal ? (
            <p>Documento sem valor fiscal.</p>
          ) : (
            <p className="font-semibold text-pending">
              Documento de demonstração. O Dinamiza ainda não está certificado pela AGT, por isso este documento não tem validade fiscal.
            </p>
          )}
          {d.hash && <p>Controlo: {d.hash.slice(0, 4)}-{d.hash.slice(10, 14)}-{d.hash.slice(20, 24)}</p>}
        </footer>
      </article>


      {(notas ?? []).length > 0 && (
        <section className={`${card} space-y-3 print:hidden`}>
          <h2 className="font-display text-lg font-bold">Notas de crédito</h2>
          <ul className="divide-y divide-line rounded-2xl border border-line text-sm">
            {(notas ?? []).map((n) => (
              <li key={n.id} className="flex items-center justify-between gap-3 px-4 py-3">
                <Link href={`/documentos/${n.id}`} className="font-semibold text-violet-900 hover:underline">{n.full_number ?? "Rascunho"}</Link>
                <span>{kz(Number(n.total))} · {n.status === "rascunho" ? "Rascunho" : "Emitida"}</span>
              </li>
            ))}
          </ul>
          {reembolso > 0.005 && (
            <p className="rounded-xl bg-amber-50 px-4 py-3 text-sm text-pending">
              O cliente já pagou mais do que o valor que ficou em dívida. Tem {kz(reembolso)} a devolver. Registe a devolução em Fluxo de caixa, como saída.
            </p>
          )}
        </section>
      )}

      {d.status === "emitido" && podeEditar && (
        <section className={`${card} space-y-3 print:hidden`}>
          <h2 className="font-display text-lg font-bold">Enviar ao cliente</h2>
          <EnviarWhatsApp id={d.id} telefone={cli.phone ?? ""} />
          <hr className="border-line" />
          <EnviarEmail id={d.id} email={cli.email ?? ""} />
        </section>
      )}

      {pagavel && (
        <section className={`${card} space-y-4 print:hidden`}>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="font-display text-lg font-bold">Pagamentos</h2>
            <span className={`rounded-full px-3 py-1 text-xs font-semibold ${falta <= 0 ? "bg-green-50 text-paid" : pago > 0 ? "bg-amber-50 text-pending" : "bg-lavender text-violet-900"}`}>
              {totalmenteCreditada ? "Creditada" : falta <= 0 ? "Pago" : pago > 0 ? "Pago em parte" : "Por pagar"}
            </span>
          </div>
          <p className="text-sm text-ink/70">Recebido {kz(pago)} de {kz(total)}{creditado > 0 ? `, creditado ${kz(creditado)}` : ""}. Falta {kz(falta)}.</p>
          {pagamentos.length > 0 && (
            <ul className="divide-y divide-line rounded-2xl border border-line text-sm">
              {pagamentos.map((p) => (
                <li key={p.id} className="flex justify-between gap-3 px-4 py-3">
                  <span>{dataPt(p.paid_at)} · {METODOS[p.method] ?? p.method}</span>
                  <span className="font-semibold">{kz(Number(p.amount))}</span>
                </li>
              ))}
            </ul>
          )}
          {falta > 0 && podeEditar && (
            <form action={registarPagamento} className="grid items-end gap-3 md:grid-cols-4">
              <input type="hidden" name="id" value={d.id} />
              <Field label="Valor (Kz)"><input name="amount" inputMode="decimal" defaultValue={String(falta)} required className={input} /></Field>
              <Field label="Método">
                <select name="method" className={input} defaultValue="transferencia">
                  {Object.entries(METODOS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                </select>
              </Field>
              <Field label="Data"><input name="date" type="date" defaultValue={hoje()} required className={input} /></Field>
              <SubmitButton className={btnPrimary} pendingText="A registar…">Registar pagamento</SubmitButton>
            </form>
          )}
        </section>
      )}
    </div>
  );
}
