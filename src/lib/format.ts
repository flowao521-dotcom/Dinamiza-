export const kz = (n: number) =>
  new Intl.NumberFormat("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })
    .format(n).replace(/,/g, "\u00a0").replace(".", ",") + " Kz";
