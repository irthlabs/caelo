// Account requests and optional notifications. It is loaded by `login`, `logout`, `account`,
// `guard`, `guard ci` and a signed-in `--apply-fix` or `--fix --apply`, never by a scan, --json or --mcp.
import http from "node:http";
import https from "node:https";
import { ACCOUNT_ORIGIN } from "./account-release.js";
import { ALERT_PROTOCOLS } from "./guard-release.js";
import { clean } from "./rules.js";

const LIMIT = 64 * 1024;
const TIMEOUT = 20_000;

function apiError(message, status = 0, code = "unreachable") {
  return Object.assign(new Error(message), { status, code });
}
const unreachable = () => apiError("Could not reach caelo.sh.");

/**
 * POSTs JSON to one terminal route. Redirects are not followed, so a token only ever goes to caelo.sh.
 * limit raises the answer size for paid code (lib/paid-pack.js); every other answer is small.
 */
export const callApi = (route, data = {}, token, { limit = LIMIT } = {}) => post(new URL("/api/fixes/cli/" + route, ACCOUNT_ORIGIN), data, token, limit);

/** Asks caelo.sh whether Caelo Guard is on for this CI token and repository. */
export const callGuardCi = (data, token) => post(new URL("/api/fixes/guard/ci", ACCOUNT_ORIGIN), data, token);

/** Confirms that Guard is on, now, for this CI token and repository. Otherwise throws an error for guardProblem. */
export async function confirmGuard(repository, token) {
  const access = await callGuardCi({ repository }, token);
  if (access.guard !== true || access.repository !== repository.toLowerCase() || !Number.isSafeInteger(access.paidUntil) ||
      access.paidUntil <= Date.now() / 1000) throw apiError("caelo.sh sent an unexpected answer.", 200, "unexpected_answer");
  return access;
}

// Caelo's own words for each refusal. The text caelo.sh sends is never printed in CI, because it could carry a credential.
const GUARD_PROBLEMS = new Map([
  ["token_invalid", "caelo.sh does not recognise this token. It was replaced, removed or copied incompletely. Make a new one at https://caelo.sh/guard/setup and update the CAELO_GUARD_TOKEN secret."],
  ["repo_mismatch", "This token was made for another repository name. Was the repository renamed or moved? Open https://caelo.sh/guard/setup, stop watching the old name and add the new one. Then update the CAELO_GUARD_TOKEN secret."],
  ["guard_required", "The Guard plan on the account that made this token is not active. It ended, or a payment failed or was refunded. Check it at https://caelo.sh/account. On the monthly renewal day the payment can take a few minutes to confirm."],
  ["repo_capacity_required", "The account watches more repositories than its plan covers, and this one is over the limit. Check https://caelo.sh/guard/setup."],
  ["attack_pack_required", "The plan on the account that made this token does not include the paid checks. Check it at https://caelo.sh/account."],
  ["guard_unconfirmed", "The payment provider could not confirm the plan just now. Try again in a few minutes."],
  ["unexpected_answer", "caelo.sh sent an unexpected answer."],
]);
export const guardProblem = (error) => GUARD_PROBLEMS.get(error?.code) ?? "caelo.sh could not be reached or could not answer. Try again in a few minutes.";

/** The attack checks included with Guard, for the same CI token and repository. */
export const callGuardAttackPack = (data, token, limit) => post(new URL("/api/fixes/guard/attack-pack", ACCOUNT_ORIGIN), data, token, limit);

/** The Pocket release tools, for the CI token of a repository on a Pocket plan. */
/** Below a refusal of a Guard command. The heartbeat and offline checks never print it. */
export const GUARD_PRICE_LINE = "Caelo Guard is US$249/month before tax for one GitHub repository: https://caelo.sh/features#guard";
export const callGuardPocketPack = (data, token, limit) => post(new URL("/api/fixes/guard/pocket-pack", ACCOUNT_ORIGIN), data, token, limit);

/**
 * Sends a Guard alert to the subscriber's own Slack incoming webhook or HTTPS address. https only, no
 * redirects, and the answer is not read. Resolves to true when the receiver answered 2xx.
 */
export function sendAlert(target, data) {
  return new Promise((resolve) => {
    let url;
    try { url = new URL(target); } catch { return resolve(false); }
    if (!ALERT_PROTOCOLS.includes(url.protocol) || url.username || url.password) return resolve(false);
    const body = JSON.stringify(data);
    const req = (url.protocol === "https:" ? https : http).request(url, { method: "POST", headers: { "Content-Type": "application/json", "Content-Length": Buffer.byteLength(body), "User-Agent": "caelo-guard" }, agent: false, rejectUnauthorized: true }, (res) => {
      res.resume();
      clearTimeout(timer);
      resolve(res.statusCode >= 200 && res.statusCode < 300);
    });
    const timer = setTimeout(() => req.destroy(new Error("timeout")), TIMEOUT);
    req.on("error", () => { clearTimeout(timer); resolve(false); });
    req.end(body);
  });
}

function post(url, data, token, limit = LIMIT) {
  return new Promise((resolve, reject) => {
    const body = JSON.stringify(data);
    const headers = { "Content-Type": "application/json", "Content-Length": Buffer.byteLength(body), "User-Agent": "caelo-cli" };
    if (token) headers.Authorization = "Bearer " + token;
    const req = (url.protocol === "https:" ? https : http).request(url, { method: "POST", headers, agent: false, rejectUnauthorized: true }, (res) => {
      const chunks = [];
      let size = 0;
      res.on("data", (chunk) => {
        size += chunk.length;
        if (size > limit) req.destroy(new Error("response too large"));
        else chunks.push(chunk);
      });
      res.on("error", () => reject(unreachable()));
      res.on("end", () => {
        clearTimeout(timer);
        let json;
        try { json = JSON.parse(Buffer.concat(chunks).toString("utf8")); } catch { /* handled below */ }
        if (!json || typeof json !== "object") return reject(unreachable());
        if (res.statusCode === 200) return resolve(json);
        reject(apiError(clean(String(json.message || "caelo.sh could not complete the request."), 300), res.statusCode, String(json.error || "error")));
      });
    });
    const timer = setTimeout(() => req.destroy(new Error("timeout")), TIMEOUT);
    req.on("error", () => { clearTimeout(timer); reject(unreachable()); });
    req.end(body);
  });
}
