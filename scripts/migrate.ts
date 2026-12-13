import { drizzle } from "drizzle-orm/postgres-js";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import postgres from "postgres";

// Prefer the direct (unpooled) connection for migrations when the host provides one (Neon on Vercel).
const url = process.env.DATABASE_URL_UNPOOLED || process.env.DATABASE_URL;
if (!url) throw new Error("DATABASE_URL is not set");

const client = postgres(url, { max: 1, onnotice: () => {} });
await migrate(drizzle(client), { migrationsFolder: "db/migrations" });

// Read-only role for the AI assistant: SELECT on domain tables only (never auth tables).
const role = process.env.READONLY_ROLE;
if (role) {
  if (!/^[a-z_][a-z0-9_]*$/.test(role)) throw new Error("Invalid READONLY_ROLE");
  // Create the role (or rotate its password) when a password is provided, e.g. on the first deploy.
  const password = process.env.READONLY_ROLE_PASSWORD;
  if (password) {
    if (password.length < 24) throw new Error("READONLY_ROLE_PASSWORD must have at least 24 characters");
    const [existing] = await client`SELECT 1 AS found FROM pg_roles WHERE rolname = ${role}`;
    const statement = existing
      ? "ALTER ROLE %I WITH LOGIN PASSWORD %L"
      : "CREATE ROLE %I WITH LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE PASSWORD %L";
    const [row] = await client<{ sql: string }[]>`
      SELECT format(${statement}::text, ${role}::text, ${password}::text) AS sql`;
    if (!row) throw new Error("Could not build the role statement");
    await client.unsafe(row.sql);
  }
  await client.unsafe(`GRANT USAGE ON SCHEMA public TO ${role}`);
  await client.unsafe(`REVOKE ALL ON ALL TABLES IN SCHEMA public FROM ${role}`);
  await client.unsafe(`GRANT SELECT ON clinics, patients, charges, cash_entries, clinic_document_chunks TO ${role}`);
  // Policy documents: only the columns search_clinic_docs needs to name a source. Never `body`: the assistant reads
  // retrieved chunks, not whole documents. (The REVOKE above also clears column grants, so this stays idempotent.)
  await client.unsafe(`GRANT SELECT (id, clinic_id, title, locale) ON clinic_documents TO ${role}`);
}
await client.end();
console.log("Migrations applied");
