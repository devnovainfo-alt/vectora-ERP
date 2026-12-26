import { Prisma, PrismaClient } from "@prisma/client";
import { filterMissingHrRelations } from "@/lib/hrRelations";

const globalForPrisma = globalThis as unknown as {
  prisma: PrismaClient | undefined;
  prismaProspectProjects?: boolean;
  prismaHrRelations?: boolean;
};

type Relations = Map<string, string>;
const relations = new Map<string, Relations>();
for (const model of Prisma.dmmf.datamodel.models) {
  relations.set(
    model.name,
    new Map(model.fields.filter((f) => f.kind === "object").map((f) => [f.name, f.type]))
  );
}

type MissingClient = {
  project: any;
  clientArgs: any;
  removeId: boolean;
};

function prepareArgs(model: string, args: any): { args: any; relevant: boolean } {
  if (!args || typeof args !== "object") return { args, relevant: false };
  let next = args;
  let relevant = false;
  const fields = relations.get(model);
  if (!fields) return { args, relevant };

  for (const mode of ["select", "include"] as const) {
    const selection = args[mode];
    if (!selection || typeof selection !== "object") continue;
    let changed = selection;
    for (const [key, value] of Object.entries(selection)) {
      if (!value) continue;
      const target = fields.get(key);
      if (!target) continue;
      if (model === "Project" && key === "client") {
        relevant = true;
        if (mode === "select" && !selection.id) {
          if (changed === selection) changed = { ...selection };
          changed.id = true;
        }
      }
      if (typeof value === "object") {
        const nested = prepareArgs(target, value);
        if (nested.relevant) {
          relevant = true;
          if (nested.args !== value) {
            if (changed === selection) changed = { ...selection };
            changed[key] = nested.args;
          }
        }
      }
    }
    if (changed !== selection) {
      if (next === args) next = { ...args };
      next[mode] = changed;
    }
  }
  return { args: next, relevant };
}

function collect(model: string, args: any, result: any, missing: MissingClient[]) {
  if (!args || !result || typeof result !== "object") return;
  if (Array.isArray(result)) {
    for (const item of result) collect(model, args, item, missing);
    return;
  }
  const fields = relations.get(model);
  if (!fields) return;
  const selection = args.select || args.include;
  if (!selection) return;

  if (model === "Project" && selection.client && result.client === null) {
    missing.push({
      project: result,
      clientArgs: selection.client,
      removeId: Boolean(args.select && !args.select.id),
    });
  } else if (model === "Project" && args.select?.client && !args.select.id) {
    delete result.id;
  }

  for (const [key, value] of Object.entries(selection)) {
    const target = fields.get(key);
    if (target && value && typeof value === "object" && result[key]) {
      collect(target, value, result[key], missing);
    }
  }
}

function createPrisma(): PrismaClient {
  const base = new PrismaClient({
    log: process.env.NODE_ENV === "development" ? ["warn", "error"] : ["error"],
  });

  const extended = base.$extends({
    query: {
      $allModels: {
        async $allOperations({ model, operation, args, query }: { model?: string; operation: string; args: any; query: (args: any) => Promise<any> }) {
          if (!model) return query(args);
          args = filterMissingHrRelations(model, operation, args);
          const prepared = prepareArgs(model, args);
          if (!prepared.relevant) return query(args);
          const result = await query(prepared.args);
          const missing: MissingClient[] = [];
          collect(model, args, result, missing);
          if (!missing.length) return result;

          const projectIds = [...new Set(missing.map((m) => m.project.id).filter(Boolean))] as string[];
          const projects = await base.project.findMany({
            where: { id: { in: projectIds } },
            select: { id: true, prospectId: true, name: true },
          });
          const prospectIds = [...new Set(projects.flatMap((p) => (p.prospectId ? [p.prospectId] : [])))];
          const prospects = prospectIds.length
            ? await base.prospect.findMany({ where: { id: { in: prospectIds } } })
            : [];
          const projectMap = new Map(projects.map((p) => [p.id, p]));
          const prospectMap = new Map(prospects.map((p) => [p.id, p]));

          for (const item of missing) {
            const project = projectMap.get(item.project.id);
            if (project?.prospectId) {
              const prospect = prospectMap.get(project.prospectId);
              const contact: Record<string, any> = {
                id: project.prospectId,
                companyName: `${prospect?.companyName || project.name.replace(/^Régie & Tâches — /, "")} (Prospect)`,
                brandName: null,
                contactName: prospect?.contactName || null,
                phone: prospect?.phone || "",
                email: prospect?.email || null,
                facebook: null,
                instagram: null,
                address: prospect?.address || null,
                sector: prospect?.sector || "",
                wilaya: prospect?.wilaya || null,
                status: "NEW",
                offerType: "CUSTOM",
                hasWebsite: false,
                contractStart: null,
                contractEnd: null,
                contractValue: 0,
                monthlyFee: 0,
                notes: null,
                assignedToId: prospect?.assignedToId || null,
                assignedTo: null,
                createdAt: prospect?.createdAt || new Date(0),
                updatedAt: prospect?.updatedAt || new Date(0),
                isProspect: true,
              };
              if (item.clientArgs && typeof item.clientArgs === "object" && item.clientArgs.select) {
                const selected: Record<string, any> = {};
                for (const [key, enabled] of Object.entries(item.clientArgs.select)) {
                  if (enabled) selected[key] = contact[key] ?? null;
                }
                item.project.client = selected;
              } else {
                item.project.client = contact;
              }
            }
            if (item.removeId) delete item.project.id;
          }
          return result;
        },
      },
    },
  });
  return extended as unknown as PrismaClient;
}

export const prisma =
  globalForPrisma.prisma && globalForPrisma.prismaProspectProjects && globalForPrisma.prismaHrRelations
    ? globalForPrisma.prisma
    : createPrisma();

// Toujours réutiliser l'instance sur globalThis pour éviter la saturation du pool de connexions MongoDB sur Vercel
globalForPrisma.prisma = prisma;
globalForPrisma.prismaProspectProjects = true;
globalForPrisma.prismaHrRelations = true;
