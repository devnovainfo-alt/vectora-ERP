export default function ParametresLoading() {
  return (
    <div className="space-y-4 animate-pulse" aria-busy="true" aria-live="polite">
      <div className="h-8 w-64 rounded-lg bg-neutral-800/70" />
      <div className="h-4 w-96 max-w-full rounded bg-neutral-800/50" />
      <div className="h-48 rounded-2xl bg-neutral-900/70 border border-neutral-800" />
      <p className="text-sm text-neutral-400">Chargement des paramètres…</p>
    </div>
  );
}
