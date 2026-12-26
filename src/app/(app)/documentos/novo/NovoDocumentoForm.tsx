"use client";
import { useState } from "react";
import { criarDocumento } from "../actions";
import { SubmitButton } from "@/components/SubmitButton";
import { Field } from "@/components/Field";
import { LinhasEditor, linhasParaApi, type L, type Produto } from "@/components/LinhasEditor";
import { TIPOS_NOVOS, TIPO_LABEL } from "@/lib/docs";
import { input, btnPrimary, card } from "@/lib/ui";

type Cliente = { id: string; name: string; nif: string; final: boolean };
const hoje = () => new Date().toISOString().slice(0, 10);

export function NovoDocumentoForm({ tipoInicial, clientes, produtos }: { tipoInicial: string; clientes: Cliente[]; produtos: Produto[] }) {
  const [tipo, setTipo] = useState(TIPOS_NOVOS.includes(tipoInicial) ? tipoInicial : "proforma");
  const [cliente, setCliente] = useState(clientes.find((c) => c.final)?.id ?? clientes[0]?.id ?? "");
  const [data, setData] = useState(hoje());
  const [venc, setVenc] = useState("");
  const [ref, setRef] = useState("");
  const [linhas, setLinhas] = useState<L[]>([]);
  const [erro, setErro] = useState("");

  async function enviar() {
    setErro("");
    const r = await criarDocumento({
      type: tipo, customer_id: cliente, issue_date: data, due_date: venc || null,
      reference: ref.trim() || null, lines: linhasParaApi(linhas),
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

      <LinhasEditor produtos={produtos} linhas={linhas} setLinhas={setLinhas} />

      {erro && <p role="alert" className="rounded-xl bg-red-50 px-4 py-3 text-sm text-overdue">{erro}</p>}
      <SubmitButton className={btnPrimary} pendingText="A guardar rascunho…">Guardar rascunho</SubmitButton>
    </form>
  );
}
