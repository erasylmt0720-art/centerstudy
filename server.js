const express = require('express');
const mysql = require('mysql2/promise');
const cors = require('cors');
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');

// ---- MySQL қосылу параметрлері (XAMPP: root, құпиясөз бос) ----
// GitHub Actions үшін айнымалылар арқылы өзгертуге болады
const DB_CONFIG = {
  host: process.env.DB_HOST || 'localhost',
  port: Number(process.env.DB_PORT) || 3306,
  user: process.env.DB_USER || 'root',
  password: process.env.DB_PASSWORD || ''
};
const DB_NAME = process.env.DB_NAME || 'centerstudy_db';
const PORT = Number(process.env.PORT) || 3000;

// Әдепкі әкімші (бірінші іске қосуда жасалады)
const ADMIN_EMAIL = 'admin@centerstudy.kz';
const ADMIN_PASSWORD = 'admin123';
const SESSION_DAYS = 7;

const ROLES = ['admin', 'manager', 'teacher'];
const STATUSES = ['Қатысты', 'Қатыспады', 'Себепті'];
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const GROUP_ID_RE = /^[A-Za-zА-Яа-яЁёӘәҒғҚқҢңӨөҰұҮүҺһІі0-9_-]{1,20}$/;

let pool;

// ---------------- Құпиясөздер (асинхронды scrypt — серверді бұғаттамайды) ----------------
const scryptAsync = (password, salt) => new Promise((resolve, reject) =>
  crypto.scrypt(password, salt, 64, (err, key) => (err ? reject(err) : resolve(key))));

