'use strict';
/* اختبار حقول ملف الضبط الجديدة (رقم التأشيرة والرقم الموحد) من غير قاعدة بيانات */
const assert = require('assert');
const F = require('../server/fields');

const g = F.meta().groups;
assert.strictEqual(g[0].id, 'lookup', 'مجموعة الرقمين أول مجموعة (تحت اسم الملف)');
assert.deepStrictEqual(g[0].fields.map((f) => f.k), ['visaNumber', 'unifiedNumber']);
const prof = F.sanitizeProfile({ visaNumber: ' 1000000001 ', unifiedNumber: '7000000001', zzz: 'x' });
assert.deepStrictEqual(prof, { visaNumber: '1000000001', unifiedNumber: '7000000001' }, 'بيتحفظوا في ملف الضبط');
const person = { passportNo: 'A1' };
assert.strictEqual(F.resolve(person, prof, {}).mofa.SPONSER_NUMBER, '7000000001', 'الرقم الموحد بيتكتب في رقم الجهة لو رقم الجهة فاضي');
assert.strictEqual(F.resolve(person, { ...prof, sponsorNumber: '7999999999' }, {}).mofa.SPONSER_NUMBER, '7999999999', 'رقم الجهة المكتوب بإيدك له الأولوية');
/* التاريخ المتوقع للدخول تلقائي = النهارده + 17 يوم (بتوقيت مصر)، و0 = يدوي */
{ const exp = new Date(Date.now() + 17 * 86400000).toLocaleDateString('en-CA', { timeZone: 'Africa/Cairo' }).replace(/-/g, '/');
  assert.strictEqual(F.resolve({}, { expectedEntryDate: '2020-01-01' }, {}).mofa.ExpectedEntryDate, exp, 'تلقائي بيغلب القيمة القديمة');
  F.setAutoEntryDays(0); assert.strictEqual(F.resolve({}, { expectedEntryDate: '2027-01-15' }, {}).mofa.ExpectedEntryDate, '2027/01/15', 'متقفل: بياخد المكتوب'); F.setAutoEntryDays(17); }
/* الغرض: «نوع التأشيرة لدى الجهة الطالبة» لو الشخص ما كتبش غرض */
assert.strictEqual(F.resolve({}, { visaKind: '38', sponsorName: 'شركة تجربة', purpose: 'قديم' }, {}).mofa.porpose, 'عمل مؤقت لدى شركة تجربة');
assert.strictEqual(F.resolve({}, { visaKind: '13', sponsorName: 'شركة' }, {}).mofa.porpose, 'تأشيرة العمل المؤقت لخدمات الحج والعمرة لدى شركة');
assert.strictEqual(F.resolve({ purpose: 'زيارة عمل' }, { visaKind: '38', sponsorName: 'شركة' }, {}).mofa.porpose, 'زيارة عمل', 'المكتوب للشخص بيغلب');
/* تأشيرة «عمل»: رقم المستند = رقم التأشيرة دايماً (من الشخص أو الدفعة) */
assert.ok(F.resolve({}, { visaKind: '1' }, {}).issues.some((x) => /رقم المستند/.test(x)));
assert.ok(!F.resolve({}, { visaKind: '38' }, {}).issues.some((x) => /رقم المستند/.test(x)));
assert.strictEqual(F.resolve({}, { visaKind: '1', visaNumber: '1306039380' }, {}).mofa.DocumentNumber, '1306039380', 'من الدفعة');
assert.strictEqual(F.resolve({ visaNumber: '1306039381' }, { visaKind: '1' }, {}).mofa.DocumentNumber, '1306039381', 'من الشخص');
assert.strictEqual(F.resolve({}, { visaKind: '38', visaNumber: '1306039380' }, {}).mofa.DocumentNumber, '', 'العمل المؤقت مالوش مستند');
assert.ok(!F.resolve({}, { visaKind: '1', visaNumber: '1306039380' }, {}).issues.some((x) => /رقم المستند/.test(x)));
/* قيم تلقائية: الديانة الإسلام، إيميل المكتب، مدينة وافد القاهرة، ونوع تأشيرة وافد حسب إنجاز */
{ const p = F.resolve({}, {}); assert.strictEqual(p.values.phone, '01070915081', 'الموبايل الفاضي ← رقم المكتب'); assert.strictEqual(p.values.boxNumber, '464', 'رقم الصندوق الفاضي ← 464'); assert.strictEqual(F.resolve({}, { boxNumber: '500' }).values.boxNumber, '500'); assert.strictEqual(F.resolve({ phone: '01001234567' }, {}).values.phone, '01001234567'); }
{ const r = F.resolve({ visaKind: '38' }, {}); assert.deepStrictEqual([r.values.religion, r.values.email, r.values.medCity, r.values.medVisa], ['1', 'nisrelkhaleeg2@gmail.com', 'القاهرة', 'wv']);
  assert.strictEqual(F.resolve({}, { visaKind: '13', medVisa: 'wv' }).values.medVisa, 'hu', 'وافد بيمشي ورا إنجاز');
  const o = F.resolve({ email: 'x@y.com', religion: '6', medCity: 'أسيوط' }, {}).values; assert.deepStrictEqual([o.email, o.religion, o.medCity], ['x@y.com', '6', 'أسيوط'], 'القيمة المكتوبة بتغلب'); }
console.log('fields OK');
