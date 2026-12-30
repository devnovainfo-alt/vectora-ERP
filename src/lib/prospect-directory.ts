import { FollowUpStatus, Prisma, ProspectStatus } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { NON_RELANCE_APPOINTMENT_WHERE } from "@/lib/appointment-filters";
import { isVirginProspect } from "@/lib/utils";

export type ProspectDirectoryList = "prospection" | "base" | "called";
export type ProspectCategory =
  | "ALL"
  | "VIRGIN"
  | "CONTACTED"
  | "INTERESTED"
  | "MEETING"
  | "CONVERTED"
  | "UNREACHED";

export interface ProspectDirectoryQuery {
  list: ProspectDirectoryList;
  search?: string;
  sector?: string;
  wilaya?: string;
  status?: string;
  callStatus?: string;
  commercialId?: string;
  category?: ProspectCategory;
  onlyVirgin?: boolean;
  isGlobalView?: boolean;
  page?: number;
  pageSize?: number | "all";
}

export interface DirectoryUser {
  id: string;
  role: string;
}

const PROSPECT_SELECT = {
  id: true,
  companyName: true,
  contactName: true,
  phone: true,
  email: true,
  sector: true,
  wilaya: true,
  address: true,
  status: true,
  rawState: true,
  prospectionDate: true,
  callStatus: true,
  response: true,
  notes: true,
  createdAt: true,
  assignedToId: true,
  assignedTo: { select: { id: true, name: true, role: true } },
} satisfies Prisma.ProspectSelect;

const EMPTY_CALL_ALIASES = ["", "—", "-", "— Appel —", "NON EFFECTUE", "NON EFFECTUÉ"];

function contains(value: string): Prisma.StringFilter {
  return { contains: value, mode: "insensitive" };
}

function pageBounds(query: ProspectDirectoryQuery) {
  const page = Math.max(1, query.page || 1);
  if (query.pageSize === "all") {
    return { page: 1, skip: 0, take: undefined as number | undefined, pageSize: "all" as const };
  }
  const size = [25, 50, 100, 200].includes(Number(query.pageSize)) ? Number(query.pageSize) : 50;
  return { page, skip: (page - 1) * size, take: size, pageSize: size };
}

function roleScope(user: DirectoryUser, isGlobalView?: boolean): Prisma.ProspectWhereInput {
  const privileged = user.role === "ADMIN" || user.role === "SALES_DIRECTOR";
  if (privileged || isGlobalView) return {};
  return { assignedToId: user.id };
}

function callStatusWhere(
  selected: string | undefined,
  mode: "exact" | "fuzzy"
): Prisma.ProspectWhereInput | null {
  if (!selected) return null;

  if (mode === "exact") {
    if (selected === "— Appel —") {
      return {
        OR: [
          { callStatus: null },
          { callStatus: { isSet: false } },
          { callStatus: { in: EMPTY_CALL_ALIASES } },
        ],
      };
    }
    if (selected === "NON EFFECTUE") {
      return {
        OR: [
          { callStatus: null },
          { callStatus: { isSet: false } },
          { callStatus: { in: ["", "NON EFFECTUE"] } },
        ],
      };
    }
    return { callStatus: selected };
  }

  const raw = selected.toUpperCase();
  if (raw === "— APPEL —" || raw === "NON EFFECTUE") {
    return {
      OR: [
        { callStatus: null },
        { callStatus: { isSet: false } },
        { callStatus: { in: ["", "—", "-", "— Appel —", "— APPEL —", "NON EFFECTUE", "NON EFFECTUÉ"] } },
      ],
    };
  }
  if (raw === "EFFECTUE") {
    return {
      OR: [{ callStatus: contains("EFFECTU") }, { callStatus: { equals: "OK", mode: "insensitive" } }],
    };
  }
  if (raw === "PAS DE REPONSE") {
    return {
      OR: [
        { callStatus: contains("REPEND") },
        { callStatus: contains("REPOND") },
        { callStatus: contains("REPONSE") },
      ],
    };
  }
  if (raw === "INJOIGNABLE") return { callStatus: contains("INJOIGNABLE") };
  if (raw === "OCCUPE") return { callStatus: contains("OCCUP") };
  if (raw === "A RAPPELER") return { callStatus: contains("RAPPEL") };
  if (raw === "PAS DE CONTACT") {
    return {
      OR: [{ callStatus: contains("PAS DE CONTACT") }, { callStatus: contains("A CONTACTER") }],
    };
  }
  return { callStatus: { equals: selected, mode: "insensitive" } };
}

