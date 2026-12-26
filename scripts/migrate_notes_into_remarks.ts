import { PrismaClient } from "@prisma/client";
import { mergeLegacyFieldsIntoRemarks } from "../src/lib/remarks";

const prisma = new PrismaClient();

async function main() {
  const prospects = await prisma.prospect.findMany({
    select: {
      id: true,
      notes: true,
      response: true,
      followUps: { select: { notes: true } },
    },
  });

  let prospectsUpdated = 0;
  for (const prospect of prospects) {
    let notes = prospect.notes;
    notes = mergeLegacyFieldsIntoRemarks(notes, prospect.response);
    for (const followUp of prospect.followUps) {
      notes = mergeLegacyFieldsIntoRemarks(notes, null, followUp.notes);
    }
    const nextNotes = notes || null;
    const responseCleared = Boolean(prospect.response && prospect.response.trim());
    if (nextNotes !== (prospect.notes || null) || responseCleared) {
      await prisma.prospect.update({
        where: { id: prospect.id },
        data: { notes: nextNotes, response: null },
      });
      prospectsUpdated += 1;
    }
  }

  const clients = await prisma.client.findMany({
    select: {
      id: true,
      notes: true,
      followUps: { select: { notes: true } },
    },
  });

  let clientsUpdated = 0;
  for (const client of clients) {
    let notes = client.notes;
    for (const followUp of client.followUps) {
      notes = mergeLegacyFieldsIntoRemarks(notes, null, followUp.notes);
    }
    const nextNotes = notes || null;
    if (nextNotes !== (client.notes || null)) {
      await prisma.client.update({
        where: { id: client.id },
        data: { notes: nextNotes },
      });
      clientsUpdated += 1;
    }
  }

  console.log(`Prospects mis à jour : ${prospectsUpdated}`);
  console.log(`Clients mis à jour : ${clientsUpdated}`);
}

main()
  .catch((error) => {
    console.error(error instanceof Error ? error.message : "Migration failed");
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