async function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString('hex');
  return salt + ':' + (await scryptAsync(password, salt)).toString('hex');
}
async function checkPassword(password, stored) {
  const [salt, hash] = String(stored).split(':');
  if (!salt || !hash) return false;
  const a = Buffer.from(hash, 'hex');
  const b = await scryptAsync(password, salt);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

async function columnExists(conn, table, column) {
  const [rows] = await conn.query(
    'SELECT 1 FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = ? AND TABLE_NAME = ? AND COLUMN_NAME = ?',
    [DB_NAME, table, column]);
  return rows.length > 0;
}

// Деректер қорын, кестелерді және демо-деректерді жасайды (бар болса — тиіспейді)
async function initDb() {
  const conn = await mysql.createConnection(DB_CONFIG);
  await conn.query(`CREATE DATABASE IF NOT EXISTS \`${DB_NAME}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`);
  await conn.query(`USE \`${DB_NAME}\``);

  await conn.query(`CREATE TABLE IF NOT EXISTS \`groups\` (
    id VARCHAR(20) PRIMARY KEY,
    course VARCHAR(100) NOT NULL,
    teacher VARCHAR(100) NOT NULL,
    cap INT NOT NULL DEFAULT 10
  )`);
  await conn.query(`CREATE TABLE IF NOT EXISTS students (
    id INT AUTO_INCREMENT PRIMARY KEY,
    name VARCHAR(120) NOT NULL,
    group_id VARCHAR(20) NOT NULL,
    debt TINYINT(1) NOT NULL DEFAULT 0,
    FOREIGN KEY (group_id) REFERENCES \`groups\`(id)
  )`);
  await conn.query(`CREATE TABLE IF NOT EXISTS history (
    id INT AUTO_INCREMENT PRIMARY KEY,
    date VARCHAR(40) NOT NULL,
    name VARCHAR(120) NOT NULL,
    from_group VARCHAR(20) NOT NULL,
    to_group VARCHAR(20) NOT NULL,
    why VARCHAR(255) NOT NULL DEFAULT '—',
    who VARCHAR(120) NOT NULL DEFAULT '—'
  )`);
  await conn.query(`CREATE TABLE IF NOT EXISTS journal (
    id INT AUTO_INCREMENT PRIMARY KEY,
    student_id INT NOT NULL,
    group_id VARCHAR(20) NOT NULL,
    lesson_date DATE NOT NULL,
    status VARCHAR(20) NOT NULL,
    grade TINYINT NULL
  )`);
  await conn.query(`CREATE TABLE IF NOT EXISTS users (
    id INT AUTO_INCREMENT PRIMARY KEY,
    full_name VARCHAR(100) NOT NULL,
    email VARCHAR(120) NOT NULL UNIQUE,
    phone VARCHAR(30) NOT NULL DEFAULT '',
    password_hash VARCHAR(200) NOT NULL,
    role ENUM('admin','manager','teacher') NOT NULL DEFAULT 'manager',
    teacher_name VARCHAR(100) NULL,
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
  )`);
  await conn.query(`CREATE TABLE IF NOT EXISTS sessions (
    token CHAR(64) PRIMARY KEY,
    user_id INT NOT NULL,
    expires_at DATETIME NOT NULL,
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
  )`);

  // Ескі базаға жаңа бағандар (диаграммалар үшін уақыт белгілері)
  if (!(await columnExists(conn, 'history', 'created_at'))) {
    await conn.query('ALTER TABLE history ADD COLUMN created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP');
  }
  if (!(await columnExists(conn, 'students', 'created_at'))) {
    await conn.query('ALTER TABLE students ADD COLUMN created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP');
  }

  const [[{ u }]] = await conn.query('SELECT COUNT(*) AS u FROM users');
  if (u === 0) {
    await conn.query('INSERT INTO users (full_name, email, password_hash, role) VALUES (?, ?, ?, ?)',
      ['Әкімші', ADMIN_EMAIL, await hashPassword(ADMIN_PASSWORD), 'admin']);
  }
  const [[{ g }]] = await conn.query('SELECT COUNT(*) AS g FROM `groups`');
  if (g === 0) {
    await conn.query(`INSERT INTO \`groups\` (id, course, teacher, cap) VALUES
      ('ENG-1', 'Ағылшын тілі (A2)', 'Айгүл', 12),
      ('ENG-2', 'Ағылшын тілі (B1)', 'Данияр', 10),
      ('IT-1', 'Python негіздері', 'Айгүл', 15),
      ('IT-2', 'Веб-әзірлеу', 'Мадина', 12),
      ('MATH-1', 'ҰБТ математика', 'Ержан', 20)`);
  }
  const [[{ s }]] = await conn.query('SELECT COUNT(*) AS s FROM students');
  if (s === 0) {
    await conn.query(`INSERT INTO students (name, group_id, debt) VALUES
      ('Арман Қайратұлы', 'ENG-1', 0), ('Әсел Нұрланқызы', 'ENG-1', 1), ('Дана Серікқызы', 'ENG-1', 0),
      ('Ерасыл Мұратбекұлы', 'IT-1', 0), ('Алина Ахметова', 'IT-1', 0), ('Нұрсұлтан Бекұлы', 'IT-1', 1),
      ('Томирис Ержанқызы', 'IT-2', 0), ('Темірлан Асқарұлы', 'IT-2', 0),
      ('Мадияр Төлеуов', 'ENG-2', 0), ('Жансая Қанатқызы', 'ENG-2', 1),
      ('Айдана Сапарова', 'MATH-1', 0), ('Бекзат Оразұлы', 'MATH-1', 0), ('Ақбота Маратқызы', 'MATH-1', 0)`);
  }
  await conn.end();

  pool = mysql.createPool({ ...DB_CONFIG, database: DB_NAME, dateStrings: true, waitForConnections: true, connectionLimit: 10 });
}

// ---------------- Express ----------------
const app = express();
app.disable('x-powered-by');
app.use(cors());

function fail(res, status, code, params) {
  return res.status(status).json({ error: code, params: params || {} });
}
// Ішкі қате мәтіні тек сервер консоліне жазылады, клиентке — жалпы код
function serverError(res, err) {
  console.error('[500]', err.code || '', err.message);
  if (!res.headersSent) res.status(500).json({ error: 'server' });
}
const wrap = fn => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(err => serverError(res, err));

// Қауіпсіздік тақырыптары
app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'same-origin');
  next();
});

// Сұраныстар журналы: әдіс, мекенжай, код, уақыт. Сұраныс денесі (құпиясөздер!) жазылмайды
const LOG_DIR = path.join(__dirname, 'logs');
fs.mkdirSync(LOG_DIR, { recursive: true });
const accessLog = fs.createWriteStream(path.join(LOG_DIR, 'access.log'), { flags: 'a' });
app.use('/api', (req, res, next) => {
  const t0 = process.hrtime.bigint();
  res.on('finish', () => {
    const ms = Number(process.hrtime.bigint() - t0) / 1e6;
    accessLog.write(`${new Date().toISOString()} ${req.ip} ${req.method} ${req.originalUrl.split('?')[0]} ${res.statusCode} ${ms.toFixed(1)}ms\n`);
  });
  next();
});

