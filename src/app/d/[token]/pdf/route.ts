import { supabaseAnon } from "@/lib/supabase/anon";
import { gerarPdf } from "@/lib/pdf/gerar";
import type { PdfData } from "@/lib/pdf/tipos";

export const runtime = "nodejs";

export async function GET(_req: Request, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const { data } = await supabaseAnon().rpc("get_shared_document", { p_token: token });
  if (!data) return new Response("Ligação inválida ou removida.", { status: 404 });
  const d = data as PdfData;
  let pdf: Buffer;
  try {
    pdf = await gerarPdf(d);
  } catch (e) {
    console.error("Falha ao gerar o PDF:", e);
    return new Response("Não foi possível gerar o PDF neste momento.", { status: 500 });
  }
  const nome = `${d.document.full_number ?? "documento"}`.replace(/[^\w-]+/g, "-") + ".pdf";
  return new Response(new Uint8Array(pdf), {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `inline; filename="${nome}"`,
      "Cache-Control": "private, no-store",
    },
  });
}
