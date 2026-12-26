"use server";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { getContext } from "@/lib/company";

const PODE_PEDIR = ["contabilista", "proprietario", "administrador"];
const PODE_RESPONDER = ["proprietario", "administrador", "vendedor"];
const volta = (m: string) => redirect(`/contabilista?erro=${encodeURIComponent(m)}`);

export async function criarPedido(fd: FormData) {
  const { sb, company, role } = await getContext();
  if (!PODE_PEDIR.includes(role)) volta("O seu perfil não pode criar pedidos.");
  const title = String(fd.get("title") ?? "").trim();
  if (!title) volta("Indique o que precisa.");
  const { data, error } = await sb.from("accountant_requests").insert({
    company_id: company.id, title, description: String(fd.get("description") ?? "").trim() || null,
  }).select("id").single();
  if (error || !data) volta("Não foi possível criar o pedido.");
  redirect(`/contabilista/${data!.id}`);
}

export async function alterarEstado(fd: FormData) {
  const { sb, company, role } = await getContext();
  const id = String(fd.get("id"));
  const estado = String(fd.get("estado"));
  const ok = estado === "respondido" ? PODE_RESPONDER.includes(role)
    : estado === "fechado" || estado === "aberto" ? PODE_PEDIR.includes(role) : false;
  if (!ok) redirect(`/contabilista/${id}?erro=${encodeURIComponent("Não tem permissão para esta acção.")}`);
  await sb.from("accountant_requests").update({ status: estado, updated_at: new Date().toISOString() })
    .eq("id", id).eq("company_id", company.id);
  revalidatePath("/contabilista");
  redirect(`/contabilista/${id}`);
}

// Chamada pelo navegador depois de enviar os ficheiros directamente para o armazenamento.
export async function registarFicheiros(
  pedidoId: string, ficheiros: { path: string; filename: string; size: number }[]
): Promise<{ erro: string } | void> {
  const { sb, company, role } = await getContext();
  if (!PODE_RESPONDER.includes(role)) return { erro: "O seu perfil não pode anexar ficheiros." };
  if (ficheiros.some((f) => !f.path.startsWith(`${company.id}/${pedidoId}/`))) return { erro: "Ficheiro inválido." };
  const { error } = await sb.from("request_files").insert(
    ficheiros.map((f) => ({ request_id: pedidoId, company_id: company.id, path: f.path, filename: f.filename, size: f.size }))
  );
  if (error) return { erro: "Não foi possível registar os ficheiros." };
  await sb.from("accountant_requests").update({ status: "respondido", updated_at: new Date().toISOString() })
    .eq("id", pedidoId).eq("company_id", company.id).eq("status", "aberto");
  revalidatePath(`/contabilista/${pedidoId}`);
}

export async function apagarFicheiro(fd: FormData) {
  const { sb, company, role } = await getContext();
  const id = String(fd.get("id"));
  const { data: f } = await sb.from("request_files").select("id, path, request_id").eq("id", id).eq("company_id", company.id).maybeSingle();
  if (!f) redirect("/contabilista");
  if (!PODE_RESPONDER.includes(role)) redirect(`/contabilista/${f!.request_id}?erro=${encodeURIComponent("Não tem permissão.")}`);
  await sb.storage.from("pedidos").remove([f!.path]);
  await sb.from("request_files").delete().eq("id", id);
  revalidatePath(`/contabilista/${f!.request_id}`);
  redirect(`/contabilista/${f!.request_id}`);
}
