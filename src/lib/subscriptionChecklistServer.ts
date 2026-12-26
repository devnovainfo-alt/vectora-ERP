import { createHash, randomUUID } from "node:crypto";
import { prisma } from "@/lib/prisma";
import { loadPackCatalog } from "@/lib/packs-server";
import { getWeeklyPublicationCollaborators } from "@/lib/directionAccess";
import { getTaskAssigneeIds } from "@/lib/taskAssignees";
import {
  buildPublicationWeeks,
  existingPublicationFormat,
  getClientPublicationQuota,
} from "@/lib/weeklyPublications";
import type { ChecklistItem, ChecklistTask, SubscriptionChecklist } from "@/lib/subscriptionChecklist";

const DAY = 86400000;
const LINKS = "ClientSubscriptionChecklist";

type Definition = Omit<ChecklistItem, "task"> & { service: string };

export function algiersDay(date: Date = new Date()) {
  return new Date(date.getTime() + 3600000).toISOString().slice(0, 10);
}

export function validateChecklistMonth(month: string) {
  if (typeof month !== "string" || !/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) {
    throw new Error("Mois invalide.");
  }
  const year = Number(month.slice(0, 4));
  if (year < 2000 || year > 2100) throw new Error("Mois invalide.");
  return month;
}

function normalize(value: string) {
  return value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
}

function hash(value: string) {
  return createHash("sha256").update(value).digest("hex").slice(0, 32);
}

async function command(data: Record<string, any>): Promise<any> {
  const result: any = await prisma.$runCommandRaw(data);
  if (result?.ok === 0 || result?.writeErrors?.length || result?.writeConcernError) {
    throw new Error("Impossible d'enregistrer la checklist.");
  }
  return result;
}

async function find(collection: string, filter: Record<string, any>): Promise<any[]> {
  const rows: any[] = [];
  let result = await command({ find: collection, filter, batchSize: 1000 });
  rows.push(...(result?.cursor?.firstBatch || []));
  while (result?.cursor?.id && String(result.cursor.id?.$numberLong ?? result.cursor.id) !== "0") {
    result = await command({ getMore: result.cursor.id, collection });
    rows.push(...(result.cursor?.nextBatch || []));
  }
  return rows;
}

export async function saveChecklistLinks(clientId: string, links: { key: string; taskId: string }[]) {
  if (!links.length) return;
  for (let i = 0; i < links.length; i += 200) {
    await command({
      update: LINKS,
      updates: links.slice(i, i + 200).map((link) => ({
        q: { _id: `${clientId}:${link.key}` },
        u: { $set: { clientId, key: link.key, taskId: link.taskId } },
        upsert: true,
      })),
    });
  }
}

/** Shares the lock used by the Sunday publication scheduler. */
export async function withChecklistLock<T>(fn: () => Promise<T>): Promise<T> {
  const owner = randomUUID();
  let acquired = false;
  for (let attempt = 0; attempt < 20; attempt++) {
    try {
      await command({
        update: "WeeklyPublicationRuns",
        updates: [{
          q: { _id: "lock", expiresAt: { $lte: Date.now() } },
          u: { $set: { owner, expiresAt: Date.now() + 5 * 60 * 1000 } },
          upsert: true,
        }],
      });
      acquired = true;
      break;
    } catch (error) {
      const locks = await find("WeeklyPublicationRuns", { _id: "lock" });
      if (!locks[0] || Number(locks[0].expiresAt) <= Date.now()) throw error;
      await new Promise((resolve) => setTimeout(resolve, 300));
    }
  }
  if (!acquired) throw new Error("Une synchronisation est en cours. Réessayez dans un instant.");
  try {
    return await fn();
  } finally {
    await command({
      delete: "WeeklyPublicationRuns",
      deletes: [{ q: { _id: "lock", owner }, limit: 1 }],
    }).catch((error) => console.error("Erreur de libération de la checklist :", error));
  }
}

