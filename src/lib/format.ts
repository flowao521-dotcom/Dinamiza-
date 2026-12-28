export const kz = (n: number) =>
  new Intl.NumberFormat("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })
    .format(n).replace(/,/g, "\u00a0").replace(".", ",") + " Kz";

// Quantidades: até 3 casas decimais, sem zeros à direita.
export const qtd = (n: number) =>
  new Intl.NumberFormat("en-US", { maximumFractionDigits: 3 }).format(n).replace(/,/g, "\u00a0").replace(".", ",");
