import { getContext } from "@/lib/company";
import { gerarPdf } from "@/lib/pdf/gerar";
import type { PdfData } from "@/lib/pdf/tipos";

export const runtime = "nodejs";

export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { sb } = await getContext();
  const { data, error } = await sb.rpc("get_document_data", { p_document_id: id });
  if (error || !data) return new Response("Documento não encontrado.", { status: 404 });

  const d = data as PdfData;
  let pdf: Buffer;
  try {
    pdf = await gerarPdf(d);
  } catch (e) {
    console.error("Falha ao gerar o PDF:", e);
    return new Response("Não foi possível gerar o PDF neste momento.", { status: 500 });
  }
  const nome = `${d.document.full_number ?? "rascunho"}`.replace(/[^\w-]+/g, "-") + ".pdf";
  const descarregar = new URL(req.url).searchParams.get("download") === "1";
  return new Response(new Uint8Array(pdf), {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `${descarregar ? "attachment" : "inline"}; filename="${nome}"`,
      "Cache-Control": "private, no-store",
    },
  });
}
