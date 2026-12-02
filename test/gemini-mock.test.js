'use strict';
/* اختبار مسار Gemini بخدمة وهمية (مش بنكلّم Google): بيتأكد إن الاسم العربي ومكان الميلاد والإصدار والـ MRZ بيرجعوا صح،
   وإن MRZ اللي فيه خرابيش آخر السطر بيعدّي، وإن الخدمة لو فشلت الرد بيبقى خطأ مفهوم. */
const assert = require('assert'); const http = require('http'); const os = require('os'); const path = require('path'); const fs = require('fs');
let answer = null; let answer2 = null; let calls = 0; let busyPrimary = false; const models = [];
const keysSeen = [];
let answerX = null; let extraCalls = 0;
const mock = http.createServer((req, res) => { let raw = ''; req.on('data', (c) => { raw += c; }); req.on('end', () => {
  const key = String(req.headers['x-goog-api-key'] || ''); res.setHeader('Content-Type', 'application/json');
  if (key.startsWith('AIzaBAD')) { res.statusCode = 400; return res.end(JSON.stringify({ error: { message: 'API key not valid. Please pass a valid API key.', status: 'INVALID_ARGUMENT' } })); }
  if (req.method === 'GET') return res.end(JSON.stringify({ name: 'models/x' })); /* تجربة المفتاح */
  keysSeen.push(key);
  if (key.startsWith('AIzaDAY')) { res.statusCode = 429; return res.end(JSON.stringify({ error: { message: 'Quota exceeded for metric: generativelanguage.googleapis.com/generate_content_free_tier_requests, quota id: GenerateRequestsPerDayPerProjectPerModel-FreeTier', status: 'RESOURCE_EXHAUSTED' } })); }
  if (key.startsWith('AIzaMIN')) { res.statusCode = 429; return res.end(JSON.stringify({ error: { message: 'Quota exceeded, quota id: GenerateRequestsPerMinutePerProjectPerModel-FreeTier', status: 'RESOURCE_EXHAUSTED' } })); }
  models.push((/models\/([^:]+):/.exec(req.url) || [])[1] || '');
  if (busyPrimary && /models\/gemini-2\.5-flash:generateContent/.test(req.url)) { res.statusCode = 503; return res.end(JSON.stringify({ error: { message: 'This model is currently experiencing high demand. Spikes in demand are usually temporary. Please try again later.', status: 'UNAVAILABLE' } })); }
  if (!answer) { res.statusCode = 500; return res.end('{}'); }
  const isExtra = raw.includes('Look at this passport data page'); if (isExtra) extraCalls++;
  calls++; const a = isExtra ? (answerX || { nationalId: '', issuePlace: '' }) : answer2 && calls > 1 ? answer2 : answer;
  res.end(JSON.stringify({ candidates: [{ content: { parts: [{ text: JSON.stringify(a) }] } }] }));
}); });
mock.listen(3198, async () => {
  Object.assign(process.env, { DB_HOST: '127.0.0.1', DB_NAME: process.env.TEST_DB_NAME || 'va1', DB_USER: process.env.TEST_DB_USER || 'u', DB_PASSWORD: process.env.TEST_DB_PASSWORD || 'p', AUTH_SECRET: 'g-secret-g-secret-g-secret', ADMIN_USER: 'admin', ADMIN_PASSWORD: 'Admin#12345', PORT: '3196', GEMINI_API_KEY: 'x', GEMINI_BASE_URL: 'http://127.0.0.1:3198', GEMINI_RETRY_MS: '50', GEMINI_MODEL: 'gemini-2.5-flash', VISA_DATA_DIR: fs.mkdtempSync(path.join(os.tmpdir(), 'va-g-')) });
  const { server } = require('../server/server');
  const base = 'http://127.0.0.1:3196'; let cookie = '';
  for (let i = 0; i < 60; i++) { try { const j = await (await fetch(base + '/api/health')).json(); if (j.db && j.db.ready) break; } catch (e) { /* لسه */ } await new Promise((r) => setTimeout(r, 500)); }
  const lg = await fetch(base + '/api/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ username: 'admin', password: 'Admin#12345' }) });
  cookie = lg.headers.get('set-cookie').split(';')[0];
  const call = async () => { const fd = new FormData(); fd.append('file', new Blob([Buffer.from([0xff, 0xd8, 0xff, 0xd9])], { type: 'image/jpeg' }), 'p.jpg'); const r = await fetch(base + '/api/people/ocr', { method: 'POST', headers: { Cookie: cookie }, body: fd }); return { status: r.status, j: await r.json() }; };
  try {
    answer = { mrz1: 'P<EGYELSHAHAWY<<ATEF<FATHALLA<ABDELFATTAH<<L<L', mrz2: 'A454493650EGY8911012M3306231<<<<<<<<<K<<L<K<<', nameAr: 'عاطف فتح الله عبد الفتاح الشهاوي', birthPlaceEn: 'CAIRO', birthPlaceAr: 'القاهرة', issueDate: '2026-06-24', expiryDate: '2033-06-23', nationalId: '29001010100011', issuePlace: 'CAIRO' };
    let r = await call(); assert.strictEqual(r.status, 200, JSON.stringify(r.j));
    assert.strictEqual(r.j.mrzOk, true); assert.strictEqual(r.j.mrz.confidence, 'high');
    const s = r.j.mrz.suggest;
    assert.strictEqual(s.nameAr, 'عاطف فتح الله عبد الفتاح الشهاوي'); assert.strictEqual(s.birthPlace, 'القاهرة', 'مكان الميلاد بالعربي'); assert.strictEqual(s.issueDate, '2026-06-24'); assert.strictEqual(s.nationalId, '29001010100011');
    assert.strictEqual(s.nameEnFirst, 'ATEF'); assert.strictEqual(s.nameEnFamily, 'ELSHAHAWY'); assert.strictEqual(s.passportNo, 'A45449365'); assert.deepStrictEqual(r.j.mrz.guess, {});
    assert.strictEqual(r.j.mrz.retried, false, 'القراءة الأولى سليمة: مفيش قراءة تانية');
    assert.strictEqual(r.j.mrz.suggest.issuePlace, 'CAIRO', 'مكان الإصدار'); assert.strictEqual(extraCalls, 0, 'الرقم القومي ومكان الإصدار اتقروا: مفيش قراءة زيادة');
    /* الرقم القومي بأرقام عربي (٢٩٠…) بيتحوّل، ولو مكان الإصدار مش موجود بيتطلب في قراءة مركّزة */
    extraCalls = 0; answerX = { nationalId: '', issuePlace: 'القاهرة' };
    answer = { ...answer, nationalId: '٢٨٩١١٠١٢١٠٠٠١١', issuePlace: '' };
    r = await call(); assert.strictEqual(r.j.mrz.suggest.nationalId, '28911012100011', 'أرقام عربي ← إنجليزي'); assert.strictEqual(extraCalls, 1, 'قراءة مركّزة لمكان الإصدار');
    /* الرقم القومي ناقص في الأولى ← القراءة المركّزة بتجيبه */
    extraCalls = 0; answerX = { nationalId: '28911012100011', issuePlace: 'GIZA' }; answer = { ...answer, nationalId: '2891101210001', issuePlace: '' };
    r = await call(); assert.deepStrictEqual([r.j.mrz.suggest.nationalId, r.j.mrz.suggest.issuePlace, extraCalls], ['28911012100011', 'GIZA', 1], JSON.stringify(r.j.mrz.suggest));
    /* الرقم القومي مختلف عن تاريخ الميلاد: تنبيه */
    extraCalls = 0; answerX = null; answer = { ...answer, nationalId: '29001010100011', issuePlace: 'CAIRO' };
    r = await call(); assert.ok(r.j.mrz.warnings.some((w) => /الرقم القومي/.test(w) && /مختلف/.test(w)), JSON.stringify(r.j.mrz.warnings)); answer = { ...answer, nationalId: '28911012100011' };
    /* أرقام التحقق ما طابقتش في القراءة الأولى (8 بدل 0 في الميلاد وB بدل 8): بيقرا MRZ تاني وياخد الأدق */
    calls = 0; answer = { mrz1: 'P<EGYIBRAHIM<<ABDELAZIZ<FAROUK<ABDELAZIZ<<<', mrz2: 'A469302587EGY8504B10M3311259<<<<<<<<<<<<<<00', passportNo: 'A46930258', birthDate: '1985-04-01', nameAr: 'عبد العزيز فاروق عبد العزيز ابراهيم', birthPlaceEn: 'CAIRO', birthPlaceAr: '', issueDate: '2026-11-26', expiryDate: '2033-11-25', nationalId: '28504010100011', issuePlace: 'CAIRO' };
    answer2 = { mrz1: 'P<EGYIBRAHIM<<ABDELAZIZ<FAROUK<ABDELAZIZ<<<<', mrz2: 'A469302587EGY8504010M3311259<<<<<<<<<<<<<<00' };
    r = await call(); assert.strictEqual(r.status, 200, JSON.stringify(r.j)); assert.strictEqual(calls, 2, 'قراءة تانية'); assert.strictEqual(r.j.mrz.retried, true);
    assert.strictEqual(r.j.mrz.confidence, 'high'); assert.strictEqual(r.j.mrz.suggest.birthDate, '1985-04-01'); assert.strictEqual(r.j.mrz.suggest.nameEnFirst, 'ABDELAZIZ');
    assert.ok(!r.j.mrz.warnings.some((w) => /أجزاء/.test(w)), 'الاسم العربي 4 أجزاء زي الإنجليزي: ' + JSON.stringify(r.j.mrz.warnings));
    /* الرقم المطبوع مختلف عن MRZ: تنبيه */
    calls = 0; answer2 = null; answer = { ...answer, mrz2: 'A469302587EGY8504010M3311259<<<<<<<<<<<<<<00', passportNo: 'A46930253', nameAr: 'عبد العزيز فاروق ابراهيم' };
    r = await call(); assert.strictEqual(calls, 1); assert.ok(r.j.mrz.warnings.some((w) => /رقم الجواز المطبوع/.test(w)), JSON.stringify(r.j.mrz.warnings)); assert.ok(r.j.mrz.warnings.some((w) => /أجزاء/.test(w)));
    /* MRZ ضايع: لسه الاسم العربي ومكان الميلاد بيرجعوا */
    answer = { mrz1: '', mrz2: '', nameAr: 'أحمد علي', birthPlaceEn: '', birthPlaceAr: 'الجيزة', issueDate: '', expiryDate: '' };
    r = await call(); assert.strictEqual(r.status, 200); assert.strictEqual(r.j.mrzOk, false); assert.strictEqual(r.j.mrz.suggest.nameAr, 'أحمد علي'); assert.strictEqual(r.j.mrz.suggest.birthPlace, 'الجيزة');
    /* الخدمة وقعت */
    /* الموديل الأساسي زحمة (503): بيروح للموديل الاحتياطي لوحده */
    busyPrimary = true; models.length = 0; answer = { mrz1: '', mrz2: '', nameAr: 'زحمة', birthPlaceEn: '', birthPlaceAr: '', issueDate: '', expiryDate: '' };
    r = await call(); assert.strictEqual(r.status, 200, JSON.stringify(r.j)); assert.strictEqual(r.j.mrz.suggest.nameAr, 'زحمة'); assert.deepStrictEqual(models, ['gemini-2.5-flash', 'gemini-2.5-flash-lite'], JSON.stringify(models)); busyPrimary = false;
    answer = null; r = await call(); assert.strictEqual(r.status, 503, 'الخدمة وقعت: زحمة'); assert.ok(/زحمة/.test(r.j.error), r.j.error);
    /* مفاتيح من «الإعدادات»: المجاني الأول، ولو خلصت كوتته (429 يومي) بيستريّح والمدفوع بيكمّل لوحده */
    const sapi = async (m, u, b) => { const r = await fetch(base + '/api' + u, { method: m, headers: { 'Content-Type': 'application/json', Cookie: cookie }, body: b ? JSON.stringify(b) : undefined }); return { status: r.status, j: await r.json(), text: JSON.stringify(await Promise.resolve(null)) }; };
    const DAY = 'AIzaDAYxxxxxxxxxxxxxxxxxxxxxxxxxxxxx01', PAID = 'AIzaPAIDxxxxxxxxxxxxxxxxxxxxxxxxxxxx2', BAD = 'AIzaBADxxxxxxxxxxxxxxxxxxxxxxxxxxxxx03', MIN = 'AIzaMINxxxxxxxxxxxxxxxxxxxxxxxxxxxxx04';
    let g = await sapi('POST', '/settings/gemini/keys', { label: 'مدفوع', key: PAID, paid: true }); assert.strictEqual(g.status, 200, JSON.stringify(g.j)); assert.ok(g.j.test.ok, 'المفتاح اتجرّب');
    g = await sapi('POST', '/settings/gemini/keys', { label: 'مجاني', key: DAY }); assert.strictEqual(g.status, 200);
    g = await sapi('POST', '/settings/gemini/keys', { label: 'غلط', key: BAD }); assert.strictEqual(g.j.test.ok, false, 'المفتاح الغلط باين'); const badId = g.j.id;
    assert.strictEqual((await sapi('POST', '/settings/gemini/keys', { label: 'تاني', key: DAY })).status, 409, 'المفتاح مكرر');
    assert.strictEqual((await sapi('POST', '/settings/gemini/keys', { key: 'short' })).status, 400);
    const ov = await sapi('GET', '/settings/gemini'); const raw = JSON.stringify(ov.j);
    assert.ok(!raw.includes(PAID) && !raw.includes(DAY) && /••••/.test(raw), 'المفاتيح مبترجعش للواجهة');
    const db = require('../server/db'); const stored = (await db.query("SELECT v FROM settings WHERE k = 'gemini'"))[0].v; assert.ok(!stored.includes(PAID) && !stored.includes(DAY), 'المفاتيح متخزّنة متشفّرة');
    await sapi('PUT', '/settings/gemini/keys/' + badId, { enabled: false });
    answer = { mrz1: '', mrz2: '', nameAr: 'تبديل', birthPlaceEn: '', birthPlaceAr: '', issueDate: '', expiryDate: '' }; keysSeen.length = 0;
    r = await call(); assert.strictEqual(r.status, 200, JSON.stringify(r.j)); assert.strictEqual(r.j.mrz.suggest.nameAr, 'تبديل');
    assert.deepStrictEqual(keysSeen, [DAY, PAID], 'المجاني الأول وبعده المدفوع: ' + JSON.stringify(keysSeen));
    let o2 = (await sapi('GET', '/settings/gemini')).j; const kDay = o2.keys.find((k) => k.label === 'مجاني'), kPaid = o2.keys.find((k) => k.label === 'مدفوع');
    assert.ok(kDay.resting && /اليوم/.test(kDay.lastError), 'المجاني مستريّح لحد بكرة: ' + JSON.stringify(kDay)); assert.strictEqual(kPaid.usedToday, 1);
    assert.ok(new Date(kDay.restUntil) - Date.now() > 60 * 1000, 'راحة لحد تجديد اليوم مش دقيقة');
    keysSeen.length = 0; r = await call(); assert.deepStrictEqual(keysSeen, [PAID], 'المستريّح مبيتجرّبش تاني');
    /* «المدفوع يتستخدم بس لما المجاني يخلص» مقفول ← الترتيب زي الجدول */
    await sapi('PUT', '/settings/gemini', { paidLast: false }); await sapi('PUT', '/settings/gemini/keys/' + kDay.id, { resetRest: true });
    keysSeen.length = 0; r = await call(); assert.deepStrictEqual(keysSeen, [PAID], 'الترتيب زي الجدول (المدفوع متضاف الأول)');
    /* كوتة الدقيقة: راحة دقيقة بس */
    g = await sapi('POST', '/settings/gemini/keys', { label: 'دقيقة', key: MIN }); await sapi('PUT', '/settings/gemini/keys/' + g.j.id, { move: 'up' }); await sapi('PUT', '/settings/gemini/keys/' + g.j.id, { move: 'up' }); await sapi('PUT', '/settings/gemini/keys/' + g.j.id, { move: 'up' });
    keysSeen.length = 0; r = await call(); assert.strictEqual(keysSeen[0], MIN); const kMin = (await sapi('GET', '/settings/gemini')).j.keys.find((k) => k.label === 'دقيقة');
    assert.ok(kMin.resting && new Date(kMin.restUntil) - Date.now() < 2 * 60 * 1000, 'كوتة الدقيقة: راحة قصيرة');
    assert.strictEqual((await sapi('PUT', '/settings/gemini', { model: 'bad model!' })).status, 400);
    assert.ok((await sapi('GET', '/meta')).j.ocr, 'القراءة التلقائية شغّالة');
    console.log('GEMINI MOCK OK');
  } catch (e) { console.error(e); process.exitCode = 1; } finally { mock.close(); server.close(); setTimeout(() => process.exit(), 200); }
});
