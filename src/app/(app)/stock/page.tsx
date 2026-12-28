import Link from "next/link";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { getContext } from "@/lib/company";
import { MOVIMENTO_LABEL, dataPt } from "@/lib/docs";
import { qtd } from "@/lib/format";
import { Field } from "@/components/Field";
import { SubmitButton } from "@/components/SubmitButton";
import { ResetForm } from "@/components/ResetForm";
import { input, btnPrimary, btnGhost, card } from "@/lib/ui";

const num = (v: FormDataEntryValue | null) => {
  const n = parseFloat(String(v ?? "").replace(",", "."));
  return Number.isFinite(n) ? n : null;
};
const volta = (aba: string, m: string, tipo: "erro" | "ok" = "erro") =>
  redirect(`/stock?aba=${aba}&${tipo}=${encodeURIComponent(m)}`);

async function mover(fd: FormData) {
  "use server";
  const { sb } = await getContext();
  const q = num(fd.get("qty"));
  if (q === null) volta("niveis", "Indique uma quantidade válida.");
  const { error } = await sb.rpc("stock_move", {
    p_product_id: String(fd.get("product")), p_warehouse_id: String(fd.get("warehouse")),
    p_kind: String(fd.get("kind")), p_qty: q, p_note: String(fd.get("note") ?? "").trim() || null,
    p_to_warehouse_id: String(fd.get("to") ?? "") || null,
  });
  if (error) volta("niveis", error.message);
  revalidatePath("/stock");
}

async function activar(fd: FormData) {
  "use server";
  const { sb } = await getContext();
  const { error } = await sb.rpc("enable_stock", {
    p_product_id: String(fd.get("product")), p_initial: num(fd.get("initial")) ?? 0, p_min: num(fd.get("min")),
  });
  if (error) volta("niveis", error.message);
  revalidatePath("/stock");
}

async function criarArmazem(fd: FormData) {
  "use server";
  const { sb, company } = await getContext();
  const name = String(fd.get("name") ?? "").trim();
  if (!name) volta("armazens", "Indique o nome do armazém.");
  const { error } = await sb.from("warehouses").insert({ company_id: company.id, name });
  if (error) volta("armazens", "Não foi possível criar o armazém. Já existe um com esse nome?");
  revalidatePath("/stock");
}

async function tornarPrincipal(fd: FormData) {
  "use server";
  const { sb, company } = await getContext();
  await sb.from("warehouses").update({ is_default: false }).eq("company_id", company.id).eq("is_default", true);
  const { error } = await sb.from("warehouses").update({ is_default: true, active: true }).eq("id", String(fd.get("id"))).eq("company_id", company.id);
  if (error) volta("armazens", "Não foi possível alterar o armazém principal.");
  revalidatePath("/stock");
}

async function alternarArmazem(fd: FormData) {
  "use server";
  const { sb, company } = await getContext();
  const id = String(fd.get("id"));
  const activar = String(fd.get("active")) === "true";
  if (!activar) {
    const { data: w } = await sb.from("warehouses").select("is_default").eq("id", id).maybeSingle();
    if (w?.is_default) volta("armazens", "Não pode desactivar o armazém principal. Torne outro principal primeiro.");
    const { data: b } = await sb.from("stock_balances").select("quantity").eq("warehouse_id", id).eq("company_id", company.id);
    if ((b ?? []).some((x) => Number(x.quantity) !== 0)) volta("armazens", "Este armazém ainda tem stock. Transfira-o antes de o desactivar.");
  }
  await sb.from("warehouses").update({ active: activar }).eq("id", id).eq("company_id", company.id);
  revalidatePath("/stock");
}

type Prod = { id: string; name: string; code: string | null; track_stock: boolean; min_stock: number | null };

