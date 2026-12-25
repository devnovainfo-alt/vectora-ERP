import { UnavailableModule } from "@/components/common/UnavailableModule";
import { getCurrentUser } from "@/lib/auth";
import { redirect } from "next/navigation";

export default async function StocksPage() {
  const user = await getCurrentUser();
  if (!user) redirect("/login");

  return (
    <UnavailableModule
      title="Stocks indisponible"
      message="Le module Stocks n'est plus ouvert dans cette version. Les achats et les fournisseurs restent disponibles."
      href="/achats"
      hrefLabel="Ouvrir Achats & Commandes"
    />
  );
}