function categoryWhere(category: ProspectCategory | undefined): Prisma.ProspectWhereInput | null {
  if (!category || category === "ALL" || category === "VIRGIN") return null;
  if (category === "CONTACTED") return { status: ProspectStatus.CONTACTED };
  if (category === "INTERESTED") {
    return {
      OR: [
        { status: ProspectStatus.INTERESTED },
        { rawState: "INTERESSE" },
        { rawState: "INTERRESE" },
      ],
    };
  }
  if (category === "MEETING") {
    return {
      OR: [{ status: ProspectStatus.MEETING_SCHEDULED }, { rawState: "RDV PRIS" }],
    };
  }
  if (category === "CONVERTED") return { status: ProspectStatus.CONVERTED };
  return {
    OR: [
      { status: ProspectStatus.NOT_INTERESTED },
      { callStatus: "INJOIGNABLE" },
      { callStatus: "PAS DE REPONSE" },
      { rawState: "PAS INTERESSE" },
    ],
  };
}

function calledWhere(): Prisma.ProspectWhereInput {
  return {
    AND: [
      { status: { not: ProspectStatus.CONVERTED } },
      {
        OR: [
          { rawState: "TRANSFERE_APPELS" },
          { callStatus: "TRANSFERE_APPELS" },
          {
            AND: [
              { callStatus: { not: null } },
              { callStatus: { notIn: ["", "—", "-", "VIERGE", "AUCUN", "NON EFFECTUE", "NON EFFECTUÉ"] } },
            ],
          },
          {
            AND: [
              { rawState: { not: null } },
              { rawState: { notIn: ["", "—", "-", "VIERGE", "AUCUN", "NOUVEAU", "NEW"] } },
            ],
          },
          { AND: [{ response: { not: null } }, { response: { not: "" } }] },
          { AND: [{ notes: { not: null } }, { notes: { not: "" } }] },
        ],
      },
    ],
  };
}

function emptyOrNotTransferred(field: "rawState" | "callStatus"): Prisma.ProspectWhereInput {
  return {
    OR: [
      { [field]: null },
      { [field]: { isSet: false } },
      { [field]: { not: "TRANSFERE_APPELS" } },
    ],
  };
}

function virginQueueWhere(): Prisma.ProspectWhereInput {
  return {
    AND: [
      { status: { not: ProspectStatus.CONVERTED } },
      {
        OR: [
          { source: "RETOUR_PROSPECTION" },
          {
            AND: [
              { source: { not: "APPELS" } },
              emptyOrNotTransferred("rawState"),
              emptyOrNotTransferred("callStatus"),
            ],
          },
        ],
      },
    ],
  };
}

function prospectionSearchWhere(): Prisma.ProspectWhereInput {
  return {
    AND: [
      { status: { not: ProspectStatus.CONVERTED } },
      {
        OR: [
          { source: "RETOUR_PROSPECTION" },
          {
            AND: [
              emptyOrNotTransferred("rawState"),
              emptyOrNotTransferred("callStatus"),
            ],
          },
        ],
      },
    ],
  };
}

async function searchWhere(search: string | undefined): Promise<Prisma.ProspectWhereInput | null> {
  const value = search?.trim();
  if (!value) return null;

  const assignees = await prisma.user.findMany({
    where: { name: contains(value) },
    select: { id: true },
  });

  return {
    OR: [
      { companyName: contains(value) },
      { contactName: contains(value) },
      { phone: { contains: value } },
      { email: contains(value) },
      { notes: contains(value) },
      { response: contains(value) },
      ...(assignees.length > 0 ? [{ assignedToId: { in: assignees.map((user) => user.id) } }] : []),
    ],
  };
}