app.use(express.json({ limit: '100kb' }));
app.use((err, req, res, next) => {
  if (err.type === 'entity.parse.failed') return fail(res, 400, 'bad_json');
  if (err.type === 'entity.too.large') return fail(res, 413, 'too_large');
  next(err);
});
app.use(express.static(path.join(__dirname, 'public')));

const publicUser = u => ({ id: u.id, full_name: u.full_name, email: u.email, phone: u.phone, role: u.role, teacher_name: u.teacher_name, created_at: u.created_at });

async function createSession(userId) {
  const token = crypto.randomBytes(32).toString('hex');
  await pool.query('INSERT INTO sessions (token, user_id, expires_at) VALUES (?, ?, DATE_ADD(NOW(), INTERVAL ? DAY))', [token, userId, SESSION_DAYS]);
  return token;
}

const auth = wrap(async (req, res, next) => {
  const h = req.headers.authorization || '';
  const token = h.startsWith('Bearer ') ? h.slice(7) : '';
  if (!/^[a-f0-9]{64}$/.test(token)) return fail(res, 401, 'auth_required');
  const [rows] = await pool.query(
    'SELECT u.* FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token = ? AND s.expires_at > NOW()', [token]);
  if (!rows.length) return fail(res, 401, 'auth_required');
  req.user = rows[0];
  req.token = token;
  next();
});
const allow = (...roles) => (req, res, next) => (roles.includes(req.user.role) ? next() : fail(res, 403, 'forbidden'));

// Оқытушы тек өз топтарын көреді
async function allowedGroupIds(user) {
  if (user.role !== 'teacher') {
    const [rows] = await pool.query('SELECT id FROM `groups`');
    return rows.map(r => r.id);
  }
  const [rows] = await pool.query('SELECT id FROM `groups` WHERE teacher = ?', [user.teacher_name || '']);
  return rows.map(r => r.id);
}

// ---------------- Ашық маршруттар ----------------
app.get('/api/health', (req, res) => res.json({ status: 'ok' }));

// Тіркелу формасы үшін оқытушылар тізімі
app.get('/api/public/teachers', wrap(async (req, res) => {
  const [rows] = await pool.query('SELECT DISTINCT teacher FROM `groups` ORDER BY teacher');
  res.json(rows.map(r => r.teacher));
}));

app.post('/api/auth/register', wrap(async (req, res) => {
  const full_name = String(req.body.full_name || '').trim();
  const email = String(req.body.email || '').trim().toLowerCase();
  const phone = String(req.body.phone || '').trim();
  const password = String(req.body.password || '');
  const role = req.body.role === 'teacher' ? 'teacher' : 'manager'; // әкімші рөлін тіркелу арқылы алуға болмайды
  const teacher_name = role === 'teacher' ? String(req.body.teacher_name || '').trim() : null;

  if (full_name.length < 2) return fail(res, 400, 'name_short');
  if (!EMAIL_RE.test(email)) return fail(res, 400, 'email_bad');
  if (phone && !/^\+?[\d\s()-]{7,20}$/.test(phone)) return fail(res, 400, 'phone_bad');
  if (password.length < 8 || !/\d/.test(password) || !/[^\d\s]/.test(password)) return fail(res, 400, 'password_weak');
  if (role === 'teacher') {
    const [t] = await pool.query('SELECT 1 FROM `groups` WHERE teacher = ? LIMIT 1', [teacher_name]);
    if (!t.length) return fail(res, 400, 'teacher_unknown');
  }
  try {
    const [r] = await pool.query('INSERT INTO users (full_name, email, phone, password_hash, role, teacher_name) VALUES (?, ?, ?, ?, ?, ?)',
      [full_name, email, phone, await hashPassword(password), role, teacher_name]);
    const [[user]] = await pool.query('SELECT * FROM users WHERE id = ?', [r.insertId]);
    res.status(201).json({ token: await createSession(user.id), user: publicUser(user) });
  } catch (err) {
    if (err.code === 'ER_DUP_ENTRY') return fail(res, 409, 'email_taken');
    throw err;
  }
}));

