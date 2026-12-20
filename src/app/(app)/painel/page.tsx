import Link from "next/link";
const tarefas = [
  { titulo: "Configurar dados fiscais", detalhe: "Necessário antes de emitir a primeira factura.", cor: "bg-violet-500" },
  { titulo: "Facturas por emitir", detalhe: "Nenhum rascunho à espera.", cor: "bg-pending" },
  { titulo: "Facturas vencidas", detalhe: "Nenhuma factura em atraso.", cor: "bg-overdue" },
  { titulo: "IVA a entregar este mês", detalhe: "0,00 Kz recebido de clientes.", cor: "bg-paid" },
];

export default function Painel() {
  return (
    <div className="mx-auto max-w-5xl">
      <header className="mb-8 flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-3xl font-extrabold text-violet-900">O que fazer hoje</h1>
          <p className="mt-1 text-sm text-ink/70">Resumo das tarefas que precisam da sua atenção.</p>
        </div>
        <Link href="/documentos/novo" className="rounded-full bg-violet-500 px-6 py-3 text-sm font-semibold text-white shadow-soft hover:bg-violet-900">
          Novo documento
        </Link>
      </header>

      <ul className="grid gap-4 md:grid-cols-2">
        {tarefas.map((t) => (
          <li key={t.titulo} className="flex gap-4 rounded-3xl border border-line bg-white p-6 shadow-soft">
            <span className={`mt-1.5 size-3 shrink-0 rounded-full ${t.cor}`} aria-hidden />
            <div>
              <h2 className="font-display text-lg font-bold">{t.titulo}</h2>
              <p className="mt-1 text-sm text-ink/70">{t.detalhe}</p>
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}
