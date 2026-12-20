import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { getContext } from "@/lib/company";
import { SubmitButton } from "@/components/SubmitButton";
import { ResetForm } from "@/components/ResetForm";
import { Field } from "@/components/Field";
import { input, btnPrimary, btnGhost, card } from "@/lib/ui";

async function criarCliente(fd: FormData) {
  "use server";
  const { sb, company } = await getContext();
  const { error } = await sb.from("customers").insert({
    company_id: company.id,
    name: String(fd.get("name")).trim(),
    nif: String(fd.get("nif")).trim() || "999999999",
    phone: String(fd.get("phone")).trim() || null,
    email: String(fd.get("email")).trim() || null,
    address: String(fd.get("address")).trim() || null,
  });
  if (error) redirect(`/clientes?erro=${encodeURIComponent("Não foi possível guardar o cliente. Já existe um com o mesmo nome e NIF?")}`);
  revalidatePath("/clientes");
}

async function apagarCliente(fd: FormData) {
  "use server";
  const { sb } = await getContext();
  const { error } = await sb.from("customers").delete().eq("id", String(fd.get("id")));
  if (error) redirect(`/clientes?erro=${encodeURIComponent("Este cliente tem documentos e não pode ser apagado.")}`);
  revalidatePath("/clientes");
}

export default async function Clientes({ searchParams }: { searchParams: Promise<{ erro?: string }> }) {
  const { sb, company, role } = await getContext();
  const { erro } = await searchParams;
  const { data: clientes } = await sb.from("customers").select("*").eq("company_id", company.id).order("name");
  const podeEditar = role !== "contabilista";

  return (
    <div className="mx-auto max-w-5xl space-y-8">
      <header>
        <h1 className="text-3xl font-extrabold text-violet-900">Clientes</h1>
        <p className="mt-1 text-sm text-ink/70">Quem compra à sua empresa. Os dados aparecem nos documentos.</p>
      </header>
      {erro && <p role="alert" className="rounded-xl bg-red-50 px-4 py-3 text-sm text-overdue">{erro}</p>}

      {podeEditar && (
        <ResetForm action={criarCliente} className={`${card} grid gap-4 md:grid-cols-2`}>
          <h2 className="font-display text-lg font-bold md:col-span-2">Novo cliente</h2>
          <Field label="Nome"><input name="name" required className={input} /></Field>
          <Field label="NIF (deixe vazio para consumidor final)"><input name="nif" className={input} /></Field>
          <Field label="Telefone"><input name="phone" className={input} /></Field>
          <Field label="Email"><input name="email" type="email" className={input} /></Field>
          <div className="md:col-span-2"><Field label="Morada"><input name="address" className={input} /></Field></div>
          <div className="md:col-span-2"><SubmitButton className={btnPrimary} pendingText="A guardar…">Guardar cliente</SubmitButton></div>
        </ResetForm>
      )}

      <section className={`${card} !p-0 overflow-hidden`}>
        {clientes?.length ? (
          <ul className="divide-y divide-line">
            {clientes.map((c) => (
              <li key={c.id} className="flex items-center justify-between gap-4 px-6 py-4">
                <div className="min-w-0">
                  <p className="truncate font-semibold">{c.name}</p>
                  <p className="text-sm text-ink/60">NIF {c.nif}{c.phone ? ` · ${c.phone}` : ""}{c.email ? ` · ${c.email}` : ""}</p>
                </div>
                {podeEditar && !c.is_final_consumer && (
                  <form action={apagarCliente}>
                    <input type="hidden" name="id" value={c.id} />
                    <SubmitButton className={btnGhost} pendingText="A apagar…">Apagar</SubmitButton>
                  </form>
                )}
              </li>
            ))}
          </ul>
        ) : (
          <p className="p-6 text-sm text-ink/70">Ainda não tem clientes. Adicione o primeiro acima.</p>
        )}
      </section>
    </div>
  );
}
