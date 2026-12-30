import { prisma } from "@/lib/prisma";

const SALES_ROLES = ["ADMIN", "SALES_DIRECTOR", "SALES_REP"] as const;

export async function getCommercialFilterUsers() {
  const users = await prisma.user.findMany({
    where: {
      OR: [
        {
          role: { in: [...SALES_ROLES] },
          OR: [
            { isActive: true, status: { notIn: ["ARCHIVED", "REJECTED"] } },
            { assignedProspects: { some: {} } },
            { managedClients: { some: {} } },
            { loggedCalls: { some: {} } },
          ],
        },
        {
          status: "ARCHIVED",
          OR: [
            { assignedProspects: { some: {} } },
            { managedClients: { some: {} } },
            { loggedCalls: { some: {} } },
          ],
        },
      ],
    },
    select: { id: true, name: true, role: true, isActive: true, status: true },
    orderBy: { name: "asc" },
  });

  return users.map((user) => ({
    id: user.id,
    role: user.role,
    name:
      user.status === "ARCHIVED"
        ? `${user.name} (archivé)`
        : !user.isActive || user.status === "SUSPENDED"
          ? `${user.name} (inactif)`
          : user.name,
  }));
}
