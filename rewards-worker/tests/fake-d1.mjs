import { DatabaseSync } from 'node:sqlite'

function normalizeParams(params) {
  return params.map((value) => {
    if (value === undefined) return null
    if (typeof value === 'boolean') return value ? 1 : 0
    return value
  })
}

/** Minimal D1-compatible facade over Node's in-memory SQLite for unit tests. */
export function createFakeD1() {
  const db = new DatabaseSync(':memory:')

  function statement(sql, params = []) {
    return {
      sql,
      params,
      bind(...next) {
        return statement(sql, next)
      },
      async first(column) {
        const row = db.prepare(sql).get(...normalizeParams(params))
        if (!row) return null
        if (column) return row[column] === undefined ? null : row[column]
        return { ...row }
      },
      async all() {
        const rows = db
          .prepare(sql)
          .all(...normalizeParams(params))
          .map((row) => ({ ...row }))
        return { success: true, results: rows, meta: {} }
      },
      async run() {
        const info = db.prepare(sql).run(...normalizeParams(params))
        return {
          success: true,
          meta: {
            changes: Number(info.changes || 0),
            last_row_id: Number(info.lastInsertRowid || 0)
          },
          results: []
        }
      }
    }
  }

  return {
    prepare(sql) {
      return statement(sql)
    },
    async exec(sql) {
      db.exec(sql)
      return { count: 0, duration: 0 }
    },
    rawQuery(sql, ...params) {
      return db
        .prepare(sql)
        .all(...normalizeParams(params))
        .map((row) => ({ ...row }))
    },
    close() {
      db.close()
    }
  }
}
