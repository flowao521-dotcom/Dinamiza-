export default function Loading() {
  return (
    <div role="status" className="mx-auto flex max-w-5xl items-center gap-3 pt-10 text-sm text-ink/70">
      <span className="size-5 animate-spin rounded-full border-2 border-violet-500 border-t-transparent" aria-hidden />
      A carregar…
    </div>
  );
}
