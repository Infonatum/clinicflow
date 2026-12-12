// PreToolUse hook (Bash): before Claude runs `git commit`, run the fast checks.
// Exit code 2 blocks the commit and shows the failure to Claude.
import { execSync } from "node:child_process";

let input = "";
for await (const chunk of process.stdin) input += chunk;
const command = JSON.parse(input || "{}")?.tool_input?.command ?? "";
if (!/\bgit\s+commit\b/.test(command)) process.exit(0);

const checks = ["npm run -s lint", "npm run -s typecheck", "npm run -s i18n:check", "npm test --silent"];
for (const check of checks) {
  try {
    execSync(check, { stdio: "pipe", encoding: "utf8" });
  } catch (error) {
    const output = `${error.stdout ?? ""}${error.stderr ?? ""}`.slice(-4000);
    console.error(`Commit blocked: \`${check}\` failed.\n${output}`);
    process.exit(2);
  }
}
