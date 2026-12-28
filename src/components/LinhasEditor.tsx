"use client";
import { useRef } from "react";
import { Field } from "@/components/Field";
import { kz } from "@/lib/format";
import { input, btnGhost, card } from "@/lib/ui";

export type Produto = { id: string; name: string; price: number; tax_rate: number };
export type L = {
  key: number; product_id: string | null; description: string;
  quantity: string; unit_price: string; discount_pct: string; tax_rate: string;
};

export const n = (v: string) => { const x = parseFloat(v.replace(",", ".")); return Number.isFinite(x) ? x : 0; };
export const r2 = (x: number) => Math.round(x * 100) / 100;

export const linhasParaApi = (ls: L[]) => ls.map((l) => ({
  product_id: l.product_id, description: l.description, quantity: n(l.quantity),
  unit_price: n(l.unit_price), discount_pct: n(l.discount_pct), tax_rate: n(l.tax_rate),
}));

export function LinhasEditor({
  produtos, linhas, setLinhas,
}: { produtos: Produto[]; linhas: L[]; setLinhas: React.Dispatch<React.SetStateAction<L[]>> }) {
  const seq = useRef(1000);
  const adicionar = (p?: Produto) =>
    setLinhas((ls) => [...ls, {
      key: seq.current++, product_id: p?.id ?? null, description: p?.name ?? "", quantity: "1",
      unit_price: p ? String(p.price) : "", discount_pct: "0", tax_rate: p ? String(p.tax_rate) : "14",
    }]);
  const mudar = (key: number, campo: keyof L, v: string) =>
    setLinhas((ls) => ls.map((l) => (l.key === key ? { ...l, [campo]: v } : l)));

  let subtotal = 0, iva = 0;
  for (const l of linhas) {
    const net = n(l.quantity) * n(l.unit_price) * (1 - n(l.discount_pct) / 100);
    subtotal += r2(net); iva += r2((net * n(l.tax_rate)) / 100);
  }

  return (
    <section className={`${card} space-y-4`}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="font-display text-lg font-bold">Linhas</h2>
        <div className="flex flex-wrap gap-2">
          {produtos.length > 0 && (
            <select aria-label="Adicionar produto ou serviço" value="" className={`${input} !w-auto`}
              onChange={(e) => { const p = produtos.find((x) => x.id === e.target.value); if (p) adicionar(p); }}>
              <option value="">Adicionar produto ou serviço…</option>
              {produtos.map((p) => <option key={p.id} value={p.id}>{p.name} · {kz(p.price)}</option>)}
            </select>
          )}
          <button type="button" onClick={() => adicionar()} className={btnGhost}>Linha em branco</button>
        </div>
      </div>

      {linhas.length === 0 ? (
        <p className="rounded-2xl bg-lavender px-4 py-6 text-center text-sm text-ink/70">
          Ainda sem linhas. Escolha um produto ou serviço acima.
        </p>
      ) : (
        <div className="space-y-3">
          {linhas.map((l) => {
            const net = n(l.quantity) * n(l.unit_price) * (1 - n(l.discount_pct) / 100);
            return (
              <div key={l.key} className="grid items-end gap-3 rounded-2xl border border-line p-4 md:grid-cols-12">
                <div className="md:col-span-4"><Field label="Descrição"><input value={l.description} onChange={(e) => mudar(l.key, "description", e.target.value)} className={input} /></Field></div>
                <div className="md:col-span-1"><Field label="Qtd."><input inputMode="decimal" value={l.quantity} onChange={(e) => mudar(l.key, "quantity", e.target.value)} className={input} /></Field></div>
                <div className="md:col-span-2"><Field label="Preço sem IVA"><input inputMode="decimal" value={l.unit_price} onChange={(e) => mudar(l.key, "unit_price", e.target.value)} className={input} /></Field></div>
                <div className="md:col-span-1"><Field label="Desc. %"><input inputMode="decimal" value={l.discount_pct} onChange={(e) => mudar(l.key, "discount_pct", e.target.value)} className={input} /></Field></div>
                <div className="md:col-span-1"><Field label="IVA %"><input inputMode="decimal" value={l.tax_rate} onChange={(e) => mudar(l.key, "tax_rate", e.target.value)} className={input} /></Field></div>
                <div className="flex items-center justify-between gap-2 md:col-span-3">
                  <span className="text-sm font-semibold">{kz(r2(net))}</span>
                  <button type="button" onClick={() => setLinhas((ls) => ls.filter((x) => x.key !== l.key))} className={btnGhost}>Remover</button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      <dl className="ml-auto max-w-xs space-y-1 pt-2 text-sm">
        <div className="flex justify-between"><dt className="text-ink/70">Subtotal</dt><dd>{kz(r2(subtotal))}</dd></div>
        <div className="flex justify-between"><dt className="text-ink/70">IVA</dt><dd>{kz(r2(iva))}</dd></div>
        <div className="flex justify-between border-t border-line pt-2 font-display text-lg font-extrabold"><dt>Total</dt><dd>{kz(r2(subtotal + iva))}</dd></div>
      </dl>
    </section>
  );
}
