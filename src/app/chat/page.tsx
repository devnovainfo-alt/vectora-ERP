import { UnavailableModule } from "@/components/common/UnavailableModule";
import { getCurrentUser } from "@/lib/auth";
import { redirect } from "next/navigation";

export default async function ChatPage() {
  const user = await getCurrentUser();
  if (!user) redirect("/login");

  return (
    <UnavailableModule
      title="Chat d'équipe retiré"
      message="Le chat d'équipe n'est plus disponible. Les notifications restent accessibles depuis l'en-tête."
      href="/dashboard"
      hrefLabel="Retour au tableau de bord"
    />
  );
}
