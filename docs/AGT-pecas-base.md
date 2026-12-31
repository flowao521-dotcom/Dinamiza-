# Peças base para a certificação AGT

Estado: **prontas e testadas, mas ainda desligadas da emissão.** Nada disto altera o que o Dinamiza faz hoje.

## O que existe

| Peça | Ficheiro | Estado |
|---|---|---|
| Assinatura JWS RS256 (software e pedidos) | `src/lib/agt/jws.ts` | Testada contra o exemplo oficial da AGT |
| Número do documento (`FT FT6325S2C/7`) | `src/lib/agt/documentNo.ts` | Testado com os exemplos oficiais |
| Endereço e imagem do QR (PNG 350x350, nível M) | `src/lib/agt/qr.ts` | Testado: o QR lê-se de volta |
| Gerador do par de chaves do software | `scripts/gerar-chaves-agt.mjs` | Testado |

Testes: `npm run test:agt` (10 testes).
Chaves: `npm run chaves:agt -- ./pasta-segura` (2048 bits por defeito; admite 3072 e 4096).

## O que a verificação mostrou

- O cabeçalho e o corpo do JWS do software são **idênticos, byte a byte, ao exemplo da AGT**; o tamanho da assinatura (342 caracteres, chave de 2048 bits) também.
- A especificação do QR pede a **versão 4** (33x33 módulos), mas o endereço de consulta com um número de documento normal **só cabe na versão 7** (45x45). A biblioteca usa a menor versão que cabe. **A esclarecer com a AGT** durante a certificação.
- A documentação da AGT indica, para alguns campos, um tamanho de 256 que só faz sentido para chaves de 2048 bits. Por isso o gerador usa 2048 por defeito. **Confirmar com a AGT se aceitam 3072.**
- O logótipo da AGT no centro do QR não está incluído: tem de ser descarregado do portal da AGT (que exige verificação humana).

## O que falta (depende do acesso à AGT)

1. Cliente dos serviços (registar factura, obter estado, solicitar e listar séries, consultar, validar). Precisa do ambiente de homologação.
2. Estrutura exacta do documento no pedido de registo e quais os campos que entram na assinatura de cada factura.
3. Séries atribuídas pela AGT e respectivo controlo de limites.
4. Custódia das chaves privadas dos emissores (cifradas em repouso).
5. Estados do documento (pendente, válido, inválido), fila de envio e modo de contingência.
6. Exportação SAF-T (AO) em XML, conforme o XSD da AGT.
7. QR nos PDF, apenas em documentos já validados pela AGT.

## Regras de segurança

- A chave **privada** nunca vai para o GitHub nem para variáveis de ambiente de pré-visualização. O `.gitignore` ignora `*.pem` e `*.key`.
- Faça cópia de segurança da chave privada e guarde a impressão digital da pública. Se a perder, tem de pedir novo registo à AGT.
