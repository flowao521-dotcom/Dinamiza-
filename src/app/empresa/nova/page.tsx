import { redirect } from "next/navigation";
import { supabaseServer } from "@/lib/supabase/server";
import { SubmitButton } from "@/components/SubmitButton";
import { Field } from "@/components/Field";
import { input, btnPrimary, card } from "@/lib/ui";

async function criarEmpresa(fd: FormData) {
  "use server";
  const sb = await supabaseServer();
  const nif = String(fd.get("nif")).trim();
  if (nif.length < 9) redirect("/empresa/nova?erro=O NIF deve ter pelo menos 9 caracteres.");
  const { error } = await sb.rpc("create_company", { p_name: String(fd.get("name")).trim(), p_nif: nif });
  if (error) redirect(`/empresa/nova?erro=${encodeURIComponent("Não foi possível criar a empresa. Confirme que executou o 0001_init.sql no Supabase.")}`);
  redirect("/painel");
}

export default async function NovaEmpresa({ searchParams }: { searchParams: Promise<{ erro?: string }> }) {
  const sb = await supabaseServer();
  const { data: { user } } = await sb.auth.getUser();
  if (!user) redirect("/entrar");
  const { erro } = await searchParams;
  return (
    <main className="grid min-h-screen place-items-center bg-lavender/60 p-6">
      <form action={criarEmpresa} className={`${card} w-full max-w-md space-y-5`}>
        <div>
          <h1 className="text-2xl font-extrabold text-violet-900">Criar a sua empresa</h1>
          <p className="mt-1 text-sm text-ink/70">Estes dados aparecem nos seus documentos. Pode alterá-los depois.</p>
        </div>
        {erro && <p role="alert" className="rounded-xl bg-red-50 px-4 py-3 text-sm text-overdue">{erro}</p>}
        <Field label="Nome da empresa"><input name="name" required className={input} /></Field>
        <Field label="NIF"><input name="nif" required className={input} /></Field>
        <SubmitButton className={`${btnPrimary} w-full`} pendingText="A criar empresa…">Criar empresa</SubmitButton>
      </form>
    </main>
  );
}
