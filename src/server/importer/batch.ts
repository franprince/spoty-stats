import type { Database } from 'bun:sqlite';

export type SqlValue = string | number | null;

export function createBatchInserter(
  db: Database,
  table: string,
  columnCount: number,
  batchSize: number,
  beforeFlush?: () => void,
) {
  const rowPlaceholders = `(${Array.from({ length: columnCount }, () => '?').join(',')})`;
  const buildSql = (count: number) =>
    `INSERT OR IGNORE INTO ${table} VALUES ${Array.from(
      { length: count },
      () => rowPlaceholders,
    ).join(',')}`;
  let fullBatchStmt: ReturnType<typeof db.query> | null = null;
  const maxParams = batchSize * columnCount;
  const params: SqlValue[] = [];
  const flush = () => {
    if (params.length === 0) return;
    beforeFlush?.();
    const count = params.length / columnCount;
    const stmt =
      count === batchSize
        ? (fullBatchStmt ??= db.query(buildSql(batchSize)))
        : db.query(buildSql(count));
    stmt.run(...params);
    params.length = 0;
  };
  return {
    push(...values: SqlValue[]) {
      for (let i = 0; i < values.length; i++) params.push(values[i]);
      if (params.length >= maxParams) flush();
    },
    flush,
  };
}
