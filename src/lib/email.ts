export const escHtml = (s: string) =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

export const emailConfigurado = () => !!process.env.RESEND_API_KEY && !!process.env.EMAIL_FROM;

type Envio = {
  para: string; assunto: string; texto: string; html: string; respostaPara?: string | null;
  anexo?: { nome: string; conteudoBase64: string };
};

// Envio através da Resend (https://resend.com). Precisa de RESEND_API_KEY e EMAIL_FROM.
export async function enviarComResend(e: Envio): Promise<{ ok: true } | { erro: string }> {
  try {
    const r = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: `Bearer ${process.env.RESEND_API_KEY}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        from: process.env.EMAIL_FROM, to: [e.para], subject: e.assunto, text: e.texto, html: e.html,
        reply_to: e.respostaPara || undefined,
        attachments: e.anexo ? [{ filename: e.anexo.nome, content: e.anexo.conteudoBase64 }] : undefined,
      }),
      signal: AbortSignal.timeout(25000),
    });
    if (r.ok) return { ok: true };
    const j = (await r.json().catch(() => null)) as { message?: string } | null;
    console.error("Resend:", r.status, j);
    if (r.status === 403 || r.status === 422) {
      return { erro: "O serviço de email recusou o envio. Se ainda está em modo de teste, só pode enviar para o email da sua conta Resend. Para enviar a clientes, verifique o seu domínio na Resend." };
    }
    return { erro: "O serviço de email não aceitou o envio. Tente novamente." };
  } catch (err) {
    console.error("Resend (rede):", err);
    return { erro: "Não foi possível contactar o serviço de email. Tente novamente." };
  }
}
