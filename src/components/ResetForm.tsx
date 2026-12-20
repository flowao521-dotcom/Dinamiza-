"use client";
import { useRef } from "react";

// Formulário que se limpa sozinho depois de guardar com sucesso.
export function ResetForm({
  action, children, className,
}: { action: (fd: FormData) => Promise<void>; children: React.ReactNode; className?: string }) {
  const ref = useRef<HTMLFormElement>(null);
  return (
    <form
      ref={ref}
      className={className}
      action={async (fd) => { await action(fd); ref.current?.reset(); }}
    >
      {children}
    </form>
  );
}
