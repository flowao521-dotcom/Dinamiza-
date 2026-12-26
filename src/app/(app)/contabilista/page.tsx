import Link from "next/link";
import { getContext } from "@/lib/company";
import { ESTADO_PEDIDO } from "@/lib/docs";
import { criarPedido } from "./actions";
import { Field } from "@/components/Field";
import { SubmitButton } from "@/components/SubmitButton";
import { input, btnPrimary, card } from "@/lib/ui";

const dia = (iso: string) => iso.slice(0, 10).split("-").reverse().join("/");

type Row = { id: string; title: string; status: string; created_at: string; request_files: { count: number }[] };

export default async function Pedidos({ searchParams }: { searchParams: Promise<{ erro?: string }> }) {
  const { sb, company, role } = await getContext();
  const { erro } = await searchParams;
  const { data } = await sb.from("accountant_requests")
    .select("id, title, status, created_at, request_files(count)")
    .eq("company_id", company.id).order("created_at", { ascending: false }).limit(100);
  const pedidos = (data ?? []) as unknown as Row[];
  const podePedir = ["contabilista", "proprietario", "administrador"].includes(role);
  const contabilista = role === "contabilista";

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <header>
        <h1 className="text-3xl font-extrabold text-violet-900">Pedidos do contabilista</h1>
        <p className="mt-1 text-sm text-ink/70">
          {contabilista ? "Peça à empresa os documentos de que precisa. Os ficheiros enviados aparecem aqui." : "Documentos que o seu contabilista pediu. Abra um pedido e anexe os ficheiros para responder."}
        </p>
      </header>
      {erro && <p role="alert" className="rounded-xl bg-red-50 px-4 py-3 text-sm text-overdue">{erro}</p>}

      {podePedir && (
        <details className={card} open={contabilista && pedidos.length === 0}>
          <summary className="cursor-pointer font-display text-lg font-bold">Novo pedido</summary>
          <form action={criarPedido} className="mt-4 space-y-4">
            <Field label="O que precisa?"><input name="title" required className={input} placeholder="Ex.: Extractos bancários de Novembro" /></Field>
            <Field label="Detalhes (opcional)"><textarea name="description" rows={3} className={input} /></Field>
            <SubmitButton className={btnPrimary} pendingText="A criar…">Criar pedido</SubmitButton>
          </form>
        </details>
      )}

      {pedidos.length ? (
        <ul className="space-y-3">
          {pedidos.map((p) => {
            const e = ESTADO_PEDIDO[p.status];
            const n = p.request_files?.[0]?.count ?? 0;
            return (
              <li key={p.id}>
                <Link href={`/contabilista/${p.id}`} className={`${card} !p-5 flex flex-wrap items-center justify-between gap-3 hover:border-violet-500`}>
                  <div>
                    <p className="font-semibold">{p.title}</p>
                    <p className="text-sm text-ink/60">{dia(p.created_at)} · {n} ficheiro(s)</p>
                  </div>
                  <span className={`rounded-full px-3 py-1 text-xs font-semibold ${e.cls}`}>{e.nome}</span>
                </Link>
              </li>
            );
          })}
        </ul>
      ) : (
        <div className={`${card} space-y-1 text-center`}>
          <p className="font-display text-lg font-bold">Ainda não há pedidos</p>
          <p className="text-sm text-ink/70">Quando o seu contabilista pedir documentos, os pedidos aparecem aqui para responder.</p>
        </div>
      )}
    </div>
  );
}
