import { UnavailableModule } from "@/components/common/UnavailableModule";
import { enforceDirectionPage } from "@/lib/directionAccess";

export default async function AssistantIaPage() {
  await enforceDirectionPage("ASSISTANT_IA");

  return (
    <UnavailableModule
      title="Assistant IA retiré"
      message="L'assistant IA n'est plus disponible. La prospection et la production restent accessibles depuis le menu."
      href="/prospection"
      hrefLabel="Ouvrir la prospection"
    />
  );
}
