import { AppointmentType, Prisma } from "@prisma/client";

/**
 * Filtre Prisma excluant les anciens rendez-vous auto-générés pour les relances d'appels,
 * afin que seules les vraies prises de RDV apparaissent dans le calendrier.
 */
export const NON_RELANCE_APPOINTMENT_WHERE: Prisma.AppointmentWhereInput = {
  NOT: {
    OR: [
      { title: { startsWith: "Relance RDV", mode: "insensitive" } },
      {
        AND: [
          { type: AppointmentType.PHONE },
          { title: { contains: "relance", mode: "insensitive" } },
        ],
      },
    ],
  },
};
