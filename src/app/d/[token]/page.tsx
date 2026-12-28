import { supabaseAnon } from "@/lib/supabase/anon";
import { kz } from "@/lib/format";
import { TIPO_LABEL, dataPt } from "@/lib/docs";
import type { PdfData } from "@/lib/pdf/tipos";

export const metadata = { title: "Documento · Dinamiza", robots: { index: false, follow: false } };

export default async function DocumentoPartilhado({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const { data } = await supabaseAnon().rpc("get_shared_document", { p_token: token });
  const d = data as PdfData | null;

  if (!d) {
    return (
      <main className="grid min-h-screen place-items-center bg-lavender/60 p-6">
        <div className="max-w-md rounded-3xl border border-line bg-white p-8 text-center shadow-soft">
          <h1 className="text-2xl font-extrabold text-violet-900">Ligação inválida</h1>
          <p className="mt-2 text-sm text-ink/70">Este documento não existe ou a ligação foi removida. Peça uma nova a quem lha enviou.</p>
        </div>
      </main>
    );
  }
  const falta = Math.max(Number(d.document.total) - Number(d.document.amount_paid) - Number(d.document.credited ?? 0), 0);
  return (
    <main className="grid min-h-screen place-items-center bg-lavender/60 p-6">
      <div className="w-full max-w-md space-y-5 rounded-3xl border border-line bg-white p-8 shadow-soft">
        {d.company.logo_url && <img src={d.company.logo_url} alt="" className="h-12 w-auto max-w-48 object-contain" />}
        <div>
          <p className="text-sm text-ink/70">{d.company.name}</p>
          <h1 className="text-2xl font-extrabold text-violet-900">{TIPO_LABEL[d.document.type]} {d.document.full_number}</h1>
          <p className="text-sm text-ink/70">Para {d.customer.name} · {dataPt(d.document.issue_date)}</p>
        </div>
        <dl className="space-y-1 text-sm">
          <div className="flex justify-between"><dt className="text-ink/70">Total</dt><dd className="font-display text-xl font-extrabold">{kz(Number(d.document.total))}</dd></div>
          {(Number(d.document.amount_paid) > 0 || Number(d.document.credited ?? 0) > 0) && (
            <div className="flex justify-between"><dt className="text-ink/70">{falta <= 0 ? "Pago" : "Em falta"}</dt><dd>{falta <= 0 ? kz(Number(d.document.total)) : kz(falta)}</dd></div>
          )}
          {d.document.due_date && falta > 0 && <div className="flex justify-between"><dt className="text-ink/70">Vencimento</dt><dd>{dataPt(d.document.due_date)}</dd></div>}
        </dl>
        <a href={`/d/${token}/pdf`} className="block rounded-full bg-violet-500 px-6 py-3 text-center text-sm font-semibold text-white shadow-soft hover:bg-violet-900">
          Ver e descarregar PDF
        </a>
        {d.company.iban && <p className="text-xs text-ink/60">Dados bancários: {[d.company.bank_name, `IBAN ${d.company.iban}`].filter(Boolean).join(" · ")}</p>}
      </div>
    </main>
  );
}
