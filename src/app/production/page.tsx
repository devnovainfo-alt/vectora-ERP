import React from "react";
import { AppShell } from "@/components/layout/AppShell";
import { getProductionKanban, getProductionTaskTemplates } from "@/actions/production";
import { ProductionKanbanView } from "@/components/production/ProductionKanbanView";
import { prisma } from "@/lib/prisma";
import { enforceDirectionPage } from "@/lib/directionAccess";
import { catchUpWeeklyPublications } from "@/lib/weeklyPublicationsServer";

export default async function ProductionPage() {
  const user = await enforceDirectionPage("PRODUCTION");
  if (user) await catchUpWeeklyPublications();

  const [data, templates] = await Promise.all([
    getProductionKanban({ domain: "TECH" }),
    getProductionTaskTemplates(),
  ]);

  const projects = await prisma.project.findMany({
    select: {
      id: true,
      name: true,
      code: true,
      client: {
        select: {
          id: true,
          companyName: true,
        },
      },
    },
    orderBy: { createdAt: "desc" },
  });

  const clients = await prisma.client.findMany({
    select: {
      id: true,
      companyName: true,
      brandName: true,
    },
    orderBy: { companyName: "asc" },
  });

  const users = await prisma.user.findMany({
    where: { isActive: true },
    select: {
      id: true,
      name: true,
      role: true,
    },
    orderBy: { name: "asc" },
  });

  return (
    <AppShell>
      <ProductionKanbanView
        initialData={data as any}
        initialTemplates={templates}
        projects={projects.map((project) => ({
          ...project,
          client: project.client || { id: "", companyName: project.name },
        }))}
        clients={clients}
        users={users}
        currentUserId={user?.id}
        currentUserRole={user?.role}
        currentUserName={user?.name}
        domain="TECH"
      />
    </AppShell>
  );
}
