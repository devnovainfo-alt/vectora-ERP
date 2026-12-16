import fs from "fs";
import path from "path";
import { PrismaClient } from "@prisma/client";

const DEFAULT_BACKUP_PATH =
  "C:\\Users\\amatek\\Downloads\\backup-boostera-2026-12-15T23-05-22-307Z.json";

interface TableSpec {
  name: string;
  dateFields: string[];
  floatFields: string[];
  intFields: string[];
  boolFields: string[];
}

const TABLES_IN_ORDER: TableSpec[] = [
  {
    name: "user",
    dateFields: [
      "emailVerifiedAt",
      "emailVerificationTokenExpiresAt",
      "resetPasswordTokenExpiresAt",
      "emailChangeTokenExpiresAt",
      "rejectedAt",
      "approvedAt",
      "lastLoginAt",
      "passwordChangedAt",
      "createdAt",
      "updatedAt",
    ],
    floatFields: [],
    intFields: [],
    boolFields: ["isActive", "emailVerified"],
  },
  {
    name: "commissionRule",
    dateFields: ["createdAt", "updatedAt"],
    floatFields: ["ratePercentage"],
    intFields: [],
    boolFields: ["isActive"],
  },
  {
    name: "productionTaskTemplate",
    dateFields: ["createdAt", "updatedAt"],
    floatFields: ["defaultHours"],
    intFields: ["orderIndex"],
    boolFields: ["isActive"],
  },
  {
    name: "supplier",
    dateFields: ["createdAt", "updatedAt"],
    floatFields: [],
    intFields: [],
    boolFields: [],
  },
  {
    name: "inventoryItem",
    dateFields: ["createdAt", "updatedAt"],
    floatFields: ["unitPrice"],
    intFields: ["quantityInStock", "minThreshold"],
    boolFields: [],
  },
  {
    name: "employee",
    dateFields: ["birthDate", "hireDate", "createdAt", "updatedAt"],
    floatFields: ["baseSalary"],
    intFields: [],
    boolFields: ["isActive"],
  },
  {
    name: "client",
    dateFields: ["contractStart", "contractEnd", "createdAt", "updatedAt"],
    floatFields: ["contractValue", "monthlyFee"],
    intFields: [],
    boolFields: ["hasWebsite"],
  },
  {
    name: "prospect",
    dateFields: ["prospectionDate", "createdAt", "updatedAt"],
    floatFields: [],
    intFields: [],
    boolFields: [],
  },
  {
    name: "project",
    dateFields: ["startDate", "deadline", "createdAt", "updatedAt"],
    floatFields: ["budget"],
    intFields: [],
    boolFields: [],
  },
  {
    name: "projectTask",
    dateFields: ["dueDate", "createdAt", "updatedAt"],
    floatFields: ["timeSpentHours"],
    intFields: [],
    boolFields: [],
  },
  {
    name: "document",
    dateFields: ["createdAt"],
    floatFields: [],
    intFields: ["fileSize"],
    boolFields: [],
  },
  {
    name: "invoice",
    dateFields: ["issueDate", "dueDate", "createdAt", "updatedAt"],
    floatFields: [
      "subtotal",
      "taxRate",
      "taxAmount",
      "total",
      "amountPaid",
      "balanceDue",
    ],
    intFields: [],
    boolFields: [],
  },
  {
    name: "invoiceItem",
    dateFields: [],
    floatFields: ["unitPrice", "total"],
    intFields: ["quantity"],
    boolFields: [],
  },
  {
    name: "payment",
    dateFields: ["paymentDate", "createdAt", "updatedAt"],
    floatFields: ["amount"],
    intFields: [],
    boolFields: [],
  },
  {
    name: "paymentSchedule",
    dateFields: ["dueDate", "createdAt", "updatedAt"],
    floatFields: ["amount"],
    intFields: [],
    boolFields: ["alertSentJ7", "alertSentJ1"],
  },
  {
    name: "sponsorCampaign",
    dateFields: ["startDate", "endDate", "createdAt", "updatedAt"],
    floatFields: ["budget", "amountPaid", "remaining"],
    intFields: ["durationDays"],
    boolFields: [],
  },
  {
    name: "call",
    dateFields: ["calledAt", "createdAt"],
    floatFields: [],
    intFields: ["durationSeconds"],
    boolFields: [],
  },
  {
    name: "appointment",
    dateFields: ["startTime", "endTime", "createdAt", "updatedAt"],
    floatFields: [],
    intFields: ["durationMin"],
    boolFields: [],
  },
  {
    name: "followUp",
    dateFields: ["scheduledAt", "completedAt", "createdAt", "updatedAt"],
    floatFields: [],
    intFields: ["stepNumber"],
    boolFields: [],
  },
  {
    name: "attendance",
    dateFields: ["date", "clockIn", "clockOut", "createdAt"],
    floatFields: [],
    intFields: ["breakMinutes"],
    boolFields: [],
  },
  {
    name: "leaveRequest",
    dateFields: ["startDate", "endDate", "createdAt", "updatedAt"],
    floatFields: [],
    intFields: ["daysCount"],
    boolFields: [],
  },
  {
    name: "commission",
    dateFields: ["earnedDate", "createdAt", "updatedAt"],
    floatFields: ["amount", "rateApplied"],
    intFields: [],
    boolFields: [],
  },
  {
    name: "salaryPayment",
    dateFields: ["paidAt", "createdAt", "updatedAt"],
    floatFields: [
      "baseSalary",
      "primes",
      "commissions",
      "bonuses",
      "deductions",
      "netSalary",
    ],
    intFields: ["month", "year"],
    boolFields: [],
  },
  {
    name: "employeeGoal",
    dateFields: ["createdAt", "updatedAt"],
    floatFields: ["targetValue", "achievedValue"],
    intFields: ["month", "year"],
    boolFields: [],
  },
  {
    name: "performanceReview",
    dateFields: ["reviewDate", "createdAt"],
    floatFields: ["scorePercentage", "commercialScore", "technicalScore"],
    intFields: [],
    boolFields: [],
  },
  {
    name: "purchaseOrder",
    dateFields: ["orderedAt", "createdAt", "updatedAt"],
    floatFields: ["amount"],
    intFields: [],
    boolFields: [],
  },
  {
    name: "expense",
    dateFields: ["date", "createdAt", "updatedAt"],
    floatFields: ["amount"],
    intFields: [],
    boolFields: [],
  },
  {
    name: "toolSubscription",
    dateFields: ["renewalDate", "createdAt", "updatedAt"],
    floatFields: ["monthlyCost"],
    intFields: [],
    boolFields: [],
  },
  {
    name: "asset",
    dateFields: ["purchaseDate", "createdAt", "updatedAt"],
    floatFields: ["price"],
    intFields: [],
    boolFields: [],
  },
  {
    name: "stockMovement",
    dateFields: ["createdAt"],
    floatFields: [],
    intFields: ["quantity"],
    boolFields: [],
  },
  {
    name: "projectCost",
    dateFields: ["date", "createdAt"],
    floatFields: ["amount"],
    intFields: [],
    boolFields: [],
  },
  {
    name: "auditLog",
    dateFields: ["createdAt"],
    floatFields: [],
    intFields: [],
    boolFields: [],
  },
  {
    name: "notification",
    dateFields: ["createdAt"],
    floatFields: [],
    intFields: [],
    boolFields: ["isRead"],
  },
];

