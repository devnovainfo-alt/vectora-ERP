import React from "react";
import { AppShell } from "@/components/layout/AppShell";
import { getClientDetail } from "@/actions/clients";
import { ClientDetailView } from "@/components/clients/ClientDetailView";
import { prisma } from "@/lib/prisma";
import { notFound, redirect } from "next/navigation";
import { enforceDirectionPage } from "@/lib/directionAccess";

interface PageProps {
  params: Promise<{ id: string }>;
}

export default async function ClientDetailPage({ params }: PageProps) {
  const user = await enforceDirectionPage("CLIENTS");

  // Section réservée exclusivement aux administrateurs
  if (user.role !== "ADMIN" && user.role !== "SALES_DIRECTOR") {
    redirect("/dashboard");
  }

  const { id } = await params;
  const client = await getClientDetail(id);

  if (!client) {
    notFound();
  }

  const salesUsers = await prisma.user.findMany({
    where: { isActive: true },
    select: { id: true, name: true, role: true },
    orderBy: { name: "asc" },
  });

  return (
    <AppShell>
      <ClientDetailView
        client={client}
        salesUsers={salesUsers}
        currentUserRole={user.role}
      />
    </AppShell>
  );
}
