'use strict';
/* قراءة صفحة بيانات الجواز بـ Gemini (اختياري: مفاتيح من «الإعدادات» أو GEMINI_API_KEY، والتبديل بينهم في server/gemini.js). بنطلب منه سطري MRZ حرفياً وبعض البيانات المطبوعة،
   وبعدها السيرفر بيفحص MRZ بأرقام التحقق (server/mrz.js) فالقراءة الغلط مبتعدّيش من غير ما تتعلّم. */
const gemini = require('./gemini');

const PROMPT = `You are reading the data page of a passport (often Egyptian). Precision matters more than speed. Return ONLY a JSON object with these keys:
- mrz1: first MRZ line (the two machine-readable lines at the bottom), copied character by character exactly as printed: 44 characters, every filler is "<". Count the "<" carefully.
- mrz2: second MRZ line copied character by character exactly as printed (44 characters). Digits and letters must be exact (0 vs O, 1 vs I, 5 vs S, 8 vs B).
- passportNo: the passport number printed in the upper part of the page
- birthDate: date of birth printed in the upper part, as YYYY-MM-DD
- nameAr: the holder's full name in Arabic copied letter by letter exactly as printed (keep hamza, taa marbuta and alef maqsura as printed; keep compound names like "عبد العزيز" as two words). Never translate or transliterate from English. Empty string if there is no Arabic name.
- nameEn: the holder's full name in English as printed in the upper part (not the MRZ)
- birthPlaceEn: place of birth in English as printed
- birthPlaceAr: place of birth in Arabic as printed
- issueDate: date of issue as YYYY-MM-DD (empty if unreadable)
- expiryDate: date of expiry as YYYY-MM-DD (empty if unreadable)
- issuePlace: place / issuing office of the passport in English as printed (labelled "Place of issue", "Issuing office" or "Authority", Arabic «جهة الإصدار» / «مكان الإصدار»). If it is printed only in Arabic, write its English name (e.g. «القاهرة» -> "CAIRO", «مصلحة الجوازات» -> "PASSPORTS DEPT."). Empty if none.
- nationalId: the holder's 14-digit Egyptian national number («الرقم القومي» / "National No." / "Personal No."). It is printed on the data page (often near the name or under the photo) and sometimes inside MRZ line 2 (characters 29-42). It starts with 2 or 3 and digits 2-7 are the birth date (YYMMDD). Write it with Western digits 0-9 only (convert Arabic-Indic digits ٠١٢٣٤٥٦٧٨٩). Empty if not present.
Do not guess characters you cannot read. No explanations, JSON only.`;

const EXTRA_PROMPT = `Look at this passport data page (often Egyptian). Return ONLY JSON with:
- nationalId: the 14-digit national number («الرقم القومي» / "National No." / "Personal No."), Western digits only (convert ٠١٢٣٤٥٦٧٨٩), starts with 2 or 3. Look carefully on the whole page, including near the name, under the photo and inside MRZ line 2. Empty if truly absent.
- issuePlace: place / issuing office in English (translate from Arabic if needed, e.g. «القاهرة» -> "CAIRO"). Empty if absent.
JSON only: {"nationalId": "...", "issuePlace": "..."}`;

const MRZ_PROMPT = `Look ONLY at the two machine-readable lines (MRZ) at the bottom of this passport data page.
Copy them character by character. Each line has exactly 44 characters; fillers are "<" (count them carefully).
Be exact with look-alike characters: 0/O/D, 1/I/L, 2/Z, 5/S, 6/G, 8/B.
Return ONLY JSON: {"mrz1": "...", "mrz2": "..."}`;

const AR_DIGITS = { '٠': '0', '١': '1', '٢': '2', '٣': '3', '٤': '4', '٥': '5', '٦': '6', '٧': '7', '٨': '8', '٩': '9', '۰': '0', '۱': '1', '۲': '2', '۳': '3', '۴': '4', '۵': '5', '۶': '6', '۷': '7', '۸': '8', '۹': '9' };
const s = (v) => String(v == null ? '' : v).replace(/[٠-٩۰-۹]/g, (c) => AR_DIGITS[c]).trim();
/* الرقم القومي: 14 رقم، أوله 2 أو 3 (القرن)، وبعده تاريخ ميلاد صحيح */
const nidOf = (v) => { const d = s(v).replace(/\D/g, ''); return /^[23]\d{13}$/.test(d) && +d.slice(3, 5) >= 1 && +d.slice(3, 5) <= 12 && +d.slice(5, 7) >= 1 && +d.slice(5, 7) <= 31 ? d : ''; };
const placeOf = (v) => { const t = s(v).toUpperCase().replace(/[^A-Z0-9 .,'\-/]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 50); return /[A-Z]{2}/.test(t) ? t : ''; }; /* أرقام بس (زي كود المكتب «58») مش مكان */
const isoOr = (v) => (/^\d{4}-\d{2}-\d{2}$/.test(s(v)) ? s(v) : '');
async function ask(prompt, buffer, mimeType) {
  if (!/^image\/(jpeg|png)$/.test(mimeType)) { const e = new Error('الصورة لازم JPG أو PNG'); e.status = 400; throw e; }
  const body = { contents: [{ parts: [{ text: prompt }, { inline_data: { mime_type: mimeType, data: buffer.toString('base64') } }] }], generationConfig: { temperature: 0, responseMimeType: 'application/json' } };
  const { json: j } = await gemini.generate(body);
  const txt = (((j.candidates || [])[0] || {}).content || {}).parts;
  const raw = Array.isArray(txt) ? txt.map(p => p.text || '').join('') : '';
  try { return JSON.parse(raw.replace(/^```json\s*|```$/g, '')) || {}; } catch (e) { const er = new Error('رد خدمة القراءة مش مفهوم'); er.status = 502; throw er; }
}

async function readPassport(buffer, mimeType) {
  const o = await ask(PROMPT, buffer, mimeType);
  return { mrz1: s(o.mrz1), mrz2: s(o.mrz2), issuePlace: placeOf(o.issuePlace), nationalIdRaw: s(o.nationalId).replace(/\D/g, '').slice(0, 20), passportNo: s(o.passportNo).toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 12), birthDate: isoOr(o.birthDate),
    nameAr: s(o.nameAr), nameEn: s(o.nameEn).toUpperCase().slice(0, 120), birthPlaceEn: s(o.birthPlaceEn), birthPlaceAr: s(o.birthPlaceAr),
    issueDate: isoOr(o.issueDate), nationalId: nidOf(o.nationalId), expiryDate: isoOr(o.expiryDate) };
}
/* قراءة تانية لسطري MRZ بس (بتتعمل لوحدها لو أرقام التحقق في الأولى ما طابقتش) */
async function readMrz(buffer, mimeType) { const o = await ask(MRZ_PROMPT, buffer, mimeType); return { mrz1: s(o.mrz1), mrz2: s(o.mrz2) }; }
/* قراءة مركّزة للرقم القومي ومكان الإصدار (بتتعمل لوحدها لو الأولى ما جابتهمش) */
async function readExtra(buffer, mimeType) { const o = await ask(EXTRA_PROMPT, buffer, mimeType); return { nationalId: nidOf(o.nationalId), nationalIdRaw: s(o.nationalId).replace(/\D/g, '').slice(0, 20), issuePlace: placeOf(o.issuePlace) }; }

module.exports = { readPassport, readMrz, readExtra, nidOf };
