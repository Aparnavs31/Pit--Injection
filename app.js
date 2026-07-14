const express = require('express');
const session = require('express-session');
const path = require('path');
const fs = require('fs');
const { getDb, queryAll, queryOne } = require('./db/init');
const { queryRaw } = require('./db/query');

const app = express();

// ── View Engine ───────────────────────────────────────────────────────────────
app.set('view engine', 'ejs');
app.set('views', path.join(__dirname, 'views'));

// ── Static Assets ─────────────────────────────────────────────────────────────
app.use(express.static(path.join(__dirname, 'public')));

// ── Body Parser ───────────────────────────────────────────────────────────────
app.use(express.urlencoded({ extended: true }));

// ── Session ───────────────────────────────────────────────────────────────────
app.use(session({
  secret: 'f1-pitwall-ultra-secret-key-2024',
  resave: false,
  saveUninitialized: false,
  cookie: { httpOnly: true, maxAge: 1000 * 60 * 60 * 2 }
}));

// ── Auth Middleware ───────────────────────────────────────────────────────────
function requireAuth(req, res, next) {
  if (req.session && req.session.user) return next();
  res.redirect('/login?error=Please+log+in+to+access+the+Strategy+Dashboard');
}

// ════════════════════════════════════════════════════════════════════════════════
//  ROUTES — all async because sql.js init is async
// ════════════════════════════════════════════════════════════════════════════════

// ── Homepage ──────────────────────────────────────────────────────────────────
app.get('/', async (req, res) => {
  const db = await getDb();
  const drivers = queryAll(db, 'SELECT * FROM drivers ORDER BY points DESC');
  const races = queryAll(db, 'SELECT * FROM race_results ORDER BY id DESC LIMIT 6');

  const constructors = {};
  drivers.forEach(d => {
    if (!constructors[d.team]) constructors[d.team] = { team: d.team, points: 0 };
    constructors[d.team].points += d.points;
  });
  const constructorStandings = Object.values(constructors).sort((a, b) => b.points - a.points);

  res.render('index', {
    drivers, races, constructorStandings,
    user: req.session.user || null,
    currentYear: new Date().getFullYear()
  });
});

// ── Login GET ─────────────────────────────────────────────────────────────────
app.get('/login', (req, res) => {
  if (req.session && req.session.user) return res.redirect('/strategy-dashboard');
  res.render('login', {
    error: req.query.error || null,
    hint: req.session.failedAttempts || 0,
    currentYear: new Date().getFullYear()
  });
});

// ── Login POST ────────────────────────────────────────────────────────────────
app.post('/login', async (req, res) => {
  const { username, password } = req.body;
  const year = new Date().getFullYear();

  // Block automated scanners by User-Agent
  const ua = (req.headers['user-agent'] || '').toLowerCase();
  const blockedAgents = ['sqlmap', 'nikto', 'masscan', 'zgrab', 'nmap'];
  if (blockedAgents.some(bot => ua.includes(bot))) {
    return res.status(403).render('login', {
      error: '403 Forbidden — Automated scanners are not permitted on this portal.',
      hint: 0,
      currentYear: year
    });
  }

  // Track failed attempts in session
  if (!req.session.failedAttempts) req.session.failedAttempts = 0;

  if (!username || !password) {
    req.session.failedAttempts++;
    return res.render('login', {
      error: 'Both username and password are required.',
      hint: req.session.failedAttempts,
      currentYear: year
    });
  }

  const db = await getDb();

  // ── SQL Injection WAF / Sanitization ────────────────────────────────────────
  // A naive "real-world" filter that only blocks the most common simple 
  // auth bypass strings (or, and, true, false), leaving the rest in the wild.
  const sqliBlacklist = /\b(or|is\s+not|true|false)\b/i;
  if (sqliBlacklist.test(username) || sqliBlacklist.test(password)) {
    return res.status(403).render('login', {
      error: '403 Forbidden: Suspicious authentication bypass keywords detected.',
      hint: req.session.failedAttempts,
      currentYear: year
    });
  }
  const sql = `SELECT * FROM users WHERE username = '${username}' AND password = '${password}'`;

  let user;
  try {
    user = await queryRaw(sql);
  } catch (sqlErr) {
    req.session.failedAttempts = (req.session.failedAttempts || 0) + 1;
    return res.status(500).render('login', {
      error: `500 Internal Server Error: SQLITE_ERROR — ${sqlErr.message}`,
      hint: req.session.failedAttempts,
      currentYear: year
    });
  }

  if (!user) {
    req.session.failedAttempts++;
    return res.status(500).render('login', {
      error: `500 Internal Server Error: Database query returned no results for the given input.`,
      hint: req.session.failedAttempts,
      currentYear: year
    });
  }

  // Secondary safe check — rejects fake UNION rows (e.g. ' UNION SELECT 1,2,3--)
  // Username must actually exist in the DB as a real user
  const verified = queryOne(db, 'SELECT id, username FROM users WHERE username = ?', [user.username]);
  if (!verified) {
    req.session.failedAttempts++;
    return res.status(401).render('login', {
      error: `401 Unauthorized: Account '${user.username}' does not exist in this system.`,
      hint: req.session.failedAttempts,
      currentYear: year
    });
  }

  // Successful login — reset counter
  req.session.failedAttempts = 0;
  req.session.user = { id: verified.id, username: verified.username };
  res.redirect('/strategy-dashboard');
});

// ── Logout ────────────────────────────────────────────────────────────────────
app.post('/logout', (req, res) => {
  req.session.destroy(() => res.redirect('/login'));
});

// ── Strategy Dashboard (Protected) ───────────────────────────────────────────
app.get('/strategy-dashboard', requireAuth, async (req, res) => {
  const db = await getDb();
  const drivers = queryAll(db, 'SELECT * FROM drivers ORDER BY points DESC');
  res.render('dashboard', { drivers, user: req.session.user, currentYear: new Date().getFullYear() });
});

// ── Driver Detail Page (Protected) ───────────────────────────────────────────
app.get('/driver/:id', requireAuth, async (req, res) => {
  const db = await getDb();
  const driver = queryOne(db, 'SELECT * FROM drivers WHERE id = ?', [req.params.id]);
  if (!driver) return res.status(404).render('404', { currentYear: new Date().getFullYear() });

  if (driver.id === 6) {
    try {
      const extraNotes = fs.readFileSync(path.join(__dirname, 'notes.txt'), 'utf8');
      driver.strategy_notes += ' ' + extraNotes;
    } catch (e) {
      console.error('Could not read notes.txt', e);
    }
  }

  res.render('driver', { driver, user: req.session.user, currentYear: new Date().getFullYear() });
});


// ── 404 ───────────────────────────────────────────────────────────────────────
app.use((req, res) => {
  res.status(404).render('404', { currentYear: new Date().getFullYear() });
});

// ── Boot ──────────────────────────────────────────────────────────────────────
const PORT = process.env.PORT || 3000;

getDb().then(() => {
  app.listen(PORT, () => {
    console.log(`🏎️  F1 Strategy Hub is running`);
    console.log(`🌐  http://localhost:${PORT}`);
    console.log(`🔒  Login at http://localhost:${PORT}/login`);
  });
}).catch(err => {
  console.error('Failed to initialise database:', err);
  process.exit(1);
});
