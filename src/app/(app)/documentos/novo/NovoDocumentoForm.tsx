"use client";
import { useState } from "react";
import Link from "next/link";
import { criarDocumento, atualizarDocumento } from "../actions";
import { SubmitButton } from "@/components/SubmitButton";
import { Field } from "@/components/Field";
import { LinhasEditor, linhasParaApi, type L, type Produto } from "@/components/LinhasEditor";
import { TIPOS_NOVOS, TIPO_LABEL } from "@/lib/docs";
import { input, btnPrimary, btnGhost, card } from "@/lib/ui";

type Cliente = { id: string; name: string; nif: string; final: boolean };
export type Inicial = {
  id: string; warehouse_id: string | null; customer_id: string; issue_date: string; due_date: string | null; reference: string | null;
  lines: Omit<L, "key">[];
};
const hoje = () => new Date().toISOString().slice(0, 10);

export function NovoDocumentoForm({
  tipoInicial, clientes, produtos, armazens, inicial,
}: { tipoInicial: string; clientes: Cliente[]; produtos: Produto[]; armazens: { id: string; name: string; is_default: boolean }[]; inicial?: Inicial }) {
  const [tipo, setTipo] = useState(TIPOS_NOVOS.includes(tipoInicial) ? tipoInicial : "proforma");
  const [cliente, setCliente] = useState(inicial?.customer_id ?? clientes.find((c) => c.final)?.id ?? clientes[0]?.id ?? "");
  const [data, setData] = useState(inicial?.issue_date ?? hoje());
  const [venc, setVenc] = useState(inicial?.due_date ?? "");
  const [ref, setRef] = useState(inicial?.reference ?? "");
  const [linhas, setLinhas] = useState<L[]>(() => (inicial?.lines ?? []).map((l, i) => ({ ...l, key: i + 1 })));
  const [armazem, setArmazem] = useState(inicial?.warehouse_id ?? armazens.find((a) => a.is_default)?.id ?? armazens[0]?.id ?? "");
  const [erro, setErro] = useState("");

  async function enviar() {
    setErro("");
    const dados = {
      type: tipo, customer_id: cliente, issue_date: data, due_date: venc || null,
      reference: ref.trim() || null, lines: linhasParaApi(linhas), warehouse_id: armazem || null,
    };
    const r = inicial ? await atualizarDocumento(inicial.id, dados) : await criarDocumento(dados);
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
        {armazens.length > 1 && (
          <Field label="Armazém (de onde sai o stock)">
            <select value={armazem} onChange={(e) => setArmazem(e.target.value)} className={input}>
              {armazens.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
            </select>
          </Field>
        )}
      </section>

      <LinhasEditor produtos={produtos} linhas={linhas} setLinhas={setLinhas} />

      {erro && <p role="alert" className="rounded-xl bg-red-50 px-4 py-3 text-sm text-overdue">{erro}</p>}
      <div className="flex flex-wrap gap-3">
        <SubmitButton className={btnPrimary} pendingText="A guardar…">{inicial ? "Guardar alterações" : "Guardar rascunho"}</SubmitButton>
        {inicial && <Link href={`/documentos/${inicial.id}`} className={btnGhost}>Cancelar</Link>}
      </div>
    </form>
  );
}
