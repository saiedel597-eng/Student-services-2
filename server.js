require("dotenv").config();
const path = require("path");
const fs = require("fs");
const express = require("express");
const helmet = require("helmet");
const session = require("express-session");
const SQLiteStoreFactory = require("connect-sqlite3");
const Database = require("better-sqlite3");
const bcrypt = require("bcryptjs");
const rateLimit = require("express-rate-limit");

const app = express();
const PORT = Number(process.env.PORT || 3000);
const dataDir = path.resolve(__dirname, "data");
fs.mkdirSync(dataDir, { recursive: true });
const dbFile = path.resolve(__dirname, process.env.DATABASE_FILE || "./data/university.sqlite");
const db = new Database(dbFile);
db.pragma("journal_mode = WAL");
db.pragma("foreign_keys = ON");

db.exec(`
CREATE TABLE IF NOT EXISTS users (
 id INTEGER PRIMARY KEY AUTOINCREMENT,
 name TEXT NOT NULL,
 email TEXT NOT NULL UNIQUE,
 password_hash TEXT NOT NULL,
 role TEXT NOT NULL CHECK(role IN ('student','employee','admin')),
 university_id TEXT,
 active INTEGER NOT NULL DEFAULT 1,
 created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS requests (
 id INTEGER PRIMARY KEY AUTOINCREMENT,
 reference TEXT NOT NULL UNIQUE,
 student_id INTEGER NOT NULL REFERENCES users(id),
 service TEXT NOT NULL,
 notes TEXT DEFAULT '',
 status TEXT NOT NULL DEFAULT 'new'
   CHECK(status IN ('new','review','needs_info','completed','rejected')),
 employee_note TEXT DEFAULT '',
 assigned_to INTEGER REFERENCES users(id),
 created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
 updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS request_events (
 id INTEGER PRIMARY KEY AUTOINCREMENT,
 request_id INTEGER NOT NULL REFERENCES requests(id) ON DELETE CASCADE,
 actor_id INTEGER REFERENCES users(id),
 old_status TEXT,
 new_status TEXT NOT NULL,
 note TEXT DEFAULT '',
 created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_requests_student ON requests(student_id);
CREATE INDEX IF NOT EXISTS idx_requests_status ON requests(status);
`);

const countUsers = db.prepare("SELECT COUNT(*) AS n FROM users").get().n;
if (!countUsers) {
  const insert = db.prepare("INSERT INTO users(name,email,password_hash,role,university_id) VALUES(?,?,?,?,?)");
  const seed = db.transaction(() => {
    insert.run("طالب تجريبي", "student@university.test", bcrypt.hashSync("Student123!", 10), "student", "202600101");
    insert.run("موظف تجريبي", "employee@university.test", bcrypt.hashSync("Employee123!", 10), "employee", null);
    insert.run("مدير النظام", "admin@university.test", bcrypt.hashSync("Admin123!", 10), "admin", null);
  });
  seed();
}

const SQLiteStore = SQLiteStoreFactory(session);
app.disable("x-powered-by");
app.use(helmet({ contentSecurityPolicy: false }));
app.use(express.json({ limit: "100kb" }));
app.use(express.urlencoded({ extended: false, limit: "100kb" }));
app.use(session({
  store: new SQLiteStore({ db: "sessions.sqlite", dir: dataDir }),
  secret: process.env.SESSION_SECRET || "development-only-change-this-session-secret-please",
  resave: false,
  saveUninitialized: false,
  cookie: {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    maxAge: 1000 * 60 * 60 * 4
  }
}));

