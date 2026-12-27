const pdf = ["./node_modules/pdfkit/**/*", "./node_modules/@react-pdf/**/*"];

export default {
  serverExternalPackages: ["@react-pdf/renderer"],
  // O gerador de PDF carrega os tipos de letra por um caminho que o empacotador não detecta.
  // Sem isto, os ficheiros não chegam ao servidor e o PDF falha com erro 500.
  outputFileTracingIncludes: { "/documentos/**": pdf, "/d/**": pdf },
  experimental: { serverActions: { bodySizeLimit: "3mb" } },
};