export async function buildProspectDirectoryWhere(
  user: DirectoryUser,
  query: ProspectDirectoryQuery
): Promise<Prisma.ProspectWhereInput> {
  const and: Prisma.ProspectWhereInput[] = [roleScope(user, query.isGlobalView)];

  if (query.list === "called") and.push(calledWhere());
  if (query.list === "prospection" && query.onlyVirgin) and.push(virginQueueWhere());
  if (query.list === "prospection" && !query.onlyVirgin) and.push(prospectionSearchWhere());

  if (query.sector) and.push({ sector: query.sector });
  if (query.wilaya) and.push({ wilaya: query.wilaya });
  if (query.status && Object.values(ProspectStatus).includes(query.status as ProspectStatus)) {
    and.push({ status: query.status as ProspectStatus });
  }

  if (query.commercialId === "unassigned") and.push({ assignedToId: null });
  else if (query.commercialId) and.push({ assignedToId: query.commercialId });

  const callMode = query.list === "base" ? "fuzzy" : "exact";
  const callFilter = callStatusWhere(query.callStatus, callMode);
  if (callFilter) and.push(callFilter);

  const category = categoryWhere(query.category);
  if (category) and.push(category);

  const search = await searchWhere(query.search);
  if (search) and.push(search);

  return { AND: and };
}

async function scheduledAppointmentIds(prospectIds: string[]) {
  if (prospectIds.length === 0) return new Set<string>();
  const rows = await prisma.appointment.findMany({
    where: {
      prospectId: { in: prospectIds },
      status: "SCHEDULED",
      ...NON_RELANCE_APPOINTMENT_WHERE,
    },
    select: { prospectId: true },
    distinct: ["prospectId"],
  });
  return new Set(rows.map((row) => row.prospectId).filter((id): id is string => Boolean(id)));
}

async function followUpsForProspects(prospectIds: string[]) {
  const followUpMap = new Map<
    string,
    { id: string; scheduledAt: Date; stepNumber: number; notes: string | null; status: string }
  >();
  const followUpCountMap = new Map<string, number>();
  if (prospectIds.length === 0) return { followUpMap, followUpCountMap };

  const rows = await prisma.followUp.findMany({
    where: {
      status: FollowUpStatus.SCHEDULED,
      prospectId: { in: prospectIds },
    },
    orderBy: [{ scheduledAt: "asc" }, { stepNumber: "asc" }],
    select: {
      id: true,
      prospectId: true,
      scheduledAt: true,
      stepNumber: true,
      notes: true,
      status: true,
    },
  });

  for (const row of rows) {
    if (!row.prospectId) continue;
    followUpCountMap.set(row.prospectId, (followUpCountMap.get(row.prospectId) ?? 0) + 1);
    if (!followUpMap.has(row.prospectId)) {
      followUpMap.set(row.prospectId, {
        id: row.id,
        scheduledAt: row.scheduledAt,
        stepNumber: row.stepNumber,
        notes: row.notes,
        status: row.status,
      });
    }
  }

  return { followUpMap, followUpCountMap };
}

type ProspectRow = Prisma.ProspectGetPayload<{ select: typeof PROSPECT_SELECT }>;

function mapDirectoryRow(
  prospect: ProspectRow,
  appointmentIds: Set<string>,
  list: ProspectDirectoryList,
  followUps?: Awaited<ReturnType<typeof followUpsForProspects>>
) {
  const hasAppt =
    appointmentIds.has(prospect.id) ||
    prospect.status === ProspectStatus.MEETING_SCHEDULED ||
    prospect.rawState === "RDV PRIS";

  return {
    ...prospect,
    _count: {
      calls: list === "called" ? 1 : prospect.callStatus === "EFFECTUE" ? 1 : 0,
      appointments: hasAppt ? 1 : 0,
      followUps: followUps?.followUpCountMap.get(prospect.id) ?? 0,
    },
    activeFollowUp: followUps?.followUpMap.get(prospect.id) ?? null,
    appointments: hasAppt
      ? [{ id: "has_appt", startTime: new Date(), title: "RDV", status: "SCHEDULED" }]
      : [],
    calls: [],
  };
}