export default async function Stock({
  searchParams,
}: { searchParams: Promise<{ aba?: string; erro?: string; ok?: string }> }) {
  const { sb, company, role } = await getContext();
  const { aba = "niveis", erro, ok } = await searchParams;
  const podeEditar = role !== "contabilista";
  const admin = ["proprietario", "administrador"].includes(role);

  const [{ data: ws }, { data: ps }, { data: bs }] = await Promise.all([
    sb.from("warehouses").select("id, name, is_default, active").eq("company_id", company.id).order("is_default", { ascending: false }).order("name"),
    sb.from("products").select("id, name, code, track_stock, min_stock").eq("company_id", company.id).eq("kind", "produto").eq("active", true).order("name"),
    sb.from("stock_balances").select("product_id, warehouse_id, quantity").eq("company_id", company.id),
  ]);
  const armazens = ws ?? [];
  const activos = armazens.filter((w) => w.active);
  const produtos = (ps ?? []) as Prod[];
  const controlados = produtos.filter((p) => p.track_stock);
  const semControlo = produtos.filter((p) => !p.track_stock);
  const saldo = (p: string, w: string) => Number((bs ?? []).find((b) => b.product_id === p && b.warehouse_id === w)?.quantity ?? 0);
  const total = (p: string) => (bs ?? []).filter((b) => b.product_id === p).reduce((s, b) => s + Number(b.quantity), 0);

  const chip = (a: boolean) => `rounded-full border px-4 py-1.5 text-sm font-medium ${a ? "border-ink bg-ink text-white" : "border-line bg-white hover:bg-lavender"}`;

  return (
    <div className="mx-auto max-w-5xl space-y-6">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-3xl font-extrabold text-violet-900">Stock e armazéns</h1>
          <p className="mt-1 text-sm text-ink/70">As vendas descontam sozinhas. Aqui regista entradas, saídas, contagens e transferências.</p>
        </div>
        <a href="/relatorios/export?tipo=stock" className={btnGhost}>Exportar stock (CSV)</a>
      </header>
      {erro && <p role="alert" className="rounded-xl bg-red-50 px-4 py-3 text-sm text-overdue">{erro}</p>}
      {ok && <p role="status" className="rounded-xl bg-green-50 px-4 py-3 text-sm text-paid">{ok}</p>}

      <nav className="flex flex-wrap gap-2" aria-label="Secções">
        <Link href="/stock?aba=niveis" className={chip(aba === "niveis")}>Níveis</Link>
        <Link href="/stock?aba=movimentos" className={chip(aba === "movimentos")}>Movimentos</Link>
        <Link href="/stock?aba=armazens" className={chip(aba === "armazens")}>Armazéns</Link>
      </nav>

      {aba === "niveis" && (
        <>
          {podeEditar && controlados.length > 0 && (
            <ResetForm action={mover} className={`${card} grid gap-4 md:grid-cols-3`}>
              <h2 className="font-display text-lg font-bold md:col-span-3">Registar movimento</h2>
              <Field label="Produto">
                <select name="product" required className={input}>{controlados.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select>
              </Field>
              <Field label="Tipo">
                <select name="kind" className={input} defaultValue="entrada">
                  <option value="entrada">Entrada (compra, recepção)</option>
                  <option value="saida">Saída (perda, consumo)</option>
                  <option value="ajuste">Contagem (quantidade certa agora)</option>
                  <option value="transferencia">Transferência entre armazéns</option>
                </select>
              </Field>
              <Field label="Quantidade"><input name="qty" inputMode="decimal" required className={input} /></Field>
              <Field label="Armazém (origem)">
                <select name="warehouse" className={input}>{activos.map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}</select>
              </Field>
              <Field label="Para o armazém (só transferências)">
                <select name="to" className={input} defaultValue="">
                  <option value="">—</option>{activos.map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}
                </select>
              </Field>
              <Field label="Nota (opcional)"><input name="note" className={input} placeholder="Ex.: Compra ao fornecedor X" /></Field>
              <div className="md:col-span-3"><SubmitButton className={btnPrimary} pendingText="A registar…">Registar</SubmitButton></div>
            </ResetForm>
          )}

          <section className={`${card} !p-0 overflow-x-auto`}>
            {controlados.length ? (
              <table className="w-full min-w-[560px] text-sm">
                <thead>
                  <tr className="border-b border-line text-left text-ink/60">
                    <th className="px-6 py-3 font-medium">Produto</th>
                    {activos.length > 1 && activos.map((w) => <th key={w.id} className="px-4 py-3 text-right font-medium">{w.name}</th>)}
                    <th className="px-4 py-3 text-right font-medium">Total</th>
                    <th className="px-6 py-3 text-right font-medium">Mínimo</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {controlados.map((p) => {
                    const t = total(p.id);
                    const baixo = p.min_stock != null && t <= Number(p.min_stock);
                    return (
                      <tr key={p.id}>
                        <td className="px-6 py-4">
                          <p className="font-semibold">{p.name}</p>
                          {baixo && <span className="rounded-full bg-red-50 px-2 py-0.5 text-xs font-semibold text-overdue">{t <= 0 ? "Sem stock" : "Stock baixo"}</span>}
                        </td>
                        {activos.length > 1 && activos.map((w) => <td key={w.id} className="px-4 py-4 text-right">{qtd(saldo(p.id, w.id))}</td>)}
                        <td className={`px-4 py-4 text-right font-semibold ${t < 0 ? "text-overdue" : ""}`}>{qtd(t)}</td>
                        <td className="px-6 py-4 text-right text-ink/60">{p.min_stock != null ? qtd(Number(p.min_stock)) : "—"}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            ) : (
              <p className="p-6 text-sm text-ink/70">Ainda não controla o stock de nenhum produto. Active-o abaixo ou ao criar um produto.</p>
            )}
          </section>

          {podeEditar && semControlo.length > 0 && (
            <section className={`${card} space-y-3`}>
              <h2 className="font-display text-lg font-bold">Produtos sem controlo de stock</h2>
              <ul className="divide-y divide-line rounded-2xl border border-line text-sm">
                {semControlo.map((p) => (
                  <li key={p.id} className="px-4 py-3">
                    <form action={activar} className="flex flex-wrap items-end gap-3">
                      <input type="hidden" name="product" value={p.id} />
                      <span className="min-w-40 flex-1 font-semibold">{p.name}</span>
                      <label className="block"><span className="mb-1 block text-xs text-ink/60">Stock inicial</span><input name="initial" inputMode="decimal" placeholder="0" className={`${input} !w-28`} /></label>
                      <label className="block"><span className="mb-1 block text-xs text-ink/60">Avisar em</span><input name="min" inputMode="decimal" placeholder="—" className={`${input} !w-24`} /></label>
                      <SubmitButton className={btnGhost} pendingText="A activar…">Controlar stock</SubmitButton>
                    </form>
                  </li>
                ))}
              </ul>
              <p className="text-xs text-ink/60">Os serviços não controlam stock. Para ver aqui um artigo, crie-o em Produtos e serviços com o tipo «Produto».</p>
            </section>
          )}
        </>
      )}

      {aba === "movimentos" && (await Movimentos())}

      {aba === "armazens" && (
        <>
          {admin && (
            <ResetForm action={criarArmazem} className={`${card} flex flex-wrap items-end gap-3`}>
              <div className="min-w-60 flex-1"><Field label="Novo armazém"><input name="name" required className={input} placeholder="Ex.: Loja, Depósito" /></Field></div>
              <SubmitButton className={btnPrimary} pendingText="A criar…">Criar armazém</SubmitButton>
            </ResetForm>
          )}
          <ul className="space-y-3">
            {armazens.map((w) => (
              <li key={w.id} className={`${card} !p-5 flex flex-wrap items-center justify-between gap-3`}>
                <div>
                  <p className="font-semibold">{w.name}</p>
                  <p className="text-sm text-ink/60">{w.is_default ? "Armazém principal" : ""}{!w.active ? "Desactivado" : ""}</p>
                </div>
                {admin && (
                  <div className="flex flex-wrap gap-2">
                    {!w.is_default && w.active && (
                      <form action={tornarPrincipal}><input type="hidden" name="id" value={w.id} /><SubmitButton className={btnGhost} pendingText="A alterar…">Tornar principal</SubmitButton></form>
                    )}
                    {!w.is_default && (
                      <form action={alternarArmazem}>
                        <input type="hidden" name="id" value={w.id} /><input type="hidden" name="active" value={String(!w.active)} />
                        <SubmitButton className={btnGhost} pendingText="A alterar…">{w.active ? "Desactivar" : "Reactivar"}</SubmitButton>
                      </form>
                    )}
                  </div>
                )}
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  );

  async function Movimentos() {
    const { data } = await sb.from("stock_movements")
      .select("id, kind, quantity, balance_after, note, created_at, products(name), warehouses(name)")
      .eq("company_id", company.id).order("created_at", { ascending: false }).limit(100);
    type M = { id: string; kind: string; quantity: number; balance_after: number; note: string | null; created_at: string; products: { name: string } | null; warehouses: { name: string } | null };
    const lista = (data ?? []) as unknown as M[];
    return (
      <section className={`${card} !p-0 overflow-x-auto`}>
        {lista.length ? (
          <table className="w-full min-w-[640px] text-sm">
            <thead>
              <tr className="border-b border-line text-left text-ink/60">
                <th className="px-6 py-3 font-medium">Data</th><th className="px-4 py-3 font-medium">Produto</th>
                <th className="px-4 py-3 font-medium">Tipo</th><th className="px-4 py-3 text-right font-medium">Qtd.</th>
                <th className="px-4 py-3 text-right font-medium">Saldo</th><th className="px-6 py-3 font-medium">Nota</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {lista.map((m) => (
                <tr key={m.id}>
                  <td className="px-6 py-3">{dataPt(m.created_at.slice(0, 10))}</td>
                  <td className="px-4 py-3"><p className="font-semibold">{m.products?.name}</p><p className="text-xs text-ink/60">{m.warehouses?.name}</p></td>
                  <td className="px-4 py-3">{MOVIMENTO_LABEL[m.kind] ?? m.kind}</td>
                  <td className={`px-4 py-3 text-right font-semibold ${Number(m.quantity) < 0 ? "text-overdue" : "text-paid"}`}>{Number(m.quantity) > 0 ? "+" : ""}{qtd(Number(m.quantity))}</td>
                  <td className="px-4 py-3 text-right">{qtd(Number(m.balance_after))}</td>
                  <td className="px-6 py-3 text-ink/70">{m.note}</td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : <p className="p-6 text-sm text-ink/70">Ainda não há movimentos de stock.</p>}
      </section>
    );
  }
}
