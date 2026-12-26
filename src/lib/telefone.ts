// Devolve o número em formato internacional (só dígitos) ou null se não for válido.
export function normalizarTelefone(v: string): string | null {
  const d = v.replace(/\D/g, "");
  if (d.length === 9 && d.startsWith("9")) return "244" + d;      // telemóvel angolano
  if (d.length === 12 && d.startsWith("244")) return d;
  if (d.length >= 10 && d.length <= 15) return d;                  // outro número internacional
  return null;
}
