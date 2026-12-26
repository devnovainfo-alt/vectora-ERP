import Link from "next/link";
import { CalendarDays, Download, Monitor } from "lucide-react";
import { redirect } from "next/navigation";
import { AppShell } from "@/components/layout/AppShell";
import { getCurrentUser } from "@/lib/auth";

export default async function DesktopApplicationPage() {
  const user = await getCurrentUser();
  if (!user) redirect("/login");

  return (
    <AppShell>
      <div className="max-w-3xl mx-auto space-y-6">
        <div>
          <h1 className="text-2xl font-bold text-neutral-100">Vectora ERP pour Windows</h1>
          <p className="mt-2 text-sm text-neutral-400">
            Utilisez tout votre ERP dans une application installée sur votre ordinateur.
          </p>
        </div>

        <section className="rounded-2xl border border-neutral-800 bg-neutral-900 p-6 space-y-5">
          <div className="flex items-center gap-4">
            <div className="rounded-xl bg-gradient-to-br from-blue-600 to-violet-600 p-3 text-white">
              <Monitor className="h-7 w-7" />
            </div>
            <div>
              <h2 className="text-lg font-semibold text-neutral-100">Application Vectora ERP</h2>
              <p className="text-sm text-neutral-400">Windows 10 et Windows 11 · Installation sans droits administrateur</p>
            </div>
          </div>
          <p className="text-sm leading-6 text-neutral-300">
            Retrouvez vos données, votre compte et vos autorisations. L&apos;application conserve les fichiers
            nécessaires pour accélérer les ouvertures suivantes et reprend les modifications en attente
            lorsque la connexion revient.
          </p>
          <a
            href="/api/desktop/download?app=erp"
            download="Installer-Vectora-ERP.exe"
            className="inline-flex items-center gap-2 rounded-xl bg-gradient-to-r from-blue-600 to-violet-600 px-5 py-3 text-sm font-semibold text-white hover:opacity-90"
          >
            <Download className="h-4 w-4" />
            Télécharger Vectora ERP pour Windows
          </a>
        </section>

        <section className="rounded-2xl border border-neutral-800 bg-neutral-900 p-6">
          <h2 className="text-lg font-semibold text-neutral-100">Installation</h2>
          <ol className="mt-4 list-decimal space-y-3 pl-5 text-sm leading-6 text-neutral-300">
            <li>Ouvrez <strong>Installer-Vectora-ERP.exe</strong> depuis votre dossier Téléchargements.</li>
            <li>Cliquez sur <strong>Installer et ouvrir</strong>.</li>
            <li>Connectez-vous avec votre adresse e-mail et votre mot de passe Vectora ERP.</li>
          </ol>
          <p className="mt-5 text-sm leading-6 text-neutral-400">
            L&apos;application vous prévient lorsqu&apos;une mise à jour est disponible.
            Vous pouvez également la rechercher dans <strong>Options → Rechercher des mises à jour</strong>.
            Pour la désinstaller, utilisez les applications installées de Windows.
          </p>
          <p className="mt-3 text-sm leading-6 text-neutral-400">
            Microsoft Edge WebView2 est requis. Ce composant est généralement déjà installé avec Windows 10 et Windows 11.
          </p>
        </section>

        <section className="rounded-2xl border border-neutral-800 bg-neutral-900 p-6 space-y-3">
          <h2 className="flex items-center gap-2 text-lg font-semibold text-neutral-100">
            <CalendarDays className="h-5 w-5" />
            Widget agenda et tâches inclus
          </h2>
          <p className="text-sm leading-6 text-neutral-300">
            Cliquez sur <strong>Widget agenda et tâches</strong> dans l&apos;application pour afficher votre calendrier,
            vos tâches du jour, vos rendez-vous et vos rappels commerciaux sur le Bureau, avec le même compte.
          </p>
          <Link href="/widget-bureau" className="inline-block text-sm font-semibold text-blue-400 hover:underline">
            Télécharger uniquement le widget agenda et tâches
          </Link>
        </section>
      </div>
    </AppShell>
  );
}
