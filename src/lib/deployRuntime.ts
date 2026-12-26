import { execFile } from "child_process";
import fs from "fs";
import os from "os";
import path from "path";
import { promisify } from "util";

const execFileAsync = promisify(execFile);

export type CommandResult = {
  stdout: string;
  stderr: string;
};

function deployEnv(): NodeJS.ProcessEnv {
  const home = os.homedir();
  const extras = [
    path.dirname(process.execPath),
    path.join(process.cwd(), "node_modules", ".bin"),
    path.join(home, ".bun", "bin"),
    path.join(home, ".local", "bin"),
    "/usr/local/bin",
    "/usr/bin",
    "/bin",
  ];

  const current = (process.env.PATH || "").split(path.delimiter).filter(Boolean);
  const pathValue = [...extras, ...current].filter((entry, index, all) => entry && all.indexOf(entry) === index).join(path.delimiter);

  return { ...process.env, PATH: pathValue };
}

function isMissingCommand(error: unknown) {
  return Boolean(error && typeof error === "object" && "code" in error && (error as { code?: string }).code === "ENOENT");
}

function commandErrorMessage(error: unknown) {
  if (!error || typeof error !== "object") return "Commande impossible.";
  const err = error as { stderr?: string; stdout?: string; message?: string };
  return (err.stderr || err.stdout || err.message || "Commande impossible.").trim();
}

async function runBinary(binary: string, args: string[], timeout = 120000): Promise<CommandResult> {
  const result = await execFileAsync(binary, args, {
    cwd: process.cwd(),
    env: deployEnv(),
    timeout,
    maxBuffer: 10 * 1024 * 1024,
    windowsHide: true,
    encoding: "utf8",
  });
  return {
    stdout: String(result.stdout || ""),
    stderr: String(result.stderr || ""),
  };
}

function gitCandidates() {
  const exe = process.platform === "win32" ? "git.exe" : "git";
  return [
    process.env.GIT_BINARY,
    path.join(path.dirname(process.execPath), exe),
    "/usr/bin/git",
    "/usr/local/bin/git",
    "C:\\Program Files\\Git\\cmd\\git.exe",
    "git",
  ].filter((value): value is string => Boolean(value));
}

export async function runGit(args: string[]): Promise<CommandResult> {
  let lastError: unknown;
  for (const binary of gitCandidates()) {
    if (binary !== "git" && binary !== "git.exe" && !fs.existsSync(binary)) continue;
    try {
      return await runBinary(binary, args);
    } catch (error) {
      lastError = error;
      if (!isMissingCommand(error)) {
        throw new Error(commandErrorMessage(error));
      }
    }
  }
  throw new Error(commandErrorMessage(lastError) || "git est introuvable sur ce serveur.");
}

function prismaCliPath() {
  return path.join(process.cwd(), "node_modules", "prisma", "build", "index.js");
}

async function runPrismaCli(args: string[]): Promise<CommandResult> {
  const cli = prismaCliPath();
  if (fs.existsSync(cli)) {
    return runBinary(process.execPath, [cli, ...args]);
  }

  const fallbacks: Array<[string, string[]]> = [
    ["npx", ["prisma", ...args]],
    ["bunx", ["prisma", ...args]],
  ];

  let lastError: unknown;
  for (const [binary, commandArgs] of fallbacks) {
    try {
      return await runBinary(binary, commandArgs);
    } catch (error) {
      lastError = error;
      if (!isMissingCommand(error)) {
        throw new Error(commandErrorMessage(error));
      }
    }
  }

  throw new Error(commandErrorMessage(lastError) || "Prisma est introuvable sur ce serveur.");
}

export async function pullOriginMain(): Promise<CommandResult> {
  try {
    return await runGit(["pull", "origin", "main", "--rebase"]);
  } catch (rebaseError) {
    try {
      return await runGit(["pull", "origin", "main", "--no-edit"]);
    } catch (pullError) {
      const rebaseMessage = rebaseError instanceof Error ? rebaseError.message : String(rebaseError);
      const pullMessage = pullError instanceof Error ? pullError.message : String(pullError);
      throw new Error(pullMessage || rebaseMessage);
    }
  }
}

export async function pushPrismaSchema(): Promise<CommandResult> {
  return runPrismaCli(["db", "push", "--skip-generate"]);
}
