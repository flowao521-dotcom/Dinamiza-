# Dinamiza

Facturação e gestão para empresas angolanas. Next.js + Supabase + Vercel.

## Arrancar
1. `npm install`
2. Copie `.env.example` para `.env.local` e preencha as chaves do Supabase.
3. No Supabase (SQL Editor), execute `supabase/migrations/0001_init.sql`.
4. `npm run dev`

## Deploy
Ligue o repositório GitHub à Vercel e defina as duas variáveis de ambiente.

## Aviso fiscal
Sem certificação da AGT, o sistema não deve emitir documentos fiscalmente válidos.
O hash actual é provisório; a assinatura RSA e o envio à AGT chegam na Fase 3.
