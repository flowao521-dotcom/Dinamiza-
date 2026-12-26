"use client";
import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { supabase } from "@/lib/supabase/client";
import { registarFicheiros } from "../actions";
import { btnPrimary } from "@/lib/ui";

const MAX = 10 * 1024 * 1024;
const limpar = (n: string) => n.normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^\w.\-]+/g, "_");

export function UploadFicheiros({ empresaId, pedidoId }: { empresaId: string; pedidoId: string }) {
  const ref = useRef<HTMLInputElement>(null);
  const router = useRouter();
  const [a, setA] = useState(false);
  const [msg, setMsg] = useState("");
  const [erro, setErro] = useState("");

  async function enviar(e: React.FormEvent) {
    e.preventDefault();
    const ficheiros = Array.from(ref.current?.files ?? []);
    setErro(""); setMsg("");
    if (!ficheiros.length) { setErro("Escolha pelo menos um ficheiro."); return; }
    if (ficheiros.some((f) => f.size > MAX)) { setErro("Cada ficheiro deve ter no máximo 10 MB."); return; }

    setA(true);
    const sb = supabase();
    const enviados: { path: string; filename: string; size: number }[] = [];
    for (const [i, f] of ficheiros.entries()) {
      setMsg(`A enviar ${i + 1} de ${ficheiros.length}…`);
      const path = `${empresaId}/${pedidoId}/${crypto.randomUUID()}-${limpar(f.name)}`;
      const { error } = await sb.storage.from("pedidos").upload(path, f, { contentType: f.type || undefined });
      if (error) { setErro(`Não foi possível enviar "${f.name}".`); setA(false); setMsg(""); break; }
      enviados.push({ path, filename: f.name, size: f.size });
    }
    if (enviados.length) {
      const r = await registarFicheiros(pedidoId, enviados);
      if (r?.erro) setErro(r.erro);
      else { if (ref.current) ref.current.value = ""; router.refresh(); }
    }
    setA(false); setMsg("");
  }

  return (
    <form onSubmit={enviar} className="space-y-3">
      <input ref={ref} type="file" multiple className="block text-sm" aria-label="Ficheiros a anexar" />
      <p className="text-xs text-ink/60">Até 10 MB por ficheiro (PDF, imagens, Excel, Word…).</p>
      <button disabled={a} aria-busy={a} className={`${btnPrimary} inline-flex items-center gap-2 disabled:cursor-wait disabled:opacity-70`}>
        {a && <span className="size-4 animate-spin rounded-full border-2 border-current border-t-transparent" aria-hidden />}
        {a ? "A enviar…" : "Anexar ficheiros"}
      </button>
      {msg && <p role="status" className="text-sm text-ink/70">{msg}</p>}
      {erro && <p role="alert" className="rounded-xl bg-red-50 px-4 py-3 text-sm text-overdue">{erro}</p>}
    </form>
  );
}