function convertRecord(raw: Record<string, any>, spec: TableSpec): Record<string, any> {
  const out: Record<string, any> = { ...raw };

  for (const field of spec.dateFields) {
    if (field in out) {
      const val = out[field];
      if (val === null || val === undefined) {
        out[field] = null;
      } else {
        const d = new Date(val);
        if (isNaN(d.getTime())) {
          throw new Error(`Invalid date value for ${spec.name}.${field} on id=${raw.id}`);
        }
        out[field] = d;
      }
    }
  }

  for (const field of spec.floatFields) {
    if (field in out) {
      const val = out[field];
      if (val === null || val === undefined) {
        out[field] = null;
      } else {
        const num = Number(val);
        if (!Number.isFinite(num)) {
          throw new Error(`Invalid numeric value for ${spec.name}.${field} on id=${raw.id}`);
        }
        out[field] = num;
      }
    }
  }

  for (const field of spec.intFields) {
    if (field in out) {
      const val = out[field];
      if (val === null || val === undefined) {
        out[field] = null;
      } else {
        const num = Math.trunc(Number(val));
        if (!Number.isFinite(num)) {
          throw new Error(`Invalid integer value for ${spec.name}.${field} on id=${raw.id}`);
        }
        out[field] = num;
      }
    }
  }

  for (const field of spec.boolFields) {
    if (field in out && out[field] !== null && out[field] !== undefined) {
      out[field] = Boolean(out[field]);
    }
  }

  return out;
}

function resolveBackupPath(): string {
  const arg = process.argv.find((a) => a.startsWith("--file="));
  if (arg) return path.resolve(arg.slice("--file=".length));
  if (process.env.BACKUP_FILE) return path.resolve(process.env.BACKUP_FILE);
  return DEFAULT_BACKUP_PATH;
}

