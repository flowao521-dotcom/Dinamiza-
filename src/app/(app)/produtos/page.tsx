import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { getContext, kz } from "@/lib/company";
import { SubmitButton } from "@/components/SubmitButton";
import { ResetForm } from "@/components/ResetForm";
import { Field } from "@/components/Field";
import { qtd } from "@/lib/format";
import { input, btnPrimary, btnGhost, card } from "@/lib/ui";

const num = (v: FormDataEntryValue | null) => {
  const n = parseFloat(String(v ?? "").replace(",", "."));
  return Number.isFinite(n) ? n : null;
};

async function criarProduto(fd: FormData) {
  "use server";
  const { sb, company } = await getContext();
  const price = num(fd.get("price"));
  if (price === null || price < 0) redirect("/produtos?erro=Indique um preço válido.");
  const kind = String(fd.get("kind"));
  const { data: novo, error } = await sb.from("products").insert({
    company_id: company.id,
    name: String(fd.get("name")).trim(),
    kind,
    code: String(fd.get("code")).trim() || null,
    price,
    cost: num(fd.get("cost")),
    tax_rate: num(fd.get("tax_rate")) ?? 14,
  }).select("id").single();
  if (error || !novo) redirect(`/produtos?erro=${encodeURIComponent("Não foi possível guardar o produto.")}`);
  if (kind === "produto" && fd.get("track") === "on") {
    const r = await sb.rpc("enable_stock", { p_product_id: novo!.id, p_initial: num(fd.get("initial")) ?? 0, p_min: num(fd.get("min")) });
    if (r.error) redirect(`/produtos?erro=${encodeURIComponent("Produto guardado, mas não foi possível activar o stock: " + r.error.message)}`);
  }
  revalidatePath("/produtos");
}

async function apagarProduto(fd: FormData) {
  "use server";
  const { sb } = await getContext();
  const { error } = await sb.from("products").delete().eq("id", String(fd.get("id")));
  if (error) redirect(`/produtos?erro=${encodeURIComponent("Este item já foi usado em documentos e não pode ser apagado.")}`);
  revalidatePath("/produtos");
}

export default async function Produtos({ searchParams }: { searchParams: Promise<{ erro?: string }> }) {
  const { sb, company, role } = await getContext();
  const { erro } = await searchParams;
  const { data: itens } = await sb.from("products").select("*").eq("company_id", company.id).order("name");
  const podeEditar = role !== "contabilista";
  const { data: saldos } = await sb.from("stock_balances").select("product_id, quantity").eq("company_id", company.id);
  const stockDe = new Map<string, number>();
  for (const b of saldos ?? []) stockDe.set(b.product_id, (stockDe.get(b.product_id) ?? 0) + Number(b.quantity));

  return (
    <div className="mx-auto max-w-5xl space-y-8">
      <header>
        <h1 className="text-3xl font-extrabold text-violet-900">Produtos e serviços</h1>
        <p className="mt-1 text-sm text-ink/70">Preços, custos e margens do que vende. O preço é sem IVA.</p>
      </header>
      {erro && <p role="alert" className="rounded-xl bg-red-50 px-4 py-3 text-sm text-overdue">{erro}</p>}

      {podeEditar && (
        <ResetForm action={criarProduto} className={`${card} grid gap-4 md:grid-cols-3`}>
          <h2 className="font-display text-lg font-bold md:col-span-3">Novo produto ou serviço</h2>
          <div className="md:col-span-2"><Field label="Nome"><input name="name" required className={input} /></Field></div>
          <Field label="Tipo">
            <select name="kind" className={input} defaultValue="servico">
              <option value="servico">Serviço</option>
              <option value="produto">Produto</option>
            </select>
          </Field>
          <Field label="Preço sem IVA (Kz)"><input name="price" inputMode="decimal" required className={input} /></Field>
          <Field label="Custo (Kz, opcional)"><input name="cost" inputMode="decimal" className={input} /></Field>
          <Field label="IVA (%)"><input name="tax_rate" inputMode="decimal" defaultValue="14" className={input} /></Field>
          <Field label="Código (opcional)"><input name="code" className={input} /></Field>
          <fieldset className="grid gap-4 rounded-2xl border border-line p-4 md:col-span-3 md:grid-cols-3">
            <legend className="px-2 text-sm font-medium">Stock (só para produtos)</legend>
            <label className="flex items-center gap-2 text-sm md:col-span-3"><input type="checkbox" name="track" /> Controlar o stock deste produto</label>
            <Field label="Stock inicial"><input name="initial" inputMode="decimal" className={input} placeholder="0" /></Field>
            <Field label="Avisar quando chegar a"><input name="min" inputMode="decimal" className={input} placeholder="Ex.: 5" /></Field>
          </fieldset>
          <div className="md:col-span-3"><SubmitButton className={btnPrimary} pendingText="A guardar…">Guardar</SubmitButton></div>
        </ResetForm>
      )}

      <section className={`${card} !p-0 overflow-x-auto`}>
        {itens?.length ? (
          <table className="w-full min-w-[640px] text-sm">
            <thead>
              <tr className="border-b border-line text-left text-ink/60">
                <th className="px-6 py-3 font-medium">Nome</th>
                <th className="px-4 py-3 text-right font-medium">Preço</th>
                <th className="px-4 py-3 text-right font-medium">Com IVA</th>
                <th className="px-4 py-3 text-right font-medium">Margem</th>
                <th className="px-4 py-3 text-right font-medium">Stock</th>
                <th className="px-6 py-3" />
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {itens.map((p) => {
                const price = Number(p.price);
                const margem = p.cost != null && price > 0 ? ((price - Number(p.cost)) / price) * 100 : null;
                return (
                  <tr key={p.id}>
                    <td className="px-6 py-4">
                      <p className="font-semibold">{p.name}</p>
                      <p className="text-xs text-ink/60">{p.kind === "servico" ? "Serviço" : "Produto"}{p.code ? ` · ${p.code}` : ""}</p>
                    </td>
                    <td className="px-4 py-4 text-right">{kz(price)}</td>
                    <td className="px-4 py-4 text-right">{kz(price * (1 + Number(p.tax_rate) / 100))} <span className="text-xs text-ink/50">({Number(p.tax_rate)}%)</span></td>
                    <td className="px-4 py-4 text-right">{margem === null ? "—" : `${margem.toFixed(0)}%`}</td>
                    <td className="px-4 py-4 text-right">
                      {p.track_stock
                        ? <span className={p.min_stock != null && (stockDe.get(p.id) ?? 0) <= Number(p.min_stock) ? "font-semibold text-overdue" : ""}>{qtd(stockDe.get(p.id) ?? 0)}</span>
                        : <span className="text-ink/40">—</span>}
                    </td>
                    <td className="px-6 py-4 text-right">
                      {podeEditar && (
                        <form action={apagarProduto}>
                          <input type="hidden" name="id" value={p.id} />
                          <SubmitButton className={btnGhost} pendingText="A apagar…">Apagar</SubmitButton>
                        </form>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        ) : (
          <p className="p-6 text-sm text-ink/70">Ainda não tem produtos nem serviços. Adicione o primeiro acima.</p>
        )}
      </section>
    </div>
  );
}
