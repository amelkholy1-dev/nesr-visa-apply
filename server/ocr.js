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
- nationalId: the 14-digit national number printed in the data page if present (digits only, empty if none)
Do not guess characters you cannot read. No explanations, JSON only.`;

const MRZ_PROMPT = `Look ONLY at the two machine-readable lines (MRZ) at the bottom of this passport data page.
Copy them character by character. Each line has exactly 44 characters; fillers are "<" (count them carefully).
Be exact with look-alike characters: 0/O/D, 1/I/L, 2/Z, 5/S, 6/G, 8/B.
Return ONLY JSON: {"mrz1": "...", "mrz2": "..."}`;

const s = (v) => String(v == null ? '' : v).trim();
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
  const nid = s(o.nationalId).replace(/\D/g, '');
  return { mrz1: s(o.mrz1), mrz2: s(o.mrz2), passportNo: s(o.passportNo).toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 12), birthDate: isoOr(o.birthDate),
    nameAr: s(o.nameAr), nameEn: s(o.nameEn).toUpperCase().slice(0, 120), birthPlaceEn: s(o.birthPlaceEn), birthPlaceAr: s(o.birthPlaceAr),
    issueDate: isoOr(o.issueDate), nationalId: /^\d{14}$/.test(nid) ? nid : '', expiryDate: isoOr(o.expiryDate) };
}
/* قراءة تانية لسطري MRZ بس (بتتعمل لوحدها لو أرقام التحقق في الأولى ما طابقتش) */
async function readMrz(buffer, mimeType) { const o = await ask(MRZ_PROMPT, buffer, mimeType); return { mrz1: s(o.mrz1), mrz2: s(o.mrz2) }; }

module.exports = { readPassport, readMrz };
