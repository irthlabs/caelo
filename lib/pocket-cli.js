// caelo pocket. The release tools come from caelo.sh for an active Caelo Pocket plan, and the plan is asked on every
// run. This file only finds the credential, explains a refusal and hands the tools what they may use.
import { CAELO } from "./command.js";
import { closeSync, constants, fstatSync, lstatSync, openSync, readSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { realBase } from "./private-dir.js";
import { PAID_CHECKS_TEXT } from "./report.js";

const PAGE = "https://caelo.sh/pocket";
export const POCKET_ABOUT = `Caelo Pocket (US$999/month before tax) covers up to five GitHub repositories and includes Caelo Guard in each.
${CAELO} pocket release reviews a commit before you ship it. It reads the repository's GitHub settings, scans
the code with the free checks and the paid checks, and lists what failed and what still needs evidence.
The paid checks look for ${PAID_CHECKS_TEXT}.`;
const HELP = `${POCKET_ABOUT}

  ${CAELO} pocket release [--branch <name>] [--evidence <bundle.json>] [--json|--html]
  ${CAELO} pocket guide        how to add the evidence that Caelo cannot read by itself

Sign in with ${CAELO} login, or in CI set CAELO_GUARD_TOKEN.
  GITHUB_REPOSITORY   the repository as owner/name. Without it Caelo reads the Git remote.
  GITHUB_TOKEN        lets the review read the GitHub settings. It goes only to api.github.com.
                      Fine-grained token: Administration (read) and Contents (read) for the repository.
                      Classic token: repo. The organization two-factor setting also needs admin:org.
After you sign in, ${CAELO} pocket release --help explains what each permission shows.
Your code and your GitHub token are not sent to caelo.sh. Pocket does not test a running app.
Plan and availability: ${PAGE}`;
const FREE = "Local scans stay free: npx caelo .";
const stop = (message) => { console.error(message); return 2; };

async function credential(env) {
  if (env.CAELO_GUARD_TOKEN) {
    if (!/^caelo_guard_[A-Za-z0-9_-]{43}$/.test(env.CAELO_GUARD_TOKEN) || !/^[\w.-]+\/[\w.-]+$/.test(env.GITHUB_REPOSITORY || "")) return null;
    return { token: env.CAELO_GUARD_TOKEN, repository: env.GITHUB_REPOSITORY.toLowerCase() };
  }
  const { loadSession } = await import("./account-store.js");
  const session = loadSession();
  return session ? { token: session.token } : undefined;
}

/** Scans with the paid attack checks. If they cannot be loaded the scan still runs, and says why they did not. */
async function fullScan(root, access) {
  const { scanDir } = await import("./scan.js"), read = [], placeholders = [], unreadable = [];
  const report = { onRead: (file) => read.push(file), onPlaceholder: (file) => placeholders.push(file), onUnreadable: (file) => unreadable.push(file) };
  let attacksProblem;
  try {
    const { enableAttackChecks, fetchGuardPack, fetchPack } = await import("./attack-pack.js");
    await enableAttackChecks(await (access.repository ? fetchGuardPack : fetchPack)(root, access));
  } catch (error) {
    // What caelo.sh wrote is not printed in CI, because it could carry a credential.
    attacksProblem = error.attackPack || !access.repository ? error.message : (await import("./account-api.js")).guardProblem(error);
  }
  return { ...scanDir(root, { attacks: !attacksProblem, ...report }), read, placeholders, unreadable, attacks: !attacksProblem, ...(attacksProblem ? { attacksProblem } : {}) };
}

/**
 * Git runs the commands that filter settings name when it compares a file. A review runs no command of the repository, so the
 * ones in its own settings are switched off, by name in skipped. What git-lfs writes there stays: it is an installed program,
 * unless the settings give it an extension, which is one more command.
 */
function filtersOff(git, dir, skipped) {
  const own = new Map();
  for (const scope of ["--local", "--worktree"]) {
    // All settings are read, because Git's own search leaves out a name that is not valid text on Linux and macOS.
    // 128 is no settings of the worktree.
    for (const row of git(dir, ["config", scope, "--includes", "-z", "--list"], [0, 128], { maxBuffer: 16 * 1024 * 1024 }).stdout.split("\0")) {
      if (/^lfs\.extension\./i.test(row)) own.set("filter.lfs.clean", "lfs");
      const [, key, name, value = ""] = /^(filter\.([^]*?)\.(?:clean|smudge|process))(?:\n([^]*))?$/i.exec(row) ?? [];
      if (key && !(name === "lfs" && /^git-lfs (?:clean -- %f|smudge (?:--skip )?-- %f|filter-process(?: --skip)?)$/.test(value))) own.set(key, name);
      if (name?.includes("\ufffd")) throw Object.assign(new Error("This repository's own Git settings name a filter with characters that are not valid text, so Caelo cannot switch it off. Rename or remove it in .git/config and review again."), { usage: true });
    }
  }
  const config = [...new Set(own.values())].flatMap((name) => { skipped.add(name); return [...["clean", "smudge", "process"].map((k) => [`filter.${name}.${k}`, ""]), [`filter.${name}.required`, "false"]]; });
  for (const key of own.keys()) if (git(dir, ["config", "--get", key], [0, 1], { config }).stdout.trim())
    throw Object.assign(new Error("This repository's own Git settings run a command on its files, and this version of Git cannot switch that off. Update Git to 2.31 or later."), { usage: true });
  return config;
}

/** owner/name from the origin remote on github.com, or undefined. The address itself can hold a credential, so it goes nowhere. */
function remoteRepository(git, root) {
  try {
    const url = git(root, ["remote", "get-url", "origin"]).stdout.trim();
    return /^(?:(?:https?|ssh|git):\/\/(?:[^@/\s]+@)?(?:www\.|ssh\.)?github\.com(?::\d+)?\/|(?:[^@/\s:]+@)?github\.com:)([A-Za-z0-9-]+\/[\w.-]+?)(?:\.git)?\/?$/i.exec(url)?.[1];
  } catch { return undefined; }
}

const MAX_EVIDENCE_BYTES = 8 * 1024 * 1024;
function readBoundedEvidence(name) {
  let fd;
  try {
    if (lstatSync(name).isSymbolicLink()) throw Object.assign(new Error("Refusing symlink evidence file."), { code: "ELOOP" });
    fd = openSync(name, constants.O_RDONLY | (constants.O_NOFOLLOW || 0) | (constants.O_NONBLOCK || 0));
    const st = fstatSync(fd);
    if (!st.isFile()) throw Object.assign(new Error("Evidence path is not a regular file."), { code: "EINVAL" });
    const limit = MAX_EVIDENCE_BYTES + 1;
    if (st.size > limit) return Buffer.alloc(limit);
    const buf = Buffer.allocUnsafe(st.size);
    let offset = 0;
    while (offset < st.size) {
      const n = readSync(fd, buf, offset, st.size - offset, null);
      if (n <= 0) break;
      offset += n;
    }
    return offset === st.size ? buf : buf.subarray(0, offset);
  } finally { if (fd !== undefined) { try { closeSync(fd); } catch {} } }
}

export async function runPocket(args, env = process.env) {
  if (!args.length || (args.length === 1 && ["--help", "-h"].includes(args[0]))) { console.log(HELP); return 0; }
  const { git } = await import("./quick-fix.js");
  let root = process.cwd();
  if (args[0] === "release" && !["--help", "-h"].includes(args[1])) {
    // The whole commit is reviewed, so the work starts at the top of the repository.
    try { root = path.resolve(root, git(root, ["rev-parse", "--show-cdup"]).stdout.trim()); } catch { /* Not a Git checkout: the review says so. */ }
    if (root === path.parse(root).root || path.relative(realBase(os.homedir()), realBase(root)) === "") return stop("The Git repository around this folder is your whole home folder or drive, not one project. Run this in the project's own Git repository.");
  }
  const found = env.GITHUB_REPOSITORY ? undefined : remoteRepository(git, root);
  if (found) env = { ...env, GITHUB_REPOSITORY: found };
  const access = await credential(env);
  if (access === null) return stop("CAELO_GUARD_TOKEN or GITHUB_REPOSITORY is not valid. Create a token for this repository at https://caelo.sh/guard/setup");
  if (!access) return stop(`${POCKET_ABOUT}\nSign in with ${CAELO} login to use it on a Pocket plan. Plan and availability: ${PAGE}\n${FREE}`);
  let tools;
  try {
    const { fetchPocketTools } = await import("./pocket-pack.js");
    tools = await import((await fetchPocketTools(root, access)).href);
  } catch (error) {
    if (error.code === "pocket_required") return stop(`These release tools come with Caelo Pocket, and this ${access.repository ? "repository" : "account"} is not on that plan.\n${POCKET_ABOUT}\nPlan and availability: ${PAGE}\n${FREE}`);
    if (error.attackPack) return stop(error.message);
    if (access.repository) return stop(`The Pocket release tools could not be loaded. ${(await import("./account-api.js")).guardProblem(error)}`);
    return stop(error.status === 401 ? `Your terminal sign-in has ended. Run ${CAELO} login and try again.` : `The Pocket release tools could not be loaded. ${error.message} Try again in a few minutes.`);
  }
  if (found && args[0] === "release") console.error(`Repository ${found}, from the Git remote. Set GITHUB_REPOSITORY to review another one.`);
  const { paidPlacesShown } = await import("./attack-pack.js"), skipped = new Set();
  return tools.runPocketReview(args, {
    env, now: Date.now, fetch: globalThis.fetch, readFile: readBoundedEvidence, showPaidLocations: paidPlacesShown(env),
    // A large repository has a long file list and takes Git longer than the few seconds a repair needs.
    git: (list) => git(root, list, [0], { maxBuffer: 64 * 1024 * 1024, timeout: 60_000, config: list.includes("status") ? filtersOff(git, list[0] === "-C" ? path.resolve(root, list[1]) : root, skipped) : [] }).stdout,
    skippedFilters: () => [...skipped].sort(), scan: () => fullScan(root, access),
    exists: (file) => {
      const full = path.resolve(root, file), inside = path.relative(root, full);
      try { return Boolean(inside) && !inside.startsWith("..") && !path.isAbsolute(inside) && Boolean(lstatSync(full)); } catch { return false; }
    },
  });
}