// Құпиясөзді іріктеуден қорғау: email+IP бойынша 5 қате → 5 минут бұғаттау
const MAX_TRIES = 5, LOCK_MS = 5 * 60 * 1000;
const loginFails = new Map();

app.post('/api/auth/login', wrap(async (req, res) => {
  const email = String(req.body.email || '').trim().toLowerCase();
  const password = String(req.body.password || '');
  if (!email || !password) return fail(res, 400, 'fill_all');
  const key = email + '|' + req.ip;
  const f = loginFails.get(key);
  if (f && f.count >= MAX_TRIES && Date.now() - f.last < LOCK_MS) return fail(res, 429, 'too_many');
  const [rows] = await pool.query('SELECT * FROM users WHERE email = ?', [email]);
  const user = rows[0];
  if (!user || !(await checkPassword(password, user.password_hash))) {
    const cur = f && Date.now() - f.last < LOCK_MS ? f : { count: 0 };
    loginFails.set(key, { count: cur.count + 1, last: Date.now() });
    return fail(res, 401, 'login_bad');
  }
  loginFails.delete(key);
  await pool.query('DELETE FROM sessions WHERE expires_at <= NOW()');
  res.json({ token: await createSession(user.id), user: publicUser(user) });
}));

app.get('/api/auth/me', auth, (req, res) => res.json({ user: publicUser(req.user) }));
app.post('/api/auth/logout', auth, wrap(async (req, res) => {
  await pool.query('DELETE FROM sessions WHERE token = ?', [req.token]);
  res.json({ success: true });
}));

// Қалған /api маршруттары — тек кірген пайдаланушыларға
app.use('/api', auth);
app.param('id', (req, res, next, id) => (/^[1-9]\d{0,9}$/.test(id) ? next() : fail(res, 400, 'bad_id')));

// ---------------- ТОПТАР ----------------
function readGroup(body) {
  const course = String(body.course || '').trim();
  const teacher = String(body.teacher || '').trim();
  const cap = Number(body.cap);
  if (!course || !teacher || !Number.isInteger(cap) || cap < 1 || cap > 200) return null;
  return { course, teacher, cap };
}

app.get('/api/groups', wrap(async (req, res) => {
  const ids = await allowedGroupIds(req.user);
  if (!ids.length) return res.json([]);
  const [rows] = await pool.query(
    `SELECT g.id, g.course, g.teacher, g.cap, (SELECT COUNT(*) FROM students s WHERE s.group_id = g.id) AS count
     FROM \`groups\` g WHERE g.id IN (?) ORDER BY g.id`, [ids]);
  res.json(rows);
}));

app.post('/api/groups', allow('admin'), wrap(async (req, res) => {
  const id = String(req.body.id || '').trim().toUpperCase();
  const v = readGroup(req.body);
  if (!GROUP_ID_RE.test(id) || !v) return fail(res, 400, 'group_fields');
  try {
    await pool.query('INSERT INTO `groups` (id, course, teacher, cap) VALUES (?, ?, ?, ?)', [id, v.course, v.teacher, v.cap]);
    res.status(201).json({ success: true, id });
  } catch (err) {
    if (err.code === 'ER_DUP_ENTRY') return fail(res, 409, 'group_dup');
    throw err;
  }
}));

app.put('/api/groups/:gid', allow('admin'), wrap(async (req, res) => {
  const v = readGroup(req.body);
  if (!v) return fail(res, 400, 'group_fields');
  const [[{ c }]] = await pool.query('SELECT COUNT(*) AS c FROM students WHERE group_id = ?', [req.params.gid]);
  if (v.cap < c) return fail(res, 400, 'cap_below_count', { count: c });
  const [r] = await pool.query('UPDATE `groups` SET course = ?, teacher = ?, cap = ? WHERE id = ?', [v.course, v.teacher, v.cap, req.params.gid]);
  if (!r.affectedRows) return fail(res, 404, 'group_not_found');
  res.json({ success: true });
}));

app.delete('/api/groups/:gid', allow('admin'), wrap(async (req, res) => {
  const [[{ c }]] = await pool.query('SELECT COUNT(*) AS c FROM students WHERE group_id = ?', [req.params.gid]);
  if (c > 0) return fail(res, 409, 'group_not_empty', { count: c });
  const [r] = await pool.query('DELETE FROM `groups` WHERE id = ?', [req.params.gid]);
  if (!r.affectedRows) return fail(res, 404, 'group_not_found');
  res.json({ success: true });
}));

