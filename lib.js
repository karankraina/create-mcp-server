import ora from "ora";
import { pipeline } from "node:stream/promises";
import { createWriteStream } from "node:fs";
import fs from "node:fs/promises";
import path from "node:path";
import * as tar from "tar";

const TEMPLATE_REPO = "karankraina/mcp-typescript";
export const TARBALL_URL = `https://github.com/${TEMPLATE_REPO}/archive/refs/heads/main.tar.gz`;

export async function downloadTemplate(dest) {
  const spinner = ora("Downloading template from GitHub...").start();

  const res = await fetch(TARBALL_URL, { redirect: "follow" });
  if (!res.ok) {
    spinner.fail("Download failed");
    throw new Error(`GitHub responded with ${res.status} ${res.statusText}`);
  }

  await pipeline(res.body, createWriteStream(dest));
  spinner.succeed("Template downloaded");
}

export async function extractTemplate(tarballPath, tmpDir) {
  const spinner = ora("Extracting template...").start();

  await tar.x({
    file: tarballPath,
    cwd: tmpDir,
  });

  spinner.succeed("Template extracted");
}

export async function moveToTarget(tmpDir, targetDir, projectName) {
  const spinner = ora("Setting up project...").start();

  const extracted = await fs.readdir(tmpDir);
  const templateDir = extracted.find(
    (entry) => entry !== "template.tar.gz"
  );

  if (!templateDir) {
    spinner.fail("Setup failed");
    throw new Error("Could not locate extracted template directory");
  }

  const srcDir = path.join(tmpDir, templateDir);
  await fs.rename(srcDir, targetDir).catch(async () => {
    await copyDir(srcDir, targetDir);
  });

  const pkgPath = path.join(targetDir, "package.json");
  try {
    const pkg = JSON.parse(await fs.readFile(pkgPath, "utf-8"));
    pkg.name = projectName;
    pkg.version = "0.1.0";
    await fs.writeFile(pkgPath, JSON.stringify(pkg, null, 2) + "\n");
  } catch {
    // template may not have a package.json - skip silently
  }

  spinner.succeed("Project scaffolded");
}

export async function copyDir(src, dest) {
  await fs.mkdir(dest, { recursive: true });
  const entries = await fs.readdir(src, { withFileTypes: true });
  for (const entry of entries) {
    const srcPath = path.join(src, entry.name);
    const destPath = path.join(dest, entry.name);
    if (entry.isDirectory()) {
      await copyDir(srcPath, destPath);
    } else {
      await fs.copyFile(srcPath, destPath);
    }
  }
}

export function printSuccess(projectName) {
  console.log();
  console.log("Done! Your MCP server is ready.");
  console.log();
  console.log(`  cd ${projectName}`);
  console.log("  npm install");
  console.log("  cp sample.env .env");
  console.log("  npm run build");
  console.log("  npm start");
  console.log();
}
