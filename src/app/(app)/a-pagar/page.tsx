import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { getContext, kz } from "@/lib/company";
import { METODOS, dataPt, hoje, r2 } from "@/lib/docs";
import { Field } from "@/components/Field";
import { SubmitButton } from "@/components/SubmitButton";
import { ResetForm } from "@/components/ResetForm";
import { input, btnPrimary, btnGhost, card } from "@/lib/ui";

const SUGESTOES = ["Renda", "Salários", "Electricidade", "Água", "Internet", "Fornecedores", "Impostos", "Outros"];
const num = (v: FormDataEntryValue | null) => parseFloat(String(v ?? "").replace(",", "."));
const volta = (m: string) => redirect(`/a-pagar?erro=${encodeURIComponent(m)}`);

async function criarPagavel(fd: FormData) {
  "use server";
  const { sb, company } = await getContext();
  const nome = String(fd.get("supplier")).trim();
  const amount = num(fd.get("amount"));
  if (!nome) volta("Indique o fornecedor.");
  if (!Number.isFinite(amount) || amount <= 0) volta("Indique um valor válido.");

  const escapado = nome.replace(/[\\%_]/g, (c) => `\\${c}`);
  let { data: forn } = await sb.from("suppliers").select("id").eq("company_id", company.id).ilike("name", escapado).maybeSingle();
  if (!forn) {
    const novo = await sb.from("suppliers").insert({ company_id: company.id, name: nome }).select("id").single();
    if (novo.error || !novo.data) volta("Não foi possível guardar o fornecedor.");
    forn = novo.data;
  }
  const { error } = await sb.from("payables").insert({
    company_id: company.id, supplier_id: forn!.id, amount,
    reference: String(fd.get("reference")).trim() || null,
    description: String(fd.get("description")).trim() || null,
    category: String(fd.get("category")).trim() || null,
    issue_date: String(fd.get("issue_date")), due_date: String(fd.get("due_date")) || null,
  });
  if (error) volta("Não foi possível guardar a factura.");
  revalidatePath("/a-pagar");
}

async function pagar(fd: FormData) {
  "use server";
  const { sb } = await getContext();
  const amount = num(fd.get("amount"));
  const method = String(fd.get("method"));
  if (!Number.isFinite(amount) || amount <= 0) volta("Indique um valor válido.");
  if (!(method in METODOS)) volta("Escolha um método de pagamento.");
  const { error } = await sb.rpc("pay_payable", {
    p_payable_id: String(fd.get("id")), p_amount: amount, p_method: method, p_date: String(fd.get("date")),
  });
  if (error) volta(error.message);
  revalidatePath("/a-pagar");
}

async function apagar(fd: FormData) {
  "use server";
  const { sb } = await getContext();
  const { error } = await sb.from("payables").delete().eq("id", String(fd.get("id")));
  if (error) volta("Esta conta já tem pagamentos e não pode ser apagada.");
  revalidatePath("/a-pagar");
}

type Row = {
  id: string; reference: string | null; description: string | null; category: string | null;
  issue_date: string; due_date: string | null; amount: number; amount_paid: number; suppliers: { name: string } | null;
};

