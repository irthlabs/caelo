// Signed packs for tests, made with a key of the test. The real paid modules are not in this repository.
import { createHash, generateKeyPairSync, sign } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { PACK_FILES } from "../lib/attack-pack.js";
import { VERSION } from "../lib/version.js";

const pair = generateKeyPairSync("ed25519");
export const release = { enabled: true, kid: "test-runtime", spki: pair.publicKey.export({ type: "spki", format: "der" }).toString("base64url") };

export function signedPack(audience, files, { key = pair.privateKey, version = VERSION, change = false } = {}) {
  const manifest = { v: 1, iss: "caelo.sh", aud: audience, kid: release.kid, version, files: files.map((f) => ({ path: f.path, sha256: createHash("sha256").update(f.source).digest("hex") })) };
  const body = Buffer.from(JSON.stringify(manifest)).toString("base64url");
  return { manifest: body + "." + sign(null, Buffer.from(body), key).toString("base64url"), files: files.map((f, i) => (change && i === 0 ? { ...f, source: f.source + "globalThis.x = 1;\n" } : f)) };
}

// One stand-in paid check: it reports each line with the words "paid check: NAME".
const RULES = {
  "lib/attack-rules-a.js": "export const ATTACK_RULES_A = [];\nexport const attackAFindings = () => [];\n",
  "lib/attack-rules-b.js": `export const ATTACK_RULES_B = ["attack.stand-in"], ATTACK_PROVEN = ATTACK_RULES_B;
export const attackHitsB = (file, text) => [...text.matchAll(/paid check: (\\w+)/g)].map((m) => ({ ruleId: ATTACK_RULES_B[0], index: m.index, severity: "high", title: "A stand-in problem with " + m[1], why: "Risk: a stand-in reason.", fix: "Fix: the stand-in repair." }));
export const rlsProjectHits = () => [];\n`,
};
export const attackPack = ({ rule = "attack.stand-in", ...options } = {}) => signedPack("caelo-attack-pack", PACK_FILES.map((p) => ({ path: p, source: RULES[p]?.replace("attack.stand-in", rule) ?? 'export const fixers = [{ id: "stand-in" }];\n' })), options);

/** Makes a copy of the CLI trust the test key. */
export function trust(app) {
  const file = path.join(app, "lib", "fix", "release.js");
  fs.writeFileSync(file, fs.readFileSync(file, "utf8").replace(/export const FIX_RELEASE = .*/, `export const FIX_RELEASE = ${JSON.stringify(release)};`));
}
