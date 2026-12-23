import { createCatalog } from '../../../src/server/catalog';
import type { openDatabase } from '../../../src/server/database';

type TestDatabase = ReturnType<typeof openDatabase>;
type QueryPredicate = (sql: string) => boolean;
type QueryCounts<K extends string> = Record<K, number> & {
  catalogRevision: number;
};

export function instrumentQueries<K extends string = never>(
  db: TestDatabase,
  options: {
    predicates?: Record<K, QueryPredicate>;
    catalogRevision?: boolean;
  } = {},
) {
  const predicateEntries = Object.entries(options.predicates ?? {}) as [
    K,
    QueryPredicate,
  ][];
  const countsMap: Record<string, number> = { catalogRevision: 0 };
  for (const [name] of predicateEntries) {
    countsMap[name] = 0;
  }
  const counts = countsMap as QueryCounts<K>;

  const wrappedStatements = options.catalogRevision
    ? new WeakSet<object>()
    : null;
  const originalDescriptor = Object.getOwnPropertyDescriptor(db, 'query');
  const originalQuery = db.query.bind(db);
  let restored = false;

  (db as unknown as { query: typeof db.query }).query = ((
    sql: string,
    ...args: unknown[]
  ) => {
    for (const [name, match] of predicateEntries) {
      if (match(sql)) countsMap[name]++;
    }
    const stmt = (
      originalQuery as (...a: unknown[]) => ReturnType<typeof db.query>
    )(sql, ...args);
    if (
      wrappedStatements &&
      sql.includes('FROM state WHERE key') &&
      !wrappedStatements.has(stmt)
    ) {
      wrappedStatements.add(stmt);
      const origGet = stmt.get.bind(stmt);
      stmt.get = ((...gArgs: unknown[]) => {
        if (!restored && gArgs[0] === 'catalog_revision') {
          countsMap.catalogRevision++;
        }
        return (origGet as (...a: unknown[]) => unknown)(...gArgs);
      }) as typeof stmt.get;
    }
    return stmt;
  }) as typeof db.query;

  const reset = () => {
    countsMap.catalogRevision = 0;
    for (const [name] of predicateEntries) {
      countsMap[name] = 0;
    }
  };

  const restore = () => {
    if (restored) return;
    restored = true;
    if (originalDescriptor) {
      Object.defineProperty(db, 'query', originalDescriptor);
    } else {
      delete (db as { query?: unknown }).query;
    }
  };

  return { counts, reset, restore };
}

export function createCountingCatalog(db: TestDatabase) {
  const base = createCatalog(db);
  const counts = {
    album: 0,
    artist: 0,
    track: 0,
    directFind: 0,
    snapshot: 0,
    snapshotFind: 0,
  };

  const catalog: ReturnType<typeof createCatalog> = {
    ...base,
    find: (...args) => {
      counts[args[0]]++;
      counts.directFind++;
      return base.find(...args);
    },
    snapshot: () => {
      counts.snapshot++;
      const snap = base.snapshot();
      return {
        ...snap,
        find: (...args) => {
          counts[args[0]]++;
          counts.snapshotFind++;
          return snap.find(...args);
        },
      };
    },
  };

  const reset = () => {
    counts.album = 0;
    counts.artist = 0;
    counts.track = 0;
    counts.directFind = 0;
    counts.snapshot = 0;
    counts.snapshotFind = 0;
  };

  return { catalog, counts, reset };
}
