import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import * as schema from "../src/db/schema";
import { todayIn } from "../src/lib/dates";
import { seedDemo } from "../src/server/seed";

const url = process.env.DATABASE_URL;
const password = process.env.DEMO_USER_PASSWORD;
if (!url || !password) throw new Error("DATABASE_URL and DEMO_USER_PASSWORD must be set");
const referenceDate = process.env.SEED_REFERENCE_DATE ?? todayIn("UTC");

const client = postgres(url, { max: 1 });
await seedDemo(drizzle(client, { schema, casing: "snake_case" }), { referenceDate, password });
await client.end();
console.log(`Demo data seeded (reference date ${referenceDate})`);
