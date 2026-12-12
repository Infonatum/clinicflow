// PostToolUse hook (Edit|Write): after the Drizzle schema changes, remind Claude to
// generate a migration and have the migration-reviewer subagent check it.
let input = "";
for await (const chunk of process.stdin) input += chunk;
const path = JSON.parse(input || "{}")?.tool_input?.file_path ?? "";
if (path.replaceAll("\\", "/").endsWith("src/db/schema.ts")) {
  console.log(
    JSON.stringify({
      hookSpecificOutput: {
        hookEventName: "PostToolUse",
        additionalContext:
          "src/db/schema.ts changed. Run `npm run db:generate`, then ask the migration-reviewer subagent to review the new file in db/migrations before committing. If you added a table the assistant must read, update the read-only grants in scripts/migrate.ts.",
      },
    }),
  );
}
