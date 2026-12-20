"use client";
import { useState } from "react";
import { criarDocumento } from "../actions";
import { SubmitButton } from "@/components/SubmitButton";
import { Field } from "@/components/Field";
import { TIPOS_NOVOS, TIPO_LABEL } from "@/lib/docs";
import { input, btnPrimary, btnGhost, card } from "@/lib/ui";

type Cliente = { id: string; name: string; nif: string; final: boolean };
type Produto = { id: string; name: string; price: number; tax_rate: number };
type L = { key: number; product_id: string | null; description: string; quantity: string; unit_price: string; discount_pct: string; tax_rate: string };

const n = (v: string) => { const x = parseFloat(v.replace(",", ".")); return Number.isFinite(x) ? x : 0; };
const r2 = (x: number) => Math.round(x * 100) / 100;
const kz = (x: number) => new Intl.NumberFormat("pt-PT", { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(x) + " Kz";
const hoje = () => new Date().toISOString().slice(0, 10);

export function NovoDocumentoForm({ tipoInicial, clientes, produtos }: { tipoInicial: string; clientes: Cliente[]; produtos: Produto[] }) {
  const [tipo, setTipo] = useState(TIPOS_NOVOS.includes(tipoInicial) ? tipoInicial : "proforma");
  const [cliente, setCliente] = useState(clientes.find((c) => c.final)?.id ?? clientes[0]?.id ?? "");
  const [data, setData] = useState(hoje());
  const [venc, setVenc] = useState("");
  const [ref, setRef] = useState("");
  const [linhas, setLinhas] = useState<L[]>([]);
  const [erro, setErro] = useState("");
  const [seq, setSeq] = useState(1);

  const nova = (p?: Produto): L => ({
    key: seq, product_id: p?.id ?? null, description: p?.name ?? "", quantity: "1",
    unit_price: p ? String(p.price) : "", discount_pct: "0", tax_rate: p ? String(p.tax_rate) : "14",
  });
  const adicionar = (p?: Produto) => { setLinhas((ls) => [...ls, nova(p)]); setSeq(seq + 1); };
  const mudar = (key: number, campo: keyof L, v: string) =>
    setLinhas((ls) => ls.map((l) => (l.key === key ? { ...l, [campo]: v } : l)));

  let subtotal = 0, iva = 0;
  for (const l of linhas) {
    const net = n(l.quantity) * n(l.unit_price) * (1 - n(l.discount_pct) / 100);
    subtotal += r2(net); iva += r2((net * n(l.tax_rate)) / 100);
  }

  async function enviar() {
    setErro("");
    const r = await criarDocumento({
      type: tipo, customer_id: cliente, issue_date: data, due_date: venc || null, reference: ref.trim() || null,
      lines: linhas.map((l) => ({
        product_id: l.product_id, description: l.description, quantity: n(l.quantity),
        unit_price: n(l.unit_price), discount_pct: n(l.discount_pct), tax_rate: n(l.tax_rate),
      })),
    });
    if (r?.erro) setErro(r.erro);
  }

  return (
    <form action={enviar} className="space-y-6">
      <section className={`${card} grid gap-4 md:grid-cols-3`}>
        <Field label="Tipo">
          <select value={tipo} onChange={(e) => setTipo(e.target.value)} className={input}>
            {TIPOS_NOVOS.map((t) => <option key={t} value={t}>{TIPO_LABEL[t]}</option>)}
          </select>
        </Field>
        <div className="md:col-span-2">
          <Field label="Cliente">
            <select value={cliente} onChange={(e) => setCliente(e.target.value)} className={input} required>
              {clientes.map((c) => <option key={c.id} value={c.id}>{c.name} · NIF {c.nif}</option>)}
            </select>
          </Field>
        </div>
        <Field label="Data"><input type="date" value={data} onChange={(e) => setData(e.target.value)} className={input} required /></Field>
        <Field label="Vencimento (opcional)"><input type="date" value={venc} onChange={(e) => setVenc(e.target.value)} className={input} /></Field>
        <Field label="Referência (opcional)"><input value={ref} onChange={(e) => setRef(e.target.value)} className={input} placeholder="Ex.: nº da encomenda" /></Field>
      </section>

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

      {erro && <p role="alert" className="rounded-xl bg-red-50 px-4 py-3 text-sm text-overdue">{erro}</p>}
      <SubmitButton className={btnPrimary} pendingText="A guardar rascunho…">Guardar rascunho</SubmitButton>
    </form>
  );
}
