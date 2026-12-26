"use client";
import { useState, useTransition } from "react";
import { criarLinkWhatsApp } from "../actions";
import { input, btnPrimary } from "@/lib/ui";

export function EnviarWhatsApp({ id, telefone }: { id: string; telefone: string }) {
  const [tel, setTel] = useState(telefone);
  const [erro, setErro] = useState("");
  const [url, setUrl] = useState("");
  const [pendente, iniciar] = useTransition();

  function enviar() {
    setErro(""); setUrl("");
    iniciar(async () => {
      const r = await criarLinkWhatsApp(id, tel);
      if ("erro" in r) { setErro(r.erro); return; }
      setUrl(r.url);
      window.open(r.url, "_blank", "noopener");
    });
  }

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-end gap-3">
        <label className="block">
          <span className="mb-1.5 block text-sm font-medium">Telemóvel do cliente</span>
          <input value={tel} onChange={(e) => setTel(e.target.value)} inputMode="tel" placeholder="9XX XXX XXX" className={`${input} !w-56`} />
        </label>
        <button type="button" onClick={enviar} disabled={pendente} aria-busy={pendente}
          className={`${btnPrimary} inline-flex items-center gap-2 disabled:cursor-wait disabled:opacity-70`}>
          {pendente && <span className="size-4 animate-spin rounded-full border-2 border-current border-t-transparent" aria-hidden />}
          {pendente ? "A preparar…" : "Enviar por WhatsApp"}
        </button>
      </div>
      {erro && <p role="alert" className="rounded-xl bg-red-50 px-4 py-3 text-sm text-overdue">{erro}</p>}
      {url && (
        <p role="status" className="text-sm text-ink/70">
          Se o WhatsApp não abriu, <a href={url} target="_blank" rel="noopener" className="font-semibold text-violet-500 hover:underline">toque aqui</a>.
          A mensagem leva uma ligação para o cliente ver e descarregar o PDF.
        </p>
      )}
    </div>
  );
}
