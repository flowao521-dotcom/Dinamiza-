import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { getContext, kz } from "@/lib/company";
import { dataPt, hoje, r2 } from "@/lib/docs";
import { Field } from "@/components/Field";
import { SubmitButton } from "@/components/SubmitButton";
import { ResetForm } from "@/components/ResetForm";
import { input, btnPrimary, btnGhost, card } from "@/lib/ui";

async function criarMovimento(fd: FormData) {
  "use server";
  const { sb, company } = await getContext();
  const amount = parseFloat(String(fd.get("amount")).replace(",", "."));
  if (!Number.isFinite(amount) || amount <= 0) redirect("/caixa?erro=Indique um valor válido.");
  const { error } = await sb.from("cash_transactions").insert({
    company_id: company.id, direction: String(fd.get("direction")),
    category: String(fd.get("category")).trim() || null,
    description: String(fd.get("description")).trim() || null,
    amount, occurred_on: String(fd.get("date")),
  });
  if (error) redirect(`/caixa?erro=${encodeURIComponent("Não foi possível guardar o movimento.")}`);
  revalidatePath("/caixa");
}

async function apagarMovimento(fd: FormData) {
  "use server";
  const { sb } = await getContext();
  await sb.from("cash_transactions").delete().eq("id", String(fd.get("id")));
  revalidatePath("/caixa");
}

export default async function Caixa({ searchParams }: { searchParams: Promise<{ mes?: string; erro?: string }> }) {
  const { sb, company, role } = await getContext();
  const { mes, erro } = await searchParams;
  let q = sb.from("cash_transactions").select("*").eq("company_id", company.id)
    .order("occurred_on", { ascending: false }).order("created_at", { ascending: false }).limit(200);
  if (mes && /^\d{4}-\d{2}$/.test(mes)) {
    const [a, m] = mes.split("-").map(Number);
    const fim = m === 12 ? `${a + 1}-01-01` : `${a}-${String(m + 1).padStart(2, "0")}-01`;
    q = q.gte("occurred_on", `${mes}-01`).lt("occurred_on", fim);
  }
  const { data: movs } = await q;
  const lista = movs ?? [];
  const entradas = r2(lista.filter((m) => m.direction === "entrada").reduce((s, m) => s + Number(m.amount), 0));
  const saidas = r2(lista.filter((m) => m.direction === "saida").reduce((s, m) => s + Number(m.amount), 0));
  const podeEditar = role !== "contabilista";

  return (
    <div className="mx-auto max-w-5xl space-y-8">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-3xl font-extrabold text-violet-900">Fluxo de caixa</h1>
          <p className="mt-1 text-sm text-ink/70">Entradas e saídas de dinheiro da empresa.</p>
        </div>
        <form className="flex items-end gap-2">
          <Field label="Mês"><input type="month" name="mes" defaultValue={mes ?? ""} className={input} /></Field>
          <button className={btnGhost}>Filtrar</button>
        </form>
      </header>
      {erro && <p role="alert" className="rounded-xl bg-red-50 px-4 py-3 text-sm text-overdue">{erro}</p>}

      <div className="grid gap-4 md:grid-cols-3">
        <div className={card}><p className="text-sm text-ink/70">Total de entradas</p><p className="font-display text-2xl font-extrabold text-paid">{kz(entradas)}</p></div>
        <div className={card}><p className="text-sm text-ink/70">Total de saídas</p><p className="font-display text-2xl font-extrabold">{kz(saidas)}</p></div>
        <div className={card}><p className="text-sm text-ink/70">Resultado</p><p className={`font-display text-2xl font-extrabold ${entradas - saidas < 0 ? "text-overdue" : ""}`}>{kz(r2(entradas - saidas))}</p></div>
      </div>

      {podeEditar && (
        <ResetForm action={criarMovimento} className={`${card} grid gap-4 md:grid-cols-5`}>
          <h2 className="font-display text-lg font-bold md:col-span-5">Nova transacção</h2>
          <Field label="Tipo">
            <select name="direction" className={input} defaultValue="saida">
              <option value="saida">Saída</option>
              <option value="entrada">Entrada</option>
            </select>
          </Field>
          <Field label="Valor (Kz)"><input name="amount" inputMode="decimal" required className={input} /></Field>
          <Field label="Categoria"><input name="category" className={input} placeholder="Ex.: Renda" /></Field>
          <Field label="Data"><input name="date" type="date" defaultValue={hoje()} required className={input} /></Field>
          <Field label="Descrição"><input name="description" className={input} /></Field>
          <div className="md:col-span-5"><SubmitButton className={btnPrimary} pendingText="A guardar…">Guardar transacção</SubmitButton></div>
        </ResetForm>
      )}

      <section className={`${card} !p-0 overflow-x-auto`}>
        {lista.length ? (
          <table className="w-full min-w-[560px] text-sm">
            <thead>
              <tr className="border-b border-line text-left text-ink/60">
                <th className="px-6 py-3 font-medium">Data</th>
                <th className="px-4 py-3 font-medium">Descrição</th>
                <th className="px-4 py-3 text-right font-medium">Valor</th>
                <th className="px-6 py-3" />
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {lista.map((m) => (
                <tr key={m.id}>
                  <td className="px-6 py-4">{dataPt(m.occurred_on)}</td>
                  <td className="px-4 py-4">
                    <p className="font-semibold">{m.description || m.category || "Sem descrição"}</p>
                    {m.category && m.description && <p className="text-xs text-ink/60">{m.category}</p>}
                  </td>
                  <td className={`px-4 py-4 text-right font-semibold ${m.direction === "entrada" ? "text-paid" : ""}`}>
                    {m.direction === "entrada" ? "+" : "−"}{kz(Number(m.amount))}
                  </td>
                  <td className="px-6 py-4 text-right">
                    {podeEditar && !m.document_id && !m.payable_id && (
                      <form action={apagarMovimento}>
                        <input type="hidden" name="id" value={m.id} />
                        <SubmitButton className={btnGhost} pendingText="A apagar…">Apagar</SubmitButton>
                      </form>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : (
          <p className="p-6 text-sm text-ink/70">Ainda não há movimentos{mes ? " neste mês" : ""}. Os pagamentos recebidos aparecem aqui sozinhos.</p>
        )}
      </section>
    </div>
  );
}
