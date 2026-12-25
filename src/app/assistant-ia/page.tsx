import { UnavailableModule } from "@/components/common/UnavailableModule";
import { getCurrentUser } from "@/lib/auth";
import { redirect } from "next/navigation";

export default async function AssistantIaPage() {
  const user = await getCurrentUser();
  if (!user) redirect("/login");

  return (
    <UnavailableModule
      title="Assistant IA retiré"
      message="L'assistant IA n'est plus disponible. La prospection et la production restent accessibles depuis le menu."
      href="/prospection"
      hrefLabel="Ouvrir la prospection"
    />
  );
}
