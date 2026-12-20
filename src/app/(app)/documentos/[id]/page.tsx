import Link from "next/link";
import { notFound } from "next/navigation";
import { getContext, kz } from "@/lib/company";
import { TIPO_LABEL, ESTADO, SEM_VALOR_FISCAL, dataPt } from "@/lib/docs";
import { emitirDocumento, apagarRascunho } from "../actions";
import { SubmitButton } from "@/components/SubmitButton";
import { PrintButton } from "@/components/PrintButton";
import { btnPrimary, btnGhost, card } from "@/lib/ui";

type Linha = { id: string; position: number; description: string; quantity: number; unit_price: number; discount_pct: number; tax_rate: number; line_net: number; line_tax: number };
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

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3 print:hidden">
        <Link href="/documentos" className="text-sm font-semibold text-violet-500 hover:underline">Voltar aos documentos</Link>
        <div className="flex flex-wrap gap-2">
          <PrintButton className={btnGhost} />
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
          <div>
            <p className="font-display text-xl font-extrabold">{company.name}</p>
            <p className="text-sm text-ink/70">NIF {company.nif}</p>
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
        </dl>

        <footer className="space-y-1 border-t border-line pt-4 text-xs text-ink/60">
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
    </div>
  );
}
