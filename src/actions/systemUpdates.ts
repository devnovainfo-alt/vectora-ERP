"use server";

import { getCurrentUser } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { pullOriginMain, pushPrismaSchema, runGit } from "@/lib/deployRuntime";
import { revalidatePath } from "next/cache";

export interface SystemStatus {
  version: string;
  gitBranch: string;
  gitRemote: string;
  lastCommit: {
    hash: string;
    message: string;
    author: string;
    date: string;
  } | null;
  hasLocalChanges: boolean;
  uncommittedFilesCount: number;
  pendingRemoteCommits: number;
  databaseStatus: "CONNECTED" | "ERROR";
  environment: string;
  uptimeSeconds: number;
  modulesCount: {
    prospects: number;
    clients: number;
    projets: number;
    users: number;
    employees: number;
  };
}

export async function getSystemStatusAction(): Promise<SystemStatus> {
  const user = await getCurrentUser();
  if (!user || (user.role !== "ADMIN" && user.role !== "SALES_DIRECTOR")) {
    throw new Error("Accès réservé aux administrateurs");
  }

  let gitBranch = "main";
  let gitRemote = "https://github.com/Sidodido/ERP-BOOSTERA.git";
  let lastCommit = null;
  let hasLocalChanges = false;
  let uncommittedFilesCount = 0;
  let pendingRemoteCommits = 0;

  try {
    const { stdout: branchOut } = await runGit(["branch", "--show-current"]);
    gitBranch = branchOut.trim() || "main";
  } catch {}

  try {
    const { stdout: remoteOut } = await runGit(["remote", "get-url", "origin"]);
    gitRemote = remoteOut.trim() || gitRemote;
  } catch {}

  try {
    const { stdout: logOut } = await runGit(["log", "-1", "--pretty=format:%h|%s|%an|%ar"]);
    const [hash, message, author, date] = logOut.trim().split("|");
    if (hash) {
      lastCommit = { hash, message, author, date };
    }
  } catch {}

  try {
    const { stdout: statusOut } = await runGit(["status", "--porcelain"]);
    const lines = statusOut.trim().split("\n").filter(Boolean);
    uncommittedFilesCount = lines.length;
    hasLocalChanges = lines.length > 0;
  } catch {}

  try {
    // Quick check if remote has pending commits (non-blocking)
    const { stdout: countOut } = await runGit(["rev-list", "HEAD..origin/main", "--count"]).catch(() => ({ stdout: "0" }));
    pendingRemoteCommits = parseInt(countOut.trim(), 10) || 0;
  } catch {}

  let databaseStatus: "CONNECTED" | "ERROR" = "CONNECTED";
  let modulesCount = { prospects: 0, clients: 0, projets: 0, users: 0, employees: 0 };
  try {
    const [prospects, clients, projets, users, employees] = await Promise.all([
      prisma.prospect.count(),
      prisma.client.count(),
      prisma.project.count(),
      prisma.user.count(),
      prisma.employee.count(),
    ]);
    modulesCount = { prospects, clients, projets, users, employees };
  } catch {
    databaseStatus = "ERROR";
  }

  return {
    version: "v1.2.5 (Édition Pro)",
    gitBranch,
    gitRemote,
    lastCommit,
    hasLocalChanges,
    uncommittedFilesCount,
    pendingRemoteCommits,
    databaseStatus,
    environment: process.env.NODE_ENV || "development",
    uptimeSeconds: Math.floor(process.uptime()),
    modulesCount,
  };
}

export interface DeploymentLog {
  step: string;
  status: "SUCCESS" | "WARNING" | "ERROR";
  message: string;
  output?: string;
}

export async function deploySystemUpdateAction(options: {
  pullFromGit?: boolean;
  syncDatabase?: boolean;
  clearCache?: boolean;
} = { pullFromGit: true, syncDatabase: true, clearCache: true }): Promise<{
  success: boolean;
  logs: DeploymentLog[];
  error?: string;
}> {
  const user = await getCurrentUser();
  if (!user || user.role !== "ADMIN") {
    return {
      success: false,
      logs: [],
      error: "Seul un Administrateur Général peut déployer des mises à jour système.",
    };
  }

  const logs: DeploymentLog[] = [];

  try {
    // Étape 1 : Récupération du code distant GitHub (si demandé)
    if (options.pullFromGit) {
      try {
        const pullOut = await pullOriginMain();
        logs.push({
          step: "Mise à jour du code",
          status: "SUCCESS",
          message: "Code source synchronisé depuis GitHub (origin/main).",
          output: pullOut.stdout.trim(),
        });
      } catch (gitErr: unknown) {
        const message = gitErr instanceof Error ? gitErr.message : "Mise à jour du code impossible.";
        logs.push({
          step: "Mise à jour du code",
          status: "WARNING",
          message: message.slice(0, 220),
        });
      }
    }

    // Étape 2 : Synchronisation du Schéma Prisma (si de nouvelles tables/champs ont été ajoutés)
    if (options.syncDatabase) {
      try {
        const dbPushOut = await pushPrismaSchema();
        logs.push({
          step: "Schéma Base de données",
          status: "SUCCESS",
          message: "La structure de la base de données est à jour.",
          output: dbPushOut.stdout.trim(),
        });
      } catch (dbErr: unknown) {
        const message = dbErr instanceof Error ? dbErr.message : "Synchronisation du schéma impossible.";
        logs.push({
          step: "Schéma Base de données",
          status: "WARNING",
          message: message.slice(0, 220),
        });
      }
    }

    // Étape 3 : Nettoyage et Revalidation du Cache Next.js
    if (options.clearCache) {
      revalidatePath("/", "layout");
      revalidatePath("/prospects");
      revalidatePath("/clients");
      revalidatePath("/projets");
      revalidatePath("/facturation");
      revalidatePath("/abonnements");
      revalidatePath("/equipes");
      revalidatePath("/rh");
      revalidatePath("/agenda");
      revalidatePath("/parametres");
      revalidatePath("/dashboard");

      logs.push({
        step: "Revalidation du Cache",
        status: "SUCCESS",
        message: "Toutes les routes de l'ERP ont été réactualisées en temps réel.",
      });
    }

    return {
      success: true,
      logs,
    };
  } catch (error: any) {
    console.error("Erreur déploiement système :", error);
    return {
      success: false,
      logs,
      error: error.message || "Erreur inconnue lors du déploiement.",
    };
  }
}

export async function checkRemoteUpdatesAction(): Promise<{
  hasUpdates: boolean;
  pendingCount: number;
  commits: string[];
  message: string;
}> {
  const user = await getCurrentUser();
  if (!user) throw new Error("Non authentifié");

  try {
    await runGit(["fetch", "origin", "main"]);
    const { stdout: countOut } = await runGit(["rev-list", "HEAD..origin/main", "--count"]);
    const count = parseInt(countOut.trim(), 10) || 0;

    let commits: string[] = [];
    if (count > 0) {
      const { stdout: listOut } = await runGit(["log", "HEAD..origin/main", "--pretty=format:%h - %s (%an, %ar)", "-n", "10"]);
      commits = listOut.trim().split("\n").filter(Boolean);
    }

    return {
      hasUpdates: count > 0,
      pendingCount: count,
      commits,
      message: count > 0 ? `${count} nouvelle(s) mise(s) à jour disponible(s) sur GitHub.` : "L'ERP est à jour avec la dernière version.",
    };
  } catch (err: any) {
    return {
      hasUpdates: false,
      pendingCount: 0,
      commits: [],
      message: "Vérification effectuée. " + (err.message || ""),
    };
  }
}
