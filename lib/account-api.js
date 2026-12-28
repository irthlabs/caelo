// Account requests and optional notifications. It is loaded by `login`, `logout`, `account`,
// `guard`, `guard ci` and a signed-in `--apply-fix` or `--fix --apply`, never by a scan, --json or --mcp.
import dns from "node:dns/promises";
import http from "node:http";
import https from "node:https";
import net from "node:net";
import { ACCOUNT_ORIGIN } from "./account-release.js";
import { ALERT_PROTOCOLS } from "./guard-release.js";
import { isPublicAddress } from "./guard/journeys.js";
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

const SLACK_HOSTS = new Set(["hooks.slack.com", "hooks.govslack.com"]);

/**
 * Sends a Guard alert to the subscriber's own Slack incoming webhook or HTTPS address. https only (port 443,
 * public unicast IP pinned via DNS lookup), no redirects, and socket is destroyed immediately on status headers
 * so unclosed bodies cannot hang CI. Resolves to true when the receiver answered 2xx.
 */
export async function sendAlert(target, data, { slack = false } = {}) {
  let url;
  try { url = new URL(target); } catch { return false; }
  if (!ALERT_PROTOCOLS.includes(url.protocol) || url.username || url.password) return false;
  let pinned = null;
  if (url.protocol === "https:") {
    if (url.port && url.port !== "443") return false;
    const host = url.hostname.toLowerCase();
    if (!host || host === "localhost" || host.endsWith(".localhost") || host.endsWith(".local") || host.endsWith(".internal")) return false;
    if (slack && !SLACK_HOSTS.has(host)) return false;
    const bare = host.startsWith("[") && host.endsWith("]") ? host.slice(1, -1) : host;
    if (net.isIP(bare)) {
      if (!isPublicAddress(bare)) return false;
      pinned = { address: bare, family: net.isIP(bare) };
    } else {
      try {
        const records = await dns.lookup(bare, { all: true, verbatim: true });
        if (!Array.isArray(records) || !records.length || !records.every((r) => isPublicAddress(r.address) && net.isIP(r.address) === r.family)) return false;
        pinned = records[0];
      } catch { return false; }
    }
  }
  return new Promise((resolve) => {
    let settled = false;
    const done = (ok) => { if (!settled) { settled = true; clearTimeout(timer); resolve(ok); } };
    const body = JSON.stringify(data);
    const reqOpts = {
      method: "POST",
      headers: { "Content-Type": "application/json", "Content-Length": Buffer.byteLength(body), "User-Agent": "caelo-guard" },
      agent: false,
      rejectUnauthorized: true,
    };
    if (pinned) reqOpts.lookup = (_host, opts, cb) => {
      const doneCb = typeof opts === "function" ? opts : cb;
      const wantAll = typeof opts === "object" && opts?.all;
      doneCb(null, wantAll ? [{ address: pinned.address, family: pinned.family }] : pinned.address, pinned.family);
    };
    const req = (url.protocol === "https:" ? https : http).request(url, reqOpts, (res) => {
      const ok = res.statusCode >= 200 && res.statusCode < 300;
      done(ok);
      res.destroy();
      req.destroy();
    });
    const timer = setTimeout(() => { req.destroy(new Error("timeout")); done(false); }, TIMEOUT);
    req.on("error", () => done(false));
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
