// Assinatura digital exigida pela AGT: JWS compacto com RS256 (RSA + SHA-256).
// Cabeçalho {"typ":"JOSE","alg":"RS256"}, corpo em JSON, assinatura em Base64URL sem preenchimento.
import { createSign, createVerify } from "node:crypto";

const b64u = (dados: string | Buffer) => Buffer.from(dados).toString("base64url");

export const CABECALHO_JWS = { typ: "JOSE", alg: "RS256" } as const;

/** Assina um objecto JSON. A ordem das chaves do objecto é a que fica assinada. */
export function assinarJws(corpo: object, chavePrivadaPem: string): string {
  const dados = `${b64u(JSON.stringify(CABECALHO_JWS))}.${b64u(JSON.stringify(corpo))}`;
  const assinatura = createSign("RSA-SHA256").update(dados).sign(chavePrivadaPem);
  return `${dados}.${b64u(assinatura)}`;
}

export type SoftwareInfoDetail = { productId: string; productVersion: string; softwareValidationNumber: string };

/** jwsSoftwareSignature: assina o objecto softwareInfoDetail completo, com a chave privada do software. */
export function assinarSoftware(info: SoftwareInfoDetail, chavePrivadaPem: string): string {
  // a ordem dos campos é a da documentação da AGT
  return assinarJws(
    { productId: info.productId, productVersion: info.productVersion, softwareValidationNumber: info.softwareValidationNumber },
    chavePrivadaPem
  );
}

/** jwsSignature de um pedido: assina só os campos que a AGT indica para esse serviço, pela ordem indicada.
 *  Ex.: obterEstado -> ["taxRegistrationNumber", "requestID"]; validar -> ["taxRegistrationNumber", "documentNo"]. */
export function assinarPedido(campos: Record<string, string>, ordem: string[], chavePrivadaPem: string): string {
  const corpo: Record<string, string> = {};
  for (const nome of ordem) {
    if (campos[nome] === undefined) throw new Error(`Falta o campo «${nome}» para assinar o pedido.`);
    corpo[nome] = campos[nome];
  }
  return assinarJws(corpo, chavePrivadaPem);
}

/** Verifica a assinatura e devolve o corpo. Serve para testes e para validar as chaves antes de as usar. */
export function verificarJws(jws: string, chavePublicaPem: string): { valido: boolean; corpo?: unknown } {
  const partes = jws.split(".");
  if (partes.length !== 3) return { valido: false };
  try {
    const cab = JSON.parse(Buffer.from(partes[0], "base64url").toString("utf8"));
    if (cab.alg !== "RS256") return { valido: false };
    const ok = createVerify("RSA-SHA256")
      .update(`${partes[0]}.${partes[1]}`)
      .verify(chavePublicaPem, Buffer.from(partes[2], "base64url"));
    return ok ? { valido: true, corpo: JSON.parse(Buffer.from(partes[1], "base64url").toString("utf8")) } : { valido: false };
  } catch {
    return { valido: false };
  }
}
