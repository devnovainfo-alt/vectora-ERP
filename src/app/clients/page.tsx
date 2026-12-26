import React from "react";
import { AppShell } from "@/components/layout/AppShell";
import { getClients } from "@/actions/clients";
import { prisma } from "@/lib/prisma";
import { ClientsClient } from "@/components/clients/ClientsClient";
import { redirect } from "next/navigation";
import { enforceDirectionPage, getDirectionAccess } from "@/lib/directionAccess";

interface ClientsPageProps {
  searchParams?: Promise<{ search?: string; offer?: string; website?: string }>;
}

export default async function ClientsPage({ searchParams }: ClientsPageProps) {
  const user = await enforceDirectionPage("CLIENTS");

  const access = await getDirectionAccess(user.id);
  if (!access.configured && user.role !== "ADMIN" && user.role !== "SALES_DIRECTOR") {
    redirect("/dashboard");
  }

  const resolvedParams = searchParams ? await searchParams : {};
  const clients = await getClients();

  const salesUsers = await prisma.user.findMany({
    where: { isActive: true, role: { in: ["ADMIN", "SALES_DIRECTOR", "SALES_REP"] } },
    select: { id: true, name: true },
    orderBy: { name: "asc" },
  });

  const knownIds = new Set(salesUsers.map((user) => user.id));
  for (const client of clients as Array<{ assignedTo?: { id: string; name: string } | null }>) {
    const assignee = client.assignedTo;
    if (assignee && !knownIds.has(assignee.id)) {
      salesUsers.push({ id: assignee.id, name: assignee.name });
      knownIds.add(assignee.id);
    }
  }
  salesUsers.sort((a, b) => a.name.localeCompare(b.name, "fr"));

  return (
    <AppShell>
      <ClientsClient
        initialClients={clients as any}
        salesUsers={salesUsers}
        userRole={user.role}
        currentUserId={user.id}
        initialSearch={resolvedParams.search || ""}
        initialOffer={
          resolvedParams.offer === "STARTER" ||
          resolvedParams.offer === "SILVER" ||
          resolvedParams.offer === "GOLD" ||
          resolvedParams.offer === "CUSTOM"
            ? resolvedParams.offer
            : undefined
        }
        initialOfferWebsite={resolvedParams.website === "1"}
      />
    </AppShell>
  );
}
