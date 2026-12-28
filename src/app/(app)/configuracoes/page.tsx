import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { getContext } from "@/lib/company";
import { Field } from "@/components/Field";
import { SubmitButton } from "@/components/SubmitButton";
import { input, btnPrimary, btnGhost, card } from "@/lib/ui";

const ADMIN = ["proprietario", "administrador"];
const volta = (k: "erro" | "ok", m: string) => redirect(`/configuracoes?${k}=${encodeURIComponent(m)}`);

async function guardar(fd: FormData) {
  "use server";
  const { sb, company, role } = await getContext();
  if (!ADMIN.includes(role)) volta("erro", "Só administradores podem alterar estes dados.");
  const g = (k: string) => String(fd.get(k) ?? "").trim();
  if (!g("name")) volta("erro", "Indique o nome da empresa.");

  const { count } = await sb.from("documents").select("id", { count: "exact", head: true })
    .eq("company_id", company.id).neq("status", "rascunho");
  const nif = count ? company.nif : g("nif");
  if (nif.length < 9) volta("erro", "O NIF deve ter pelo menos 9 caracteres.");

  const { error } = await sb.from("companies").update({
    name: g("name"), nif, address: g("address") || null, city: g("city") || null,
    phone: g("phone") || null, email: g("email") || null,
    bank_name: g("bank_name") || null, iban: g("iban") || null, footer_note: g("footer_note") || null,
    block_negative_stock: fd.get("block_negative_stock") === "on",
    fiscal_configured: Boolean(nif && g("address") && g("city")),
  }).eq("id", company.id);
  if (error) volta("erro", "Não foi possível guardar as alterações.");
  revalidatePath("/", "layout");
  volta("ok", "Alterações guardadas.");
}

async function enviarLogo(fd: FormData) {
  "use server";
  const { sb, company, role } = await getContext();
  if (!ADMIN.includes(role)) volta("erro", "Só administradores podem alterar o logótipo.");
  const f = fd.get("logo");
  if (!(f instanceof File) || f.size === 0) volta("erro", "Escolha uma imagem.");
  const file = f as File;
  const ext = ({ "image/png": "png", "image/jpeg": "jpg", "image/webp": "webp" } as Record<string, string>)[file.type];
  if (!ext) volta("erro", "Use uma imagem PNG, JPG ou WebP.");
  if (file.size > 2 * 1024 * 1024) volta("erro", "A imagem deve ter no máximo 2 MB.");

  const path = `${company.id}/logo-${Date.now()}.${ext}`;
  const up = await sb.storage.from("logos").upload(path, file, { contentType: file.type });
  if (up.error) volta("erro", "Não foi possível enviar o logótipo.");
  const { data } = sb.storage.from("logos").getPublicUrl(path);
  await sb.from("companies").update({ logo_url: data.publicUrl }).eq("id", company.id);
  revalidatePath("/", "layout");
  volta("ok", "Logótipo actualizado.");
}

async function removerLogo() {
  "use server";
  const { sb, company, role } = await getContext();
  if (!ADMIN.includes(role)) volta("erro", "Só administradores podem alterar o logótipo.");
  await sb.from("companies").update({ logo_url: null }).eq("id", company.id);
  revalidatePath("/", "layout");
  volta("ok", "Logótipo removido.");
}


async function convidarContabilista(fd: FormData) {
  "use server";
  const { sb, company, role } = await getContext();
  if (!ADMIN.includes(role)) volta("erro", "Só administradores podem convidar o contabilista.");
  const { error } = await sb.rpc("invite_accountant", { p_company_id: company.id, p_email: String(fd.get("email") ?? "") });
  if (error) volta("erro", error.message);
  revalidatePath("/configuracoes");
  volta("ok", "Convite guardado. Peça ao contabilista para criar conta com esse email.");
}

async function removerContabilista() {
  "use server";
  const { sb, company, role } = await getContext();
  if (!ADMIN.includes(role)) volta("erro", "Só administradores podem remover o contabilista.");
  const { error } = await sb.rpc("revoke_accountant", { p_company_id: company.id });
  if (error) volta("erro", error.message);
  revalidatePath("/configuracoes");
  volta("ok", "Contabilista removido.");
}

