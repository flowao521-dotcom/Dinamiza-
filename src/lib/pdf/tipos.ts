export type PdfData = {
  document: {
    status: string; type: string; full_number: string | null; issue_date: string; due_date: string | null;
    reference: string | null; subtotal: number; tax_total: number; total: number; amount_paid: number; hash: string | null;
    credited?: number; reason?: string | null; related_number?: string | null;
  };
  customer: { name: string; nif: string; address: string | null; phone: string | null; email: string | null };
  company: {
    name: string; nif: string; address: string | null; city: string | null; phone: string | null; email: string | null;
    logo_url: string | null; bank_name: string | null; iban: string | null; footer_note: string | null;
  };
  lines: { description: string; quantity: number; unit_price: number; discount_pct: number; tax_rate: number; line_net: number }[];
};
