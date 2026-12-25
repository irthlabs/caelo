// caelo pocket. The release tools come from caelo.sh for an active Caelo Pocket plan, and the plan is asked on every
// run. This file only finds the credential, explains a refusal and hands the tools what they may use.
import { readFileSync } from "node:fs";

const PAGE = "https://caelo.sh/pocket";
export const POCKET_ABOUT = `Caelo Pocket (US$999/month) covers up to five GitHub repositories and includes Caelo Guard in each.
caelo pocket release reviews a commit before you ship it. It reads the repository's GitHub settings, runs
every Caelo check on the code and lists what failed and what still needs evidence.`;
const HELP = `${POCKET_ABOUT}

  caelo pocket release [--branch <name>] [--evidence <bundle.json>] [--json|--html]
  caelo pocket guide        how to add the evidence that Caelo cannot read by itself

Sign in with caelo login, or in CI set CAELO_GUARD_TOKEN and GITHUB_REPOSITORY.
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

/** Scans with the paid attack checks. If they cannot be loaded the scan still runs, and says that they did not. */
async function fullScan(root, access) {
  const { scanDir } = await import("./scan.js");
  try {
    const { enableAttackChecks, fetchGuardPack, fetchPack } = await import("./attack-pack.js");
    await enableAttackChecks(await (access.repository ? fetchGuardPack : fetchPack)(root, access));
    return { ...scanDir(root, { attacks: true }), attacks: true };
  } catch { return { ...scanDir(root), attacks: false }; }
}

export async function runPocket(args, env = process.env) {
  if (!args.length || (args.length === 1 && ["--help", "-h"].includes(args[0]))) { console.log(HELP); return 0; }
  const access = await credential(env);
  if (access === null) return stop("CAELO_GUARD_TOKEN or GITHUB_REPOSITORY is not valid. Create a token for this repository at https://caelo.sh/guard/setup");
  if (!access) return stop(`${POCKET_ABOUT}\nSign in with caelo login to use it on a Pocket plan. Plan and availability: ${PAGE}\n${FREE}`);
  const { git } = await import("./quick-fix.js");
  const root = process.cwd();
  let tools;
  try {
    const { fetchPocketTools } = await import("./pocket-pack.js");
    tools = await import((await fetchPocketTools(root, access)).href);
  } catch (error) {
    if (error.code === "pocket_required") return stop(`These release tools come with Caelo Pocket, and this ${access.repository ? "repository" : "account"} is not on that plan.\n${POCKET_ABOUT}\nPlan and availability: ${PAGE}\n${FREE}`);
    if (error.attackPack) return stop(error.message);
    if (access.repository) return stop(`The Pocket release tools could not be loaded. ${(await import("./account-api.js")).guardProblem(error)}`);
    return stop(error.status === 401 ? "Your terminal sign-in has ended. Run caelo login and try again." : `The Pocket release tools could not be loaded. ${error.message} Try again in a few minutes.`);
  }
  return tools.runPocketReview(args, {
    env, now: Date.now, fetch: globalThis.fetch, readFile: (name) => readFileSync(name),
    git: (list) => git(root, list, [0], { maxBuffer: 4 * 1024 * 1024 }).stdout, scan: () => fullScan(root, access),
  });
}