function serviceFrequency(service: string): ChecklistItem["frequency"] {
  const s = normalize(service);
  if (/\/\s*(an|annee)\b|annuel|par an\b/.test(s)) return "yearly";
  if (/\/\s*(mois|semaine)\b|mensuel|hebdomadaire/.test(s)) return "monthly";
  if (/site web|site vitrine|site e-commerce|certification|logo|charte graphique|nom de domaine|couverture d.evenement/.test(s)) {
    return "once";
  }
  return "monthly";
}

function sundayOfMonthWeek(month: string, weekIndex: number) {
  const [year, m] = month.split("-").map(Number);
  for (let day = 1 + weekIndex * 7; day <= 7 + weekIndex * 7; day++) {
    const date = new Date(Date.UTC(year, m - 1, day));
    if (date.getUTCDay() === 0) return date;
  }
  return new Date(Date.UTC(year, m - 1, 1));
}

function isFinancial(title: string) {
  return /recouvrement|reglement|renouvellement|facture|paiement/.test(normalize(title));
}

function serviceMatches(service: string, title: string, exactOnly = false) {
  const s = normalize(service).replace(/^\d+\s+/, "").replace(/\s*\/\s*(mois|an|annee|semaine)\b.*$/, "").trim();
  const t = normalize(title);
  if (!s || isFinancial(title)) return false;
  if (t === s || t.startsWith(`${s} —`) || t.startsWith(`${s} (`)) return true;
  if (exactOnly) return false;

  if (s.includes("shooting")) {
    if (!t.includes("shooting")) return false;
    const kind = s.includes("studio") ? "studio" : s.includes("simple") ? "simple" : /pro/.test(s) ? "pro" : "";
    const titleKind = t.includes("studio") ? "studio" : t.includes("simple") ? "simple" : /shooting.*\bpro\b/.test(t) ? "pro" : "";
    return !kind || !titleKind || kind === titleKind;
  }
  if (s.includes("seo")) return /\bseo\b/.test(t);
  if (s.includes("certification")) return t.includes("certification");
  if (/site web|site vitrine|site e-commerce/.test(s)) return /site web|site vitrine|site e-commerce|creation.*site/.test(t);
  if (s.includes("sponsor")) return t.includes("sponsor");
  return t.includes(s);
}

