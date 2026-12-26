import { UnavailableModule } from "@/components/common/UnavailableModule";
import { enforceDirectionPage } from "@/lib/directionAccess";

export default async function ChatPage() {
  await enforceDirectionPage("CHAT");

  return (
    <UnavailableModule
      title="Chat d'équipe retiré"
      message="Le chat d'équipe n'est plus disponible. Les notifications restent accessibles depuis l'en-tête."
      href="/dashboard"
      hrefLabel="Retour au tableau de bord"
    />
  );
}
