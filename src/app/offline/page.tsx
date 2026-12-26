export default function OfflinePage() {
  return (
    <main className="min-h-screen flex items-center justify-center p-6 bg-neutral-950 text-neutral-100">
      <div className="max-w-md w-full rounded-2xl border border-neutral-800 bg-neutral-900 p-6 space-y-3">
        <p className="text-xs font-bold uppercase tracking-wider text-amber-400">Hors connexion</p>
        <h1 className="text-xl font-extrabold">Vectora reste disponible</h1>
        <p className="text-sm text-neutral-400">
          Cette page n&apos;a pas encore été ouverte sur cet appareil. Revenez à une page déjà consultée, puis reconnectez-vous pour mettre à jour la base de données.
        </p>
        <a href="/dashboard" className="inline-flex text-sm font-semibold text-cyan-400 hover:text-cyan-300">
          Réessayer le tableau de bord
        </a>
      </div>
    </main>
  );
}