export async function loadSubscriptionChecklist(clientId: string, month: string) {
  validateChecklistMonth(month);
  const catalog = await loadPackCatalog();
  const client = await prisma.client.findUnique({
    where: { id: clientId },
    include: {
      projects: {
        where: { status: { notIn: ["COMPLETED", "CANCELLED"] } },
        orderBy: { createdAt: "asc" },
        select: { id: true, name: true, managerId: true },
      },
    },
  });
  if (!client) throw new Error("Client introuvable.");

  const pack = catalog[client.offerType];
  const quota = getClientPublicationQuota(client);
  const weeks = buildPublicationWeeks(quota);
  const today = algiersDay();
  const currentMonth = today.slice(0, 7);
  const [year, m] = month.split("-").map(Number);
  const lastDay = new Date(Date.UTC(year, m, 0)).getUTCDate();

  const adjustDate = (date: string) => {
    let result = date;
    if (month === currentMonth && result < today) result = today;
    if (client.contractStart) {
      const start = client.contractStart.toISOString().slice(0, 10);
      if (start.slice(0, 7) === month && result < start) result = start;
    }
    return result;
  };

  const definitions: Definition[] = [];
  const counts = { STATIC_POST: 0, CAROUSEL: 0, REEL_9_16: 0 };
  const labels = { STATIC_POST: "Maquette", CAROUSEL: "Carrousel", REEL_9_16: "Vidéo Reel" };
  const totals = { STATIC_POST: quota.maquettes, CAROUSEL: quota.carousels, REEL_9_16: quota.reels };

  weeks.forEach((formats, weekIndex) => {
    formats.forEach((format, indexInWeek) => {
      const n = ++counts[format];
      const sunday = sundayOfMonthWeek(month, weekIndex);
      const offset = formats.length === 1 ? 0 : Math.round((indexInWeek * 4) / (formats.length - 1));
      let date = new Date(sunday.getTime() + offset * DAY).toISOString().slice(0, 10);
      if (date.slice(0, 7) !== month) date = `${month}-${String(lastDay).padStart(2, "0")}`;
      const voice = format === "REEL_9_16" && n <= quota.voiceOver;
      definitions.push({
        key: `${month}:publication:${format}:${n}`,
        label: `${labels[format]} ${n}/${totals[format]}${voice ? " avec voix off" : ""}`,
        category: "publication",
        frequency: "monthly",
        format,
        weekIndex,
        indexInWeek,
        suggestedDate: adjustDate(date),
        service: "",
      });
    });
  });

  let services: string[] = [];
  const marker = "📋 Devis & Livrables Pack Sur Mesure :";
  const customIndex = client.offerType === "CUSTOM" ? (client.notes || "").indexOf(marker) : -1;
  if (customIndex >= 0) {
    for (const line of (client.notes || "").slice(customIndex + marker.length).split(/\r?\n/)) {
      if (line.includes("💰") || line.includes("💳")) break;
      if (!line.trim().startsWith("•")) continue;
      const text = line.trim().slice(1).trim().replace(/\s+\([^()]*(?:DA|Sur mesure|Inclus|Sur devis|Gestion|Objectif|Design)[^()]*\)\s*$/i, "").trim();
      const periodic = /\/\s*(mois|semaine)\b/i.test(text);
      if (periodic && /reel|carrousel|carousel|maquette|\bpost\b|voix\s*off/i.test(text)) continue;
      services.push(text);
    }
  } else if (client.offerType !== "CUSTOM") {
    services = [...pack.extraFeatures];
  } else {
    services = pack.extraFeatures.filter(
      (f) => !/Prestations et volume à la carte|Montant et mensualité négociés|Services et livrables personnalisés/i.test(f)
    );
  }

  if (client.offerType !== "CUSTOM") {
    if (pack.website === "INCLUDED" && !services.some((s) => /site web|site vitrine/i.test(s))) {
      services.push("Site web pro");
    } else if (client.hasWebsite && pack.website === "OPTIONAL" && !services.some((s) => /site web|site vitrine/i.test(s))) {
      services.push("Site web pro");
    }
  }

  const extraVoice = Math.max(0, quota.voiceOver - quota.reels);
  if (extraVoice) services.push(`${extraVoice} voix off / mois`);
  services = services.filter((s) => s.trim() && !/\b\d+\s*[kKmM]?\s*(de\s+)?vues\b/i.test(s));

  const seen = new Map<string, number>();
  services.forEach((service) => {
    const frequency = serviceFrequency(service);
    const match = service.trim().match(/^(\d+)\s+(.+)$/);
    const quantity = match ? Math.max(1, Math.min(100, Number(match[1]))) : 1;
    const base = normalize(service).replace(/\s+/g, " ").trim();
    const duplicate = seen.get(base) || 0;
    seen.set(base, duplicate + 1);
    const serviceId = hash(duplicate ? `${base}:${duplicate}` : base).slice(0, 12);
    const period = frequency === "monthly" ? month : frequency === "yearly" ? month.slice(0, 4) : "once";

    for (let n = 1; n <= quantity; n++) {
      const index = definitions.filter((d) => d.category === "service").length;
      const day = Math.min(lastDay, 1 + ((index * 3) % 27));
      let date = new Date(Date.UTC(year, m - 1, day));
      while ([5, 6].includes(date.getUTCDay()) && date.getUTCDate() < lastDay) {
        date = new Date(date.getTime() + DAY);
      }
      const label = quantity > 1 && match
        ? `${match[2].charAt(0).toUpperCase()}${match[2].slice(1)} (${n}/${quantity})`
        : service;
      definitions.push({
        key: `${period}:service:${serviceId}:${n}`,
        label,
        category: "service",
        frequency,
        format: null,
        weekIndex: -1,
        indexInWeek: -1,
        suggestedDate: adjustDate(date.toISOString().slice(0, 10)),
        service,
      });
    }
  });

  const [tasks, links, runs, users] = await Promise.all([
    prisma.projectTask.findMany({
      where: { project: { clientId } },
      include: { assignee: { select: { id: true, name: true } } },
      orderBy: [{ dueDate: "asc" }, { createdAt: "asc" }, { id: "asc" }],
    }),
    find(LINKS, { clientId }),
    find("WeeklyPublicationRuns", { clientId }),
    prisma.user.findMany({ select: { id: true, name: true } }),
  ]);

  const taskById = new Map(tasks.map((t) => [t.id, t]));
  const matched = new Map<string, string>();
  const used = new Set<string>();

  for (const link of links) {
    if (taskById.has(link.taskId)) used.add(link.taskId);
  }
  const linkByKey = new Map(links.map((l) => [String(l.key), String(l.taskId)]));
  for (const d of definitions) {
    const id = linkByKey.get(d.key);
    if (id && taskById.has(id)) matched.set(d.key, id);
  }

  // Tasks generated by the Sunday scheduler belong to the month of that Sunday.
  const weeklyTaskMonth = new Map<string, { month: string; format: string; weekIndex: number; index: number }>();
  for (const run of runs) {
    if (!run.plan || !run.week) continue;
    try {
      const plan = JSON.parse(run.plan);
      const weekIndex = Math.floor((Number(String(run.week).slice(8, 10)) - 1) / 7);
      for (const p of plan) {
        let index = -1;
        for (let i = 0; i < 300; i++) {
          if (hash(`weekly-publication:${clientId}:${run.week}:${i}`) === p.id) {
            index = i;
            break;
          }
          if (i >= (weeks[weekIndex]?.length || 0)) break;
        }
        weeklyTaskMonth.set(p.id, { month: String(run.week).slice(0, 7), format: p.format, weekIndex, index });
      }
    } catch {
      console.warn("Programmation hebdomadaire illisible.");
    }
  }

  // Prefer the exact weekly slot, then any free slot of the same format.
  for (const exact of [true, false]) {
    for (const [id, info] of weeklyTaskMonth) {
      if (info.month !== month || used.has(id) || !taskById.has(id)) continue;
      const d = definitions.find(
        (item) =>
          !matched.has(item.key) &&
          item.format === info.format &&
          (!exact || (item.weekIndex === info.weekIndex && item.indexInWeek === info.index))
      );
      if (d) {
        matched.set(d.key, id);
        used.add(id);
      }
    }
  }

  const taskDay = (t: (typeof tasks)[number]) => algiersDay(t.dueDate || t.createdAt);
  const inPeriod = (d: Definition, t: (typeof tasks)[number]) => {
    const weekly = weeklyTaskMonth.get(t.id);
    const day = taskDay(t);
    if (d.frequency === "once") return true;
    if (d.frequency === "yearly") return day.slice(0, 4) === month.slice(0, 4);
    return (weekly?.month || day.slice(0, 7)) === month;
  };
  const candidates = tasks.filter((t) => t.domain !== "COMMERCIAL" && !isFinancial(t.title));

  const match = (predicate: (d: Definition, t: (typeof tasks)[number]) => boolean) => {
    for (const d of definitions) {
      if (matched.has(d.key)) continue;
      const t = candidates.find((task) => !used.has(task.id) && inPeriod(d, task) && predicate(d, task));
      if (t) {
        matched.set(d.key, t.id);
        used.add(t.id);
      }
    }
  };

  match((d, t) => d.category === "service" && serviceMatches(d.service, t.title, true));
  match((d, t) => d.category === "publication" && existingPublicationFormat(t.title) === d.format);
  match((d, t) => d.category === "service" && serviceMatches(d.service, t.title));
  match((d, t) => d.category === "publication" && existingPublicationFormat(t.title) === "GENERIC");

  const userNames = new Map(users.map((u) => [u.id, u.name]));
  const serialize = (t: (typeof tasks)[number]): ChecklistTask => ({
    id: t.id,
    title: t.title,
    status: t.status,
    dueDate: t.dueDate ? algiersDay(t.dueDate) : null,
    assignees: getTaskAssigneeIds(t).flatMap((id) => {
      const name = userNames.get(id);
      return name ? [name] : [];
    }),
  });

  const items: ChecklistItem[] = definitions.map(({ service: _service, ...d }) => {
    const id = matched.get(d.key);
    const task = id ? taskById.get(id) : undefined;
    return { ...d, task: task ? serialize(task) : null };
  });

  const linkedKeys = new Map(links.map((l) => [String(l.taskId), String(l.key)]));
  const otherTasks = tasks
    .filter((t) => {
      if (t.domain === "COMMERCIAL" || isFinancial(t.title)) return false;
      if ([...matched.values()].includes(t.id)) return false;
      const key = linkedKeys.get(t.id);
      if (key && /^\d{4}-\d{2}:/.test(key)) return key.slice(0, 7) === month;
      if (key) return false;
      return (weeklyTaskMonth.get(t.id)?.month || taskDay(t).slice(0, 7)) === month;
    })
    .map(serialize);

  const data: Omit<SubscriptionChecklist, "canEdit"> = {
    clientId,
    month,
    packName: pack.name,
    items,
    otherTasks,
  };
  return { client, data };
}

