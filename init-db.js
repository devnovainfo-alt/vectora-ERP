const fs = require("fs");
const path = require("path");
const { execSync } = require("child_process");

// 1. Load .env
const envPath = path.join(__dirname, ".env");
if (fs.existsSync(envPath)) {
  const lines = fs.readFileSync(envPath, "utf-8").split("\n");
  for (const line of lines) {
    const trimmed = line.trim();
    if (trimmed && !trimmed.startsWith("#") && trimmed.includes("=")) {
      const idx = trimmed.indexOf("=");
      const key = trimmed.slice(0, idx).trim();
      let val = trimmed.slice(idx + 1).trim();
      if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
        val = val.slice(1, -1);
      }
      if (!process.env[key]) process.env[key] = val;
    }
  }
}

// 2. Support node_modules locations
const possiblePaths = [
  path.join(__dirname, "node_modules"),
  "/home/zidane17/nodevenv/erp/22/lib/node_modules",
  "/home/zidane17/nodevenv/erp/22/lib64/node_modules",
];
for (const p of possiblePaths) {
  if (fs.existsSync(p) && !module.paths.includes(p)) {
    module.paths.unshift(p);
  }
}

const { PrismaClient } = require("@prisma/client");
const prisma = new PrismaClient();

async function run() {
  console.log("=== Initialisation Base de Données MongoDB BOOSTERA ERP ===");
  console.log("MONGODB_URI:", process.env.MONGODB_URI ? "Défini" : "NON DÉFINI !");

  try {
    console.log("Synchronisation des index Prisma avec MongoDB (prisma db push)...");
    execSync("npx prisma db push", { cwd: __dirname, stdio: "inherit" });

    await prisma.$connect();
    console.log("✅ Connexion MongoDB établie !");

    console.log("Création du compte administrateur par défaut...");
    execSync("node seed.js", { cwd: __dirname, stdio: "inherit" });

    console.log("=== Configuration MongoDB terminée avec succès ===");
  } catch (err) {
    console.error("Erreur lors de l'initialisation MongoDB:", err.message);
    throw err;
  } finally {
    await prisma.$disconnect();
  }
}

run().catch((e) => {
  console.error("ECHEC:", e);
  process.exit(1);
});
