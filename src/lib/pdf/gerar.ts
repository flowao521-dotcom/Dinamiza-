import { createElement, type ReactElement } from "react";
import { renderToBuffer, type DocumentProps } from "@react-pdf/renderer";
import { DocumentoPdf } from "./DocumentoPdf";
import type { PdfData } from "./tipos";

// O PDF só suporta PNG e JPG. Se o logótipo for WebP (ou falhar), o PDF sai sem logótipo.
async function carregarLogo(url: string | null) {
  if (!url) return null;
  try {
    const r = await fetch(url);
    if (!r.ok) return null;
    const tipo = r.headers.get("content-type") ?? "";
    const format = tipo.includes("png") ? "png" : tipo.includes("jpeg") || tipo.includes("jpg") ? "jpg" : null;
    if (!format) return null;
    return { data: Buffer.from(await r.arrayBuffer()), format } as const;
  } catch {
    return null;
  }
}

export async function gerarPdf(data: PdfData): Promise<Buffer> {
  const logo = await carregarLogo(data.company.logo_url);
  return renderToBuffer(createElement(DocumentoPdf, { data, logo }) as unknown as ReactElement<DocumentProps>);
}
