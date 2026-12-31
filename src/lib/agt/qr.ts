// Código QR dos documentos impressos, segundo a especificação da AGT:
// modelo 2, modo Byte, UTF-8, correcção de erros M, PNG de 350x350 pixels.
// O QR contém o endereço de consulta da AGT com o NIF do emissor e o número do documento.
import QRCode from "qrcode";

export const CONSULTA_PRODUCAO = "https://quiosqueagt.minfin.gov.ao/facturacao-eletronica/consultar-fe";
export const CONSULTA_HOMOLOGACAO = "https://quiosqueagt.hml.minfin.gov.ao/facturacao-eletronica/consultar-fe";

/** Cada espaço do documentNo é substituído por %20 (regra da AGT). */
export function urlConsulta(nifEmissor: string, documentNo: string, homologacao = false): string {
  const base = homologacao ? CONSULTA_HOMOLOGACAO : CONSULTA_PRODUCAO;
  return `${base}?emissor=${encodeURIComponent(nifEmissor)}&document=${documentNo.replace(/ /g, "%20")}`;
}

/** Versão do QR necessária (a especificação fala na versão 4, mas esse endereço não cabe nela: ver README). */
export function versaoQr(url: string): number {
  return QRCode.create(url, { errorCorrectionLevel: "M" }).version;
}

export async function gerarQrPng(nifEmissor: string, documentNo: string, homologacao = false): Promise<Buffer> {
  return QRCode.toBuffer(urlConsulta(nifEmissor, documentNo, homologacao), {
    type: "png", width: 350, margin: 4, errorCorrectionLevel: "M",
  });
}
