import type Database from "better-sqlite3";
import type { BetterSQLite3Database } from "drizzle-orm/better-sqlite3";
import type * as schema from "./schema.js";

export type ScrobblDrizzleDb = BetterSQLite3Database<typeof schema>;

export type DbContext = {
  readonly sqlite: Database.Database;
  readonly db: ScrobblDrizzleDb;
};
