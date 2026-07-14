const { getDb } = require('./init');

// ⚠️  INTENTIONALLY UNSAFE — raw SQL execution with no sanitisation
// This module exists separately so the vulnerability is isolated from DB setup.
// Used exclusively by the login route for the CTF SQL injection challenge.
async function queryRaw(rawSql) {
  const db = await getDb();
  // No try-catch — SQL errors propagate to the caller (intentional for CTF)
  const result = db.exec(rawSql);
  if (!result || result.length === 0) return null;
  const { columns, values } = result[0];
  if (!values || values.length === 0) return null;
  const row = {};
  columns.forEach((col, i) => { row[col] = values[0][i]; });
  return row;
}

module.exports = { queryRaw };
