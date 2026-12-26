// caelo login, logout, account, guard and prompts. Each returns an exit code: 0 done, 2 could not be done.
import { CAELO } from "./command.js";
import { setTimeout as wait } from "node:timers/promises";
import { callApi } from "./account-api.js";
import { ACCOUNT_ORIGIN } from "./account-release.js";
import { clearSession, loadSession, prepareStore, saveSession, setPrompts, validSession } from "./account-store.js";
import { inCi, offersEnabled, pocketNote } from "./after-scan.js";
import { VERSION } from "./version.js";

const ACCOUNT_PAGE = ACCOUNT_ORIGIN + "/account";
const INCLUDED = {
  free: ["Unlimited local scans with full results and fix guidance", "JSON output and the MCP server for your editor"],
  // Same list as the published Guard plan.
  guard: [
    "Automatic scans on default-branch pushes and pull requests",
    "New problems only, posted to the pull request",
    "Slack and HTTPS alerts (redacted counts only, no secrets)",
    "Copy-paste fix prompts for Claude Code, Cursor and Codex",
    "Optional pull request gate on new critical findings",
  ],
};
const STILL_FREE = "Local scans keep working without an account.";
const day = (seconds) => (Number.isSafeInteger(seconds) && seconds > 0 && seconds < 8e12 ? new Date(seconds * 1000).toISOString().slice(0, 10) : "unknown date");
const list = (items) => items.map((item) => "  - " + item).join("\n");

function expired() {
  clearSession();
  console.log(`Your terminal sign-in has ended. Your subscription has not changed. Run ${CAELO} login to reconnect. ${STILL_FREE}`);
  return 2;
}

export function planNote(guard, plan = "Guard") {
  if (guard.state === "active" && guard.paymentDue === true) return `Your latest payment is not confirmed yet. ${plan} stays on until ${day(guard.paidUntil)}. The payment provider keeps trying your card. Update the card or cancel at ${ACCOUNT_PAGE}`;
  if (guard.state === "active") return guard.renews ? `Paid until ${day(guard.paidUntil)}, then renews monthly.` : `Paid until ${day(guard.paidUntil)}. It is not set to renew.`;
  return {
    unconfirmed: "The payment provider could not confirm your subscription just now. Try again shortly. Do not pay twice.",
    unavailable: "Plan status is unavailable right now. Check again before making a purchase.",
    refunded: `Your ${plan} payment was refunded, so ${plan} is off.`,
    unpaid: `Your ${plan} subscription has no confirmed payment for the current period. Check it at ${ACCOUNT_PAGE}`,
    ended: `Your ${plan} subscription has ended.`,
  }[guard.state] ?? null;
}

function capacityNote({ baseRepos, addonRepos, maxRepos, addonAvailable, billingModel, addonAmountMinor }) {
  if (![1, 5].includes(baseRepos) || !Number.isSafeInteger(addonRepos) || addonRepos < 0 ||
      addonRepos > 10 || maxRepos !== baseRepos + addonRepos) {
    return "Check your repository allowance at " + ACCOUNT_PAGE;
  }
  const included = baseRepos === 5 ? "Five GitHub repositories retained on your existing plan" : "One GitHub repository included";
  const price = billingModel === "units" && addonAvailable === true && addonAmountMinor === 9900
    ? "Each additional repository is US$99/month" : "Additional capacity purchases are unavailable on this plan";
  return `${included}. ${price}. Total capacity: ${maxRepos}`;
}

// Validate server-confirmed entitlements. Saved sessions never unlock a plan.
export function validateAccount(account, username, now = Date.now() / 1000) {
  const { tier, guard, pocket } = account;
  const states = ["active", "none", "ended", "refunded", "unpaid", "unconfirmed", "unavailable"];
  const active = value => value?.state === "active" && typeof value.renews === "boolean" &&
    Number.isSafeInteger(value.paidUntil) && value.paidUntil > now;
  const valid = account.username === username && guard && states.includes(guard.state) &&
    (tier === "pocket"
      ? active(guard) && active(pocket) && pocket.plan === "pocket" &&
        pocket.paidUntil === guard.paidUntil && pocket.renews === guard.renews && pocket.baseRepos === 5 && pocket.includesGuard === true &&
        pocket.amountMinor === 99900 && guard.baseRepos === 5 && guard.maxRepos === 5 && guard.addonRepos === 0
      : tier === "guard" ? active(guard) && pocket?.state !== "active"
      : tier === "free" && guard.state !== "active" && pocket?.state !== "active");
  if (!valid) throw new Error("caelo.sh sent an unexpected answer.");
  return account;
}

