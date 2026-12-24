import { sql, type SQL } from "drizzle-orm";

import type { Database } from "../db/client";

/**
 * Which rows belong to one person, read from the database catalog. A table is
 * personal when a chain of ON DELETE CASCADE keys leads from it to "user", so
 * export and deletion cover a table added later without a change here.
 */
export type Reader = Pick<Database, "execute">;
export type ForeignKey = {
  schema: string; table: string; column: string;
  targetSchema: string; targetTable: string; targetColumn: string; onDelete: "cascade" | "set null" | "other";
};
export type OwnedTable = {
  /** Name in the export: "messages", or "karera_agent.checkpoints" outside the main schema. */
  name: string; schema: string; table: string;
  /** Rows of one person. */
  where: (userId: string) => SQL;
  /** Tables that must be deleted later than this one. */
  parents: string[];
};

const nameOf = (schema: string, table: string) => schema === "public" ? table : `${schema}.${table}`;
export const tableSql = ({ schema, table }: { schema: string; table: string }) => sql`${sql.identifier(schema)}.${sql.identifier(table)}`;

export async function foreignKeys(db: Reader): Promise<ForeignKey[]> {
  const { rows } = await db.execute<ForeignKey>(sql`
    select source_ns.nspname as "schema", source.relname as "table", source_column.attname as "column",
      target_ns.nspname as "targetSchema", target.relname as "targetTable", target_column.attname as "targetColumn",
      case k.confdeltype when 'c' then 'cascade' when 'n' then 'set null' else 'other' end as "onDelete"
    from pg_constraint k
    join pg_class source on source.oid = k.conrelid join pg_namespace source_ns on source_ns.oid = source.relnamespace
    join pg_class target on target.oid = k.confrelid join pg_namespace target_ns on target_ns.oid = target.relnamespace
    join pg_attribute source_column on source_column.attrelid = k.conrelid and source_column.attnum = k.conkey[1]
    join pg_attribute target_column on target_column.attrelid = k.confrelid and target_column.attnum = k.confkey[1]
    where k.contype = 'f' and cardinality(k.conkey) = 1 and k.conparentid = 0
    order by 1, 2, 3`);
  return rows;
}

/** Rows that keep a person's id but survive the account on purpose. Only the id is removed. */
export const sharedRecords = ["job_boards.added_by_user_id"];

/**
 * Tables without a cascading key. The history row outlives its workflow, and
 * LangGraph creates its own tables without foreign keys.
 */
const byHand: { schema: string; table: string; parents: string[]; where: (userId: string) => SQL }[] = [
  { schema: "public", table: "audit_events", parents: ["user", "workflows"], where: (userId) => sql`user_id = ${userId}
    or workflow_id in (select id from workflows where user_id = ${userId})` },
  ...["checkpoints", "checkpoint_blobs", "checkpoint_writes"].map((table) => ({
    schema: "karera_agent", table, parents: ["conversation_turns"],
    where: (userId: string) => sql`thread_id in (select t.id::text from conversation_turns t join conversations c on c.id = t.conversation_id where c.user_id = ${userId})`,
  })),
];

/** Every personal table, children before parents. The "user" row itself comes last. */
export async function ownedTables(db: Reader): Promise<OwnedTable[]> {
  const keys = await foreignKeys(db);
  const owned = new Map<string, OwnedTable>([["user", {
    name: "user", schema: "public", table: "user", parents: [], where: (userId) => sql`id = ${userId}`,
  }]]);
  const cascading = keys.filter((key) => key.onDelete === "cascade" && nameOf(key.schema, key.table) !== nameOf(key.targetSchema, key.targetTable));
  for (let grew = true; grew;) {
    grew = false;
    for (const { schema, table, targetSchema, targetTable } of cascading) {
      const name = nameOf(schema, table);
      if (owned.has(name) || !owned.has(nameOf(targetSchema, targetTable))) continue;
      owned.set(name, { name, schema, table, parents: [], where: (userId) => ownedRows(name, userId) });
      grew = true;
    }
  }
  // A row belongs to the person if any of its cascading keys says so.
  function ownedRows(name: string, userId: string): SQL {
    return sql.join(cascading.flatMap((key) => {
      const parent = nameOf(key.schema, key.table) === name ? owned.get(nameOf(key.targetSchema, key.targetTable)) : undefined;
      return parent ? [sql`${sql.identifier(key.column)} in (select ${sql.identifier(key.targetColumn)} from ${tableSql(parent)} where ${parent.where(userId)})`] : [];
    }), sql` or `);
  }
  const { rows: present } = await db.execute<{ schema: string; table: string }>(sql`
    select schemaname as "schema", tablename as "table" from pg_tables where schemaname not in ('pg_catalog', 'information_schema')`);
  for (const extra of byHand) {
    if (present.some(({ schema, table }) => schema === extra.schema && table === extra.table)) {
      owned.set(nameOf(extra.schema, extra.table), { ...extra, name: nameOf(extra.schema, extra.table) });
    }
  }
  for (const table of owned.values()) {
    const targets = keys.filter((key) => nameOf(key.schema, key.table) === table.name).map((key) => nameOf(key.targetSchema, key.targetTable));
    table.parents = [...new Set([...table.parents, ...targets])].filter((name) => name !== table.name && owned.has(name));
  }
  return childrenFirst([...owned.values()]);
}

function childrenFirst(tables: OwnedTable[]): OwnedTable[] {
  const left = [...tables].sort((a, b) => a.name.localeCompare(b.name));
  const ordered: OwnedTable[] = [];
  while (left.length) {
    const index = left.findIndex((table) => !left.some((other) => other !== table && other.parents.includes(table.name)));
    // Two tables that point at each other would need one of the keys cleared first.
    if (index < 0) throw new Error("Personal tables reference each other in a circle: " + left.map(({ name }) => name).join(", "));
    ordered.push(...left.splice(index, 1));
  }
  return ordered;
}
