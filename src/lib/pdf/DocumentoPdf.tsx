import { Document, Page, View, Text, Image, StyleSheet } from "@react-pdf/renderer";
import type { PdfData } from "./tipos";
import { TIPO_LABEL, SEM_VALOR_FISCAL } from "../docs";
import { kz as kzFmt } from "../format";

const kz = (n: number) => kzFmt(Number(n)).replace(/\u00a0/g, " ");
const data = (d: string) => d.split("-").reverse().join("/");
const VIOLETA = "#4c1d95", CINZA = "#6b6478", LINHA = "#e8e0f5";

const s = StyleSheet.create({
  page: { padding: 36, paddingBottom: 60, fontSize: 9.5, fontFamily: "Helvetica", color: "#0f0a1a" },
  topo: { flexDirection: "row", justifyContent: "space-between", marginBottom: 24 },
  logo: { height: 44, maxWidth: 150, objectFit: "contain", marginBottom: 6 },
  empresa: { fontSize: 14, fontFamily: "Helvetica-Bold", marginBottom: 2 },
  cinza: { color: CINZA },
  titulo: { fontSize: 20, fontFamily: "Helvetica-Bold", color: VIOLETA, textAlign: "right" },
  direita: { textAlign: "right" },
  bloco: { flexDirection: "row", justifyContent: "space-between", marginBottom: 20 },
  rotulo: { color: CINZA, marginBottom: 2 },
  negrito: { fontFamily: "Helvetica-Bold" },
  cab: { flexDirection: "row", borderBottomWidth: 1, borderBottomColor: LINHA, paddingBottom: 5, color: CINZA },
  linha: { flexDirection: "row", borderBottomWidth: 0.5, borderBottomColor: LINHA, paddingVertical: 6 },
  cDesc: { width: "40%" }, cQtd: { width: "8%", textAlign: "right" }, cPreco: { width: "17%", textAlign: "right" },
  cDescP: { width: "9%", textAlign: "right" }, cIva: { width: "9%", textAlign: "right" }, cTotal: { width: "17%", textAlign: "right" },
  totais: { alignSelf: "flex-end", width: 210, marginTop: 14 },
  totalLinha: { flexDirection: "row", justifyContent: "space-between", paddingVertical: 2 },
  totalFinal: { flexDirection: "row", justifyContent: "space-between", borderTopWidth: 1, borderTopColor: LINHA, marginTop: 4, paddingTop: 6, fontSize: 13, fontFamily: "Helvetica-Bold" },
  notas: { marginTop: 24, paddingTop: 10, borderTopWidth: 1, borderTopColor: LINHA, fontSize: 8.5, color: CINZA },
  aviso: { fontFamily: "Helvetica-Bold", color: "#b45309", marginBottom: 3 },
  rodape: { position: "absolute", left: 36, right: 36, bottom: 24, fontSize: 8, color: CINZA, textAlign: "center" },
});

