import Link from "next/link";
import { entrar, criarConta } from "./actions";
import { SubmitButton } from "@/components/SubmitButton";
import { Field } from "@/components/Field";
import { input, btnPrimary } from "@/lib/ui";

export default async function Entrar({
  searchParams,
}: { searchParams: Promise<{ modo?: string; erro?: string; aviso?: string }> }) {
  const { modo, erro, aviso } = await searchParams;
  const criar = modo === "criar";
  return (
    <main className="grid min-h-screen md:grid-cols-2">
      <section className="hidden flex-col justify-between bg-ink p-12 text-white md:flex">
        <div className="flex items-center gap-3">
          <span className="grid size-10 place-items-center rounded-xl bg-violet-500 font-display text-lg font-extrabold">D</span>
          <span className="font-display text-xl font-bold">Dinamiza</span>
        </div>
        <p className="max-w-md font-display text-4xl font-extrabold leading-tight">
          Facture, receba e acompanhe o seu dinheiro num só lugar.
        </p>
        <p className="text-sm text-white/60">Facturação e gestão para empresas angolanas.</p>
      </section>

      <section className="flex items-center justify-center p-8">
        <form action={criar ? criarConta : entrar} className="w-full max-w-sm space-y-5">
          <div>
            <h1 className="text-3xl font-extrabold text-violet-900">{criar ? "Criar conta" : "Entrar"}</h1>
            <p className="mt-1 text-sm text-ink/70">
              {criar ? "Comece em poucos minutos." : "Bem-vindo de volta."}
            </p>
          </div>
          {erro && <p role="alert" className="rounded-xl bg-red-50 px-4 py-3 text-sm text-overdue">{erro}</p>}
          {aviso && <p className="rounded-xl bg-lavender px-4 py-3 text-sm text-violet-900">{aviso}</p>}
          {criar && (
            <Field label="O seu nome"><input name="name" required className={input} /></Field>
          )}
          <Field label="Email"><input name="email" type="email" required className={input} /></Field>
          <Field label="Palavra-passe">
            <input name="password" type="password" required minLength={6} className={input} />
          </Field>
          <SubmitButton className={`${btnPrimary} w-full`} pendingText={criar ? "A criar conta…" : "A entrar…"}>{criar ? "Criar conta" : "Entrar"}</SubmitButton>
          <p className="text-center text-sm text-ink/70">
            {criar ? "Já tem conta? " : "Ainda não tem conta? "}
            <Link href={criar ? "/entrar" : "/entrar?modo=criar"} className="font-semibold text-violet-500 hover:underline">
              {criar ? "Entrar" : "Criar conta"}
            </Link>
          </p>
        </form>
      </section>
    </main>
  );
}
