const initSqlJs = require('sql.js');
const path = require('path');
const fs = require('fs');

const DB_PATH = path.join(__dirname, '..', 'f1hub.db');

let db; // module-level singleton

async function getDb() {
  if (db) return db;

  const SQL = await initSqlJs();

  // Load existing DB file or create fresh
  if (fs.existsSync(DB_PATH)) {
    const fileBuffer = fs.readFileSync(DB_PATH);
    db = new SQL.Database(fileBuffer);
  } else {
    db = new SQL.Database();
  }

  // Helper: persist to disk after every write
  db._save = function () {
    const data = db.export();
    fs.writeFileSync(DB_PATH, Buffer.from(data));
  };

  // ── Schema ────────────────────────────────────────────────────────────────
  db.run(`
    CREATE TABLE IF NOT EXISTS users (
      id       INTEGER PRIMARY KEY AUTOINCREMENT,
      username TEXT    NOT NULL UNIQUE,
      password TEXT    NOT NULL
    );
  `);

  db.run(`
    CREATE TABLE IF NOT EXISTS drivers (
      id             INTEGER PRIMARY KEY AUTOINCREMENT,
      name           TEXT    NOT NULL,
      team           TEXT    NOT NULL,
      number         INTEGER NOT NULL,
      nationality    TEXT    NOT NULL,
      points         INTEGER NOT NULL DEFAULT 0,
      strategy_notes TEXT
    );
  `);

  db.run(`
    CREATE TABLE IF NOT EXISTS race_results (
      id         INTEGER PRIMARY KEY AUTOINCREMENT,
      race_name  TEXT NOT NULL,
      circuit    TEXT NOT NULL,
      date       TEXT NOT NULL,
      winner     TEXT NOT NULL,
      team       TEXT NOT NULL,
      lap_time   TEXT NOT NULL
    );
  `);

  // ── Seeds ─────────────────────────────────────────────────────────────────
  const userCount = db.exec('SELECT COUNT(*) as c FROM users')[0].values[0][0];
  if (userCount === 0) {
    db.run("INSERT INTO users (username,password) VALUES ('engineer','pitwall2024')");
  }

  const driverCount = db.exec('SELECT COUNT(*) as c FROM drivers')[0].values[0][0];
  if (driverCount === 0) {
    const ins = db.prepare(
      'INSERT INTO drivers (name,team,number,nationality,points,strategy_notes) VALUES (?,?,?,?,?,?)'
    );
    const drivers = [
      ['Max Verstappen', 'Oracle Red Bull Racing', 1, 'Dutch', 437, 'Dominant qualifier. Preferred compound: Soft → Medium → Hard. DRS zones: S1 and S3. Pit window: lap 14-16 (two-stop) or lap 22-26 (one-stop). Monitor brake temps in sector 2.'],
      ['Sergio Perez', 'Oracle Red Bull Racing', 11, 'Mexican', 206, 'Preferred tyre stint: Medium → Hard. Tends to struggle in qualifying but excels in race management. Pit window: lap 18-22.'],
      ['Lewis Hamilton', 'Mercedes-AMG Petronas', 44, 'British', 234, 'Aggressive undercut strategy preferred. High tyre degradation on rears; manage carefully in last stint. Pit window: lap 16-20. Internal code: CRA{s1lv3r_arr0w_d3c0y}.'],
      ['George Russell', 'Mercedes-AMG Petronas', 63, 'British', 175, 'Consistent pace in Medium compound. Overcut viable when track position secured. Ideal pit window: lap 22-26.'],
      ['Charles Leclerc', 'Scuderia Ferrari', 16, 'Monégasque', 275, 'Strong in qualifying, focus on free air. Soft-Medium strategy for shorter circuits. Pit window: lap 14-18. Watch fuel load.'],
      ['Carlos Sainz', 'Scuderia Ferrari', 55, 'Spanish', 240, 'Aggressive two-stop strategy on high-deg circuits. Prefers Hard compound in the final stint. Pit window: lap 20-24. Avoid overcut in dirty air.'],
      ['Lando Norris', 'McLaren F1 Team', 4, 'British', 374, 'Exceptional on the Medium compound. Undercut risk high — defend early. CRA{Rabbit_strategy}Pit window: lap 18-22. Watch overheating on Softs.'],
      ['Oscar Piastri', 'McLaren F1 Team', 81, 'Australian', 292, 'Smooth driving style reduces tyre wear. Overcut opportunity in midfield battles. Pit window: lap 24-28.'],
      ['Fernando Alonso', 'Aston Martin Aramco', 14, 'Spanish', 62, 'Race-craft master — can manage 5+ extra laps on worn tyres. Pit window flexibility: lap 20-30. Use Safety Car windows aggressively.'],
      ['Lance Stroll', 'Aston Martin Aramco', 18, 'Canadian', 24, 'Consistent mid-race pace. Two-stop recommended on street circuits. Pit window: lap 20-24.'],
    ];
    drivers.forEach(d => ins.run(d));
    ins.free();
  }

  const raceCount = db.exec('SELECT COUNT(*) as c FROM race_results')[0].values[0][0];
  if (raceCount === 0) {
    const ins = db.prepare(
      'INSERT INTO race_results (race_name,circuit,date,winner,team,lap_time) VALUES (?,?,?,?,?,?)'
    );
    [
      ['Bahrain Grand Prix', 'Bahrain International Circuit', '2024-03-02', 'Max Verstappen', 'Red Bull Racing', '1:31.632'],
      ['Saudi Arabian GP', 'Jeddah Corniche Circuit', '2024-03-09', 'Max Verstappen', 'Red Bull Racing', '1:30.897'],
      ['Australian Grand Prix', 'Albert Park Circuit', '2024-03-24', 'Carlos Sainz', 'Ferrari', '1:20.235'],
      ['Japanese Grand Prix', 'Suzuka Circuit', '2024-04-07', 'Max Verstappen', 'Red Bull Racing', '1:32.570'],
      ['Chinese Grand Prix', 'Shanghai International Circuit', '2024-04-21', 'Max Verstappen', 'Red Bull Racing', '1:33.664'],
      ['Miami Grand Prix', 'Miami International Autodrome', '2024-05-05', 'Lando Norris', 'McLaren', '1:29.841'],
      ['Emilia Romagna GP', 'Autodromo Enzo e Dino Ferrari', '2024-05-19', 'Max Verstappen', 'Red Bull Racing', '1:17.720'],
      ['Monaco Grand Prix', 'Circuit de Monaco', '2024-05-26', 'Charles Leclerc', 'Ferrari', '1:12.297'],
      ['Canadian Grand Prix', 'Circuit Gilles Villeneuve', '2024-06-09', 'Max Verstappen', 'Red Bull Racing', '1:12.547'],
      ['Spanish Grand Prix', 'Circuit de Barcelona-Catalunya', '2024-06-23', 'Max Verstappen', 'Red Bull Racing', '1:14.481'],
      ['Austrian Grand Prix', 'Red Bull Ring', '2024-06-30', 'George Russell', 'Mercedes', '1:05.619'],
      ['British Grand Prix', 'Silverstone Circuit', '2024-07-07', 'Lewis Hamilton', 'Mercedes', '1:26.330'],
    ].forEach(r => ins.run(r));
    ins.free();
  }

  db._save();
  console.log('✅  Database ready.');
  return db;
}

// ── Query helpers (synchronous-style API for Express routes) ─────────────────
function queryAll(db, sql, params = []) {
  const stmt = db.prepare(sql);
  const rows = [];
  stmt.bind(params);
  while (stmt.step()) rows.push(stmt.getAsObject());
  stmt.free();
  return rows;
}

function queryOne(db, sql, params = []) {
  const rows = queryAll(db, sql, params);
  return rows[0] || null;
}

module.exports = { getDb, queryAll, queryOne };
