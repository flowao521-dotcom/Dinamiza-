import Link from "next/link";
import { notFound } from "next/navigation";
import { getContext } from "@/lib/company";
import { alterarEstado, apagarFicheiro } from "../actions";
import { ESTADO_PEDIDO } from "@/lib/docs";
import { UploadFicheiros } from "./UploadFicheiros";
import { SubmitButton } from "@/components/SubmitButton";
import { btnPrimary, btnGhost, card } from "@/lib/ui";

type Ficheiro = { id: string; path: string; filename: string; size: number | null; created_at: string };
const tamanho = (b: number | null) => (b == null ? "" : b < 1048576 ? `${Math.max(1, Math.round(b / 1024))} KB` : `${(b / 1048576).toFixed(1)} MB`);

export default async function Pedido({
  params, searchParams,
}: { params: Promise<{ id: string }>; searchParams: Promise<{ erro?: string }> }) {
  const { id } = await params;
  const { erro } = await searchParams;
  const { sb, company, role } = await getContext();

  const { data: p } = await sb.from("accountant_requests").select("*").eq("id", id).eq("company_id", company.id).maybeSingle();
  if (!p) notFound();
  const { data: fx } = await sb.from("request_files").select("id, path, filename, size, created_at")
    .eq("request_id", id).order("created_at");
  const ficheiros = (fx ?? []) as Ficheiro[];

  const urls = ficheiros.length
    ? (await sb.storage.from("pedidos").createSignedUrls(ficheiros.map((f) => f.path), 3600)).data ?? []
    : [];
  const link = (path: string) => urls.find((u) => u.path === path)?.signedUrl;

  const podeResponder = ["proprietario", "administrador", "vendedor"].includes(role);
  const podeGerir = ["contabilista", "proprietario", "administrador"].includes(role);
  const e = ESTADO_PEDIDO[p.status];
  const botao = (estado: string, texto: string, ghost = false) => (
    <form action={alterarEstado}>
      <input type="hidden" name="id" value={p.id} /><input type="hidden" name="estado" value={estado} />
      <SubmitButton className={ghost ? btnGhost : btnPrimary} pendingText="A actualizar…">{texto}</SubmitButton>
    </form>
  );

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <Link href="/contabilista" className="text-sm font-semibold text-violet-500 hover:underline">Voltar aos pedidos</Link>
      {erro && <p role="alert" className="rounded-xl bg-red-50 px-4 py-3 text-sm text-overdue">{erro}</p>}

      <section className={`${card} space-y-3`}>
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h1 className="text-2xl font-extrabold text-violet-900">{p.title}</h1>
            <p className="text-sm text-ink/60">Pedido em {p.created_at.slice(0, 10).split("-").reverse().join("/")}</p>
          </div>
          <span className={`rounded-full px-3 py-1 text-xs font-semibold ${e.cls}`}>{e.nome}</span>
        </div>
        {p.description && <p className="whitespace-pre-line text-sm">{p.description}</p>}
        <div className="flex flex-wrap gap-3 pt-1">
          {podeResponder && p.status === "aberto" && botao("respondido", "Marcar como respondido")}
          {podeGerir && p.status !== "fechado" && botao("fechado", "Fechar pedido", true)}
          {podeGerir && p.status === "fechado" && botao("aberto", "Reabrir pedido", true)}
        </div>
      </section>

      <section className={`${card} space-y-4`}>
        <h2 className="font-display text-lg font-bold">Ficheiros</h2>
        {ficheiros.length ? (
          <ul className="divide-y divide-line rounded-2xl border border-line text-sm">
            {ficheiros.map((f) => (
              <li key={f.id} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
                <div className="min-w-0">
                  {link(f.path)
                    ? <a href={link(f.path) ?? undefined} target="_blank" rel="noopener" className="font-semibold text-violet-900 hover:underline">{f.filename}</a>
                    : <span className="font-semibold">{f.filename}</span>}
                  <span className="ml-2 text-ink/60">{tamanho(f.size)}</span>
                </div>
                {podeResponder && (
                  <form action={apagarFicheiro}>
                    <input type="hidden" name="id" value={f.id} />
                    <SubmitButton className={btnGhost} pendingText="A apagar…">Apagar</SubmitButton>
                  </form>
                )}
              </li>
            ))}
          </ul>
        ) : (
          <p className="rounded-2xl bg-lavender px-4 py-6 text-center text-sm text-ink/70">Ainda não há ficheiros neste pedido.</p>
        )}
        {podeResponder && p.status !== "fechado" && <UploadFicheiros empresaId={company.id} pedidoId={p.id} />}
      </section>
    </div>
  );
}
