export const TIPO_LABEL: Record<string, string> = {
  orcamento: "Orçamento", proforma: "Proforma", factura: "Factura", factura_recibo: "Factura-recibo",
  nota_credito: "Nota de crédito", nota_debito: "Nota de débito", recibo: "Recibo", guia_remessa: "Guia de remessa",
};
export const TIPOS_NOVOS = ["proforma", "orcamento", "factura", "factura_recibo"];
export const SEM_VALOR_FISCAL = ["proforma", "orcamento"];
export const ESTADO: Record<string, { label: string; cls: string }> = {
  rascunho: { label: "Rascunho", cls: "bg-lavender text-violet-900" },
  emitido: { label: "Emitido", cls: "bg-green-50 text-paid" },
  anulado: { label: "Anulado", cls: "bg-red-50 text-overdue" },
};
export const dataPt = (d: string) => d.split("-").reverse().join("/");

export const METODOS: Record<string, string> = {
  numerario: "Numerário", transferencia: "Transferência", multicaixa: "Multicaixa", referencia: "Referência de pagamento",
};
export const TIPOS_COBRAVEIS = ["factura", "factura_recibo", "nota_debito"];
export const hoje = () => new Date().toISOString().slice(0, 10);
export const r2 = (n: number) => Math.round(n * 100) / 100;

export const FREQUENCIAS: Record<string, string> = {
  mensal: "Todos os meses", trimestral: "A cada 3 meses", semestral: "A cada 6 meses", anual: "Todos os anos",
};

export const ESTADO_PEDIDO: Record<string, { nome: string; cls: string }> = {
  aberto: { nome: "Aberto", cls: "bg-amber-50 text-pending" },
  respondido: { nome: "Respondido", cls: "bg-green-50 text-paid" },
  fechado: { nome: "Fechado", cls: "bg-lavender text-violet-900" },
};

// O que falta receber: total menos o pago e menos o creditado por notas de crédito.
export const calcFalta = (total: number, pago: number, creditado: number) =>
  Math.max(Math.round((total - pago - creditado) * 100) / 100, 0);

export const MOVIMENTO_LABEL: Record<string, string> = {
  entrada: "Entrada", saida: "Saída", ajuste: "Contagem", venda: "Venda", devolucao: "Devolução",
  transferencia_saida: "Transferência (saída)", transferencia_entrada: "Transferência (entrada)",
};
