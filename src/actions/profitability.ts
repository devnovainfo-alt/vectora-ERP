"use server";

import { prisma } from "@/lib/prisma";
import { getCurrentUser } from "@/lib/auth";
import { OfferType, PaymentStatus } from "@prisma/client";
import { revalidatePath } from "next/cache";

export type ProfitabilityHealth = "EXCELLENT" | "MEDIUM" | "AT_RISK" | "NO_COLLECTIONS";

function healthFrom(revenue: number, costs: number, marginPercentage: number): ProfitabilityHealth {
  if (revenue <= 0 && costs <= 0) return "NO_COLLECTIONS";
  if (revenue <= 0 && costs > 0) return "AT_RISK";
  if (marginPercentage >= 35) return "EXCELLENT";
  if (marginPercentage >= 20) return "MEDIUM";
  return "AT_RISK";
}

export async function getProfitabilityMetricsAction() {
  const user = await getCurrentUser();
  if (!user) throw new Error("Non authentifié");

  const clients = await prisma.client.findMany({
    include: {
      payments: {
        where: { status: PaymentStatus.COMPLETED },
        select: { amount: true },
      },
      projects: {
        include: {
          costs: { orderBy: { date: "desc" } },
          purchaseOrders: {
            where: { status: { not: "REQUESTED" } },
            select: { amount: true },
          },
        },
      },
    },
    orderBy: { companyName: "asc" },
  });

  let totalAgencyRevenue = 0;
  let totalAgencyCosts = 0;
  let totalMrr = 0;

  const packStats: Record<OfferType, { revenue: number; costs: number; count: number; mrr: number }> = {
    STARTER: { revenue: 0, costs: 0, count: 0, mrr: 0 },
    SILVER: { revenue: 0, costs: 0, count: 0, mrr: 0 },
    GOLD: { revenue: 0, costs: 0, count: 0, mrr: 0 },
    CUSTOM: { revenue: 0, costs: 0, count: 0, mrr: 0 },
  };

  const projectMetrics = clients.map((client) => {
    const revenue = client.payments.reduce((sum, payment) => sum + Number(payment.amount), 0);
    const monthlyFee = Number(client.monthlyFee || 0);
    const costsList = client.projects.flatMap((project) =>
      project.costs.map((cost) => ({
        id: cost.id,
        costType: cost.costType,
        amount: Number(cost.amount),
        description: cost.description,
      }))
    );
    const directCosts = costsList.reduce((sum, cost) => sum + cost.amount, 0);
    const orderCosts = client.projects.reduce(
      (sum, project) => sum + project.purchaseOrders.reduce((inner, order) => inner + Number(order.amount), 0),
      0
    );
    const totalCosts = directCosts + orderCosts;
    const netMargin = revenue - totalCosts;
    const marginPercentage = revenue > 0 ? Math.round((netMargin / revenue) * 100) : 0;
    const health = healthFrom(revenue, totalCosts, marginPercentage);
    const firstProject = client.projects[0];

    totalAgencyRevenue += revenue;
    totalAgencyCosts += totalCosts;
    if (client.status === "ACTIVE" || client.status === "IN_PREPARATION") {
      totalMrr += monthlyFee;
    }

    const pack = client.offerType || OfferType.CUSTOM;
    if (packStats[pack]) {
      packStats[pack].revenue += revenue;
      packStats[pack].costs += totalCosts;
      packStats[pack].count++;
      packStats[pack].mrr += monthlyFee;
    }

    return {
      id: client.id,
      projectId: firstProject?.id || null,
      name: client.companyName,
      code: firstProject?.code || client.offerType,
      clientName: client.companyName,
      offerType: client.offerType,
      monthlyFee,
      revenue,
      costs: totalCosts,
      directCosts,
      orderCosts,
      netMargin,
      marginPercentage,
      health,
      status: client.status,
      costsList,
    };
  });

  const agencyNetMargin = totalAgencyRevenue - totalAgencyCosts;
  const agencyMarginPercentage =
    totalAgencyRevenue > 0 ? Math.round((agencyNetMargin / totalAgencyRevenue) * 100) : 0;

  const packSummary = Object.entries(packStats).map(([pack, stats]) => {
    const margin = stats.revenue - stats.costs;
    const marginPct = stats.revenue > 0 ? Math.round((margin / stats.revenue) * 100) : 0;
    return {
      pack: pack as OfferType,
      count: stats.count,
      revenue: stats.revenue,
      costs: stats.costs,
      netMargin: margin,
      marginPercentage: marginPct,
      mrr: stats.mrr,
    };
  });

  return {
    kpis: {
      totalAgencyRevenue,
      totalAgencyCosts,
      agencyNetMargin,
      agencyMarginPercentage,
      totalMrr,
      totalProjects: projectMetrics.length,
      profitableProjectsCount: projectMetrics.filter((item) => item.health === "EXCELLENT").length,
      atRiskProjectsCount: projectMetrics.filter((item) => item.health === "AT_RISK").length,
    },
    projects: projectMetrics,
    packSummary,
  };
}

export async function addProjectCostAction(data: {
  projectId: string;
  costType: string;
  amount: number;
  description: string;
}) {
  const user = await getCurrentUser();
  if (!user) throw new Error("Non authentifié");

  const cost = await prisma.projectCost.create({
    data: {
      projectId: data.projectId,
      costType: data.costType,
      amount: Number(data.amount),
      description: data.description.trim(),
    },
  });

  revalidatePath("/rentabilite");
  return { success: true, costId: cost.id };
}
