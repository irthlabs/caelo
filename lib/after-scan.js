// What an interactive terminal may add below a finished report: one sign-in offer, or one relevant note
// about Guard. No network code is loaded here unless the person says yes to signing in.
import { CAELO } from "./command.js";
import readline from "node:readline";
import { loadSession, promptsOff, rest, resting, setPrompts } from "./account-store.js";

const CI = ["CI", "CONTINUOUS_INTEGRATION", "GITHUB_ACTIONS", "GITLAB_CI", "TF_BUILD", "BUILD_NUMBER", "TEAMCITY_VERSION", "PRE_COMMIT",
  "CODEBUILD_BUILD_ID", "JENKINS_URL", "BUILD_ID", "bamboo_buildKey"];
const ANSWER_TIME = 30_000;
const set = (name, env = process.env) => !["", "0", "false"].includes((env[name] ?? "").toLowerCase());

export const inCi = (env) => CI.some((name) => set(name, env));
/** False once the person turned offers off. An AI assistant's answer uses this one: a person reads it even where CI is set. */
export const offersWanted = () => !set("CAELO_NO_PROMPTS") && !promptsOff();
/** For everything the command line prints: also false in CI, where nobody is there to choose a plan. */
export const offersEnabled = () => offersWanted() && !inCi();
const interactive = () => Boolean(process.stdin.isTTY && process.stdout.isTTY) && !inCi();

/** False for a subscriber, for an account that cannot buy Guard now and where a Guard token is set. Reads local state only. */
export function guardOfferHere(env = process.env) {
  if (env.CAELO_GUARD_TOKEN) return false;
  const session = loadSession();
  return session ? session.offerGuard : true;
}

/** Below a finished repair: why the next change matters. Null when nothing was repaired or no offer is wanted. */
export const afterRepair = ({ applied }, { offers, guardOffer }) => !applied || !offers || !guardOffer ? null :
  `These repairs cover the code as it is now. Caelo Guard (US$249/month before tax) checks each pull request and default-branch push in one GitHub repository, so you hear about it if a later change brings a problem back. See: ${CAELO} guard\nHide notes like this: ${CAELO} prompts off`;

/** For a Guard customer on a one-repository plan, while Pocket is on sale. Null for everyone else. */
export const pocketNote = ({ tier, guard, pocket }) => tier !== "guard" || guard?.maxRepos !== 1 || pocket?.available !== true ? null :
  `Caelo Pocket (US$999/month before tax) covers up to five GitHub repositories with Guard in each, and adds ${CAELO} pocket release to review a commit before you ship it. See https://caelo.sh/pocket\nEmail arthi@caelo.sh to move from Guard. Do not pay for Pocket before we reply.`;

/** One sentence tied to a serious finding, limited to what Guard does. Null when nothing relevant was found. */
export function guardNote(result) {
  if (result.status !== "completed" || result.truncated) return null;
  const serious = result.findings.filter((f) => f.severity === "critical" || f.severity === "high");
  if (!serious.length) return null;
  return serious.some((f) => f.ruleId.startsWith("supabase."))
    ? `This scan read your SQL files. Caelo Guard (US$249/month before tax) checks SQL changes in one GitHub repository on default-branch pushes and pull requests. Caelo Pocket covers up to five. See: ${CAELO} guard`
    : `Caelo Guard (US$249/month before tax) scans pushes to your default branch and pull requests in one GitHub repository. Caelo Pocket covers up to five. See: ${CAELO} guard`;
}

function ask(question) {
  return new Promise((resolve) => {
    const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
    let answer = "";
    // An unattended terminal moves on by itself, so a script run by hand is never stuck here.
    const timer = setTimeout(() => { process.stdout.write("\n"); rl.close(); }, ANSWER_TIME);
    rl.on("SIGINT", () => { process.stdout.write("\n"); rl.close(); });
    rl.on("close", () => { clearTimeout(timer); process.stdin.pause(); resolve(answer.trim().toLowerCase()); });
    rl.question(question, (text) => { answer = text; rl.close(); });
  });
}

export async function afterScan(result, { offered }) {
  if (!interactive()) return;
  const session = loadSession();
  if (session) {
    const note = !offered && session.offerGuard && guardNote(result);
    if (note) console.log(`\n${note}\nHide notes like this: ${CAELO} prompts off`);
    return;
  }
  if (resting()) return;
  const exitCode = process.exitCode;
  const stop = () => process.exit(exitCode);
  process.on("SIGINT", stop);
  try {
    console.log("\nOptional: sign in to see your Caelo plan and purchases in this terminal. Scans stay free, and nothing from this scan is sent. Enter your password only in the browser at caelo.sh.");
    const answer = await ask("Sign in now? (y = yes, Enter = not now, never = stop asking) ");
    if (answer === "never") {
      setPrompts(false);
      console.log(`Caelo will not ask again. Turn offers back on with ${CAELO} prompts on.`);
    } else if (answer === "y" || answer === "yes") {
      const { login } = await import("./account-cli.js");
      await login({ offered });
    } else {
      try { rest(); } catch { /* Without a private folder the question simply returns next time. */ }
    }
  } catch (error) {
    console.error(error.message);
  } finally {
    process.off("SIGINT", stop);
    process.exitCode = exitCode;
  }
}
