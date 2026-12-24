import { sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/node-postgres";
import { Client } from "pg";

import { parseDatabaseConnection } from "../db/connection";
import { ownedTables, tableSql, type OwnedTable, type Reader } from "./ownership";

/** Never exported: they would let someone else act as this person. */
const secretColumn = /token|password|secret|credential/i;
const batchSize = 100;

export const leftOutOfExport = [
  "Your password, which is stored only in a scrambled form",
  "Sign-in and Google access keys",
  "Public job posts and company pages, which are shared by everyone",
];

type Column = { schema: string; table: string; column: string; type: string };

async function columnsOf(db: Reader): Promise<Column[]> {
  const { rows } = await db.execute<Column>(sql`
    select table_schema as "schema", table_name as "table", column_name as "column", udt_name as "type"
    from information_schema.columns where table_schema not in ('pg_catalog', 'information_schema') order by ordinal_position`);
  return rows;
}

function selection(columns: Column[]) {
  return sql.join(columns.filter(({ column }) => !secretColumn.test(column)).map(({ column, type }) => {
    const name = sql.identifier(column);
    return type === "bytea" ? sql`translate(encode(${name}, 'base64'), E'\n', '') as ${sql.identifier(column + "_base64")}` : name;
  }), sql`, `);
}

/** One JSON document, written in pieces so that files never have to fit in memory together. */
export async function* exportChunks(db: Reader, userId: string, now = new Date()): AsyncGenerator<string> {
  const [tables, columns] = [await ownedTables(db), await columnsOf(db)];
  yield JSON.stringify({
    format: "karera-export", version: 1, exportedAt: now.toISOString(),
    about: "Everything Karera stores about you. Names ending in _base64 are files.", notIncluded: leftOutOfExport,
  }, null, 2).slice(0, -2) + ',\n  "data": {';
  // Parents first, so the file starts with the account and the profile.
  for (const [index, table] of [...tables].reverse().entries()) {
    yield `${index ? "," : ""}\n    ${JSON.stringify(table.name)}: [`;
    yield* rowsOf(db, table, columns.filter((column) => column.schema === table.schema && column.table === table.table), userId);
    yield "]";
  }
  yield "\n  }\n}\n";
}

async function* rowsOf(db: Reader, table: OwnedTable, columns: Column[], userId: string): AsyncGenerator<string> {
  const hasFile = columns.some(({ type }) => type === "bytea");
  await db.execute(sql`declare export_rows no scroll cursor for select ${selection(columns)} from ${tableSql(table)} where ${table.where(userId)}`);
  let first = true;
  for (;;) {
    const { rows } = await db.execute(sql.raw(`fetch ${hasFile ? 1 : batchSize} from export_rows`));
    if (!rows.length) break;
    yield (first ? "\n      " : ",\n      ") + rows.map((row) => JSON.stringify(row)).join(",\n      ");
    first = false;
  }
  await db.execute(sql`close export_rows`);
}

/**
 * Reads one unchanging view of the database on its own connection, because the
 * shared pool is small and a slow download must not block other requests.
 */
export function exportStream(userId: string, env: Record<string, string | undefined> = process.env): ReadableStream<Uint8Array> {
  const client = new Client({
    ...parseDatabaseConnection(env.DATABASE_URL, env.DATABASE_SSL_CA_BASE64),
    connectionTimeoutMillis: 10_000, statement_timeout: 30_000, idle_in_transaction_session_timeout: 60_000,
  });
  const encoder = new TextEncoder();
  // A dropped connection is reported by the next query.
  client.on("error", () => undefined);
  const chunks = (async function* () {
    try {
      await client.connect();
      await client.query("begin transaction isolation level repeatable read read only");
      yield* exportChunks(drizzle({ client }), userId);
      await client.query("commit");
    } finally {
      await client.end().catch(() => undefined);
    }
  })();
  return new ReadableStream({
    async pull(controller) {
      const { value, done } = await chunks.next();
      if (done) controller.close();
      else controller.enqueue(encoder.encode(value));
    },
    async cancel() { await chunks.return(undefined); },
  });
}
