"use client";
import { useState, useTransition } from "react";
import { enviarEmail } from "../actions";
import { input, btnPrimary } from "@/lib/ui";

export function EnviarEmail({ id, email }: { id: string; email: string }) {
  const [para, setPara] = useState(email);
  const [erro, setErro] = useState("");
  const [ok, setOk] = useState("");
  const [mailto, setMailto] = useState("");
  const [pendente, iniciar] = useTransition();

  function enviar() {
    setErro(""); setOk(""); setMailto("");
    iniciar(async () => {
      const r = await enviarEmail(id, para);
      if ("erro" in r) setErro(r.erro);
      else if ("enviado" in r) setOk(`Email enviado para ${r.enviado}, com o PDF em anexo.`);
      else { setMailto(r.mailto); window.location.href = r.mailto; }
    });
  }

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-end gap-3">
        <label className="block">
          <span className="mb-1.5 block text-sm font-medium">Email do cliente</span>
          <input value={para} onChange={(e) => setPara(e.target.value)} type="email" inputMode="email" placeholder="cliente@exemplo.com" className={`${input} !w-72`} />
        </label>
        <button type="button" onClick={enviar} disabled={pendente} aria-busy={pendente}
          className={`${btnPrimary} inline-flex items-center gap-2 disabled:cursor-wait disabled:opacity-70`}>
          {pendente && <span className="size-4 animate-spin rounded-full border-2 border-current border-t-transparent" aria-hidden />}
          {pendente ? "A enviar…" : "Enviar por email"}
        </button>
      </div>
      {erro && <p role="alert" className="rounded-xl bg-red-50 px-4 py-3 text-sm text-overdue">{erro}</p>}
      {ok && <p role="status" className="rounded-xl bg-green-50 px-4 py-3 text-sm text-paid">{ok}</p>}
      {mailto && (
        <p role="status" className="text-sm text-ink/70">
          O envio automático ainda não está configurado, por isso preparámos o email no seu programa de correio.{" "}
          <a href={mailto} className="font-semibold text-violet-500 hover:underline">Abrir de novo</a>. A mensagem leva a ligação para o cliente ver o PDF.
        </p>
      )}
    </div>
  );
}
