const pad = (n: number) => String(n).padStart(2, "0");
const f = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const valida = (s?: string) => !!s && /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(s));

export function periodo(sp: { de?: string; ate?: string }) {
  const h = new Date(), a = h.getFullYear(), m = h.getMonth();
  const presets = [
    { nome: "Este mês", de: f(new Date(a, m, 1)), ate: f(new Date(a, m + 1, 0)) },
    { nome: "Mês passado", de: f(new Date(a, m - 1, 1)), ate: f(new Date(a, m, 0)) },
    { nome: "Últimos 3 meses", de: f(new Date(a, m - 2, 1)), ate: f(new Date(a, m + 1, 0)) },
    { nome: "Este ano", de: f(new Date(a, 0, 1)), ate: f(new Date(a, 11, 31)) },
  ];
  let { de, ate } = presets[0];
  if (valida(sp.de) && valida(sp.ate) && sp.de! <= sp.ate!) { de = sp.de!; ate = sp.ate!; }
  return { de, ate, presets };
}