async function main() {
  if (!process.env.MONGODB_URI) {
    throw new Error("MONGODB_URI is not defined in environment.");
  }

  const backupPath = resolveBackupPath();
  if (!fs.existsSync(backupPath)) {
    throw new Error(`Backup file not found: ${backupPath}`);
  }

  console.log(`Reading backup (read-only): ${backupPath}`);
  const parsed = JSON.parse(fs.readFileSync(backupPath, "utf8"));
  const data = parsed.data as Record<string, Record<string, any>[]>;
  const metadata = parsed.metadata || {};

  if (!data || typeof data !== "object") {
    throw new Error("Invalid backup JSON: missing 'data' object.");
  }

  const backupTables = Object.keys(data);
  const specNames = new Set(TABLES_IN_ORDER.map((t) => t.name));
  const unknownTables = backupTables.filter((t) => !specNames.has(t));
  if (unknownTables.length > 0) {
    throw new Error(`Backup contains unmapped tables: ${unknownTables.join(", ")}`);
  }

  const prisma = new PrismaClient({ log: ["error"] });
  await prisma.$connect();
  console.log("Connected to MongoDB Atlas via Prisma.");

  const summary: Array<{
    table: string;
    expected: number;
    alreadyPresent: number;
    inserted: number;
    failed: number;
    actualInDb: number;
    missingIds: number;
  }> = [];

  const failures: Array<{ table: string; id: string; reason: string }> = [];
  const BATCH_SIZE = 500;

  try {
    for (const spec of TABLES_IN_ORDER) {
      const rawRows = data[spec.name] || [];
      const model = (prisma as any)[spec.name];
      if (!model) {
        throw new Error(`Prisma model '${spec.name}' does not exist.`);
      }

      const existingRows: Array<{ id: string }> = await model.findMany({
        select: { id: true },
      });
      const existingIds = new Set(existingRows.map((r) => r.id));

      const toInsert: Record<string, any>[] = [];
      let alreadyPresent = 0;

      for (const raw of rawRows) {
        if (!raw || typeof raw.id !== "string" || !raw.id) {
          failures.push({
            table: spec.name,
            id: String(raw?.id ?? "UNKNOWN"),
            reason: "Missing or invalid string id",
          });
          continue;
        }
        if (existingIds.has(raw.id)) {
          alreadyPresent++;
          continue;
        }
        toInsert.push(convertRecord(raw, spec));
      }

      let inserted = 0;
      let failed = 0;

      for (let i = 0; i < toInsert.length; i += BATCH_SIZE) {
        const chunk = toInsert.slice(i, i + BATCH_SIZE);
        try {
          const res = await model.createMany({ data: chunk });
          inserted += res.count ?? chunk.length;
        } catch {
          // Fall back to individual inserts for this chunk so errors are pinpointed per record
          for (const rec of chunk) {
            try {
              await model.create({ data: rec });
              inserted++;
            } catch (recErr: any) {
              failed++;
              const msg = String(recErr?.message || "Unknown error").split("\n")[0];
              failures.push({
                table: spec.name,
                id: rec.id,
                reason: msg,
              });
            }
          }
        }
      }

      const postRows: Array<{ id: string }> = await model.findMany({
        select: { id: true },
      });
      const postIds = new Set(postRows.map((r) => r.id));
      let missingIds = 0;
      for (const raw of rawRows) {
        if (raw?.id && !postIds.has(raw.id)) {
          missingIds++;
        }
      }

      const actualInDb = postRows.length;
      summary.push({
        table: spec.name,
        expected: rawRows.length,
        alreadyPresent,
        inserted,
        failed,
        actualInDb,
        missingIds,
      });

      console.log(
        `[${spec.name}] expected=${rawRows.length} | existing=${alreadyPresent} | inserted=${inserted} | failed=${failed} | dbCount=${actualInDb} | missing=${missingIds}`
      );
    }

    const totalExpected = summary.reduce((s, r) => s + r.expected, 0);
    const totalInserted = summary.reduce((s, r) => s + r.inserted, 0);
    const totalExisting = summary.reduce((s, r) => s + r.alreadyPresent, 0);
    const totalInDb = summary.reduce((s, r) => s + r.actualInDb, 0);
    const totalMissing = summary.reduce((s, r) => s + r.missingIds, 0);

    console.log("\n=== MIGRATION VERIFICATION SUMMARY ===");
    console.log(`Metadata totalRecords : ${metadata.totalRecords ?? "N/A"}`);
    console.log(`Backup summed rows    : ${totalExpected}`);
    console.log(`Already present       : ${totalExisting}`);
    console.log(`Inserted this run     : ${totalInserted}`);
    console.log(`Total in MongoDB      : ${totalInDb}`);
    console.log(`Missing records       : ${totalMissing}`);
    console.log(`Recorded errors       : ${failures.length}`);

    if (failures.length > 0) {
      console.error("\n=== ERRORS (first 25) ===");
      for (const f of failures.slice(0, 25)) {
        console.error(`- [${f.table}] id=${f.id}: ${f.reason}`);
      }
      process.exitCode = 1;
    }

    if (totalMissing > 0 || totalInDb !== totalExpected) {
      console.error("Verification mismatch detected between backup and MongoDB!");
      process.exitCode = 1;
    } else {
      console.log("\nALL 33 TABLES AND ALL RECORDS VERIFIED SUCCESSFULLY.");
    }
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((err) => {
  console.error("Migration fatal error:", err?.message || err);
  process.exit(1);
});
