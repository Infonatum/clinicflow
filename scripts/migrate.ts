import { drizzle } from "drizzle-orm/postgres-js";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import postgres from "postgres";

const url = process.env.DATABASE_URL;
if (!url) throw new Error("DATABASE_URL is not set");

const client = postgres(url, { max: 1 });
await migrate(drizzle(client), { migrationsFolder: "db/migrations" });

// Read-only role for the AI assistant: SELECT on domain tables only (never auth tables).
const role = process.env.READONLY_ROLE;
if (role) {
  if (!/^[a-z_][a-z0-9_]*$/.test(role)) throw new Error("Invalid READONLY_ROLE");
  await client.unsafe(`GRANT USAGE ON SCHEMA public TO ${role}`);
  await client.unsafe(`REVOKE ALL ON ALL TABLES IN SCHEMA public FROM ${role}`);
  await client.unsafe(`GRANT SELECT ON clinics, patients, charges, cash_entries TO ${role}`);
}
await client.end();
console.log("Migrations applied");
