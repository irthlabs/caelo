import test, { mock } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { scanDir } from "../lib/scan.js";
import { formatReport, toJson } from "../lib/report.js";
import { redact } from "../lib/rules.js";
import { findGitDir } from "../lib/git.js";
import fs from "node:fs";
import { syncBuiltinESMExports } from "node:module";

test("each work budget preserves explicit partial coverage and withholds a grade", () => {
  const root = mkdtempSync(path.join(os.tmpdir(), "caelo-coverage-"));
  try {
    mkdirSync(path.join(root, "nested"));
    writeFileSync(path.join(root, "sample.sql"), "select 1;");
    writeFileSync(path.join(root, "nested", "example.txt"), "Ordinary text.");
    for (const [limit, reason] of Object.entries({
      files: "file_limit", entries: "entry_limit", directories: "directory_limit",
      milliseconds: "time_limit", projectBytes: "project_bytes_limit",
    })) {
      const result = scanDir(root, { limits: { [limit]: 0 } });
      assert.equal(result.status, "partial", limit);
      assert.ok(result.coverage.gaps[reason], limit);
      assert.equal(toJson(result).score, null, limit);
      assert.doesNotMatch(formatReport(result, { footer: true }), /Solid grade/);
    }
    const complete = scanDir(root);
    assert.equal(complete.status, "completed");
    assert.match(formatReport(complete, { footer: true }), /Solid grade/);
  } finally { rmSync(root, { recursive: true, force: true }); }
});

test("read failures and oversize text retain separate safe coverage reasons", () => {
  const root = mkdtempSync(path.join(os.tmpdir(), "caelo-size-"));
  try {
    writeFileSync(path.join(root, "large.txt"), "a".repeat(1_500_001));
    const result = scanDir(root);
    assert.equal(result.coverage.gaps.file_size, 1);
    assert.equal(scanDir(path.join(root, "missing")).coverage.gaps.directory_read, 1);
    assert.equal(toJson(result).status, "partial");
    assert.match(formatReport(result), /coverage gap: file_size \(1\)/);
  } finally { rmSync(root, { recursive: true, force: true }); }
});

test("redaction returns length without any value-derived prefix or suffix", () => {
  assert.equal(redact("sample-private-value"), "[redacted] (20 chars)");
});

test("Git discovery honors the selected root and validates linked metadata", () => {
  const root = mkdtempSync(path.join(os.tmpdir(), "caelo-git-scope-"));
  try {
    const work = path.join(root, "work");
    const metadata = path.join(root, "metadata");
    mkdirSync(work);
    mkdirSync(metadata);
    const gitfile = path.join(work, ".git");
    writeFileSync(gitfile, `gitdir: ${metadata}\n`);
    assert.equal(findGitDir(work, work), null);
    writeFileSync(path.join(metadata, "gitdir"), gitfile + "\n");
    assert.equal(findGitDir(work, work).gitDir, fs.realpathSync(metadata));
    const subfolder = path.join(work, "subfolder");
    mkdirSync(subfolder);
    assert.equal(findGitDir(subfolder, subfolder), null);
  } finally { rmSync(root, { recursive: true, force: true }); }
});

test("an unreadable nested directory marks the ordinary scan partial", () => {
  const root = mkdtempSync(path.join(os.tmpdir(), "caelo-unreadable-"));
  const nested = path.join(root, "nested");
  mkdirSync(nested);
  const original = fs.opendirSync;
  const replacement = mock.method(fs, "opendirSync", (directory, ...args) => {
    if (directory === nested) throw Object.assign(new Error("Read unavailable"), { code: "EACCES" });
    return original(directory, ...args);
  });
  syncBuiltinESMExports();
  try {
    const result = scanDir(root);
    assert.equal(result.status, "partial");
    assert.equal(result.coverage.gaps.directory_read, 1);
  } finally {
    replacement.mock.restore();
    syncBuiltinESMExports();
    rmSync(root, { recursive: true, force: true });
  }
});

test("known packaged archives are intentional exclusions while oversized text is partial", () => {
  const root = mkdtempSync(path.join(os.tmpdir(), "caelo-archives-"));
  try {
    for (const extension of ["mcpb", "vsix", "tgz"]) {
      writeFileSync(path.join(root, `candidate.${extension}`), Buffer.alloc(1_500_001));
    }
    const result = scanDir(root);
    assert.equal(result.status, "completed");
    assert.equal(result.skipped, 3);
    assert.deepEqual(result.coverage.gaps, {});
    writeFileSync(path.join(root, "ordinary.txt"), "a".repeat(1_500_001));
    assert.equal(scanDir(root).status, "partial");
  } finally { rmSync(root, { recursive: true, force: true }); }
});

test("exactly meeting the entry budget still completes the scan", () => {
  const root = mkdtempSync(path.join(os.tmpdir(), "caelo-entry-budget-"));
  try {
    writeFileSync(path.join(root, "first.txt"), "A normal file.");
    assert.equal(scanDir(root, { limits: { entries: 1 } }).status, "completed");
    writeFileSync(path.join(root, "second.txt"), "Another normal file.");
    assert.equal(scanDir(root, { limits: { entries: 1 } }).coverage.gaps.entry_limit, 1);
  } finally { rmSync(root, { recursive: true, force: true }); }
});

