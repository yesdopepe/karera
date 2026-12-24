import { randomBytes, randomUUID } from "node:crypto";
import type { Pool } from "pg";

import type { ForeignKey, OwnedTable } from "../ownership";

type Column = { name: string; type: string; category: string; firstLabel: string | null; required: boolean };
type Row = Record<string, unknown>;

/**
 * Tables with a rule that generated values would break. A new table needs
 * an entry only if it has such a rule.
 */
const fixed: Record<string, Row> = {
  jobs: { source: "lever" },
  assistant_saved_conversations: { exchanges: "[{}]" },
  candidate_resumes: { mime_type: "application/pdf" },
  message_claims: { evidence_chunk_id: null },
  conversation_turns: { status: "done", problem: null },
  conversation_steps: { status: "done" },
  conversation_waits: { kind: "application", status: "waiting", approval_id: null, approved_hash: null },
};

export const nameOf = (schema: string, table: string) => schema === "public" ? table : `${schema}.${table}`;

async function columnsOf(pool: Pool, schema: string, table: string): Promise<Column[]> {
  const { rows } = await pool.query<Column>(`
    select a.attname as name, t.typname as type, t.typcategory as category, a.attnotnull as required,
      (select e.enumlabel from pg_enum e where e.enumtypid = t.oid order by e.enumsortorder limit 1) as "firstLabel"
    from pg_attribute a join pg_type t on t.oid = a.atttypid
    where a.attrelid = to_regclass(format('%I.%I', $1::text, $2::text)) and a.attnum > 0 and not a.attisdropped and a.attgenerated = '' order by a.attnum`, [schema, table]);
  return rows;
}

function valueFor(column: Column, mark: string): unknown {
  if (column.firstLabel) return column.firstLabel;
  switch (column.type) {
    case "uuid": return randomUUID();
    case "text": case "varchar": return `${mark}-${randomBytes(6).toString("hex")}`;
    case "timestamptz": case "timestamp": return new Date();
    case "bool": return true;
    case "int2": case "int4": case "int8": case "numeric": case "float4": case "float8": return 1;
    case "json": case "jsonb": return JSON.stringify({ note: mark });
    case "bytea": return Buffer.from(mark);
    default:
      if (column.category === "A") return "{}";
      throw new Error(`Teach fill-tables about the column type ${column.type}`);
  }
}

/** Inserts rows made from the catalog alone, so a table added later is filled without a change here. */
export class TableFiller {
  constructor(private readonly pool: Pool, private readonly keys: ForeignKey[]) {}
  private readonly rows = new Map<string, Row>();

  async insert(schema: string, table: string, mark: string, values: Row = {}, owner = "shared"): Promise<Row> {
    const name = nameOf(schema, table);
    const known = this.rows.get(owner + "|" + name);
    if (known) return known;
    const row: Row = {};
    const columns = await columnsOf(this.pool, schema, table);
    for (const column of columns) row[column.name] = valueFor(column, mark);
    for (const key of this.keys.filter((item) => item.schema === schema && item.table === table)) {
      const target = nameOf(key.targetSchema, key.targetTable);
      // Optional links to shared tables stay empty; required ones get one shared row.
      const required = columns.some((column) => column.name === key.column && column.required);
      const parent = this.rows.get(owner + "|" + target)
        ?? (required ? await this.insert(key.targetSchema, key.targetTable, "shared") : null);
      row[key.column] = parent?.[key.targetColumn] ?? null;
    }
    Object.assign(row, fixed[name], values);
    const names = Object.keys(row);
    try {
      const result = await this.pool.query<Row>(
        `insert into "${schema}"."${table}" (${names.map((item) => `"${item}"`).join(", ")}) values (${names.map((_, index) => "$" + (index + 1)).join(", ")}) returning *`,
        names.map((item) => row[item]));
      const saved = result.rows[0] ?? {};
      this.rows.set(owner + "|" + name, saved);
      return saved;
    } catch (error) {
      throw new Error(`fill-tables could not add a row to ${name}: ${error instanceof Error ? error.message : "unknown"}`);
    }
  }

  /** One row in every personal table. `tables` is children first. */
  async person(tables: OwnedTable[], mark: string, owned: { table: string; values: (rows: (name: string) => Row) => Row }[] = []) {
    const userId = randomUUID();
    const own = (name: string) => this.rows.get(mark + "|" + name) ?? {};
    for (const table of [...tables].reverse()) {
      const extra = owned.find((item) => item.table === table.name)?.values(own) ?? {};
      await this.insert(table.schema, table.table, mark, table.name === "user" ? { id: userId, email: mark + "@example.invalid", ...extra } : extra, mark);
    }
    return { userId, email: mark + "@example.invalid", ids: tables.flatMap(({ name }) => typeof own(name).id === "string" ? [own(name).id as string] : []) };
  }
}
