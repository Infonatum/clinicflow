// PreToolUse hook (Read|Edit|Write|Bash): keep Claude away from real secrets.
// .env.example is allowed; .env, .env.local and similar are not.
let input = "";
for await (const chunk of process.stdin) input += chunk;
const tool = JSON.parse(input || "{}")?.tool_input ?? {};
const target = `${tool.file_path ?? ""} ${tool.command ?? ""}`;
if (/(^|[\s/"'=])\.env(\.(?!example\b)[\w.-]+)?(?=$|[\s"'])/.test(target)) {
  console.error("Blocked: this repository never lets Claude read or write real .env files. Use .env.example.");
  process.exit(2);
}
