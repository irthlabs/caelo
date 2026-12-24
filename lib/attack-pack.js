// The paid attack checks are not in the public npm package. After a paid Quick Fix, or on a Guard run, caelo.sh
// sends them as a pack: four module sources and a manifest with the Caelo version and the SHA-256 of each file,
// signed with the same key as Quick Fix grants. The pack is kept in a private folder per Caelo version, and its
// signature and hashes are checked again every time before anything in it is imported.
import { createHash, createPublicKey, verify } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { FIX_RELEASE } from "./fix/release.js";
import { privateDir } from "./private-dir.js";
import { stateDir } from "./quick-fix.js";
import { VERSION } from "./version.js";

export const PACK_FILES = ["lib/attack-rules-a.js", "lib/attack-rules-b.js", "lib/fix/fixers-attack-a.js", "lib/fix/fixers-attack-b.js"];
const PACK_LIMIT = 2 * 1024 * 1024;
const LIB = new URL("./", import.meta.url);
const RELEASE = /^\d{1,6}\.\d{1,6}\.\d{1,6}(?:-[0-9A-Za-z.-]{1,40})?$/;
const BAD = "The attack checks did not pass their integrity check, so they were not run.";
const fail = (message) => { const error = new Error(message); error.attackPack = true; throw error; };
const sha = (bytes) => createHash("sha256").update(bytes).digest("hex");
const fileOf = (dir, rel) => path.join(dir, ...rel.split("/"));

/** Where the pack for this Caelo version is kept: next to the Quick Fix state, never inside a project. */
export function packDir(version = VERSION) {
  if (!RELEASE.test(version)) fail(BAD);
  return path.join(path.dirname(stateDir()), "attack-pack", version);
}

/** The signed manifest: { version, files: [{ path, sha256 }] } in PACK_FILES order. Throws unless caelo.sh signed it for this version. */
function readManifest(token, config) {
  if (typeof token !== "string" || token.length > 8192 || !/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(token)) fail(BAD);
  const [body, signature] = token.split(".");
  const sig = Buffer.from(signature, "base64url");
  const key = createPublicKey({ key: Buffer.from(config.spki, "base64url"), format: "der", type: "spki" });
  if (sig.length !== 64 || key.asymmetricKeyType !== "ed25519" || !verify(null, Buffer.from(body, "ascii"), key, sig)) fail(BAD);
  let m;
  try { m = JSON.parse(new TextDecoder("utf8", { fatal: true }).decode(Buffer.from(body, "base64url"))); } catch { fail(BAD); }
  if (!m || m.v !== 1 || m.iss !== "caelo.sh" || m.aud !== "caelo-attack-pack" || m.kid !== config.kid || !Array.isArray(m.files) ||
      !RELEASE.test(m.version) || m.files.length !== PACK_FILES.length || !PACK_FILES.every((p, i) => m.files[i]?.path === p && /^[a-f0-9]{64}$/.test(m.files[i].sha256 ?? ""))) fail(BAD);
  if (m.version !== VERSION) fail(`The attack checks on caelo.sh are for Caelo ${m.version}, and this is Caelo ${VERSION}. To get them, run the same command with npx --yes caelo@${m.version} in place of caelo. There is nothing more to pay.`);
  return m;
}

/** Replaces one private file in a single step. */
function write(file, text) {
  fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
  const draft = `${file}.${process.pid}.tmp`;
  fs.rmSync(draft, { force: true });
  fs.writeFileSync(draft, text, { flag: "wx", mode: 0o600 });
  fs.renameSync(draft, file);
}

/** Checks an answer from caelo.sh and keeps it. Nothing is written unless every file matches the signed manifest. */
export function savePack(answer, root, { config = FIX_RELEASE, dir = packDir() } = {}) {
  const m = readManifest(answer?.manifest, config);
  const files = answer.files;
  if (!Array.isArray(files) || files.length !== PACK_FILES.length) fail(BAD);
  files.forEach((f, i) => { if (f?.path !== PACK_FILES[i] || typeof f.source !== "string" || sha(Buffer.from(f.source, "utf8")) !== m.files[i].sha256) fail(BAD); });
  privateDir(dir, root, "The attack check folder", fail);
  for (const f of files) write(fileOf(dir, f.path), f.source);
  write(path.join(dir, "manifest"), answer.manifest);
  return dir;
}

/** The files outside the pack that its modules import, as lib-relative paths. Each must exist in this build. */
function shared(file, source) {
  const out = [];
  for (const [, spec] of source.matchAll(/\b(?:from|import)\s*\(?\s*["'](\.{1,2}\/[^"']+)["']/g)) {
    const rel = path.posix.normalize(path.posix.join(path.posix.dirname(file), spec));
    if (PACK_FILES.includes(rel)) continue;
    if (!/^lib\/[\w/.-]+\.js$/.test(rel) || rel.includes("..") || !fs.existsSync(new URL(rel.slice(4), LIB))) fail(BAD);
    out.push(rel);
  }
  return out;
}

/**
 * Checks the kept pack again and makes it importable: its own modules stay byte for byte as signed, and each file
 * they import from Caelo itself gets a one-line module in the folder that re-exports this build's copy.
 * Returns the file URLs for loadAttackRules (scan.js) and loadAttackFixers (fix/load.js).
 */
export function verifiedPack(root, { config = FIX_RELEASE, dir = packDir() } = {}) {
  privateDir(dir, root, "The attack check folder", fail);
  let token;
  try { token = fs.readFileSync(path.join(dir, "manifest"), "ascii"); } catch { fail(BAD); }
  const m = readManifest(token, config);
  const links = new Set();
  for (const [i, rel] of PACK_FILES.entries()) {
    let bytes;
    try { bytes = fs.readFileSync(fileOf(dir, rel)); } catch { fail(BAD); }
    if (sha(bytes) !== m.files[i].sha256) fail(BAD);
    for (const link of shared(rel, bytes.toString("utf8"))) links.add(link);
  }
  write(path.join(dir, "package.json"), '{"type":"module"}\n');
  for (const rel of links) write(fileOf(dir, rel), `export * from ${JSON.stringify(new URL(rel.slice(4), LIB).href)};\n`);
  const url = (rel) => pathToFileURL(fileOf(dir, rel));
  return { rulesA: url(PACK_FILES[0]), rulesB: url(PACK_FILES[1]), fixersA: url(PACK_FILES[2]), fixersB: url(PACK_FILES[3]) };
}

/** Downloads, checks and keeps the pack for a signed-in account. caelo.sh answers 403 without a paid Quick Fix or Guard. */
export async function fetchPack(root, { token, claimDigest }) {
  const { callApi } = await import("./account-api.js");
  savePack(await callApi("attack-pack", claimDigest ? { claimDigest } : {}, token, { limit: PACK_LIMIT }), root);
  return verifiedPack(root);
}

/** The same for a Guard CI token and its repository. */
export async function fetchGuardPack(root, { token, repository }) {
  const { callGuardAttackPack } = await import("./account-api.js");
  savePack(await callGuardAttackPack({ repository }, token, PACK_LIMIT), root);
  return verifiedPack(root);
}

/** Turns the checks of a verified pack on for scanDir(root, { attacks: true }) and returns its fixers. */
export async function enableAttackChecks(pack) {
  const [{ loadAttackRules }, { loadAttackFixers }] = await Promise.all([import("./scan.js"), import("./fix/load.js")]);
  if (!await loadAttackRules(pack)) fail(BAD);
  const fixers = await loadAttackFixers(pack);
  if (!fixers.length) fail(BAD);
  return fixers;
}
