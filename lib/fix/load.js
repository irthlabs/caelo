// Loads the fixers. Each list lives in its own file; a list that is not part of this build is empty.
import { existsSync } from "node:fs";

export async function loadFixers() {
  const all = [];
  for (const name of ["fixers-config.js", "fixers-code.js", "fixers-attack-a.js", "fixers-attack-b.js"]) {
    const url = new URL(name, import.meta.url);
    if (existsSync(url)) all.push(...(await import(url.href)).fixers);
  }
  return all;
}

/**
 * The attack fixers only: from a verified pack in Caelo's private folder ({ fixersA, fixersB } file URLs from
 * lib/attack-pack.js), or else the ones in this build. Empty when there are none.
 */
export async function loadAttackFixers(pack) {
  const all = [];
  const urls = pack ? [pack.fixersA, pack.fixersB] : ["fixers-attack-a.js", "fixers-attack-b.js"].map((name) => new URL(name, import.meta.url));
  for (const url of urls) if (existsSync(url)) all.push(...(await import(url.href)).fixers);
  return all;
}
