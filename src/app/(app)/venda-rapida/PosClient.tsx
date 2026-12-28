"use client";
import { useState } from "react";
import Link from "next/link";
import { finalizarVenda } from "./actions";
import { SubmitButton } from "@/components/SubmitButton";
import { METODOS } from "@/lib/docs";
import { kz, qtd } from "@/lib/format";
import { input, btnPrimary, btnGhost, card } from "@/lib/ui";

type Cliente = { id: string; name: string; final: boolean };
type Produto = { id: string; name: string; price: number; tax_rate: number; controla: boolean };
type Armazem = { id: string; name: string; is_default: boolean };
const r2 = (x: number) => Math.round(x * 100) / 100;

export function PosClient({
  clientes, produtos, armazens, saldos, bloqueia,
}: { clientes: Cliente[]; produtos: Produto[]; armazens: Armazem[]; saldos: Record<string, Record<string, number>>; bloqueia: boolean }) {
  const [carrinho, setCarrinho] = useState<Record<string, number>>({});
  const [busca, setBusca] = useState("");
  const [cliente, setCliente] = useState(clientes.find((c) => c.final)?.id ?? clientes[0]?.id ?? "");
  const [metodo, setMetodo] = useState("numerario");
  const [armazem, setArmazem] = useState(armazens.find((a) => a.is_default)?.id ?? armazens[0]?.id ?? "");
  const [erro, setErro] = useState("");

  // Stock disponível no armazém escolhido (produtos sem controlo: ilimitado)
  const stockDe = (p: Produto) => (p.controla ? saldos[p.id]?.[armazem] ?? 0 : Infinity);

  const mudar = (id: string, delta: number) =>
    setCarrinho((c) => {
      const prod = produtos.find((x) => x.id === id);
      if (delta > 0 && bloqueia && prod && (c[id] ?? 0) + delta > stockDe(prod)) return c;
      const q = (c[id] ?? 0) + delta;
      const { [id]: _removido, ...resto } = c;
      return q > 0 ? { ...resto, [id]: q } : resto;
    });

  const linhas = produtos.filter((p) => carrinho[p.id]).map((p) => ({ p, q: carrinho[p.id] }));
  let subtotal = 0, iva = 0;
  for (const { p, q } of linhas) { subtotal += r2(q * p.price); iva += r2((q * p.price * p.tax_rate) / 100); }
  const total = r2(subtotal + iva);
  const filtrados = produtos.filter((p) => p.name.toLowerCase().includes(busca.toLowerCase()));

  async function enviar() {
    setErro("");
    const r = await finalizarVenda({
      customer_id: cliente, method: metodo,
      items: linhas.map(({ p, q }) => ({ product_id: p.id, quantity: q })),
      warehouse_id: armazem || null,
    });
    if (r?.erro) setErro(r.erro);
  }

  return (
    <div className="grid gap-6 lg:grid-cols-[1fr_380px]">
      <section className="space-y-4">
        <input value={busca} onChange={(e) => setBusca(e.target.value)} placeholder="Pesquisar produto ou serviço…"
          aria-label="Pesquisar produto" className={input} />
        {produtos.length === 0 ? (
          <p className={`${card} text-sm text-ink/70`}>
            Ainda não tem produtos. <Link href="/produtos" className="font-semibold text-violet-500 hover:underline">Adicione o primeiro</Link>.
          </p>
        ) : (
          <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
            {filtrados.map((p) => (
              <li key={p.id}>
                <button type="button" onClick={() => mudar(p.id, 1)} disabled={bloqueia && stockDe(p) <= (carrinho[p.id] ?? 0)}
                  className="flex h-full w-full flex-col justify-between gap-6 rounded-2xl border border-line bg-white p-4 text-left shadow-soft hover:border-violet-500 disabled:cursor-not-allowed disabled:opacity-50">
                  <span className="font-semibold">{p.name}</span>
                  <span className="text-sm text-ink/70">
                    {kz(r2(p.price * (1 + p.tax_rate / 100)))}
                    {p.controla && (
                      <span className={`ml-2 text-xs font-semibold ${stockDe(p) <= 0 ? "text-overdue" : "text-ink/50"}`}>
                        {stockDe(p) <= 0 ? "Sem stock" : `Stock: ${qtd(stockDe(p))}`}
                      </span>
                    )}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>

      <form action={enviar} className={`${card} h-fit space-y-4 lg:sticky lg:top-6`}>
        <div className="flex items-center justify-between">
          <h2 className="font-display text-lg font-bold">Carrinho</h2>
          <span className="text-sm text-ink/60">{linhas.reduce((s, l) => s + l.q, 0)} artigos</span>
        </div>

        {armazens.length > 1 && (
          <select value={armazem} onChange={(e) => setArmazem(e.target.value)} aria-label="Armazém" className={input}>
            {armazens.map((a) => <option key={a.id} value={a.id}>Armazém: {a.name}</option>)}
          </select>
        )}
        <select value={cliente} onChange={(e) => setCliente(e.target.value)} aria-label="Cliente" className={input}>
          {clientes.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
        </select>

        {linhas.length === 0 ? (
          <p className="rounded-2xl bg-lavender px-4 py-6 text-center text-sm text-ink/70">Toque num produto para o acrescentar.</p>
        ) : (
          <ul className="divide-y divide-line">
            {linhas.map(({ p, q }) => (
              <li key={p.id} className="flex items-center justify-between gap-3 py-3 text-sm">
                <div className="min-w-0">
                  <p className="truncate font-semibold">{p.name}</p>
                  <p className="text-ink/60">{kz(r2(q * p.price * (1 + p.tax_rate / 100)))}</p>
                </div>
                <div className="flex items-center gap-1">
                  <button type="button" onClick={() => mudar(p.id, -1)} aria-label={`Menos ${p.name}`} className={`${btnGhost} !px-3 !py-1`}>−</button>
                  <span className="w-6 text-center font-semibold">{q}</span>
                  <button type="button" onClick={() => mudar(p.id, 1)} aria-label={`Mais ${p.name}`} className={`${btnGhost} !px-3 !py-1`}>+</button>
                </div>
              </li>
            ))}
          </ul>
        )}

        <dl className="space-y-1 border-t border-line pt-3 text-sm">
          <div className="flex justify-between"><dt className="text-ink/70">Subtotal</dt><dd>{kz(r2(subtotal))}</dd></div>
          <div className="flex justify-between"><dt className="text-ink/70">IVA</dt><dd>{kz(r2(iva))}</dd></div>
          <div className="flex justify-between pt-1 font-display text-xl font-extrabold"><dt>Total</dt><dd>{kz(total)}</dd></div>
        </dl>

        <select value={metodo} onChange={(e) => setMetodo(e.target.value)} aria-label="Método de pagamento" className={input}>
          {Object.entries(METODOS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
        </select>

        {!bloqueia && linhas.some(({ p, q }) => q > stockDe(p)) && (
          <p role="status" className="rounded-xl bg-amber-50 px-4 py-3 text-sm text-pending">
            Atenção: {linhas.filter(({ p, q }) => q > stockDe(p)).map(({ p }) => p.name).join(", ")} ficará com stock negativo.
          </p>
        )}
        {erro && <p role="alert" className="rounded-xl bg-red-50 px-4 py-3 text-sm text-overdue">{erro}</p>}
        {linhas.length === 0 ? (
          <button type="button" disabled className={`${btnPrimary} w-full opacity-50`}>Facturar</button>
        ) : (
          <SubmitButton className={`${btnPrimary} w-full`} pendingText="A facturar…">Facturar {kz(total)}</SubmitButton>
        )}
      </form>
    </div>
  );
}
