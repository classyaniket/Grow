// Optional: create the database tables before the first request.
// Usage: DATABASE_URL="postgres://..." node scripts/init-db.mjs
// The app also creates the tables itself on the first request (PgRepo.init).
import { readFileSync } from "node:fs";
import { Client } from "pg";

const url = process.env.DATABASE_URL;
if (!url) {
  console.error("DATABASE_URL is not set. Export it first, for example: DATABASE_URL='postgres://...' node scripts/init-db.mjs");
  process.exit(1);
}
const src = readFileSync(new URL("../src/lib/schema.ts", import.meta.url), "utf8");
const m = src.match(/export const SCHEMA_SQL = `([\s\S]*?)`;/);
if (!m) {
  console.error("Could not read SCHEMA_SQL from src/lib/schema.ts");
  process.exit(1);
}
const client = new Client({ connectionString: url, ssl: url.includes("sslmode=require") ? { rejectUnauthorized: false } : undefined });
await client.connect();
await client.query(m[1]);
await client.end();
console.log("Schema applied.");
