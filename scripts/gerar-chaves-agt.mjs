#!/usr/bin/env node
// Gera o par de chaves RSA do software (para a assinatura JWS RS256 e para o registo na AGT).
//
//   node scripts/gerar-chaves-agt.mjs                  -> chaves de 2048 bits na pasta actual
//   node scripts/gerar-chaves-agt.mjs ./segredo 3072   -> pasta e tamanho à escolha
//
// A chave PRIVADA nunca deve ir para o GitHub nem para a Vercel por engano. Guarde-a num sítio seguro,
// com cópia de segurança. A chave PÚBLICA é a que se entrega à AGT no registo do software.
import { generateKeyPairSync, createHash, createPublicKey } from "node:crypto";
import { writeFileSync, existsSync, mkdirSync } from "node:fs";
import { join, resolve } from "node:path";

const pasta = resolve(process.argv[2] ?? ".");
const bits = Number(process.argv[3] ?? 2048);
if (![2048, 3072, 4096].includes(bits)) { console.error("O tamanho deve ser 2048, 3072 ou 4096."); process.exit(1); }

mkdirSync(pasta, { recursive: true });
const privada = join(pasta, "dinamiza-chave-privada.pem");
const publica = join(pasta, "dinamiza-chave-publica.pem");
if (existsSync(privada) || existsSync(publica)) {
  console.error("Já existem chaves nessa pasta. Não vou substituí-las, para não perder as que a AGT já conhece.");
  process.exit(1);
}

const { privateKey, publicKey } = generateKeyPairSync("rsa", {
  modulusLength: bits,
  publicKeyEncoding: { type: "spki", format: "pem" },
  privateKeyEncoding: { type: "pkcs8", format: "pem" },
});
writeFileSync(privada, privateKey, { mode: 0o600 });
writeFileSync(publica, publicKey, { mode: 0o644 });

const der = createPublicKey(publicKey).export({ type: "spki", format: "der" });
const impressao = createHash("sha256").update(der).digest("hex").match(/.{2}/g).join(":");
console.log(`Chaves RSA de ${bits} bits criadas em ${pasta}`);
console.log(`  privada (SEGREDO): ${privada}`);
console.log(`  pública (para a AGT): ${publica}`);
console.log(`Impressão digital SHA-256 da chave pública (guarde-a no seu registo):\n  ${impressao}`);
