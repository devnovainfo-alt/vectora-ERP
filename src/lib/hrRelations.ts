import { Prisma } from "@prisma/client";

const models = new Map(
  Prisma.dmmf.datamodel.models.map((model) => [
    model.name,
    new Map(model.fields.filter((field) => field.kind === "object").map((field) => [field.name, field])),
  ])
);

const hrModels = new Set([
  "Employee",
  "Attendance",
  "LeaveRequest",
  "SalaryPayment",
  "Commission",
  "EmployeeGoal",
  "PerformanceReview",
]);

function addConditions(where: any, conditions: any[]) {
  if (!conditions.length) return where;
  if (!where) return conditions.length === 1 ? conditions[0] : { AND: conditions };
  const existing = where.AND;
  return {
    ...where,
    AND: [...(existing ? (Array.isArray(existing) ? existing : [existing]) : []), ...conditions],
  };
}

function inspect(model: string, args: any, depth = 0): { args: any; conditions: any[] } {
  if (!args || typeof args !== "object" || depth > 10) return { args, conditions: [] };
  let next = args;
  const conditions: any[] = [];

  for (const mode of ["include", "select"] as const) {
    const selection = args[mode];
    if (!selection || typeof selection !== "object") continue;
    let changed = selection;

    for (const [key, value] of Object.entries(selection)) {
      if (!value) continue;
      const field = models.get(model)?.get(key);
      if (!field) continue;

      const child = typeof value === "object"
        ? inspect(field.type, value, depth + 1)
        : { args: value, conditions: [] as any[] };
      let childArgs: any = child.args;

      const requiredHr =
        hrModels.has(model) &&
        !field.isList &&
        field.isRequired &&
        (field.relationFromFields?.length ?? 0) > 0 &&
        (field.type === "User" || field.type === "Employee");

      if (requiredHr) {
        conditions.push({ [key]: { is: { id: { not: "" } } } });
        for (const condition of child.conditions) {
          conditions.push({ [key]: { is: condition } });
        }
      } else if (child.conditions.length) {
        if (field.isList) {
          const object = typeof childArgs === "object" ? childArgs : {};
          childArgs = { ...object, where: addConditions(object.where, child.conditions) };
        } else {
          const filter = child.conditions.length === 1 ? child.conditions[0] : { AND: child.conditions };
          conditions.push(
            field.isRequired
              ? { [key]: { is: filter } }
              : { OR: [{ [key]: { is: null } }, { [key]: { is: filter } }] }
          );
        }
      }

      if (childArgs !== value) {
        if (changed === selection) changed = { ...selection };
        changed[key] = childArgs;
      }
    }

    if (changed !== selection) {
      if (next === args) next = { ...args };
      next[mode] = changed;
    }
  }

  return { args: next, conditions };
}

const readOperations = new Set([
  "findMany",
  "findFirst",
  "findFirstOrThrow",
  "findUnique",
  "findUniqueOrThrow",
]);

// MongoDB can retain HR records after a related user or employee is removed.
// Exclude those records from joined reads while preserving the stored history.
export function filterMissingHrRelations(model: string, operation: string, args: any) {
  if (!readOperations.has(operation) || !args) return args;
  const result = inspect(model, args);
  if (!result.conditions.length) return result.args;
  return { ...result.args, where: addConditions(result.args.where, result.conditions) };
}