const loginLimiter = rateLimit({ windowMs: 15 * 60 * 1000, limit: 10, standardHeaders: true, legacyHeaders: false });
const clean = (v, max = 300) => String(v ?? "").trim().slice(0, max);
const statusNames = {
  new: "طلب جديد", review: "قيد المراجعة", needs_info: "مطلوب استكمال البيانات",
  completed: "مكتمل وجاهز", rejected: "مرفوض"
};
function auth(req, res, next) {
  if (!req.session.user) return res.status(401).json({ error: "يجب تسجيل الدخول أولاً." });
  next();
}
function role(...roles) {
  return (req, res, next) => {
    if (!req.session.user) return res.status(401).json({ error: "يجب تسجيل الدخول أولاً." });
    if (!roles.includes(req.session.user.role)) return res.status(403).json({ error: "ليس لديك صلاحية لتنفيذ هذا الإجراء." });
    next();
  };
}
function publicUser(user) {
  return { id: user.id, name: user.name, email: user.email, role: user.role, universityId: user.university_id };
}
function makeReference() {
  const date = new Date();
  const ymd = `${date.getFullYear()}${String(date.getMonth()+1).padStart(2,"0")}${String(date.getDate()).padStart(2,"0")}`;
  return `UNI-${ymd}-${Math.random().toString(36).slice(2,7).toUpperCase()}`;
}

app.get("/api/health", (req, res) => res.json({ ok: true, service: "University Services Portal" }));
app.post("/api/auth/login", loginLimiter, (req, res) => {
  const email = clean(req.body.email, 160).toLowerCase();
  const password = String(req.body.password || "");
  if (!email || !password) return res.status(400).json({ error: "أدخل البريد الإلكتروني وكلمة المرور." });
  const user = db.prepare("SELECT * FROM users WHERE email = ? AND active = 1").get(email);
  if (!user || !bcrypt.compareSync(password, user.password_hash)) return res.status(401).json({ error: "بيانات الدخول غير صحيحة." });
  req.session.regenerate(err => {
    if (err) return res.status(500).json({ error: "تعذر بدء الجلسة." });
    req.session.user = publicUser(user);
    res.json({ user: req.session.user });
  });
});
app.post("/api/auth/logout", auth, (req, res) => req.session.destroy(() => res.json({ ok: true })));
app.get("/api/auth/me", (req, res) => res.json({ user: req.session.user || null }));

app.post("/api/requests", role("student"), (req, res) => {
  const service = clean(req.body.service, 100);
  const notes = clean(req.body.notes, 1000);
  const allowed = ["بيان درجات", "إفادة قيد", "شهادة تخرج"];
  if (!allowed.includes(service)) return res.status(400).json({ error: "اختر خدمة صحيحة." });
  const reference = makeReference();
  const result = db.prepare("INSERT INTO requests(reference,student_id,service,notes) VALUES(?,?,?,?)")
    .run(reference, req.session.user.id, service, notes);
  db.prepare("INSERT INTO request_events(request_id,actor_id,new_status,note) VALUES(?,?,?,?)")
    .run(result.lastInsertRowid, req.session.user.id, "new", "تم تقديم الطلب");
  res.status(201).json({ reference });
});

app.get("/api/requests/mine", role("student"), (req, res) => {
  const rows = db.prepare(`SELECT r.*, u.name AS student_name FROM requests r
    JOIN users u ON u.id=r.student_id WHERE r.student_id=? ORDER BY r.id DESC`).all(req.session.user.id);
  res.json({ requests: rows.map(r => ({ ...r, statusLabel: statusNames[r.status] })) });
});
app.get("/api/requests/:reference", auth, (req, res) => {
  const r = db.prepare(`SELECT r.*, u.name AS student_name, u.email AS student_email, u.university_id
    FROM requests r JOIN users u ON u.id=r.student_id WHERE r.reference=?`).get(clean(req.params.reference, 40));
  if (!r) return res.status(404).json({ error: "لم يتم العثور على الطلب." });
  if (req.session.user.role === "student" && r.student_id !== req.session.user.id) return res.status(403).json({ error: "لا يمكنك الاطلاع على طلب طالب آخر." });
  const events = db.prepare(`SELECT e.*, u.name AS actor_name FROM request_events e
    LEFT JOIN users u ON u.id=e.actor_id WHERE e.request_id=? ORDER BY e.id ASC`).all(r.id);
  res.json({ request: { ...r, statusLabel: statusNames[r.status] }, events });
});