// ---------------- ТЫҢДАУШЫЛАР ----------------
app.get('/api/students', wrap(async (req, res) => {
  const ids = await allowedGroupIds(req.user);
  if (!ids.length) return res.json([]);
  const [rows] = await pool.query('SELECT id, name, group_id AS `group`, debt FROM students WHERE group_id IN (?) ORDER BY id', [ids]);
  res.json(rows.map(s => ({ ...s, debt: Boolean(s.debt) })));
}));

app.post('/api/students', allow('admin', 'manager'), wrap(async (req, res) => {
  const name = String(req.body.name || '').trim();
  const group = String(req.body.group || '').trim();
  if (name.length < 2 || name.length > 120 || !group) return fail(res, 400, 'fill_all');
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    // Топ жолын бұғаттаймыз: бір уақыттағы екі қосу сыйымдылықтан аспауы үшін
    const [gr] = await conn.query('SELECT id, cap FROM `groups` WHERE id = ? FOR UPDATE', [group]);
    if (!gr.length) { await conn.rollback(); return fail(res, 404, 'group_not_found'); }
    const [[{ c }]] = await conn.query('SELECT COUNT(*) AS c FROM students WHERE group_id = ?', [group]);
   // if (c >= gr[0].cap) { await conn.rollback(); return fail(res, 409, 'group_full', { group }); }
    const [r] = await conn.query('INSERT INTO students (name, group_id, debt) VALUES (?, ?, 0)', [name, group]);
    await conn.commit();
    res.status(201).json({ success: true, id: r.insertId });
  } catch (err) {
    await conn.rollback();
    throw err;
  } finally {
    conn.release();
  }
}));

app.put('/api/students/:id', allow('admin', 'manager'), wrap(async (req, res) => {
  const name = String(req.body.name || '').trim();
  if (name.length < 2 || name.length > 120) return fail(res, 400, 'fill_all');
  const [r] = await pool.query('UPDATE students SET name = ? WHERE id = ?', [name, req.params.id]);
  if (!r.affectedRows) return fail(res, 404, 'student_not_found');
  res.json({ success: true });
}));

app.delete('/api/students/:id', allow('admin', 'manager'), wrap(async (req, res) => {
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    await conn.query('DELETE FROM journal WHERE student_id = ?', [req.params.id]);
    const [r] = await conn.query('DELETE FROM students WHERE id = ?', [req.params.id]);
    if (!r.affectedRows) { await conn.rollback(); return fail(res, 404, 'student_not_found'); }
    await conn.commit();
    res.json({ success: true });
  } catch (err) {
    await conn.rollback();
    throw err;
  } finally {
    conn.release();
  }
}));

// Берешекті жабу / берешек қою
app.put('/api/students/:id/pay', allow('admin', 'manager'), wrap(async (req, res) => {
  const [r] = await pool.query('UPDATE students SET debt = 0 WHERE id = ?', [req.params.id]);
  if (!r.affectedRows) return fail(res, 404, 'student_not_found');
  res.json({ success: true });
}));
app.put('/api/students/:id/debt', allow('admin', 'manager'), wrap(async (req, res) => {
  const [r] = await pool.query('UPDATE students SET debt = 1 WHERE id = ?', [req.params.id]);
  if (!r.affectedRows) return fail(res, 404, 'student_not_found');
  res.json({ success: true });
}));

