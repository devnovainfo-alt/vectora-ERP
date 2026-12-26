import { redirect } from "next/navigation";
import { CalendarDays, Download, Monitor, Smartphone } from "lucide-react";
import { AppShell } from "@/components/layout/AppShell";
import { getCurrentUser } from "@/lib/auth";

export default async function DesktopWidgetPage() {
  const user = await getCurrentUser();
  if (!user) redirect("/login");

  return (
    <AppShell>
      <div className="max-w-3xl mx-auto space-y-6">
        <div>
          <h1 className="text-2xl font-bold text-neutral-100">Widget agenda et tâches pour Windows et Android</h1>
          <p className="mt-2 text-sm text-neutral-400">
            Retrouvez votre calendrier et vos tâches du jour dans un seul widget sur votre ordinateur ou votre téléphone.
          </p>
          <nav aria-label="Choisir une plateforme" className="mt-4 flex flex-wrap gap-4 text-sm font-semibold text-blue-400">
            <a href="#taches-du-jour" className="hover:underline">Windows</a>
            <a href="#android" className="hover:underline">Android</a>
          </nav>
        </div>

        <section id="taches-du-jour" className="rounded-2xl border border-neutral-800 bg-neutral-900 p-6 space-y-5 scroll-mt-24">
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
            Passez du calendrier aux tâches du jour avec les deux onglets du widget.
            Consultez vos rendez-vous et vos rappels commerciaux, et cochez les tâches que vous terminez.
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

        <section id="android" className="rounded-2xl border border-neutral-800 bg-neutral-900 p-6 space-y-5 scroll-mt-24">
          <div className="flex items-center gap-4">
            <div className="rounded-xl bg-gradient-to-br from-blue-600 to-violet-600 p-3 text-white">
              <Smartphone className="h-7 w-7" />
            </div>
            <div>
              <h2 className="text-lg font-semibold text-neutral-100">Vectora ERP pour Android</h2>
              <p className="text-sm text-neutral-400">Android 8.0 ou version ultérieure · Fichier APK</p>
            </div>
          </div>

          <p className="text-sm leading-6 text-neutral-300">
            Utilisez Vectora ERP sur votre téléphone et ajoutez le widget de votre calendrier et de vos tâches du jour
            à l&apos;écran d&apos;accueil. Activez les notifications pour recevoir les alertes de votre compte.
          </p>

          <a
            href="/api/mobile/download"
            download="Vectora-ERP.apk"
            className="inline-flex items-center gap-2 rounded-xl bg-gradient-to-r from-blue-600 to-violet-600 px-5 py-3 text-sm font-semibold text-white hover:opacity-90"
          >
            <Download className="h-4 w-4" />
            Télécharger pour Android (APK)
          </a>

          <ol className="list-decimal space-y-3 pl-5 text-sm leading-6 text-neutral-300">
            <li>Ouvrez cette page sur votre téléphone Android et téléchargez <strong>Vectora-ERP.apk</strong>.</li>
            <li>
              Ouvrez le fichier téléchargé. Si Android le demande, autorisez votre navigateur à installer des applications
              provenant de cette source, puis appuyez sur <strong>Installer</strong>.
            </li>
            <li>
              Connectez-vous avec votre compte Vectora ERP. Ouvrez la cloche des notifications, appuyez sur <strong>Activer</strong>
              et autorisez les notifications.
            </li>
            <li>
              Appuyez sur <strong>Mon agenda</strong>, puis sur l&apos;icône du téléphone et sur
              <strong> Ajouter à l&apos;écran d&apos;accueil</strong>. Vous pouvez aussi ajouter <strong>Vectora Agenda</strong> depuis les widgets de votre téléphone.
            </li>
          </ol>
          <p className="text-sm leading-6 text-neutral-400">
            Pour mettre à jour l&apos;application, téléchargez le nouvel APK depuis cette page et installez-le par-dessus la version existante.
          </p>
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
              Ouvrez le fichier <strong>Installer-Vectora-Agenda.exe</strong> depuis votre dossier Téléchargements.
            </li>
            <li>Cliquez sur <strong>Installer et ouvrir</strong>.</li>
            <li>Connectez-vous avec votre adresse e-mail et votre mot de passe Vectora ERP.</li>
          </ol>
          <p className="mt-5 text-sm leading-6 text-neutral-400">
            Déplacez le widget en faisant glisser son en-tête. Le bouton <strong>Épingler</strong> le garde au premier plan.
            Le menu <strong>Options</strong> permet de le garder sur le bureau et de le lancer au démarrage de Windows.
          </p>
          <p className="mt-3 text-sm leading-6 text-neutral-400">
            Pour mettre à jour le widget, téléchargez et ouvrez à nouveau l&apos;installateur depuis cette page. Cette installation remplace les anciens widgets calendrier et tâches du jour par le widget unique.
            Pour le désinstaller, utilisez <strong>Options → Désinstaller</strong> ou les applications installées de Windows.
          </p>
        </section>
      </div>
    </AppShell>
  );
}
