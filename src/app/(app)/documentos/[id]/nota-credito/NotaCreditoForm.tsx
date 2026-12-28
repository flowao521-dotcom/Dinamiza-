"use client";
import { useState } from "react";
import { criarNotaCredito } from "../../actions";
import { SubmitButton } from "@/components/SubmitButton";
import { Field } from "@/components/Field";
import { kz } from "@/lib/format";
import { input, btnPrimary, card } from "@/lib/ui";

type Linha = {
  id: string; description: string; quantity: number; creditado: number; resta: number;
  unit_price: number; discount_pct: number; tax_rate: number;
};
const n = (v: string) => { const x = parseFloat(v.replace(",", ".")); return Number.isFinite(x) ? x : 0; };
const r2 = (x: number) => Math.round(x * 100) / 100;
const MOTIVOS = ["Devolução de mercadoria", "Erro de facturação", "Desconto concedido", "Serviço não prestado", "Anulação da venda"];

export function NotaCreditoForm({ originalId, numero, linhas, temStock }: { originalId: string; numero: string; linhas: Linha[]; temStock: boolean }) {
  const [motivo, setMotivo] = useState("");
  const [qtd, setQtd] = useState<Record<string, string>>(() => Object.fromEntries(linhas.map((l) => [l.id, String(l.resta)])));
  const [repor, setRepor] = useState(true);
  const [erro, setErro] = useState("");

  let sub = 0, iva = 0;
  for (const l of linhas) {
    const q = Math.min(n(qtd[l.id] ?? "0"), l.resta);
    const net = q * l.unit_price * (1 - l.discount_pct / 100);
    sub += r2(net); iva += r2((net * l.tax_rate) / 100);
  }

  async function enviar() {
    setErro("");
    const itens = linhas.map((l) => ({ line_id: l.id, quantity: n(qtd[l.id] ?? "0") })).filter((i) => i.quantity > 0);
    if (!itens.length) { setErro("Indique a quantidade a creditar em pelo menos uma linha."); return; }
    if (linhas.some((l) => n(qtd[l.id] ?? "0") > l.resta)) { setErro("Não pode creditar mais do que o que ainda resta numa linha."); return; }
    const r = await criarNotaCredito(originalId, motivo, itens, temStock && repor);
    if (r?.erro) setErro(r.erro);
  }

  return (
    <form action={enviar} className="space-y-6">
      <section className={`${card} space-y-3`}>
        <Field label="Motivo (obrigatório)">
          <input value={motivo} onChange={(e) => setMotivo(e.target.value)} list="motivos" required className={input} placeholder="Ex.: Devolução de mercadoria" />
          <datalist id="motivos">{MOTIVOS.map((m) => <option key={m} value={m} />)}</datalist>
        </Field>
        {temStock && (
          <label className="flex items-start gap-2 text-sm">
            <input type="checkbox" checked={repor} onChange={(e) => setRepor(e.target.checked)} className="mt-1" />
            <span>Devolver ao stock as quantidades creditadas. Desmarque se a mercadoria não voltou (por exemplo, um desconto).</span>
          </label>
        )}
        <p className="text-sm text-ink/70">O motivo aparece na nota de crédito e fica registado. Documento de origem: <strong>{numero}</strong>.</p>
      </section>

      <section className={`${card} space-y-3`}>
        <h2 className="font-display text-lg font-bold">O que creditar</h2>
        <p className="text-sm text-ink/70">Já vem tudo o que resta. Reduza as quantidades para um crédito parcial, ou ponha 0 nas linhas que não quer creditar.</p>
        <ul className="space-y-3">
          {linhas.map((l) => (
            <li key={l.id} className="grid items-end gap-3 rounded-2xl border border-line p-4 md:grid-cols-12">
              <div className="md:col-span-6">
                <p className="font-semibold">{l.description}</p>
                <p className="text-sm text-ink/60">
                  Facturado {l.quantity} · {kz(l.unit_price)}{l.creditado > 0 ? ` · já creditado ${l.creditado}` : ""}
                </p>
              </div>
              <div className="md:col-span-3">
                {l.resta > 0 ? (
                  <Field label={`A creditar (máx. ${l.resta})`}>
                    <input inputMode="decimal" value={qtd[l.id]} onChange={(e) => setQtd({ ...qtd, [l.id]: e.target.value })} className={input} />
                  </Field>
                ) : <p className="text-sm text-ink/60">Já totalmente creditada</p>}
              </div>
              <p className="text-right text-sm font-semibold md:col-span-3">
                {kz(r2(Math.min(n(qtd[l.id] ?? "0"), l.resta) * l.unit_price * (1 - l.discount_pct / 100)))}
              </p>
            </li>
          ))}
        </ul>
        <dl className="ml-auto max-w-xs space-y-1 pt-2 text-sm">
          <div className="flex justify-between"><dt className="text-ink/70">Subtotal</dt><dd>{kz(r2(sub))}</dd></div>
          <div className="flex justify-between"><dt className="text-ink/70">IVA</dt><dd>{kz(r2(iva))}</dd></div>
          <div className="flex justify-between border-t border-line pt-2 font-display text-lg font-extrabold"><dt>Total a creditar</dt><dd>{kz(r2(sub + iva))}</dd></div>
        </dl>
      </section>

      {erro && <p role="alert" className="rounded-xl bg-red-50 px-4 py-3 text-sm text-overdue">{erro}</p>}
      <SubmitButton className={btnPrimary} pendingText="A criar nota de crédito…">Criar nota de crédito</SubmitButton>
    </form>
  );
}
