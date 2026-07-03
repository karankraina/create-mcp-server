import { describe, it, beforeEach, afterEach, mock } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import path from "node:path";
import os from "node:os";
import { Readable } from "node:stream";
import { execSync } from "node:child_process";

import {
  copyDir,
  moveToTarget,
  downloadTemplate,
  extractTemplate,
  printSuccess,
  TARBALL_URL,
} from "../lib.js";

let tmpRoot;

beforeEach(async () => {
  tmpRoot = await fs.mkdtemp(path.join(os.tmpdir(), "mcp-test-"));
});

afterEach(async () => {
  await fs.rm(tmpRoot, { recursive: true, force: true });
});

// ─── copyDir ────────────────────────────────────────────────────────────────

describe("copyDir", () => {
  it("copies a flat directory", async () => {
    const src = path.join(tmpRoot, "src");
    const dest = path.join(tmpRoot, "dest");
    await fs.mkdir(src);
    await fs.writeFile(path.join(src, "a.txt"), "hello");
    await fs.writeFile(path.join(src, "b.txt"), "world");

    await copyDir(src, dest);

    assert.equal(await fs.readFile(path.join(dest, "a.txt"), "utf-8"), "hello");
    assert.equal(await fs.readFile(path.join(dest, "b.txt"), "utf-8"), "world");
  });

  it("copies nested directories recursively", async () => {
    const src = path.join(tmpRoot, "src");
    await fs.mkdir(path.join(src, "sub", "deep"), { recursive: true });
    await fs.writeFile(path.join(src, "root.txt"), "r");
    await fs.writeFile(path.join(src, "sub", "mid.txt"), "m");
    await fs.writeFile(path.join(src, "sub", "deep", "leaf.txt"), "l");

    const dest = path.join(tmpRoot, "dest");
    await copyDir(src, dest);

    assert.equal(await fs.readFile(path.join(dest, "root.txt"), "utf-8"), "r");
    assert.equal(await fs.readFile(path.join(dest, "sub", "mid.txt"), "utf-8"), "m");
    assert.equal(
      await fs.readFile(path.join(dest, "sub", "deep", "leaf.txt"), "utf-8"),
      "l"
    );
  });

  it("creates the destination directory if it does not exist", async () => {
    const src = path.join(tmpRoot, "src");
    await fs.mkdir(src);
    await fs.writeFile(path.join(src, "file.txt"), "data");

    const dest = path.join(tmpRoot, "nested", "dest");
    await copyDir(src, dest);

    assert.equal(await fs.readFile(path.join(dest, "file.txt"), "utf-8"), "data");
  });
});

// ─── moveToTarget ───────────────────────────────────────────────────────────

describe("moveToTarget", () => {
  it("moves extracted template to target and rewrites package.json name/version", async () => {
    const fakeExtracted = path.join(tmpRoot, "mcp-typescript-main");
    await fs.mkdir(path.join(fakeExtracted, "src"), { recursive: true });
    await fs.writeFile(
      path.join(fakeExtracted, "package.json"),
      JSON.stringify({ name: "original", version: "9.9.9", description: "test" })
    );
    await fs.writeFile(path.join(fakeExtracted, "src", "index.ts"), "// code");

    const targetDir = path.join(tmpRoot, "my-project");
    await moveToTarget(tmpRoot, targetDir, "my-project");

    const pkg = JSON.parse(
      await fs.readFile(path.join(targetDir, "package.json"), "utf-8")
    );
    assert.equal(pkg.name, "my-project");
    assert.equal(pkg.version, "0.1.0");
    assert.equal(pkg.description, "test");

    const src = await fs.readFile(path.join(targetDir, "src", "index.ts"), "utf-8");
    assert.equal(src, "// code");
  });

  it("throws when no extracted directory is found", async () => {
    const emptyTmp = path.join(tmpRoot, "empty");
    await fs.mkdir(emptyTmp);
    await fs.writeFile(path.join(emptyTmp, "template.tar.gz"), "");

    await assert.rejects(
      () => moveToTarget(emptyTmp, path.join(tmpRoot, "target"), "target"),
      { message: "Could not locate extracted template directory" }
    );
  });

  it("succeeds even when package.json is missing from template", async () => {
    const fakeExtracted = path.join(tmpRoot, "template-dir");
    await fs.mkdir(fakeExtracted);
    await fs.writeFile(path.join(fakeExtracted, "README.md"), "# hi");

    const targetDir = path.join(tmpRoot, "no-pkg-project");
    await moveToTarget(tmpRoot, targetDir, "no-pkg-project");

    const readme = await fs.readFile(path.join(targetDir, "README.md"), "utf-8");
    assert.equal(readme, "# hi");
  });
});

