import Link from "next/link";
import { getContext } from "@/lib/company";
import { SubmitButton } from "@/components/SubmitButton";
import { sair } from "@/app/entrar/actions";

const groups = [
  { title: "Hoje", items: [{ href: "/painel", label: "Painel" }] },
  { title: "Vender", items: [
    { href: "/venda-rapida", label: "Venda rápida" },
    { href: "/documentos", label: "Documentos" },
    { href: "/avencas", label: "Avenças" },
    { href: "/clientes", label: "Clientes" },
    { href: "/produtos", label: "Produtos e serviços" },
  ]},
  { title: "Dinheiro", items: [
    { href: "/a-receber", label: "A receber" },
    { href: "/a-pagar", label: "A pagar" },
    { href: "/caixa", label: "Fluxo de caixa" },
  ]},
  { title: "Contabilidade", items: [
    { href: "/contabilista", label: "Pedidos do contabilista" },
    { href: "/relatorios", label: "Relatórios" },
  ]},
];

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const { company } = await getContext();
  return (
    <div className="flex min-h-screen">
      <aside className="hidden print:!hidden w-64 shrink-0 flex-col bg-ink p-5 text-white md:flex">
        <div className="mb-8 flex items-center gap-3">
          <span className="grid size-9 place-items-center rounded-xl bg-violet-500 font-display font-extrabold">D</span>
          <span className="font-display text-lg font-bold">Dinamiza</span>
        </div>
        <nav className="flex flex-1 flex-col gap-6 overflow-y-auto">
          {groups.map((g) => (
            <div key={g.title}>
              <p className="mb-2 px-3 text-xs text-white/50">{g.title}</p>
              {g.items.map((i) => (
                <Link key={i.href} href={i.href}
                  className="block rounded-xl px-3 py-2 text-sm text-white/80 hover:bg-white/10 hover:text-white">
                  {i.label}
                </Link>
              ))}
            </div>
          ))}
        </nav>
        <div className="mt-4 border-t border-white/10 pt-4">
          <p className="truncate px-3 text-sm font-semibold">{company.name}</p>
          <p className="px-3 text-xs text-white/50">NIF {company.nif}</p>
          <Link href="/configuracoes" className="mt-2 block rounded-xl px-3 py-2 text-sm text-white/80 hover:bg-white/10">Configurações</Link>
          <form action={sair}>
            <SubmitButton pendingText="A sair…" className="w-full !justify-start rounded-xl px-3 py-2 text-sm text-white/80 hover:bg-white/10">Sair</SubmitButton>
          </form>
        </div>
      </aside>
      <main className="flex-1 bg-lavender/60 p-6 md:p-10 print:bg-white print:p-0">{children}</main>
    </div>
  );
}
