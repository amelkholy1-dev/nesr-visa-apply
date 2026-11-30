'use strict';
/* تقسيم الأسماء على خانات المنصة. كل خانة (عربي أو إنجليزي) حدها 15 حرف.
   المنصة: الاسم الأول · الأب · الجد · العائلة. الاسم الإنجليزي: First · Second/Father · Other/G.Father · Last/Family */

const MAX = 15;
const norm = (s) => String(s || '').replace(/\s+/g, ' ').trim();

/* عربي: «محمد أحمد علي حسن» ← أول / أب / جد / عيلة. لو الأسماء أكتر من 4 الأسماء اللي في النص بتتجمّع في خانة الجد.
   لو الاسم تلاتي: الأول/الأب/العيلة والجد فاضي. */
/* الأسماء المركّبة بتفضل حتة واحدة: «عبد العزيز»، «أبو العنين»، «فتح الله»، «نور الدين»… */
const AR_PREFIX = new Set(['عبد', 'ابو', 'أبو', 'ابن', 'بن', 'ام', 'أم', 'آل']);
const AR_SUFFIX = new Set(['الله', 'الدين', 'الرحمن', 'الرحيم', 'الحق', 'النبي', 'الاسلام', 'الإسلام', 'العابدين', 'الرب', 'المسيح']);
function groupArabic(full) {
  const w = norm(String(full || '').replace(/[\u064B-\u0652\u0640]/g, '')).split(' ').filter(Boolean); const out = [];
  for (let i = 0; i < w.length; i++) {
    let t = w[i];
    if (AR_PREFIX.has(t) && i + 1 < w.length) { t = t + ' ' + w[i + 1]; i++; }
    else if (AR_SUFFIX.has(t) && out.length && !/ /.test(out[out.length - 1])) { out[out.length - 1] += ' ' + t; continue; }
    out.push(t);
  }
  return out;
}
function splitArabic(full) {
  const g = groupArabic(full);
  if (!g.length) return { first: '', father: '', grand: '', family: '' };
  if (g.length === 1) return { first: g[0], father: '', grand: '', family: '' };
  if (g.length === 2) return { first: g[0], father: '', grand: '', family: g[1] };
  if (g.length === 3) return { first: g[0], father: g[1], grand: '', family: g[2] };
  return { first: g[0], father: g[1], grand: g.slice(2, -1).join(' '), family: g[g.length - 1] };
}

/* إنجليزي من MRZ: surname + given[] ← first = given[0]، father = given[1]، grand = الباقي، family = surname */
function splitEnglish(surname, given) {
  const g = (given || []).map(norm).filter(Boolean);
  return { first: g[0] || '', father: g[1] || '', grand: g.slice(2).join(' '), family: norm(surname) };
}

/* بيرجّع تحذيرات للخانات اللي أطول من 15 حرف (لازم تتقصّ أو تتظبط بإيدك) */
function lengthWarnings(parts, labels) {
  const out = [];
  for (const [k, v] of Object.entries(parts || {})) if (String(v || '').length > MAX) out.push(`${labels[k] || k}: ${String(v).length} حرف (الحد ${MAX})`);
  return out;
}

module.exports = { MAX, splitArabic, groupArabic, splitEnglish, lengthWarnings, norm };
