import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { imageTags } from "../.github/image-tags.mjs";

test("only a stable published release promotes latest", () => {
  const base = { sha: "a".repeat(40), version: "0.1.3", ref: "v0.1.3", prerelease: false };
  assert.ok(imageTags({ ...base, event: "release" }).some((tag) => tag.endsWith(":latest")));
  for (const event of ["workflow_dispatch", "push"]) {
    assert.ok(imageTags({ ...base, event }).every((tag) => !tag.endsWith(":latest")));
  }
  assert.ok(imageTags({ ...base, event: "release", prerelease: true }).every((tag) => !tag.endsWith(":latest")));
  assert.throws(() => imageTags({ ...base, event: "release", ref: "v0.1.2" }));
});

test("the image goes to the account that owns the repository, as the Dockerfile says", () => {
  const read = (name) => readFileSync(new URL("../" + name, import.meta.url), "utf8");
  const owner = /github\.com\/([^/]+\/caelo)/.exec(JSON.stringify(JSON.parse(read("package.json")).repository))[1];
  const tags = imageTags({ sha: "a".repeat(40), version: "0.1.3", ref: "v0.1.3", prerelease: false, event: "release" });
  for (const tag of tags) assert.ok(tag.startsWith(`ghcr.io/${owner}:`), tag);
  const shown = read("Dockerfile").match(/ghcr\.io\/[\w./-]+/g);
  assert.ok(shown.length > 0 && shown.every((image) => image === `ghcr.io/${owner}`), String(shown));
});
