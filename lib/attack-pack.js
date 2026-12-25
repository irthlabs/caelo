// The paid attack checks. After a paid Quick Fix, or on a Guard run, caelo.sh sends them as a signed pack (lib/paid-pack.js).
import { fail, paidPack, PACK_LIMIT } from "./paid-pack.js";

export const PACK_FILES = ["lib/attack-rules-a.js", "lib/attack-rules-b.js", "lib/fix/fixers-attack-a.js", "lib/fix/fixers-attack-b.js"];
const BAD = "The attack checks did not pass their integrity check, so they were not run.";
const pack = paidPack({ paths: PACK_FILES, audience: "caelo-attack-pack", folder: "attack-pack", name: "The attack checks", folderName: "The attack check folder" });
export const packDir = pack.dir;
export const savePack = pack.save;

/** The file URLs for loadAttackRules (scan.js) and loadAttackFixers (fix/load.js), checked again now. */
export function verifiedPack(root, options) {
  const [rulesA, rulesB, fixersA, fixersB] = pack.verified(root, options);
  return { rulesA, rulesB, fixersA, fixersB };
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
