import { redirect } from "next/navigation";
import { CalendarDays, Download, ListTodo, Monitor } from "lucide-react";
import { AppShell } from "@/components/layout/AppShell";
import { getCurrentUser } from "@/lib/auth";

export default async function DesktopWidgetPage() {
  const user = await getCurrentUser();
  if (!user) redirect("/login");

  return (
    <AppShell>
      <div className="max-w-3xl mx-auto space-y-6">
        <div>
          <h1 className="text-2xl font-bold text-neutral-100">Widgets pour Windows</h1>
          <p className="mt-2 text-sm text-neutral-400">
            Consultez votre calendrier, vos tâches du jour, vos rendez-vous et vos rappels commerciaux directement sur votre bureau.
          </p>
        </div>

        <section className="rounded-2xl border border-neutral-800 bg-neutral-900 p-6 space-y-5">
          <div className="flex items-center gap-4">
            <div className="rounded-xl bg-gradient-to-br from-blue-600 to-violet-600 p-3 text-white">
              <CalendarDays className="h-7 w-7" />
            </div>
            <div>
              <h2 className="text-lg font-semibold text-neutral-100">Vectora Agenda</h2>
              <p className="text-sm text-neutral-400">Windows 10 et Windows 11 · Installation sans droits administrateur</p>
            </div>
          </div>

          <p className="text-sm leading-6 text-neutral-300">
            Le widget se synchronise automatiquement avec Vectora ERP toutes les minutes.
            Vous y retrouvez uniquement les éléments autorisés pour votre compte.
            En cas de perte de connexion, les dernières données synchronisées restent consultables.
          </p>

          <a
            href="/api/desktop/download"
            download="Installer-Vectora-Agenda.exe"
            className="inline-flex items-center gap-2 rounded-xl bg-gradient-to-r from-blue-600 to-violet-600 px-5 py-3 text-sm font-semibold text-white hover:opacity-90"
          >
            <Download className="h-4 w-4" />
            Télécharger pour Windows
          </a>
        </section>

        <section id="taches-du-jour" className="rounded-2xl border border-neutral-800 bg-neutral-900 p-6 space-y-5 scroll-mt-24">
          <div className="flex items-center gap-4">
            <div className="rounded-xl bg-gradient-to-br from-teal-600 to-blue-700 p-3 text-white">
              <ListTodo className="h-7 w-7" />
            </div>
            <div>
              <h2 className="text-lg font-semibold text-neutral-100">Vectora Tâches — Tâches du jour</h2>
              <p className="text-sm text-neutral-400">Windows 10 et Windows 11 · Installation sans droits administrateur</p>
            </div>
          </div>

          <p className="text-sm leading-6 text-neutral-300">
            Suivez vos tâches du jour et vos tâches en retard, et cochez celles que vous terminez.
            Vos modifications sont enregistrées dans Vectora ERP.
            Ce widget peut être utilisé seul ou à côté du widget calendrier.
          </p>

          <a
            href="/api/desktop/download?app=tasks"
            download="Installer-Vectora-Taches.exe"
            className="inline-flex items-center gap-2 rounded-xl bg-gradient-to-r from-teal-600 to-blue-700 px-5 py-3 text-sm font-semibold text-white hover:opacity-90"
          >
            <Download className="h-4 w-4" />
            Télécharger le widget des tâches
          </a>
        </section>

        <p className="text-sm text-neutral-400">
          Vous souhaitez installer tout Vectora ERP ?{" "}
          <a href="/application-windows" className="font-semibold text-blue-400 hover:underline">
            Télécharger l&apos;application Windows complète
          </a>
        </p>

        <section className="rounded-2xl border border-neutral-800 bg-neutral-900 p-6">
          <h2 className="flex items-center gap-2 text-lg font-semibold text-neutral-100">
            <Monitor className="h-5 w-5" />
            Installation
          </h2>
          <ol className="mt-4 list-decimal space-y-3 pl-5 text-sm leading-6 text-neutral-300">
            <li>
              Ouvrez le fichier <strong>Installer-Vectora-Agenda.exe</strong> ou <strong>Installer-Vectora-Taches.exe</strong> depuis votre dossier Téléchargements.
            </li>
            <li>Cliquez sur <strong>Installer et ouvrir</strong>.</li>
            <li>Connectez-vous avec votre adresse e-mail et votre mot de passe Vectora ERP.</li>
          </ol>
          <p className="mt-5 text-sm leading-6 text-neutral-400">
            Déplacez le widget en faisant glisser son en-tête. Le bouton <strong>Épingler</strong> le garde au premier plan.
            Le menu <strong>Options</strong> permet de le garder sur le bureau et de le lancer au démarrage de Windows.
          </p>
          <p className="mt-3 text-sm leading-6 text-neutral-400">
            Pour mettre à jour le widget, téléchargez et ouvrez à nouveau l&apos;installateur depuis cette page.
            Pour le désinstaller, utilisez <strong>Options → Désinstaller</strong> ou les applications installées de Windows.
          </p>
        </section>
      </div>
    </AppShell>
  );
}
