// The Caelo Pocket release tools. caelo.sh sends them as a signed pack (lib/paid-pack.js) while Pocket is active.
import { paidPack, PACK_LIMIT } from "./paid-pack.js";

export const POCKET_FILES = ["lib/pocket-collect.js", "lib/pocket-controls.js", "lib/pocket-github.js", "lib/pocket-guide.js",
  "lib/pocket-html.js", "lib/pocket-import.js", "lib/pocket-json.js", "lib/pocket-review.js", "lib/pocket-sarif.js"];
const pack = paidPack({ paths: POCKET_FILES, audience: "caelo-pocket-pack", folder: "pocket-pack", name: "The Pocket release tools", folderName: "The Pocket tools folder" });

/** Asks caelo.sh now, checks the answer and returns the URL of the command. access is { token } or { token, repository }. */
export async function fetchPocketTools(root, { token, repository }) {
  const { callApi, callGuardPocketPack } = await import("./account-api.js");
  pack.save(repository ? await callGuardPocketPack({ repository }, token, PACK_LIMIT) : await callApi("pocket-pack", {}, token, { limit: PACK_LIMIT }), root);
  return pack.verified(root)[POCKET_FILES.indexOf("lib/pocket-review.js")];
}
