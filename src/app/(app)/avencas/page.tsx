import Link from "next/link";
import { revalidatePath } from "next/cache";
import { getContext, kz } from "@/lib/company";
import { FREQUENCIAS, TIPO_LABEL, dataPt, r2 } from "@/lib/docs";
import { SubmitButton } from "@/components/SubmitButton";
import { btnPrimary, btnGhost, card } from "@/lib/ui";

async function alternar(fd: FormData) {
  "use server";
  const { sb } = await getContext();
  await sb.from("recurring_templates").update({ active: String(fd.get("active")) === "true" }).eq("id", String(fd.get("id")));
  revalidatePath("/avencas");
}

async function apagar(fd: FormData) {
  "use server";
  const { sb } = await getContext();
  await sb.from("recurring_templates").delete().eq("id", String(fd.get("id")));
  revalidatePath("/avencas");
}

type Linha = { quantity: number; unit_price: number; discount_pct: number; tax_rate: number };
type Row = {
  id: string; name: string; doc_type: string; frequency: string; next_run: string; end_date: string | null;
  active: boolean; customers: { name: string } | null; recurring_template_lines: Linha[];
};

export default async function Avencas() {
  const { sb, company, role } = await getContext();
  const podeEditar = role !== "contabilista";

  // Gera os rascunhos que já deviam existir
  let geradas = 0;
  if (podeEditar) {
    const r = await sb.rpc("run_recurring", { p_company_id: company.id });
    geradas = Number(r.data ?? 0);
  }

  const { data } = await sb.from("recurring_templates")
    .select("id, name, doc_type, frequency, next_run, end_date, active, customers(name), recurring_template_lines(quantity, unit_price, discount_pct, tax_rate)")
    .eq("company_id", company.id).order("created_at", { ascending: false });
  const avencas = (data ?? []) as unknown as Row[];

  const total = (ls: Linha[]) => r2(ls.reduce((s, l) => {
    const net = Number(l.quantity) * Number(l.unit_price) * (1 - Number(l.discount_pct) / 100);
    return s + r2(net) + r2((net * Number(l.tax_rate)) / 100);
  }, 0));

  return (
    <div className="mx-auto max-w-5xl space-y-6">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-3xl font-extrabold text-violet-900">Avenças</h1>
          <p className="mt-1 text-sm text-ink/70">Facturação recorrente: gera rascunhos que revê e emite.</p>
        </div>
        {podeEditar && <Link href="/avencas/nova" className={btnPrimary}>Nova avença</Link>}
      </header>

      <p className={`${card} !p-4 text-sm`}>
        <strong>As avenças só criam rascunhos.</strong> Nada é emitido sem a sua confirmação. Os rascunhos são gerados quando abre o Dinamiza, na data prevista ou depois dela.
      </p>
      {geradas > 0 && (
        <p role="status" className="rounded-xl bg-green-50 px-4 py-3 text-sm text-paid">
          Foram gerados {geradas} rascunho(s). <Link href="/documentos" className="font-semibold underline">Ver documentos</Link>
        </p>
      )}

      {avencas.length ? (
        <ul className="space-y-3">
          {avencas.map((a) => (
            <li key={a.id} className={`${card} !p-5`}>
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="font-semibold">{a.name}</p>
                  <p className="text-sm text-ink/60">{a.customers?.name} · {TIPO_LABEL[a.doc_type]} · {FREQUENCIAS[a.frequency]}</p>
                  <p className="text-sm text-ink/60">
                    {a.active ? `Próximo rascunho em ${dataPt(a.next_run)}` : "Terminada ou em pausa"}
                    {a.end_date ? ` · termina em ${dataPt(a.end_date)}` : ""}
                  </p>
                </div>
                <div className="text-right">
                  <p className="font-display text-lg font-extrabold">{kz(total(a.recurring_template_lines))}</p>
                  <span className={`mt-1 inline-block rounded-full px-3 py-1 text-xs font-semibold ${a.active ? "bg-green-50 text-paid" : "bg-lavender text-violet-900"}`}>
                    {a.active ? "Activa" : "Em pausa"}
                  </span>
                </div>
              </div>
              {podeEditar && (
                <div className="mt-4 flex flex-wrap gap-3">
                  <form action={alternar}>
                    <input type="hidden" name="id" value={a.id} />
                    <input type="hidden" name="active" value={String(!a.active)} />
                    <SubmitButton className={btnGhost} pendingText="A actualizar…">{a.active ? "Pausar" : "Retomar"}</SubmitButton>
                  </form>
                  <form action={apagar}>
                    <input type="hidden" name="id" value={a.id} />
                    <SubmitButton className={btnGhost} pendingText="A apagar…">Apagar</SubmitButton>
                  </form>
                </div>
              )}
            </li>
          ))}
        </ul>
      ) : (
        <div className={`${card} space-y-3 text-center`}>
          <p className="font-display text-lg font-bold">Ainda não há avenças</p>
          <p className="text-sm text-ink/70">Crie uma avença para gerar o rascunho da factura de um cliente em cada ciclo, sem a refazer à mão.</p>
          {podeEditar && <Link href="/avencas/nova" className={`${btnPrimary} inline-block`}>Nova avença</Link>}
        </div>
      )}
    </div>
  );
}