export async function persistChecklistMatches(clientId: string, items: ChecklistItem[]) {
  await saveChecklistLinks(
    clientId,
    items.flatMap((item) => (item.task ? [{ key: item.key, taskId: item.task.id }] : []))
  );
}

export async function createChecklistTasks(
  state: Awaited<ReturnType<typeof loadSubscriptionChecklist>>,
  entries: { item: ChecklistItem; completed?: boolean; dueDate?: string }[]
) {
  if (!entries.length) return [];
  const { client, data } = state;
  let project = client.projects.find((p) => /^Abonnement/i.test(p.name)) || client.projects[0];
  if (!project) {
    project = await prisma.project.create({
      data: {
        clientId: client.id,
        name: `Abonnement — ${client.companyName}`,
        code: `PRJ-${randomUUID()}`,
        description: "Projet créé pour les publications et les tâches de l'abonnement.",
        status: "IN_PRODUCTION",
      },
      select: { id: true, name: true, managerId: true },
    });
  }

  const collaborators = await getWeeklyPublicationCollaborators();
  const last = await prisma.projectTask.findFirst({
    where: { status: "TODO" },
    orderBy: { orderIndex: "desc" },
    select: { orderIndex: true },
  });
  let order = last?.orderIndex ?? 0;

  const rows = entries.map(({ item, completed, dueDate }, index) => {
    const preferredRole = item.format === "REEL_9_16" ? "VIDEO_EDITOR" : "DESIGNER";
    const manager = collaborators.find((u) => u.id === project!.managerId);
    const specialists = collaborators.filter((u) => u.role === preferredRole);
    const pool = specialists.length ? specialists : collaborators;
    const assignee = manager || pool[index % Math.max(1, pool.length)] || null;
    const prefix =
      item.format === "STATIC_POST" ? "🖼️ " :
      item.format === "CAROUSEL" ? "📑 " :
      item.format === "REEL_9_16" ? "🎬 " : "";
    return {
      id: randomUUID(),
      projectId: project!.id,
      assigneeId: assignee?.id || null,
      additionalAssigneeIds: [] as string[],
      title: `${prefix}${item.label} — ${client.companyName}`,
      description: `${item.category === "publication" ? "Publication" : "Tâche"} de l'abonnement ${data.packName}.\nClient : ${client.companyName}\nPériode : ${
        item.frequency === "monthly" ? data.month : item.frequency === "yearly" ? data.month.slice(0, 4) : "Une seule fois"
      }`,
      status: completed ? ("COMPLETED" as const) : ("TODO" as const),
      priority: "MEDIUM" as const,
      domain: "TECH",
      dueDate: new Date(`${dueDate || item.suggestedDate}T00:00:00.000Z`),
      orderIndex: ++order,
    };
  });

  // Save links first so a retry can recover tasks created before an interruption.
  await saveChecklistLinks(client.id, entries.map((e, i) => ({ key: e.item.key, taskId: rows[i].id })));
  await prisma.projectTask.createMany({ data: rows });
  return rows.map((r) => r.id);
}
