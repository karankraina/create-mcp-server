#!/usr/bin/env node

import { program } from "commander";
import chalk from "chalk";
import fs from "node:fs/promises";
import path from "node:path";
import os from "node:os";
import {
  downloadTemplate,
  extractTemplate,
  moveToTarget,
  printSuccess,
} from "./lib.js";

program
  .name("setup-mcp-server")
  .description("Scaffold a new MCP server from the mcp-typescript template")
  .version("0.1.0")
  .argument("[project-name]", "Name of the project directory", "my-mcp-server")
  .action(run);

program.parse();

async function run(projectName) {
  console.log();
  console.log(
    chalk.bold.cyan("setup-mcp-server") +
      chalk.dim(" - scaffold an MCP server in seconds")
  );
  console.log();

  const targetDir = path.resolve(process.cwd(), projectName);

  if (
    await fs
      .access(targetDir)
      .then(() => true)
      .catch(() => false)
  ) {
    const entries = await fs.readdir(targetDir);
    if (entries.length > 0) {
      console.error(
        chalk.red(`Error: directory "${projectName}" already exists and is not empty.`)
      );
      process.exit(1);
    }
  }

  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), "setup-mcp-"));
  const tarballPath = path.join(tmpDir, "template.tar.gz");

  try {
    await downloadTemplate(tarballPath);
    await extractTemplate(tarballPath, tmpDir);
    await moveToTarget(tmpDir, targetDir, projectName);

    printSuccess(projectName);
  } catch (err) {
    console.error(chalk.red("\nSomething went wrong:"), err.message);
    process.exit(1);
  } finally {
    await fs.rm(tmpDir, { recursive: true, force: true }).catch(() => {});
  }
}
