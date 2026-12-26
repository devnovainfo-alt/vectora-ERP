import { UnavailableModule } from "@/components/common/UnavailableModule";
import { enforceDirectionPage } from "@/lib/directionAccess";

export default async function StocksPage() {
  await enforceDirectionPage("STOCKS");

  return (
    <UnavailableModule
      title="Stocks indisponible"
      message="Le module Stocks n'est plus ouvert dans cette version. Les achats et les fournisseurs restent disponibles."
      href="/achats"
      hrefLabel="Ouvrir Achats & Commandes"
    />
  );
}
