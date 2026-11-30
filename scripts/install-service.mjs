import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const packageDir = dirname(dirname(fileURLToPath(import.meta.url)));
const agentDir = process.env.PI_CODING_AGENT_DIR?.trim() || join(homedir(), ".pi", "agent");
const templatePath = join(packageDir, "service", "pi-multinotify-reply.service");
const targetPath = join(homedir(), ".config", "systemd", "user", "pi-multinotify-reply.service");
const legacyPath = join(homedir(), ".config", "systemd", "user", "pi-multinotity-reply.service");
if (existsSync(targetPath) && !process.argv.includes("--force")) {
  throw new Error(`${targetPath} already exists; pass --force to replace it`);
}
if (existsSync(legacyPath)) {
  console.log(`legacy unit found: ${legacyPath}`);
  console.log("run: systemctl --user disable --now pi-multinotity-reply.service");
  console.log(`then: rm ${legacyPath}`);
}
const template = readFileSync(templatePath, "utf8");
mkdirSync(dirname(targetPath), { recursive: true });
const unit = template
  .replaceAll("__PACKAGE_DIR__", packageDir)
  .replaceAll("__NODE_PATH__", process.execPath)
  .replaceAll("__AGENT_DIR__", agentDir);
writeFileSync(targetPath, unit, { encoding: "utf8", mode: 0o644 });
console.log(`installed ${targetPath}`);
console.log("run: systemctl --user daemon-reload");
console.log("then: systemctl --user enable --now pi-multinotify-reply.service");
