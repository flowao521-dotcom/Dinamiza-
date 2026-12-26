"use client";
import { useState } from "react";
import { criarAvenca } from "../actions";
import { SubmitButton } from "@/components/SubmitButton";
import { Field } from "@/components/Field";
import { LinhasEditor, linhasParaApi, type L, type Produto } from "@/components/LinhasEditor";
import { FREQUENCIAS } from "@/lib/docs";
import { input, btnPrimary, card } from "@/lib/ui";

type Cliente = { id: string; name: string; nif: string; final: boolean };
const hoje = () => new Date().toISOString().slice(0, 10);

export function NovaAvencaForm({ clientes, produtos }: { clientes: Cliente[]; produtos: Produto[] }) {
  const [nome, setNome] = useState("");
  const [cliente, setCliente] = useState(clientes.find((c) => !c.final)?.id ?? clientes[0]?.id ?? "");
  const [tipo, setTipo] = useState("factura");
  const [freq, setFreq] = useState("mensal");
  const [inicio, setInicio] = useState(hoje());
  const [fim, setFim] = useState("");
  const [dias, setDias] = useState("30");
  const [ref, setRef] = useState("");
  const [linhas, setLinhas] = useState<L[]>([]);
  const [erro, setErro] = useState("");

  async function enviar() {
    setErro("");
    const r = await criarAvenca({
      name: nome, customer_id: cliente, doc_type: tipo, frequency: freq, start_date: inicio,
      end_date: fim || null, due_days: parseInt(dias, 10), reference: ref.trim() || null,
      lines: linhasParaApi(linhas),
    });
    if (r?.erro) setErro(r.erro);
  }

  const dia = parseInt(inicio.slice(8, 10), 10);
  return (
    <form action={enviar} className="space-y-6">
      <section className={`${card} grid gap-4 md:grid-cols-3`}>
        <div className="md:col-span-2"><Field label="Nome da avença"><input value={nome} onChange={(e) => setNome(e.target.value)} required className={input} placeholder="Ex.: Mensalidade Foodflow" /></Field></div>
        <Field label="Tipo de documento">
          <select value={tipo} onChange={(e) => setTipo(e.target.value)} className={input}>
            <option value="factura">Factura</option><option value="proforma">Proforma</option>
          </select>
        </Field>
        <div className="md:col-span-2">
          <Field label="Cliente">
            <select value={cliente} onChange={(e) => setCliente(e.target.value)} className={input} required>
              {clientes.map((c) => <option key={c.id} value={c.id}>{c.name} · NIF {c.nif}</option>)}
            </select>
          </Field>
        </div>
        <Field label="Periodicidade">
          <select value={freq} onChange={(e) => setFreq(e.target.value)} className={input}>
            {Object.entries(FREQUENCIAS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </select>
        </Field>
        <Field label="Primeira geração"><input type="date" value={inicio} onChange={(e) => setInicio(e.target.value)} required className={input} /></Field>
        <Field label="Fim (opcional)"><input type="date" value={fim} onChange={(e) => setFim(e.target.value)} className={input} /></Field>
        <Field label="Vencimento (dias depois)"><input inputMode="numeric" value={dias} onChange={(e) => setDias(e.target.value)} required className={input} /></Field>
        <div className="md:col-span-3"><Field label="Referência (opcional)"><input value={ref} onChange={(e) => setRef(e.target.value)} className={input} placeholder="Se vazio, usa o nome da avença" /></Field></div>
        {dia > 28 && (
          <p className="rounded-xl bg-amber-50 px-4 py-3 text-sm text-pending md:col-span-3">
            Começar no dia {dia} pode deslocar a data nos meses mais curtos. Prefira um dia até 28.
          </p>
        )}
      </section>

      <LinhasEditor produtos={produtos} linhas={linhas} setLinhas={setLinhas} />

      {erro && <p role="alert" className="rounded-xl bg-red-50 px-4 py-3 text-sm text-overdue">{erro}</p>}
      <SubmitButton className={btnPrimary} pendingText="A guardar…">Guardar avença</SubmitButton>
    </form>
  );
}
