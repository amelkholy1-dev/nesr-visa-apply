'use strict';
const mysql = require('mysql2/promise');
const config = require('./config');
const auth = require('./auth');

let pool = null;
let ready = false;
let lastError = '';

const isReady = () => ready;
const status = () => ({ ready, error: lastError });

async function query(sql, params = []) {
  const [rows] = await pool.query(sql, params);
  return rows;
}

/* زوّد الرقم ده مع أي تغيير في الجداول أو الأعمدة تحت (عشان التشغيل السريع يعرف إن فيه تحديث) */
const SCHEMA_VERSION = 7;
const TABLES = [
  `CREATE TABLE IF NOT EXISTS users (
    id INT AUTO_INCREMENT PRIMARY KEY,
    username VARCHAR(60) NOT NULL UNIQUE,
    display_name VARCHAR(120) NOT NULL DEFAULT '',
    pass_hash VARCHAR(255) NOT NULL,
    role VARCHAR(10) NOT NULL DEFAULT 'user',
    active TINYINT(1) NOT NULL DEFAULT 1,
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
  `CREATE TABLE IF NOT EXISTS profiles (
    id INT AUTO_INCREMENT PRIMARY KEY,
    name VARCHAR(160) NOT NULL,
    data LONGTEXT NULL,
    is_default TINYINT(1) NOT NULL DEFAULT 0,
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
  `CREATE TABLE IF NOT EXISTS people (
    id INT AUTO_INCREMENT PRIMARY KEY,
    profile_id INT NULL,
    status VARCHAR(20) NOT NULL DEFAULT 'draft',
    name_ar VARCHAR(255) NOT NULL DEFAULT '',
    passport_no VARCHAR(30) NOT NULL DEFAULT '',
    data LONGTEXT NULL,
    passport_image VARCHAR(255) NULL,
    personal_photo VARCHAR(255) NULL,
    app_number VARCHAR(40) NULL,
    filled_at DATETIME NULL,
    created_by INT NULL,
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    KEY ix_people_status (status), KEY ix_people_passport (passport_no), KEY ix_people_profile (profile_id)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
  `CREATE TABLE IF NOT EXISTS activity (
    id BIGINT AUTO_INCREMENT PRIMARY KEY,
    user_id INT NULL,
    user_name VARCHAR(120) NOT NULL DEFAULT '',
    action VARCHAR(30) NOT NULL,
    person_id INT NULL,
    person_name VARCHAR(255) NOT NULL DEFAULT '',
    detail VARCHAR(500) NOT NULL DEFAULT '',
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    KEY ix_act_time (created_at), KEY ix_act_user (user_id), KEY ix_act_person (person_id), KEY ix_act_action (action)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
  `CREATE TABLE IF NOT EXISTS payments (
    id INT AUTO_INCREMENT PRIMARY KEY,
    person_id INT NOT NULL,
    amount DECIMAL(12,2) NOT NULL,
    method VARCHAR(40) NOT NULL DEFAULT '',
    note VARCHAR(255) NOT NULL DEFAULT '',
    paid_at DATE NOT NULL,
    created_by INT NULL,
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    KEY ix_pay_person (person_id), KEY ix_pay_date (paid_at)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
  `CREATE TABLE IF NOT EXISTS wallets (
    id INT AUTO_INCREMENT PRIMARY KEY,
    name VARCHAR(120) NOT NULL,
    kind VARCHAR(20) NOT NULL DEFAULT 'cash',
    number VARCHAR(60) NOT NULL DEFAULT '',
    opening DECIMAL(12,2) NOT NULL DEFAULT 0,
    archived TINYINT(1) NOT NULL DEFAULT 0,
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
  `CREATE TABLE IF NOT EXISTS treasury_tx (
    id INT AUTO_INCREMENT PRIMARY KEY,
    wallet_id INT NOT NULL,
    amount DECIMAL(12,2) NOT NULL,
    kind VARCHAR(20) NOT NULL DEFAULT 'income',
    category VARCHAR(80) NOT NULL DEFAULT '',
    note VARCHAR(255) NOT NULL DEFAULT '',
    tx_date DATE NOT NULL,
    pair_id INT NULL,
    created_by INT NULL,
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    KEY ix_tx_wallet (wallet_id), KEY ix_tx_date (tx_date)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
  `CREATE TABLE IF NOT EXISTS print_agents (
    agent_id VARCHAR(120) PRIMARY KEY,
    name VARCHAR(160) NOT NULL DEFAULT '',
    computer VARCHAR(160) NOT NULL DEFAULT '',
    ip VARCHAR(80) NOT NULL DEFAULT '',
    printers LONGTEXT NULL,
    default_printer VARCHAR(200) NOT NULL DEFAULT '',
    version VARCHAR(60) NOT NULL DEFAULT '',
    capabilities LONGTEXT NULL,
    last_seen DATETIME NULL,
    updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
  `CREATE TABLE IF NOT EXISTS print_jobs (
    id INT AUTO_INCREMENT PRIMARY KEY,
    agent_id VARCHAR(120) NOT NULL,
    printer_name VARCHAR(200) NOT NULL DEFAULT '',
    job_type VARCHAR(40) NOT NULL DEFAULT 'barcode_label',
    batch_id VARCHAR(120) NULL,
    payload LONGTEXT NULL,
    copies INT NOT NULL DEFAULT 1,
    status VARCHAR(20) NOT NULL DEFAULT 'pending',
    error VARCHAR(1000) NOT NULL DEFAULT '',
    person_id INT NULL,
    label VARCHAR(120) NOT NULL DEFAULT '',
    created_by INT NULL,
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    picked_at DATETIME NULL,
    printed_at DATETIME NULL,
    KEY ix_pj_agent (agent_id, status), KEY ix_pj_created (created_at)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
  `CREATE TABLE IF NOT EXISTS settings (
    k VARCHAR(60) PRIMARY KEY,
    v LONGTEXT NULL,
    updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`
];

async function init() {
  if (!config.db.database || !config.db.user) throw new Error('إعدادات قاعدة البيانات ناقصة (DB_NAME / DB_USER / DB_PASSWORD)');
  if (!pool) {
    pool = mysql.createPool({ host: config.db.host, port: config.db.port, user: config.db.user, password: config.db.password, database: config.db.database,
      waitForConnections: true, connectionLimit: 8, charset: 'utf8mb4', timezone: 'local' });
  }
  await pool.query('SELECT 1');
  /* تشغيل سريع: لو القاعدة اتظبطت قبل كده بنفس نسخة الجداول، مفيش داعي نراجع كل الجداول تاني مع كل تشغيل
     (الاستضافة بتعيد تشغيل السيرفر كتير، وده اللي كان بيطوّل «السيرفر لسه بيجهّز القاعدة») */
  try { const r = (await query("SELECT v FROM settings WHERE k = 'schemaVersion'"))[0]; if (r && JSON.parse(r.v) === SCHEMA_VERSION) { const n = (await query("SELECT COUNT(*) AS n FROM information_schema.tables WHERE table_schema = DATABASE() AND table_name IN ('users', 'people', 'profiles')"))[0].n; if (Number(n) === 3) { ready = true; lastError = ''; return; } } } catch (e) { /* أول مرة: الجداول لسه مش موجودة */ }
  for (const t of TABLES) await pool.query(t);
  /* أعمدة اتضافت بعد أول إصدار (الجداول القديمة بتتحدّث لوحدها) */
  const hasCol = (await query("SELECT COUNT(*) AS n FROM information_schema.columns WHERE table_schema = DATABASE() AND table_name = 'people' AND column_name = 'stages'"))[0].n;
  if (!hasCol) await pool.query('ALTER TABLE people ADD COLUMN stages LONGTEXT NULL');
  const hasPerms = (await query("SELECT COUNT(*) AS n FROM information_schema.columns WHERE table_schema = DATABASE() AND table_name = 'users' AND column_name = 'perms'"))[0].n;
  if (!hasPerms) await pool.query('ALTER TABLE users ADD COLUMN perms TEXT NULL');
  const hasArch = (await query("SELECT COUNT(*) AS n FROM information_schema.columns WHERE table_schema = DATABASE() AND table_name = 'profiles' AND column_name = 'archived'"))[0].n;
  if (!hasArch) await pool.query('ALTER TABLE profiles ADD COLUMN archived TINYINT(1) NOT NULL DEFAULT 0');
  const hasWal = (await query("SELECT COUNT(*) AS n FROM information_schema.columns WHERE table_schema = DATABASE() AND table_name = 'payments' AND column_name = 'wallet_id'"))[0].n;
  if (!hasWal) await pool.query('ALTER TABLE payments ADD COLUMN wallet_id INT NULL');
  /* الخزينة: أول مرة بنعمل محفظة لكل طريقة دفع اتستخدمت قبل كده (أو «الخزينة - نقدي») ونربط الدفعات القديمة بيها */
  if (!(await query('SELECT COUNT(*) AS n FROM wallets'))[0].n) {
    const methods = (await query("SELECT DISTINCT method FROM payments WHERE method <> ''")).map((r) => r.method);
    const list = methods.length ? methods : ['كاش'];
    for (const m of list) {
      const name = m === 'كاش' ? 'الخزينة - نقدي' : m; const kind = m === 'كاش' ? 'cash' : /بنك|تحويل/.test(m) ? 'bank' : 'wallet';
      const r = await pool.query('INSERT INTO wallets (name, kind) VALUES (?, ?)', [name, kind]);
      await pool.query('UPDATE payments SET wallet_id = ? WHERE method = ? AND wallet_id IS NULL', [r[0].insertId, m]);
    }
  }
  await pool.query('ALTER TABLE users MODIFY role VARCHAR(20) NOT NULL DEFAULT \'staff\'');
  const n = (await query('SELECT COUNT(*) AS n FROM users'))[0].n;
  if (!n) {
    const pass = config.adminPassword;
    if (!pass) throw new Error('مفيش مستخدمين لسه: اظبط ADMIN_PASSWORD في Environment variables عشان يتعمل أول مدير');
    await query('INSERT INTO users (username, display_name, pass_hash, role) VALUES (?, ?, ?, ?)', [config.adminUser, 'المدير', await auth.hashPassword(pass), 'admin']);
    console.log(`✅ اتعمل أول مدير: ${config.adminUser}`);
  }
  await pool.query('INSERT INTO settings (k, v) VALUES (?, ?) ON DUPLICATE KEY UPDATE v = VALUES(v)', ['schemaVersion', JSON.stringify(SCHEMA_VERSION)]);
  ready = true; lastError = '';
}

/* بنحاول لحد ما القاعدة تشتغل (الاستضافة ساعات بتتأخر) من غير ما نوقّف السيرفر */
async function initWithRetry() {
  for (let i = 0; i < 200; i++) {
    try { await init(); console.log('✅ القاعدة جاهزة'); return; }
    catch (e) { lastError = e.message; console.error('⚠ القاعدة لسه مش جاهزة:', e.message); await new Promise(r => setTimeout(r, Math.min(5000, 1000 + i * 500))); }
  }
}

module.exports = { query, initWithRetry, init, isReady, status, get pool() { return pool; } };