async function readAccount(session) {
  const account = await callApi("account", {}, session.token);
  validateAccount(account, session.username);
  return account;
}

async function showAccount(session, { offered = false } = {}) {
  let account;
  try { account = await readAccount(session); }
  catch (error) {
    if (error.status === 401) return expired();
    console.log(`Signed in as ${session.username}\nPlan: could not be checked, so paid services are off for now. ${error.message}\nRetry with ${CAELO} account. ${STILL_FREE}`);
    return 2;
  }
  const { guard, tier, pocket } = account;
  const offerGuard = tier === "free" && guard.available === true && ["none", "ended"].includes(guard.state);
  if (offerGuard !== session.offerGuard) {
    try { saveSession({ ...session, offerGuard }); } catch { /* Only affects whether a note is shown. */ }
  }
  const uncertain = guard.state === "unconfirmed" || guard.state === "unavailable";
  if (uncertain) {
    console.log(`Signed in as ${session.username}\nPlan: unconfirmed\n${planNote(guard)}\nRetry with ${CAELO} account. ${STILL_FREE}`);
  } else {
    console.log(`Signed in as ${session.username}\nPlan: ${tier === "pocket" ? "Caelo Pocket (US$999/month before tax)" : tier === "guard" ? "Caelo Guard (US$249/month before tax)" : "Free"}`);
    // After Pocket ends, the server answers with its state in both places. The name is the plan that was bought.
    const wasPocket = tier === "pocket" || (tier === "free" && !["none", "unavailable", undefined].includes(pocket?.state));
    const note = planNote(tier === "pocket" ? { ...pocket, paymentDue: guard.paymentDue } : guard, wasPocket ? "Pocket" : "Guard");
    if (note) console.log(note);
    console.log(`Includes:\n${list(tier === "pocket" ? [...INCLUDED.free, "Five GitHub repositories included", "Caelo Guard included", ...INCLUDED.guard, `Release review: ${CAELO} pocket release`] : tier === "guard" ? [...INCLUDED.free, capacityNote(guard), ...INCLUDED.guard] : INCLUDED.free)}`);
  }
  const orders = Array.isArray(account.quickFixes?.orders) ? account.quickFixes.orders : [];
  const words = { paid: "paid", refunded: "refunded" };
  console.log(orders.length
    ? `Quick Fix purchases:\n${list(orders.map((o) => `${day(o.createdAt)}  ${/^order_\w+$/.test(o.orderId) ? o.orderId : "order"}  ${words[o.status] ?? "payment not confirmed"}`))}`
    : "Quick Fix purchases: none");
  if (account.quickFixes?.more) console.log(`Older orders: ${ACCOUNT_ORIGIN}/fix`);
  if (uncertain) return 2;
  const more = offersEnabled() ? pocketNote(account) : null;
  if (["guard", "pocket"].includes(tier)) console.log(`Open Guard: ${CAELO} guard` + (more ? "\n" + more : ""));
  else if (offerGuard && !offered && offersEnabled()) console.log(`Caelo Guard (US$249/month before tax) checks default-branch pushes and pull requests in your own CI for one repository. Caelo Pocket covers up to five. See: ${CAELO} guard`);
  return 0;
}