// Басқа топқа ауыстыру — бір транзакцияда: тексеру, жаңарту, тарихқа жазу
app.post('/api/students/move', allow('admin', 'manager'), wrap(async (req, res) => {
  const studentId = Number(req.body.studentId);
  const newGroup = String(req.body.newGroup || '').trim();
  const why = String(req.body.why || '').trim().slice(0, 255) || '—';
  if (!Number.isInteger(studentId) || studentId < 1 || !newGroup) return fail(res, 400, 'fill_all');

  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    const [st] = await conn.query('SELECT * FROM students WHERE id = ? FOR UPDATE', [studentId]);
    if (!st.length) { await conn.rollback(); return fail(res, 404, 'student_not_found'); }
    const student = st[0];
    const [gr] = await conn.query('SELECT id, cap FROM `groups` WHERE id = ? FOR UPDATE', [newGroup]);
    if (!gr.length) { await conn.rollback(); return fail(res, 404, 'group_not_found'); }
    if (student.group_id === newGroup) { await conn.rollback(); return fail(res, 400, 'same_group'); }
    if (student.debt) { await conn.rollback(); return fail(res, 409, 'has_debt'); }
    const [[{ c }]] = await conn.query('SELECT COUNT(*) AS c FROM students WHERE group_id = ?', [newGroup]);
    if (c >= gr[0].cap) { await conn.rollback(); return fail(res, 409, 'group_full', { group: newGroup }); }

    await conn.query('UPDATE students SET group_id = ? WHERE id = ?', [newGroup, studentId]);
    await conn.query('INSERT INTO history (date, name, from_group, to_group, why, who) VALUES (?, ?, ?, ?, ?, ?)',
      [new Date().toLocaleString('kk-KZ'), student.name, student.group_id, newGroup, why, req.user.full_name]);
    await conn.commit();
    res.json({ success: true, name: student.name, from: student.group_id, to: newGroup });
  } catch (err) {
    await conn.rollback();
    throw err;
  } finally {
    conn.release();
  }
}));

app.get('/api/history', allow('admin', 'manager'), wrap(async (req, res) => {
  const [rows] = await pool.query(
    'SELECT id, date, name, from_group AS `from`, to_group AS `to`, why, who FROM history ORDER BY id DESC');
  res.json(rows);
}));

// ---------------- ЖУРНАЛ ----------------
async function canUseGroup(user, groupId) {
  return (await allowedGroupIds(user)).includes(groupId);
}

app.get('/api/journal', allow('admin', 'teacher', 'manager'), wrap(async (req, res) => {
  const group = String(req.query.group || '');
  const date = String(req.query.date || '');
  if (!group || !DATE_RE.test(date)) return fail(res, 400, 'fill_all');
  if (!(await canUseGroup(req.user, group))) return fail(res, 403, 'forbidden');
  const [rows] = await pool.query(
    'SELECT student_id, status, grade FROM journal WHERE group_id = ? AND lesson_date = ?', [group, date]);
  res.json(rows);
}));

// Сақтау (бір күнге бір жазба: бар болса — жаңартылады)
app.post('/api/journal/save', allow('admin', 'teacher'), wrap(async (req, res) => {
  const studentId = Number(req.body.studentId);
  const groupId = String(req.body.groupId || '');
  const date = String(req.body.date || '');
  const status = String(req.body.status || '');
  const g = req.body.grade;
  const grade = g === null || g === undefined || g === '' ? null : Number(g);

  if (!Number.isInteger(studentId) || !groupId || !DATE_RE.test(date)) return fail(res, 400, 'fill_all');
  if (!STATUSES.includes(status)) return fail(res, 400, 'status_bad');
  if (grade !== null && (!Number.isInteger(grade) || grade < 1 || grade > 5)) return fail(res, 400, 'grade_bad');
  if (status === 'Қатыспады' && grade !== null) return fail(res, 400, 'grade_absent');
  const d0 = new Date(); const pad = n => String(n).padStart(2, '0');
  const today = `${d0.getFullYear()}-${pad(d0.getMonth() + 1)}-${pad(d0.getDate())}`;
  if (date > today) return fail(res, 400, 'future_date');
  if (!(await canUseGroup(req.user, groupId))) return fail(res, 403, 'forbidden');

  const [st] = await pool.query('SELECT group_id FROM students WHERE id = ?', [studentId]);
  if (!st.length) return fail(res, 404, 'student_not_found');
  if (st[0].group_id !== groupId) return fail(res, 400, 'not_in_group');

  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    await conn.query('DELETE FROM journal WHERE student_id = ? AND lesson_date = ?', [studentId, date]);
    await conn.query('INSERT INTO journal (student_id, group_id, lesson_date, status, grade) VALUES (?, ?, ?, ?, ?)',
      [studentId, groupId, date, status, grade]);
    await conn.commit();
    res.status(201).json({ success: true });
  } catch (err) {
    await conn.rollback();
    throw err;
  } finally {
    conn.release();
  }
}));