async function loadRows(ids: string[]) {
  if (ids.length === 0) return [] as ProspectRow[];
  const rows = await prisma.prospect.findMany({
    where: { id: { in: ids } },
    select: PROSPECT_SELECT,
  });
  const byId = new Map(rows.map((row) => [row.id, row]));
  return ids.map((id) => byId.get(id)).filter((row): row is ProspectRow => Boolean(row));
}

export async function queryProspectDirectory(user: DirectoryUser, query: ProspectDirectoryQuery) {
  const where = await buildProspectDirectoryWhere(user, query);
  const bounds = pageBounds(query);
  const orderBy: Prisma.ProspectOrderByWithRelationInput[] =
    query.list === "called"
      ? [{ updatedAt: "desc" }]
      : [{ createdAt: "desc" }, { id: "asc" }];

  let total = 0;
  let rows: ProspectRow[] = [];

  if (query.category === "VIRGIN") {
    const candidates = await prisma.prospect.findMany({
      where,
      select: {
        id: true,
        status: true,
        callStatus: true,
        rawState: true,
        response: true,
        notes: true,
      },
      orderBy,
    });
    const virginIds = candidates.filter((row) => isVirginProspect(row)).map((row) => row.id);
    total = virginIds.length;
    const pageIds =
      bounds.take === undefined ? virginIds : virginIds.slice(bounds.skip, bounds.skip + bounds.take);
    rows = await loadRows(pageIds);
  } else {
    const [count, pageRows] = await Promise.all([
      prisma.prospect.count({ where }),
      prisma.prospect.findMany({
        where,
        select: PROSPECT_SELECT,
        orderBy,
        skip: bounds.skip,
        take: bounds.take,
      }),
    ]);
    total = count;
    rows = pageRows;
  }

  const ids = rows.map((row) => row.id);
  const appointmentIds = await scheduledAppointmentIds(ids);
  const followUps = query.list === "called" ? await followUpsForProspects(ids) : undefined;

  return {
    items: rows.map((row) => mapDirectoryRow(row, appointmentIds, query.list, followUps)),
    total,
    page: bounds.page,
    pageSize: bounds.pageSize,
  };
}

export async function queryProspectAssignmentCounts(
  user: DirectoryUser,
  query: Pick<ProspectDirectoryQuery, "list" | "onlyVirgin" | "isGlobalView">
) {
  const where = await buildProspectDirectoryWhere(user, query);
  const groups = await prisma.prospect.groupBy({
    by: ["assignedToId"],
    where,
    _count: { _all: true },
  });

  const counts: Record<string, number> = {};
  let total = 0;
  for (const group of groups) {
    const count = group._count._all;
    total += count;
    if (group.assignedToId) counts[group.assignedToId] = count;
  }
  return { total, counts };
}

export async function queryBaseProspectCategoryCounts(user: DirectoryUser) {
  const where = await buildProspectDirectoryWhere(user, { list: "base", isGlobalView: true });
  const rows = await prisma.prospect.findMany({
    where,
    select: {
      status: true,
      rawState: true,
      callStatus: true,
      response: true,
      notes: true,
    },
  });

  let virgin = 0;
  let contacted = 0;
  let interested = 0;
  let meeting = 0;
  let converted = 0;
  let unreached = 0;

  for (const row of rows) {
    if (isVirginProspect(row)) virgin++;
    if (row.status === ProspectStatus.CONTACTED) contacted++;
    if (
      row.status === ProspectStatus.INTERESTED ||
      row.rawState === "INTERESSE" ||
      row.rawState === "INTERRESE"
    ) {
      interested++;
    }
    if (row.status === ProspectStatus.MEETING_SCHEDULED || row.rawState === "RDV PRIS") meeting++;
    if (row.status === ProspectStatus.CONVERTED) converted++;
    if (
      row.status === ProspectStatus.NOT_INTERESTED ||
      row.callStatus === "INJOIGNABLE" ||
      row.callStatus === "PAS DE REPONSE" ||
      row.rawState === "PAS INTERESSE"
    ) {
      unreached++;
    }
  }

  return {
    total: rows.length,
    virgin,
    contacted,
    interested,
    meeting,
    converted,
    unreached,
  };
}
