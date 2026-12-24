import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";

const text = path => fs.readFileSync(new URL("../" + path, import.meta.url), "utf8").replaceAll("\r\n", "\n");
const json = path => JSON.parse(text(path));
const latest = { command: "npx", args: ["-y", "caelo", "--mcp"] };

test("every host manifest names Caelo and starts the same published scanner", () => {
  const portable = json("plugins/caelo/plugin.json");
  assert.equal(portable.name, "caelo");
  assert.equal(portable.extensions["com.openai"].interface.category, "Security");
  for (const file of ["plugins/caelo/mcp.json", "plugins/caelo/.mcp.json", "gemini-extension.json", "plugins/caelo/.claude-plugin/plugin.json"]) {
    const servers = json(file).mcpServers;
    assert.deepEqual(Object.keys(servers), ["caelo"], file);
    assert.deepEqual(servers.caelo.args, ["-y", "caelo@0.1.11", "--mcp"], file);
  }
  for (const file of [".agents/plugins/marketplace.json", ".claude-plugin/marketplace.json", ".cursor-plugin/marketplace.json", ".github/plugin/marketplace.json"]) {
    const catalog = json(file);
    assert.equal(catalog.name, "caelo", file);
    const source = catalog.plugins[0].source.path ?? catalog.plugins[0].source;
    assert.ok(fs.existsSync(new URL("../" + source + "/plugin.json", import.meta.url)), file);
  }
});

test("plugin versions follow the package version", () => {
  const { version } = json("package.json");
  for (const file of ["plugins/caelo/plugin.json", "plugins/caelo/.cursor-plugin/plugin.json", "plugins/caelo/.claude-plugin/plugin.json", "gemini-extension.json"]) {
    assert.equal(json(file).version, version, file);
  }
});

test("each one-click button carries the documented command", () => {
  for (const file of ["README.md", "docs/install.md"]) {
    const page = text(file);
    const link = prefix => {
      const found = page.match(new RegExp(`\\]\\((${prefix.replace(/[.?]/g, "\\$&")}[^)]*)\\)`));
      assert.ok(found, `${file}: ${prefix}`);
      return new URL(found[1]).searchParams;
    };
    for (const prefix of ["https://cursor.com/en/install-mcp?", "https://lmstudio.ai/install-mcp?"]) {
      assert.deepEqual(JSON.parse(Buffer.from(link(prefix).get("config"), "base64").toString()), latest, prefix);
    }
    assert.deepEqual(JSON.parse(link("https://kiro.dev/launch/mcp/add?").get("config")), latest);
    const goose = link("https://goose-docs.ai/extension?");
    assert.deepEqual([goose.get("cmd"), ...goose.getAll("arg")], [latest.command, ...latest.args]);
    for (const scheme of ["vscode", "vscode-insiders"]) {
      const target = link(`https://insiders.vscode.dev/redirect?url=${scheme}%3A`).get("url");
      assert.ok(target.startsWith(`${scheme}:mcp/install?`));
      assert.deepEqual(JSON.parse(decodeURIComponent(target.split("?")[1])), { name: "caelo", ...latest });
    }
  }
});

test("the install guide's JSON settings parse and point at Caelo", () => {
  const blocks = ["docs/install.md", "llms-install.md"].flatMap(file => [...text(file).matchAll(/```json\n([\s\S]*?)```/g)]);
  assert.ok(blocks.length >= 5);
  for (const [, block] of blocks) {
    const settings = Object.values(JSON.parse(block))[0];
    const servers = settings.servers ?? settings;
    assert.deepEqual([servers.caelo.command, servers.caelo.args].flat(2).filter(Boolean), ["npx", "-y", "caelo", "--mcp"]);
  }
});

test("the skill scans on request and keeps offers conditional", () => {
  const skill = text("plugins/caelo/skills/caelo/SKILL.md");
  for (const phrase of ["Run only when the user requests a scan", "eligible nonempty repair plan", "ongoing GitHub", "No automated sales messages"]) assert.ok(skill.includes(phrase), phrase);
  for (const file of ["plugins/caelo/skills/caelo/SKILL.md", "docs/install.md", "llms-install.md"]) assert.ok(!/[\u2013\u2014]/.test(text(file)), file);
});
