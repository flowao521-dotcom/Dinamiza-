"use server";
import { redirect } from "next/navigation";
import { supabaseServer } from "@/lib/supabase/server";

const msg = (m: string) =>
  m.includes("Invalid login") ? "Email ou palavra-passe incorrectos."
  : m.includes("already registered") ? "Já existe uma conta com este email."
  : m.includes("at least") ? "A palavra-passe deve ter pelo menos 6 caracteres."
  : m.includes("Email not confirmed") ? "Confirme o email antes de entrar."
  : "Não foi possível concluir. Tente novamente.";

export async function entrar(fd: FormData) {
  const sb = await supabaseServer();
  const { error } = await sb.auth.signInWithPassword({
    email: String(fd.get("email")), password: String(fd.get("password")),
  });
  if (error) redirect(`/entrar?erro=${encodeURIComponent(msg(error.message))}`);
  await sb.rpc("accept_invites");
  redirect("/painel");
}

export async function criarConta(fd: FormData) {
  const sb = await supabaseServer();
  const { data, error } = await sb.auth.signUp({
    email: String(fd.get("email")), password: String(fd.get("password")),
    options: { data: { name: String(fd.get("name") ?? "") } },
  });
  if (error) redirect(`/entrar?modo=criar&erro=${encodeURIComponent(msg(error.message))}`);
  if (!data.session) redirect("/entrar?aviso=Conta criada. Confirme o email que enviámos e depois entre.");
  await sb.rpc("accept_invites");
  redirect("/painel");
}

export async function sair() {
  const sb = await supabaseServer();
  await sb.auth.signOut();
  redirect("/entrar");
}