export default async function APagar({
  searchParams,
}: { searchParams: Promise<{ estado?: string; fornecedor?: string; categoria?: string; erro?: string }> }) {
  const { sb, company, role } = await getContext();
  const { estado = "abertas", fornecedor, categoria, erro } = await searchParams;
  const { data } = await sb.from("payables")
    .select("id, reference, description, category, issue_date, due_date, amount, amount_paid, suppliers(name)")
    .eq("company_id", company.id).order("due_date", { ascending: true, nullsFirst: false }).limit(300);

  const dia = hoje();
  const todas = ((data ?? []) as unknown as Row[]).map((p) => ({
    ...p, amount: Number(p.amount), amount_paid: Number(p.amount_paid),
    falta: r2(Number(p.amount) - Number(p.amount_paid)), forn: p.suppliers?.name ?? "",
  }));
  type P = (typeof todas)[number];
  const aberta = (p: P) => p.falta > 0;
  const vencida = (p: P) => aberta(p) && !!p.due_date && p.due_date < dia;

  const totalAPagar = r2(todas.filter(aberta).reduce((s, p) => s + p.falta, 0));
  const totalVencido = r2(todas.filter(vencida).reduce((s, p) => s + p.falta, 0));
  const nAbertas = todas.filter(aberta).length;

  const fornecedores = [...new Set(todas.map((p) => p.forn))].sort();
  const categorias = [...new Set([...SUGESTOES, ...todas.map((p) => p.category).filter((c): c is string => !!c)])].sort();

  const lista = todas.filter((p) =>
    (estado === "pagas" ? !aberta(p)
      : estado === "vencidas" ? vencida(p)
      : estado === "parciais" ? aberta(p) && p.amount_paid > 0
      : estado === "pendentes" ? aberta(p) && p.amount_paid === 0
      : estado === "todas" ? true : aberta(p))
    && (!fornecedor || p.forn === fornecedor) && (!categoria || p.category === categoria));
  const podeEditar = role !== "contabilista";

  return (
    <div className="mx-auto max-w-5xl space-y-6">
      <header>
        <h1 className="text-3xl font-extrabold text-violet-900">A pagar</h1>
        <p className="mt-1 text-sm text-ink/70">Facturas de fornecedores e despesas por pagar. Depois de pagas, passam para o Fluxo de caixa.</p>
      </header>
      {erro && <p role="alert" className="rounded-xl bg-red-50 px-4 py-3 text-sm text-overdue">{erro}</p>}

      <div className="grid gap-4 md:grid-cols-2">
        <div className={card}><p className="text-sm text-ink/70">Total a pagar</p><p className="font-display text-3xl font-extrabold">{kz(totalAPagar)}</p><p className="text-xs text-ink/60">{nAbertas} contas em aberto</p></div>
        <div className={card}><p className="text-sm text-ink/70">Vencido</p><p className="font-display text-3xl font-extrabold text-overdue">{kz(totalVencido)}</p><p className="text-xs text-ink/60">Já passou a data de vencimento</p></div>
      </div>

      {podeEditar && (
        <details className={card}>
          <summary className="cursor-pointer font-display text-lg font-bold">Nova factura de fornecedor</summary>
          <ResetForm action={criarPagavel} className="mt-4 grid gap-4 md:grid-cols-3">
            <Field label="Fornecedor">
              <input name="supplier" list="fornecedores" required className={input} placeholder="Escreva ou escolha" />
              <datalist id="fornecedores">{fornecedores.map((f) => <option key={f} value={f} />)}</datalist>
            </Field>
            <Field label="Nº da factura (opcional)"><input name="reference" className={input} /></Field>
            <Field label="Valor total com IVA (Kz)"><input name="amount" inputMode="decimal" required className={input} /></Field>
            <Field label="Categoria">
              <input name="category" list="categorias" className={input} placeholder="Ex.: Renda" />
              <datalist id="categorias">{categorias.map((c) => <option key={c} value={c} />)}</datalist>
            </Field>
            <Field label="Data da factura"><input name="issue_date" type="date" defaultValue={dia} required className={input} /></Field>
            <Field label="Vencimento (opcional)"><input name="due_date" type="date" className={input} /></Field>
            <div className="md:col-span-3"><Field label="Descrição (opcional)"><input name="description" className={input} /></Field></div>
            <div className="md:col-span-3"><SubmitButton className={btnPrimary} pendingText="A guardar…">Guardar factura</SubmitButton></div>
          </ResetForm>
        </details>
      )}

      <form className="grid items-end gap-3 md:grid-cols-4">
        <Field label="Estado">
          <select name="estado" defaultValue={estado} className={input}>
            <option value="abertas">Em aberto</option><option value="vencidas">Vencidas</option>
            <option value="parciais">Parciais</option><option value="pendentes">Pendentes</option>
            <option value="pagas">Pagas</option><option value="todas">Todas</option>
          </select>
        </Field>
        <Field label="Fornecedor">
          <select name="fornecedor" defaultValue={fornecedor ?? ""} className={input}>
            <option value="">Todos</option>{fornecedores.map((f) => <option key={f} value={f}>{f}</option>)}
          </select>
        </Field>
        <Field label="Categoria">
          <select name="categoria" defaultValue={categoria ?? ""} className={input}>
            <option value="">Todas</option>{categorias.map((c) => <option key={c} value={c}>{c}</option>)}
          </select>
        </Field>
        <button className={btnGhost}>Filtrar</button>
      </form>

      {lista.length ? (
        <ul className="space-y-3">
          {lista.map((p) => (
            <li key={p.id} className={`${card} !p-5`}>
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="font-semibold">{p.forn}{p.reference ? ` · ${p.reference}` : ""}</p>
                  <p className="text-sm text-ink/60">
                    {[p.category, p.description, `Emitida em ${dataPt(p.issue_date)}`].filter(Boolean).join(" · ")}
                  </p>
                  <p className={`text-sm ${vencida(p) ? "font-semibold text-overdue" : "text-ink/60"}`}>
                    {p.due_date ? `Vence em ${dataPt(p.due_date)}` : "Sem vencimento"}{vencida(p) ? " (vencida)" : ""}
                  </p>
                </div>
                <div className="text-right">
                  <p className="font-display text-lg font-extrabold">{kz(p.falta)}</p>
                  <p className="text-xs text-ink/60">de {kz(p.amount)}{p.amount_paid > 0 ? ` · pago ${kz(p.amount_paid)}` : ""}</p>
                  {!aberta(p) && <span className="mt-1 inline-block rounded-full bg-green-50 px-3 py-1 text-xs font-semibold text-paid">Paga</span>}
                </div>
              </div>
              {podeEditar && (
                <div className="mt-4 flex flex-wrap items-start gap-3">
                  {aberta(p) && (
                    <details className="flex-1">
                      <summary className={`${btnGhost} inline-block cursor-pointer`}>Registar pagamento</summary>
                      <form action={pagar} className="mt-3 grid items-end gap-3 md:grid-cols-4">
                        <input type="hidden" name="id" value={p.id} />
                        <Field label="Valor (Kz)"><input name="amount" inputMode="decimal" defaultValue={String(p.falta)} required className={input} /></Field>
                        <Field label="Método">
                          <select name="method" defaultValue="transferencia" className={input}>
                            {Object.entries(METODOS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                          </select>
                        </Field>
                        <Field label="Data"><input name="date" type="date" defaultValue={dia} required className={input} /></Field>
                        <SubmitButton className={btnPrimary} pendingText="A pagar…">Pagar</SubmitButton>
                      </form>
                    </details>
                  )}
                  {p.amount_paid === 0 && (
                    <form action={apagar}>
                      <input type="hidden" name="id" value={p.id} />
                      <SubmitButton className={btnGhost} pendingText="A apagar…">Apagar</SubmitButton>
                    </form>
                  )}
                </div>
              )}
            </li>
          ))}
        </ul>
      ) : (
        <p className={`${card} text-sm text-ink/70`}>Não há contas a pagar neste filtro. Registe a primeira factura de fornecedor acima.</p>
      )}
    </div>
  );
}