app.get("/api/employee/requests", role("employee", "admin"), (req, res) => {
  const rows = db.prepare(`SELECT r.*, u.name AS student_name, u.email AS student_email, u.university_id
    FROM requests r JOIN users u ON u.id=r.student_id ORDER BY
    CASE r.status WHEN 'new' THEN 0 WHEN 'review' THEN 1 WHEN 'needs_info' THEN 2 ELSE 3 END, r.id DESC`).all();
  res.json({ requests: rows.map(r => ({ ...r, statusLabel: statusNames[r.status] })) });
});
app.patch("/api/employee/requests/:reference", role("employee", "admin"), (req, res) => {
  const reference = clean(req.params.reference, 40);
  const status = clean(req.body.status, 30);
  const note = clean(req.body.note, 1000);
  if (!Object.hasOwn(statusNames, status)) return res.status(400).json({ error: "حالة الطلب غير صحيحة." });
  const r = db.prepare("SELECT * FROM requests WHERE reference=?").get(reference);
  if (!r) return res.status(404).json({ error: "لم يتم العثور على الطلب." });
  const update = db.transaction(() => {
    db.prepare("UPDATE requests SET status=?, employee_note=?, assigned_to=?, updated_at=CURRENT_TIMESTAMP WHERE id=?")
      .run(status, note, req.session.user.id, r.id);
    db.prepare("INSERT INTO request_events(request_id,actor_id,old_status,new_status,note) VALUES(?,?,?,?,?)")
      .run(r.id, req.session.user.id, r.status, status, note);
  });
  update();
  res.json({ ok: true });
});

app.get("/api/admin/overview", role("admin"), (req, res) => {
  const total = db.prepare("SELECT COUNT(*) n FROM requests").get().n;
  const grouped = db.prepare("SELECT status, COUNT(*) n FROM requests GROUP BY status").all();
  const users = db.prepare("SELECT role, COUNT(*) n FROM users GROUP BY role").all();
  const requests = db.prepare(`SELECT r.reference,r.service,r.status,r.created_at,r.updated_at,
    s.name AS student_name,e.name AS employee_name FROM requests r
    JOIN users s ON s.id=r.student_id LEFT JOIN users e ON e.id=r.assigned_to
    ORDER BY r.id DESC LIMIT 200`).all();
  res.json({ total, grouped, users, requests: requests.map(r => ({ ...r, statusLabel: statusNames[r.status] })) });
});
app.get("/api/admin/users", role("admin"), (req, res) => {
  const users = db.prepare("SELECT id,name,email,role,university_id,active,created_at FROM users ORDER BY id DESC").all();
  res.json({ users });
});
app.post("/api/admin/users", role("admin"), (req, res) => {
  const name = clean(req.body.name, 100), email = clean(req.body.email, 160).toLowerCase();
  const password = String(req.body.password || ""), userRole = clean(req.body.role, 20);
  const universityId = clean(req.body.universityId, 40);
  if (!name || !email.includes("@") || password.length < 10 || !["student","employee","admin"].includes(userRole))
    return res.status(400).json({ error: "تحقق من البيانات. كلمة المرور يجب ألا تقل عن 10 أحرف." });
  try {
    const result = db.prepare("INSERT INTO users(name,email,password_hash,role,university_id) VALUES(?,?,?,?,?)")
      .run(name,email,bcrypt.hashSync(password,10),userRole,universityId || null);
    res.status(201).json({ id: result.lastInsertRowid });
  } catch (e) { res.status(409).json({ error: "البريد الإلكتروني مستخدم بالفعل." }); }
});

app.use(express.static(path.join(__dirname, "public")));
app.get("*", (req, res) => res.sendFile(path.join(__dirname, "public", "index.html")));
app.use((err, req, res, next) => {
  console.error(err);
  res.status(500).json({ error: "حدث خطأ داخلي. حاول مرة أخرى." });
});

app.listen(PORT, () => console.log(`University Services Portal running at http://localhost:${PORT}`));
