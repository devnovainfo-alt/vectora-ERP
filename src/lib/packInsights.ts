import { OfferType } from "@prisma/client";
import { WEEKLY_QUOTAS_BY_OFFER } from "@/lib/aiContentGenerator";
import { CUSTOM_OFFER_PRICING, OFFER_DETAILS } from "@/lib/constants";

export interface PackTaskSnapshot {
  status: string;
  dueDate?: string | Date | null;
  createdAt?: string | Date | null;
  assignee?: { name: string; role?: string } | null;
}

const PACK_STRATEGIES: Record<OfferType, { title: string; actions: string[] }> = {
  STARTER: {
    title: "Présence régulière et confiance locale",
    actions: [
      "1 publication par semaine pour rester visible sans disperser la production.",
      "Carrousels conseils et maquettes offre pour installer la crédibilité.",
      "Site web et fiche Google comme point de contact principal.",
    ],
  },
  SILVER: {
    title: "Visibilité et prise de contact",
    actions: [
      "2 publications par semaine, dont des Reels pour élargir la portée.",
      "Voix off pour expliquer l'offre en quelques secondes.",
      "Appels à l'action WhatsApp et prise de rendez-vous sur chaque contenu.",
    ],
  },
  GOLD: {
    title: "Présence forte et conversion",
    actions: [
      "3 publications par semaine avec Reels, carrousels et preuves clients.",
      "Deux voix off par mois pour les offres et les témoignages.",
      "Campagnes sponsorisées sur les vidéos pro pour accélérer les demandes.",
    ],
  },
  CUSTOM: {
    title: "Stratégie ajustée au contrat",
    actions: [
      "Caler le rythme de publication sur le volume négocié.",
      "Choisir les formats selon l'objectif du client : notoriété, demandes ou ventes.",
      "Revoir la stratégie chaque mois avec le commercial et le technicien.",
    ],
  },
};

function sectorStrategy(sector: string | null | undefined) {
  const value = (sector || "").toLowerCase();
  if (value.includes("médic") || value.includes("medic") || value.includes("cabinet")) {
    return "Cabinet médical : rassurer, expliquer les soins et faciliter la prise de rendez-vous.";
  }
  if (value.includes("voyage") || value.includes("hôtel") || value.includes("hotel")) {
    return "Voyage et hôtellerie : montrer l'expérience, les disponibilités et un appel à réserver.";
  }
  if (value.includes("restau")) {
    return "Restaurant : plats signatures, ambiance et réservation rapide.";
  }
  if (value.includes("beaut") || value.includes("coiff")) {
    return "Beauté : avant/après, avis clientes et prise de rendez-vous.";
  }
  if (value.includes("immob")) {
    return "Immobilier : biens, quartier et contact direct pour une visite.";
  }
  return "Adapter les sujets au secteur, à la ville et à l'offre du moment.";
}

export function packMonthlyPrice(offer: OfferType) {
  return OFFER_DETAILS[offer]?.monthlyPrice || 0;
}

export function technicianDeliverableValue(offer: OfferType) {
  const deliverables = (WEEKLY_QUOTAS_BY_OFFER[offer] || WEEKLY_QUOTAS_BY_OFFER.STARTER).deliverables;
  return (
    deliverables.carousels * CUSTOM_OFFER_PRICING.CARROUSEL +
    deliverables.maquettes * CUSTOM_OFFER_PRICING.MAQUETTE +
    deliverables.reels * CUSTOM_OFFER_PRICING.VIDEO_REEL +
    deliverables.voiceOver * CUSTOM_OFFER_PRICING.VOICE_OVER
  );
}

export function technicianDeliverableCount(offer: OfferType) {
  const deliverables = (WEEKLY_QUOTAS_BY_OFFER[offer] || WEEKLY_QUOTAS_BY_OFFER.STARTER).deliverables;
  return deliverables.carousels + deliverables.maquettes + deliverables.reels + deliverables.voiceOver;
}

export function marketingStrategy(offer: OfferType, sector?: string | null) {
  const pack = PACK_STRATEGIES[offer] || PACK_STRATEGIES.STARTER;
  return {
    title: pack.title,
    sectorLine: sectorStrategy(sector),
    actions: pack.actions,
  };
}

export function monthProduction(tasks: PackTaskSnapshot[], monthlyQuota: number, now = new Date()) {
  const monthTasks = tasks.filter((task) => {
    const raw = task.dueDate || task.createdAt;
    if (!raw) return false;
    const date = new Date(raw);
    return date.getMonth() === now.getMonth() && date.getFullYear() === now.getFullYear();
  });
  const done = monthTasks.filter((task) => task.status === "COMPLETED" || task.status === "VALIDATED").length;
  const technicians = Array.from(
    new Set(monthTasks.map((task) => task.assignee?.name).filter((name): name is string => Boolean(name)))
  );
  return {
    done,
    open: monthTasks.length - done,
    total: monthTasks.length,
    quota: monthlyQuota,
    technicians,
  };
}