// ─── downloadTemplate ───────────────────────────────────────────────────────

describe("downloadTemplate", () => {
  it("downloads and writes tarball to disk on success", async () => {
    const body = "fake-tarball-content";
    const mockFetch = mock.fn(() =>
      Promise.resolve({
        ok: true,
        status: 200,
        body: Readable.toWeb(Readable.from([Buffer.from(body)])),
      })
    );
    mock.method(globalThis, "fetch", mockFetch);

    const dest = path.join(tmpRoot, "template.tar.gz");
    await downloadTemplate(dest);

    assert.equal(mockFetch.mock.callCount(), 1);
    assert.equal(mockFetch.mock.calls[0].arguments[0], TARBALL_URL);

    const written = await fs.readFile(dest, "utf-8");
    assert.equal(written, body);

    mock.restoreAll();
  });

  it("throws on non-OK response", async () => {
    mock.method(globalThis, "fetch", () =>
      Promise.resolve({ ok: false, status: 404, statusText: "Not Found" })
    );

    const dest = path.join(tmpRoot, "fail.tar.gz");
    await assert.rejects(() => downloadTemplate(dest), {
      message: "GitHub responded with 404 Not Found",
    });

    mock.restoreAll();
  });
});

// ─── extractTemplate ────────────────────────────────────────────────────────

describe("extractTemplate", () => {
  it("extracts a real tarball into the target directory", async () => {
    const contentDir = path.join(tmpRoot, "content");
    await fs.mkdir(contentDir);
    await fs.writeFile(path.join(contentDir, "hello.txt"), "world");

    const tarball = path.join(tmpRoot, "archive.tar.gz");
    execSync(`tar -czf "${tarball}" -C "${tmpRoot}" content`);

    const extractDir = path.join(tmpRoot, "out");
    await fs.mkdir(extractDir);

    await extractTemplate(tarball, extractDir);

    const result = await fs.readFile(
      path.join(extractDir, "content", "hello.txt"),
      "utf-8"
    );
    assert.equal(result, "world");
  });
});

// ─── printSuccess ───────────────────────────────────────────────────────────

describe("printSuccess", () => {
  it("prints the project name and next-step commands", () => {
    const logs = [];
    mock.method(console, "log", (...args) => logs.push(args.join(" ")));

    printSuccess("awesome-server");

    mock.restoreAll();

    const output = logs.join("\n");
    assert.ok(output.includes("awesome-server"), "should contain project name");
    assert.ok(output.includes("cd awesome-server"), "should include cd command");
    assert.ok(output.includes("npm install"), "should include npm install");
    assert.ok(output.includes("npm run build"), "should include build step");
    assert.ok(output.includes("npm start"), "should include start step");
  });
});

// ─── CLI integration ────────────────────────────────────────────────────────

describe("CLI (integration)", () => {
  it("exits with error when target directory is not empty", async () => {
    const existing = path.join(tmpRoot, "taken");
    await fs.mkdir(existing);
    await fs.writeFile(path.join(existing, "file.txt"), "occupied");

    const cliPath = path.resolve(import.meta.dirname, "..", "index.js");

    try {
      execSync(`node "${cliPath}" "${existing}"`, {
        stdio: "pipe",
        timeout: 10_000,
      });
      assert.fail("should have thrown");
    } catch (err) {
      const stderr = err.stderr?.toString() || "";
      const stdout = err.stdout?.toString() || "";
      const combined = stderr + stdout;
      assert.ok(
        combined.includes("already exists and is not empty"),
        `expected non-empty directory error, got: ${combined}`
      );
    }
  });

  it("prints help with --help flag", () => {
    const output = execSync("node index.js --help", {
      cwd: path.resolve(import.meta.dirname, ".."),
      encoding: "utf-8",
      timeout: 5_000,
    });

    assert.ok(output.includes("setup-mcp-server"), "should show program name");
    assert.ok(output.includes("project-name"), "should show project-name argument");
  });

  it("prints version with --version flag", () => {
    const output = execSync("node index.js --version", {
      cwd: path.resolve(import.meta.dirname, ".."),
      encoding: "utf-8",
      timeout: 5_000,
    });

    assert.ok(output.trim().includes("0.1.0"));
  });
});
