import { DatabaseSync } from "node:sqlite";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { drizzle } from "drizzle-orm/sqlite-proxy";
import { sqliteTable, text, integer, primaryKey } from "drizzle-orm/sqlite-core";

export const projects = sqliteTable("projects", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  market: text("market").notNull(),
  createdAt: text("created_at").notNull(),
  updatedAt: text("updated_at").notNull(),
  email: text("email").notNull().default(""),
  artworkFile: text("artwork_file"),
  artworkJson: text("artwork_json"),
  specJson: text("spec_json"),
  changesJson: text("changes_json").notNull().default("[]"),
  changesConfirmed: integer("changes_confirmed").notNull().default(0),
  answersJson: text("answers_json").notNull().default("[]"),
  extraRowsJson: text("extra_rows_json").notNull().default("[]"),
  suggestionsJson: text("suggestions_json").notNull().default("[]"),
  analysisJson: text("analysis_json").notNull().default("{}"),
});

export const rowDecisions = sqliteTable(
  "row_decisions",
  {
    projectId: text("project_id").notNull(),
    rowId: text("row_id").notNull(),
    status: text("status").notNull(),
    next: text("next"),
    comment: text("comment"),
    basedOn: text("based_on"),
    updatedAt: text("updated_at").notNull(),
  },
  (t) => [primaryKey({ columns: [t.projectId, t.rowId] })],
);

export const rowHistory = sqliteTable("row_history", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  projectId: text("project_id").notNull(),
  rowId: text("row_id").notNull(),
  at: text("at").notNull(),
  status: text("status").notNull(),
  next: text("next"),
  comment: text("comment"),
});

export const exportsTable = sqliteTable("exports", {
  id: text("id").primaryKey(),
  projectId: text("project_id").notNull(),
  version: integer("version").notNull(),
  createdAt: text("created_at").notNull(),
  snapshotJson: text("snapshot_json").notNull(),
  diffJson: text("diff_json").notNull(),
  note: text("note"),
});

export const llmCache = sqliteTable("llm_cache", {
  key: text("key").primaryKey(),
  task: text("task").notNull(),
  provider: text("provider").notNull(),
  model: text("model").notNull(),
  response: text("response").notNull(),
  createdAt: text("created_at").notNull(),
});

export const settings = sqliteTable("settings", { key: text("key").primaryKey(), value: text("value").notNull() });

const DDL = `
CREATE TABLE IF NOT EXISTS projects (id TEXT PRIMARY KEY, name TEXT NOT NULL, market TEXT NOT NULL, created_at TEXT NOT NULL, updated_at TEXT NOT NULL, email TEXT NOT NULL DEFAULT '', artwork_file TEXT, artwork_json TEXT, spec_json TEXT, changes_json TEXT NOT NULL DEFAULT '[]', changes_confirmed INTEGER NOT NULL DEFAULT 0, answers_json TEXT NOT NULL DEFAULT '[]', extra_rows_json TEXT NOT NULL DEFAULT '[]', suggestions_json TEXT NOT NULL DEFAULT '[]', analysis_json TEXT NOT NULL DEFAULT '{}');
CREATE TABLE IF NOT EXISTS row_decisions (project_id TEXT NOT NULL, row_id TEXT NOT NULL, status TEXT NOT NULL, next TEXT, comment TEXT, based_on TEXT, updated_at TEXT NOT NULL, PRIMARY KEY (project_id, row_id));
CREATE TABLE IF NOT EXISTS row_history (id INTEGER PRIMARY KEY AUTOINCREMENT, project_id TEXT NOT NULL, row_id TEXT NOT NULL, at TEXT NOT NULL, status TEXT NOT NULL, next TEXT, comment TEXT);
CREATE INDEX IF NOT EXISTS row_history_project ON row_history(project_id, row_id);
CREATE TABLE IF NOT EXISTS exports (id TEXT PRIMARY KEY, project_id TEXT NOT NULL, version INTEGER NOT NULL, created_at TEXT NOT NULL, snapshot_json TEXT NOT NULL, diff_json TEXT NOT NULL, note TEXT);
CREATE TABLE IF NOT EXISTS llm_cache (key TEXT PRIMARY KEY, task TEXT NOT NULL, provider TEXT NOT NULL, model TEXT NOT NULL, response TEXT NOT NULL, created_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
`;

export const dataDir = () => process.env.BRIEF_DATA_DIR ?? (process.env.VERCEL ? "/tmp/brief-data" : join(/*turbopackIgnore: true*/ process.cwd(), "data"));

const g = globalThis as unknown as { __briefDb?: DatabaseSync };

function sqlite() {
  if (!g.__briefDb) {
    mkdirSync(dataDir(), { recursive: true });
    const d = new DatabaseSync(join(dataDir(), "brief.db"));
    d.exec("PRAGMA journal_mode = WAL; PRAGMA busy_timeout = 5000;");
    d.exec(DDL);
    g.__briefDb = d;
  }
  return g.__briefDb;
}

type Param = null | number | bigint | string | Uint8Array;

export const db = drizzle(async (query, params, method) => {
  const stmt = sqlite().prepare(query);
  const args = params as Param[];
  if (method === "run") {
    stmt.run(...args);
    return { rows: [] };
  }
  stmt.setReturnArrays(true);
  if (method === "get") {
    const row = stmt.get(...args) as unknown as unknown[] | undefined;
    return { rows: row as unknown[] };
  }
  return { rows: stmt.all(...args) as unknown as unknown[][] };
});