export async function login(options) {
  if (inCi()) {
    console.error(`${CAELO} login needs a person to approve it, so it does not run in CI. Scans need no account.`);
    return 2;
  }
  if (!process.stdin.isTTY || !process.stdout.isTTY) {
    console.error(`Run ${CAELO} login in an interactive terminal. Sign-in codes must stay out of logs and pipes. Scans need no account.`);
    return 2;
  }
  let start;
  try {
    prepareStore();
    start = await callApi("device", { platform: { win32: "windows", darwin: "macos", linux: "linux" }[process.platform] ?? "other", version: VERSION.split("-")[0] });
  } catch (error) {
    console.error(`Could not start sign-in. ${error.message} ${STILL_FREE}`);
    return 2;
  }
  if (typeof start.userCode !== "string" || !/^[B-Z]{4}-[B-Z]{4}$/.test(start.userCode) ||
      typeof start.deviceCode !== "string" || !/^[A-Za-z0-9_-]{43}$/.test(start.deviceCode) ||
      !Number.isSafeInteger(start.expiresIn) || start.expiresIn <= 0 || start.expiresIn > 900) {
    console.error("Could not start sign-in. caelo.sh sent an unexpected answer.");
    return 2;
  }
  const lifetime = start.expiresIn % 60 === 0 ? `${start.expiresIn / 60} min` : `${start.expiresIn} seconds`;
  console.log(`\nOpen ${ACCOUNT_PAGE} in your browser. Sign in or create an account, then enter this code under "Sign in a terminal":\n\n  ${start.userCode}  (expires in ${lifetime})\n\nNever share this code or paste it into chat. Only approve your own terminal on caelo.sh.\nWaiting for approval (Ctrl+C to stop)...`);
  const deadline = Date.now() + start.expiresIn * 1000;
  let interval = Math.min(Math.max(Number(start.interval) || 5, 1), 30);
  while (Date.now() < deadline) {
    await wait(interval * 1000);
    if (Date.now() >= deadline) break;
    let result;
    try { result = await callApi("token", { deviceCode: start.deviceCode }); }
    catch (error) {
      if (error.code === "slow_down") interval += 5;
      // A dropped connection or a busy server is worth another try until the code expires.
      if (["slow_down", "authorization_pending"].includes(error.code) || error.status === 0 || error.status >= 500 || error.status === 429) continue;
      console.error(error.code === "access_denied" ? "The sign-in was declined on caelo.sh." : `The code expired. Run ${CAELO} login for a new one.`);
      return 2;
    }
    if (!validSession(result)) {
      console.error(`Unable to verify the sign-in response. Your previous sign-in was not replaced. Run ${CAELO} login again.`);
      return 2;
    }
    const previous = loadSession();
    const session = { token: result.token, username: result.username, expiresAt: result.expiresAt, offerGuard: false };
    let saved = null;
    try { saveSession(session); saved = loadSession(); } catch { /* reported below */ }
    if (saved?.token !== session.token) {
      await callApi("logout", {}, session.token).catch(() => {});
      console.error("The sign-in could not be saved privately on this computer, so it was cancelled.");
      return 2;
    }
    if (previous && previous.token !== session.token) await callApi("logout", {}, previous.token).catch(() => {});
    console.log("");
    return showAccount(saved, options);
  }
  console.error(`The code expired. Run ${CAELO} login for a new one.`);
  return 2;
}

async function logout() {
  const session = loadSession();
  clearSession();
  if (!session) {
    console.log("Not signed in.");
    return 0;
  }
  try { await callApi("logout", {}, session.token); }
  catch (error) {
    console.log(`Signed out on this computer, but caelo.sh did not confirm it. ${error.message} To end the sign-in there too, choose Sign out all terminals at ${ACCOUNT_PAGE}. It ends by itself on ${day(session.expiresAt)}.`);
    return 2;
  }
  console.log("Signed out.");
  return 0;
}

async function guard() {
  const about = `Caelo Guard, US$249/month before tax for one GitHub repository. Caelo Pocket covers up to five.\n${list(INCLUDED.guard)}`;
  const session = loadSession();
  if (!session) {
    console.log(`${about}\nSign in first with ${CAELO} login.`);
    return 2;
  }
  // Guard setup grants belong in the authenticated browser, never in scrollback or agent logs.
  let account;
  try { account = await readAccount(session); }
  catch (error) {
    if (error.status === 401) return expired();
    console.log(`Caelo Guard could not be opened. ${error.message} ${STILL_FREE}`);
    return 2;
  }
  const access = account.guard;
  if (access.state !== "active") {
    console.log(planNote(access) ?? `${about}\nOpening it needs an active Caelo Guard subscription. Check your plan at ${ACCOUNT_PAGE}`);
    return 2;
  }
  console.log(`Guard is paid until ${day(access.paidUntil)}. Visit ${ACCOUNT_PAGE} in your browser and choose "Open Caelo Guard".`);
  return 0;
}

export async function runAccount([command, value, ...extra]) {
  if (command === "login") return login();
  if (command === "logout") return logout();
  if (command === "guard") return guard();
  if (command === "prompts") {
    if ((value !== "on" && value !== "off") || extra.length) {
      console.error(`usage: ${CAELO} prompts on, or ${CAELO} prompts off`);
      return 64;
    }
    try { setPrompts(value === "on"); }
    catch (error) {
      console.error(`${error.message} You can set CAELO_NO_PROMPTS=1 instead.`);
      return 2;
    }
    console.log(value === "on" ? "Sign-in and paid offers are on." : "Sign-in and paid offers are off.");
    return 0;
  }
  const session = loadSession();
  if (session) return showAccount(session);
  console.log(`Not signed in. Free local features are available on this terminal.\nIncludes:\n${list(INCLUDED.free)}\nRun ${CAELO} login to check your purchases and subscription.`);
  return 0;
}
