// Número do documento (documentNo) segundo a AGT: «TIPO SÉRIE/SEQUENCIAL», por exemplo «FT FT6325S2C/7».
// Entre 8 e 60 caracteres. A série é atribuída pela AGT (serviço solicitarSerie).

export type DocumentNoPartes = { tipo: string; serie: string; numero: number };

const FORMATO = /^([A-Z]{2,4}) ([^\s/]+)\/([1-9]\d*)$/;

export function montarDocumentNo(tipo: string, serie: string, numero: number): string {
  const s = `${tipo} ${serie}/${numero}`;
  if (!validarDocumentNo(s)) throw new Error(`Número de documento inválido: «${s}»`);
  return s;
}

export function validarDocumentNo(s: string): boolean {
  return s.length >= 8 && s.length <= 60 && FORMATO.test(s);
}

export function interpretarDocumentNo(s: string): DocumentNoPartes | null {
  if (!validarDocumentNo(s)) return null;
  const m = FORMATO.exec(s)!;
  return { tipo: m[1], serie: m[2], numero: Number(m[3]) };
}
