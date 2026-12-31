import test from "node:test";
import assert from "node:assert/strict";
import { generateKeyPairSync } from "node:crypto";
import jsQR from "jsqr";
import { PNG } from "pngjs";
import {
  assinarJws, assinarSoftware, assinarPedido, verificarJws, CABECALHO_JWS,
  montarDocumentNo, validarDocumentNo, interpretarDocumentNo,
  urlConsulta, gerarQrPng, versaoQr, CONSULTA_HOMOLOGACAO,
} from "../src/lib/agt/index.ts";

const par = (bits = 2048) => generateKeyPairSync("rsa", {
  modulusLength: bits, publicKeyEncoding: { type: "spki", format: "pem" }, privateKeyEncoding: { type: "pkcs8", format: "pem" },
});
const A = par(), B = par();

// Exemplo oficial da AGT (documentação do serviço «Consultar Estado da Fatura»)
const EXEMPLO_AGT = "eyJ0eXAiOiJKT1NFIiwiYWxnIjoiUlMyNTYifQ.eyJwcm9kdWN0SWQiOiJNZXUgRVJQIENFUlRPIiwicHJvZHVjdFZlcnNpb24iOiIxLjAuMSIsInNvZnR3YXJlVmFsaWRhdGlvbk51bWJlciI6IkNfMTM0In0.VE3zkvOJOpqBfz4wpx4KCgcwOGgzGUP3MSMbaHCDnHhwOaeA6jlccBW9HjgQvg2tYCVVq0imrU_z0grEHNthhG4xD3afSOD1_RzvHs8Tc45dvztHJzB4gF0CAX-yIDwi7XcHiMRY0vkXOETBeHKewg0ktWSnZ7SLf4GxGzE7ry2u_pmhqhCPhxpa0oGQ_rBJUYkEAFg1OwaqjwvzCFgdT11r-XsHmnkcfJX_ktj59RWR_zgbytiCRtwCK9LNUflveS5GzUaCXbPn2deQ3F2hPldLECEa_ahwoapoK1LhkgOAVyPLJf6M1Cm09Le7rkdSaWQSW5BI_sPx5YaUaXkeqg";

test("JWS do software: cabeçalho e corpo idênticos ao exemplo oficial da AGT", () => {
  const nosso = assinarSoftware({ productId: "Meu ERP CERTO", productVersion: "1.0.1", softwareValidationNumber: "C_134" }, A.privateKey);
  const [cabO, corpoO, assO] = EXEMPLO_AGT.split(".");
  const [cab, corpo, ass] = nosso.split(".");
  assert.equal(cab, cabO);
  assert.equal(corpo, corpoO);
  assert.equal(ass.length, assO.length, "uma chave de 2048 bits dá uma assinatura com o mesmo tamanho do exemplo");
  assert.equal(ass.length, 342);
});

test("JWS: o cabeçalho é {typ:JOSE, alg:RS256}", () => {
  assert.deepEqual(CABECALHO_JWS, { typ: "JOSE", alg: "RS256" });
});

test("JWS: assina e verifica; corpo adulterado ou chave errada são recusados", () => {
  const jws = assinarJws({ a: "1", b: "2" }, A.privateKey);
  const bom = verificarJws(jws, A.publicKey);
  assert.equal(bom.valido, true);
  assert.deepEqual(bom.corpo, { a: "1", b: "2" });
  assert.equal(verificarJws(jws, B.publicKey).valido, false, "chave pública de outro par");
  const [c, , s] = jws.split(".");
  const adulterado = `${c}.${Buffer.from(JSON.stringify({ a: "1", b: "999" })).toString("base64url")}.${s}`;
  assert.equal(verificarJws(adulterado, A.publicKey).valido, false, "corpo alterado");
  assert.equal(verificarJws("isto.nao.e-jws", A.publicKey).valido, false);
  assert.equal(verificarJws("so-uma-parte", A.publicKey).valido, false);
});

test("JWS de pedido: só os campos indicados, pela ordem indicada (obterEstado)", () => {
  const jws = assinarPedido(
    { taxRegistrationNumber: "5001636863", requestID: "202500000000118", extra: "ignorado" },
    ["taxRegistrationNumber", "requestID"], A.privateKey);
  const r = verificarJws(jws, A.publicKey);
  assert.equal(r.valido, true);
  assert.equal(JSON.stringify(r.corpo), '{"taxRegistrationNumber":"5001636863","requestID":"202500000000118"}');
  assert.throws(() => assinarPedido({ taxRegistrationNumber: "1" }, ["taxRegistrationNumber", "requestID"], A.privateKey), /requestID/);
});

test("JWS: chaves de 3072 bits também funcionam (a AGT admite 2048, 3072 e 4096)", () => {
  const k = par(3072);
  const jws = assinarJws({ x: "y" }, k.privateKey);
  assert.equal(verificarJws(jws, k.publicKey).valido, true);
  assert.equal(jws.split(".")[2].length, 512);
});

test("documentNo: formato da AGT, exemplos oficiais", () => {
  assert.equal(montarDocumentNo("FT", "FT6325S2C", 7), "FT FT6325S2C/7");
  assert.deepEqual(interpretarDocumentNo("FT FT3926S9043N/1"), { tipo: "FT", serie: "FT3926S9043N", numero: 1 });
  assert.equal(validarDocumentNo("FT FT6325S2C/7"), true);
  assert.equal(validarDocumentNo("FT 2026/1"), true, "o formato actual do Dinamiza tem a mesma forma");
});

test("documentNo: recusa o que não cumpre (8 a 60 caracteres, tipo, barra, sequencial)", () => {
  for (const mau of ["", "FT 1/1", "ft FT6325S2C/7", "FT FT6325S2C/0", "FT FT6325S2C/07", "FT FT6325S2C", "FTFT6325S2C/7", "FT FT 6325/7", "FT " + "X".repeat(60) + "/1"])
    assert.equal(validarDocumentNo(mau), false, `«${mau}» devia ser inválido`);
  assert.throws(() => montarDocumentNo("FT", "SERIE/COM/BARRAS", 1));
});

test("QR: endereço igual ao exemplo oficial (espaços viram %20, a barra fica)", () => {
  assert.equal(
    urlConsulta("5000537039", "FT FT3926S9043N/1"),
    "https://quiosqueagt.minfin.gov.ao/facturacao-eletronica/consultar-fe?emissor=5000537039&document=FT%20FT3926S9043N/1");
  assert.ok(urlConsulta("5000537039", "FT FT3926S9043N/1", true).startsWith(CONSULTA_HOMOLOGACAO));
});

test("QR: PNG de 350x350 que se lê de volta e devolve o mesmo endereço", async () => {
  const png = await gerarQrPng("5000537039", "FT FT3926S9043N/1");
  const img = PNG.sync.read(png);
  assert.equal(img.width, 350);
  assert.equal(img.height, 350);
  const lido = jsQR(new Uint8ClampedArray(img.data), img.width, img.height);
  assert.ok(lido, "o QR tem de ser legível");
  assert.equal(lido!.data, urlConsulta("5000537039", "FT FT3926S9043N/1"));
});

test("QR: a versão 4 da especificação não comporta o endereço (pendência a esclarecer com a AGT)", () => {
  const v = versaoQr(urlConsulta("5000537039", "FT FT3926S9043N/1"));
  assert.ok(v > 4, `precisa da versão ${v}, não da 4`);
  console.log(`   (versão do QR necessária: ${v}, ${17 + 4 * v}x${17 + 4 * v} módulos)`);
});