export default async function Configuracoes({ searchParams }: { searchParams: Promise<{ erro?: string; ok?: string }> }) {
  const { sb, company, role } = await getContext();
  const { erro, ok } = await searchParams;
  const admin = ADMIN.includes(role);
  const { count } = await sb.from("documents").select("id", { count: "exact", head: true })
    .eq("company_id", company.id).neq("status", "rascunho");
  const nifBloqueado = !admin || !!count;

  const { data: convite } = admin
    ? await sb.from("company_invites").select("email, accepted_at").eq("company_id", company.id).maybeSingle()
    : { data: null };
  const h = await headers();
  const origem = `${h.get("x-forwarded-proto") ?? "https"}://${h.get("host")}`;
  const mensagem = convite
    ? `Olá! Convidei-o como contabilista da ${company.name} no Dinamiza. Crie uma conta com este email (${convite.email}) em ${origem}/entrar?modo=criar e depois entre para ver os documentos.`
    : "";

  return (
    <div className="mx-auto max-w-3xl space-y-8">
      <header>
        <h1 className="text-3xl font-extrabold text-violet-900">Configurações</h1>
        <p className="mt-1 text-sm text-ink/70">Os dados da empresa aparecem em todos os documentos.</p>
      </header>
      {erro && <p role="alert" className="rounded-xl bg-red-50 px-4 py-3 text-sm text-overdue">{erro}</p>}
      {ok && <p role="status" className="rounded-xl bg-green-50 px-4 py-3 text-sm text-paid">{ok}</p>}
      {!admin && <p className="rounded-xl bg-lavender px-4 py-3 text-sm text-violet-900">O seu perfil só permite consultar estes dados.</p>}

      <section className={`${card} space-y-4`}>
        <h2 className="font-display text-lg font-bold">Logótipo</h2>
        <div className="flex flex-wrap items-center gap-6">
          <div className="grid size-24 place-items-center overflow-hidden rounded-2xl border border-line bg-lavender text-xs text-ink/50">
            {company.logo_url ? <img src={company.logo_url} alt="Logótipo actual" className="size-full object-contain" /> : "Sem logótipo"}
          </div>
          {admin && (
            <div className="space-y-3">
              <form action={enviarLogo} className="flex flex-wrap items-center gap-3">
                <input type="file" name="logo" accept="image/png,image/jpeg,image/webp" required className="text-sm" />
                <SubmitButton className={btnPrimary} pendingText="A enviar…">Enviar</SubmitButton>
              </form>
              {company.logo_url && (
                <form action={removerLogo}><SubmitButton className={btnGhost} pendingText="A remover…">Remover logótipo</SubmitButton></form>
              )}
              <p className="text-xs text-ink/60">PNG, JPG ou WebP, até 2 MB.</p>
            </div>
          )}
        </div>
      </section>


      {admin && (
        <section className={`${card} space-y-4`}>
          <div>
            <h2 className="font-display text-lg font-bold">Contabilista externo</h2>
            <p className="text-sm text-ink/70">Acesso só de leitura às finanças e aos pedidos de documentos. Cada empresa pode ter apenas um.</p>
          </div>
          {convite && (
            <div className="rounded-2xl border border-line p-4 text-sm">
              <p className="font-semibold">{convite.email}</p>
              <p className="text-ink/60">{convite.accepted_at ? "Já tem acesso." : "Convite pendente: ainda não criou conta ou não entrou."}</p>
              {!convite.accepted_at && (
                <p className="mt-2">
                  <a href={`https://wa.me/?text=${encodeURIComponent(mensagem)}`} target="_blank" rel="noopener" className="font-semibold text-violet-500 hover:underline">
                    Enviar instruções por WhatsApp
                  </a>
                </p>
              )}
            </div>
          )}
          <form action={convidarContabilista} className="flex flex-wrap items-end gap-3">
            <div className="min-w-60 flex-1"><Field label={convite ? "Trocar de contabilista (email)" : "Email do contabilista"}>
              <input name="email" type="email" required className={input} placeholder="contabilista@exemplo.com" />
            </Field></div>
            <SubmitButton className={btnPrimary} pendingText="A guardar…">{convite ? "Substituir" : "Convidar"}</SubmitButton>
          </form>
          {convite && (
            <form action={removerContabilista}><SubmitButton className={btnGhost} pendingText="A remover…">Remover contabilista</SubmitButton></form>
          )}
        </section>
      )}

      <form action={guardar} className="space-y-8">
        <fieldset disabled={!admin} className={`${card} grid gap-4 md:grid-cols-2`}>
          <legend className="sr-only">Dados da empresa</legend>
          <h2 className="font-display text-lg font-bold md:col-span-2">Dados da empresa</h2>
          <Field label="Nome da empresa"><input name="name" defaultValue={company.name} required className={input} /></Field>
          <Field label="NIF"><input name="nif" defaultValue={company.nif} required readOnly={nifBloqueado} className={`${input} ${nifBloqueado ? "bg-lavender" : ""}`} /></Field>
          {!!count && <p className="-mt-2 text-xs text-ink/60 md:col-span-2">O NIF não pode ser alterado depois de emitir documentos.</p>}
          <div className="md:col-span-2"><Field label="Morada"><input name="address" defaultValue={company.address ?? ""} className={input} placeholder="Rua, bairro" /></Field></div>
          <Field label="Cidade / Província"><input name="city" defaultValue={company.city ?? ""} className={input} placeholder="Ex.: Lubango, Huíla" /></Field>
          <Field label="Telefone"><input name="phone" defaultValue={company.phone ?? ""} className={input} /></Field>
          <div className="md:col-span-2"><Field label="Email"><input name="email" type="email" defaultValue={company.email ?? ""} className={input} /></Field></div>
        </fieldset>

        <fieldset disabled={!admin} className={`${card} grid gap-4 md:grid-cols-2`}>
          <legend className="sr-only">Dados bancários e rodapé</legend>
          <h2 className="font-display text-lg font-bold md:col-span-2">Dados bancários e rodapé</h2>
          <Field label="Banco"><input name="bank_name" defaultValue={company.bank_name ?? ""} className={input} /></Field>
          <Field label="IBAN"><input name="iban" defaultValue={company.iban ?? ""} className={input} placeholder="AO06…" /></Field>
          <div className="md:col-span-2">
            <Field label="Nota no rodapé dos documentos">
              <textarea name="footer_note" rows={3} defaultValue={company.footer_note ?? ""} className={input} placeholder="Ex.: Obrigado pela preferência." />
            </Field>
          </div>
        </fieldset>

        <fieldset disabled={!admin} className={`${card} space-y-2`}>
          <legend className="sr-only">Stock</legend>
          <h2 className="font-display text-lg font-bold">Stock</h2>
          <label className="flex items-start gap-2 text-sm">
            <input type="checkbox" name="block_negative_stock" defaultChecked={company.block_negative_stock} className="mt-1" />
            <span>Bloquear vendas sem stock suficiente. Se desligado, a venda faz-se na mesma e o stock fica negativo, com um aviso.</span>
          </label>
        </fieldset>

        {admin && <SubmitButton className={btnPrimary} pendingText="A guardar…">Guardar alterações</SubmitButton>}
      </form>
    </div>
  );
}
