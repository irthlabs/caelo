import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const text = path => readFileSync(new URL("../" + path, import.meta.url), "utf8").replaceAll("\r\n", "\n");

test("Caelo lists Pocket under security and says that its tools are part of the paid plan", () => {
  const catalog = JSON.parse(text(".claude-plugin/marketplace.json"));
  const entry = catalog.plugins.find(p => p.name === "caelo");
  assert.equal(entry.category, "security");
  const metadata = JSON.parse(text(entry.source + "/.claude-plugin/plugin.json"));
  assert.equal(metadata.repository, "https://github.com/irthlabs/caelo");
  assert.equal(metadata.description, entry.description);
  assert.match(entry.description, /\/caelo:pocket/);
  assert.match(text(entry.source + "/skills/pocket/SKILL.md"), /^disable-model-invocation: true$/m);
  assert.match(text(entry.source + "/skills/pocket/SKILL.md"), /"release" with offline false[\s\S]*caeloScan/, "the skill accepts a release review");
  const readme = text("README.md");
  assert.ok(readme.includes("US$999/month before tax** and includes Guard for up to five repositories"));
  assert.ok(readme.includes("The release tools are part of the paid plan. They are not in this package or this repository."));
  assert.doesNotMatch(readme, /build-pocket-preview|check-install|without a subscription/);
  assert.ok(readme.includes("https://caelo.sh/pocket"));
  assert.ok(readme.includes(metadata.repository + "/tree/master/plugins/caelo/skills/pocket"));
});