// ---------------- ПАЙДАЛАНУШЫЛАР (әкімші) ----------------
app.get('/api/users', allow('admin'), wrap(async (req, res) => {
  const [rows] = await pool.query('SELECT id, full_name, email, phone, role, teacher_name, created_at FROM users ORDER BY created_at DESC');
  res.json(rows);
}));
app.put('/api/users/:id/role', allow('admin'), wrap(async (req, res) => {
  const role = req.body.role;
  if (!ROLES.includes(role)) return fail(res, 400, 'fill_all');
  if (Number(req.params.id) === req.user.id) return fail(res, 400, 'self_role');
  const teacher_name = role === 'teacher' ? String(req.body.teacher_name || '').trim() || null : null;
  const [r] = await pool.query('UPDATE users SET role = ?, teacher_name = ? WHERE id = ?', [role, teacher_name, req.params.id]);
  if (!r.affectedRows) return fail(res, 404, 'user_not_found');
  res.json({ success: true });
}));
app.delete('/api/users/:id', allow('admin'), wrap(async (req, res) => {
  if (Number(req.params.id) === req.user.id) return fail(res, 400, 'self_delete');
  const [r] = await pool.query('DELETE FROM users WHERE id = ?', [req.params.id]);
  if (!r.affectedRows) return fail(res, 404, 'user_not_found');
  res.json({ success: true });
}));

// ---------------- СТАТИСТИКА (диаграммалар үшін) ----------------
app.get('/api/stats', wrap(async (req, res) => {
  const ids = await allowedGroupIds(req.user);
  const empty = { totals: { students: 0, debt: 0, cap: 0, groups: 0, moves: 0, lessons: 0, avg_grade: 0 }, byGroup: [], attendance: [], moves: [] };
  if (!ids.length) return res.json(empty);
  const days = Math.min(Math.max(Number(req.query.days) || 30, 7), 365);

  const [byGroup] = await pool.query(
    `SELECT g.id, g.course, g.teacher, g.cap,
            COUNT(s.id) AS students, COALESCE(SUM(s.debt), 0) AS debt,
            (SELECT ROUND(AVG(j.grade), 2) FROM journal j WHERE j.group_id = g.id AND j.grade IS NOT NULL) AS avg_grade
     FROM \`groups\` g LEFT JOIN students s ON s.group_id = g.id
     WHERE g.id IN (?) GROUP BY g.id, g.course, g.teacher, g.cap ORDER BY g.id`, [ids]);
  const [attendance] = await pool.query(
    `SELECT status, COUNT(*) AS count FROM journal
     WHERE group_id IN (?) AND lesson_date >= DATE_SUB(CURDATE(), INTERVAL ? DAY) GROUP BY status`, [ids, days]);
  const [moves] = req.user.role === 'teacher' ? [[]] : await pool.query(
    `SELECT DATE(created_at) AS day, COUNT(*) AS count FROM history
     WHERE created_at >= DATE_SUB(CURDATE(), INTERVAL ? DAY) GROUP BY DATE(created_at) ORDER BY day`, [days]);
  const [[j]] = await pool.query(
    `SELECT COUNT(*) AS lessons, ROUND(AVG(grade), 2) AS avg_grade FROM journal
     WHERE group_id IN (?) AND lesson_date >= DATE_SUB(CURDATE(), INTERVAL ? DAY)`, [ids, days]);

  const totals = byGroup.reduce((a, gr) => {
    a.students += Number(gr.students); a.debt += Number(gr.debt); a.cap += Number(gr.cap); return a;
  }, { students: 0, debt: 0, cap: 0 });
  totals.groups = byGroup.length;
  totals.moves = moves.reduce((a, m) => a + Number(m.count), 0);
  totals.lessons = Number(j.lessons) || 0;
  totals.avg_grade = Number(j.avg_grade) || 0;
  res.json({ days, totals, byGroup, attendance, moves });
}));

// Жоқ API маршруты → 404, қалған қателер → 500 (ішкі мәліметсіз)
app.use('/api', (req, res) => fail(res, 404, 'not_found'));
app.use((err, req, res, next) => serverError(res, err));

initDb()
  .then(() => {
    console.log('Успешное подключение к базе данных MySQL!');
    console.log(`Әкімші: ${ADMIN_EMAIL} / ${ADMIN_PASSWORD}`);
    app.listen(PORT, () => console.log(`Сервер запущен: http://localhost:${PORT}`));
  })
  .catch(err => {
    console.error('Ошибка подключения к MySQL:', err.message);
    console.error('XAMPP-та MySQL іске қосылғанын тексеріңіз.');
    process.exit(1);
  });