test("a large binary asset is not a coverage gap, whatever its extension; large text still is", () => {
  const root = mkdtempSync(path.join(os.tmpdir(), "caelo-asset-"));
  try {
    writeFileSync(path.join(root, "index.js"), "export const ok = 1;\n");
    writeFileSync(path.join(root, "model.glb"), Buffer.concat([Buffer.from("glTF\u0002\u0000\u0000\u0000", "latin1"), Buffer.alloc(1_600_000, 65)]));
    const asset = scanDir(root);
    assert.equal(asset.status, "completed");
    assert.equal(asset.skipped, 1);
    writeFileSync(path.join(root, "large.js"), "a".repeat(1_500_001));
    assert.equal(scanDir(root).coverage.gaps.file_size, 1);
  } finally { rmSync(root, { recursive: true, force: true }); }
});

/** Bytes like those of a video: noise, and a mark at the start of each packet. The same on every run. */
function video(size, packet = 188) {
  const bytes = Buffer.alloc(size); let n = 7;
  for (let i = 0; i < size; i++) { n = (n * 1103515245 + 12345) % 2147483648; bytes[i] = n >> 16; }
  if (packet) for (let i = packet - 188; i < size; i += packet) bytes[i] = 0x47;
  return bytes;
}

test("a code file with a NUL byte is read like any other, because its runtime still runs it", () => {
  const root = mkdtempSync(path.join(os.tmpdir(), "caelo-nul-")), key = ["sk_live_", "51Hq8ZtWm4Rk7Vb2Nc9Xp3Ld"].join("");
  try {
    writeFileSync(path.join(root, "pay.js"), `// a \0 in a comment\nconst k = "${key}";\n`);
    writeFileSync(path.join(root, "wide.py"), Buffer.from(`K = "${key}"\n`, "utf16le")); // UTF-16 without a mark
    writeFileSync(path.join(root, "data.dat"), `\0${key}\n`);
    writeFileSync(path.join(root, "clip.ts"), video(300_000));
    const shaped = Buffer.from(`G = "\0"; // ${"x".repeat(200)}\nK = "${key}"\n`); shaped[188] = 0x47;
    writeFileSync(path.join(root, "shaped.ts"), shaped); // the marks of a video packet do not make it one
    writeFileSync(path.join(root, "deploy.bash"), `K=${key}\n# \0\n`);
    writeFileSync(path.join(root, "Dockerfile"), `ENV K ${key}\n# \0\n`);
    writeFileSync(path.join(root, "release"), `#!/bin/sh\nK=${key}\n# \0\n`);
    const read = [], unreadable = [], r = scanDir(root, { onRead: (f) => read.push(f), onUnreadable: (f) => unreadable.push(f) });
    assert.deepEqual(read.sort(), ["Dockerfile", "deploy.bash", "pay.js", "release", "shaped.ts", "wide.py"]);
    assert.deepEqual(unreadable, ["clip.ts"], "it has the name of code, so a person may want to look");
    assert.deepEqual(r.findings.map((f) => f.file + ":" + f.line).sort(), ["Dockerfile:1", "deploy.bash:1", "pay.js:2", "release:2", "shaped.ts:2", "wide.py:1"]);
    assert.equal(r.status, "completed"); assert.equal(r.skipped, 2);
    writeFileSync(path.join(root, "large.js"), "\0" + "a".repeat(1_500_001));
    assert.equal(scanDir(root).coverage.gaps.file_size, 1, "a large one is a gap, not a picture");
    rmSync(path.join(root, "large.js"));
    writeFileSync(path.join(root, "00001.MTS"), video(1_700_000, 192)); // a camera writes 4 more bytes before each packet
    writeFileSync(path.join(root, "segment.ts"), video(1_700_000, 0)); // an encrypted part of a stream
    assert.equal(scanDir(root).status, "completed", "a large video is not a coverage gap");
  } finally { rmSync(root, { recursive: true, force: true }); }
});

test("a Git LFS placeholder is not reported as a file that was read", () => {
  const root = mkdtempSync(path.join(os.tmpdir(), "caelo-lfs-"));
  try {
    for (const name of ["schema.sql", "model.onnx"]) writeFileSync(path.join(root, name), "version https://git-lfs.github.com/spec/v1\noid sha256:" + "a".repeat(64) + "\nsize 48211\n");
    writeFileSync(path.join(root, "a.js"), "export const a = 1;\n");
    const read = [], placeholders = [], r = scanDir(root, { onRead: (f) => read.push(f), onPlaceholder: (f) => placeholders.push(f) });
    assert.deepEqual(read, ["a.js"]); assert.deepEqual(placeholders, ["schema.sql"], "only a file that Caelo would check");
    assert.equal(r.status, "completed", "a free scan and Guard go on as before");
  } finally { rmSync(root, { recursive: true, force: true }); }
});