export function DocumentoPdf({ data: d, logo }: { data: PdfData; logo: { data: Buffer; format: "png" | "jpg" } | null }) {
  const doc = d.document, emp = d.company, cli = d.customer;
  const semFiscal = SEM_VALOR_FISCAL.includes(doc.type);
  const rascunho = doc.status === "rascunho";
  return (
    <Document title={`${TIPO_LABEL[doc.type]} ${doc.full_number ?? ""}`.trim()} author={emp.name}>
      <Page size="A4" style={s.page}>
        <View style={s.topo}>
          <View>
            {logo && <Image src={logo} style={s.logo} />}
            <Text style={s.empresa}>{emp.name}</Text>
            <Text style={s.cinza}>NIF {emp.nif}</Text>
            {(emp.address || emp.city) && <Text style={s.cinza}>{[emp.address, emp.city].filter(Boolean).join(", ")}</Text>}
            {(emp.phone || emp.email) && <Text style={s.cinza}>{[emp.phone, emp.email].filter(Boolean).join(" · ")}</Text>}
          </View>
          <View>
            <Text style={s.titulo}>{TIPO_LABEL[doc.type]}</Text>
            <Text style={[s.direita, s.negrito]}>{rascunho ? "Rascunho (sem número)" : doc.full_number}</Text>
          </View>
        </View>

        <View style={s.bloco}>
          <View>
            <Text style={s.rotulo}>Cliente</Text>
            <Text style={s.negrito}>{cli.name}</Text>
            <Text>NIF {cli.nif}</Text>
            {cli.address && <Text>{cli.address}</Text>}
            {(cli.phone || cli.email) && <Text>{[cli.phone, cli.email].filter(Boolean).join(" · ")}</Text>}
          </View>
          <View style={s.direita}>
            <Text><Text style={s.cinza}>Data: </Text>{data(doc.issue_date)}</Text>
            {doc.due_date && <Text><Text style={s.cinza}>Vencimento: </Text>{data(doc.due_date)}</Text>}
            {doc.reference && <Text><Text style={s.cinza}>Ref.: </Text>{doc.reference}</Text>}
          </View>
        </View>

        {doc.type === "nota_credito" && (doc.related_number || doc.reason) && (
          <View style={{ marginBottom: 14 }}>
            {doc.related_number && <Text><Text style={s.cinza}>Documento de origem: </Text>{doc.related_number}</Text>}
            {doc.reason && <Text><Text style={s.cinza}>Motivo: </Text>{doc.reason}</Text>}
          </View>
        )}

        <View style={s.cab}>
          <Text style={s.cDesc}>Descrição</Text><Text style={s.cQtd}>Qtd.</Text><Text style={s.cPreco}>Preço</Text>
          <Text style={s.cDescP}>Desc.</Text><Text style={s.cIva}>IVA</Text><Text style={s.cTotal}>Total</Text>
        </View>
        {d.lines.map((l, i) => (
          <View key={i} style={s.linha} wrap={false}>
            <Text style={s.cDesc}>{l.description}</Text>
            <Text style={s.cQtd}>{Number(l.quantity)}</Text>
            <Text style={s.cPreco}>{kz(l.unit_price)}</Text>
            <Text style={s.cDescP}>{Number(l.discount_pct)}%</Text>
            <Text style={s.cIva}>{Number(l.tax_rate)}%</Text>
            <Text style={[s.cTotal, s.negrito]}>{kz(l.line_net)}</Text>
          </View>
        ))}

        <View style={s.totais} wrap={false}>
          <View style={s.totalLinha}><Text style={s.cinza}>Subtotal</Text><Text>{kz(doc.subtotal)}</Text></View>
          <View style={s.totalLinha}><Text style={s.cinza}>IVA</Text><Text>{kz(doc.tax_total)}</Text></View>
          <View style={s.totalFinal}><Text>Total</Text><Text>{kz(doc.total)}</Text></View>
          {Number(doc.amount_paid) > 0 && (
            <View style={s.totalLinha}><Text style={s.cinza}>Pago</Text><Text>{kz(doc.amount_paid)}</Text></View>
          )}
          {Number(doc.credited ?? 0) > 0 && (
            <View style={s.totalLinha}><Text style={s.cinza}>Creditado</Text><Text>{kz(Number(doc.credited))}</Text></View>
          )}
        </View>

        <View style={s.notas} wrap={false}>
          {semFiscal
            ? <Text>Documento sem valor fiscal.</Text>
            : <Text style={s.aviso}>Documento de demonstração. O Dinamiza ainda não está certificado pela AGT, por isso este documento não tem validade fiscal.</Text>}
          {emp.iban && <Text>Dados bancários: {[emp.bank_name, `IBAN ${emp.iban}`].filter(Boolean).join(" · ")}</Text>}
          {emp.footer_note && <Text>{emp.footer_note}</Text>}
          {doc.hash && <Text>Controlo: {doc.hash.slice(0, 4)}-{doc.hash.slice(10, 14)}-{doc.hash.slice(20, 24)}</Text>}
        </View>

        <Text style={s.rodape} fixed render={({ pageNumber, totalPages }) => `${emp.name} · Página ${pageNumber} de ${totalPages}`} />
      </Page>
    </Document>
  );
}
