'use strict';
/* تعريف حقول النظام (للواجهة) + تجهيز بيانات الشخص لفورم «طلب تأشيرة» في المنصة (resolve) + فحص النواقص.
   «ملف الضبط» (profile) فيه القيم المشتركة للدفعة (جهة العمل، نوع التأشيرة، الممثلية…) والشخص ممكن يغلبها بقيمته. */
const MOFA = require('./mofa-data.json');
const names = require('./names');
const LAB = require('./lab-data.json');

const OPT = {
  visaKind: MOFA.VisaKind, embassy: MOFA.EmbassyCode, passportType: MOFA.PASSPORType, religion: MOFA.RELIGION, social: MOFA.SOCIAL_STATUS,
  sex: MOFA.Sex, comingThrough: MOFA.COMING_THROUGH, entryPoint: MOFA.ENTRY_POINT, jobClass: MOFA.Classify_Occupations_Id,
  country: MOFA.PASSPORT_ISSUE_PLACE, nationality: [{ v: 'EGY', t: 'مصر' }],
  autoDeclare: [{ v: '1', t: 'أيوه — علّم الإقرارين تلقائياً (أنا موافق عليهم بنفسي)' }],
  labDest: LAB.labDest, labJob: LAB.labJob,
  medCity: [{ v: 'القاهرة', t: 'القاهرة' }, { v: 'الإسكندرية', t: 'الإسكندرية' }, { v: 'أسيوط', t: 'أسيوط' }, { v: 'سوهاج', t: 'سوهاج' }],
  medVisa: [{ v: 'wv', t: 'تأشيرة عمل' }, { v: 'fv', t: 'تأشيرة عائلية' }, { v: 'hu', t: 'تأشيرة عمل موسمية للحج والعمرة' }],
  medPosition: [{"v": "18", "t": "Banking & Finance"}, {"v": "19", "t": "Carpenter"}, {"v": "20", "t": "Cashier"}, {"v": "21", "t": "Electrician"}, {"v": "22", "t": "Engineer"}, {"v": "23", "t": "General Secretory"}, {"v": "24", "t": "Health & Medicine & Nursing"}, {"v": "25", "t": "Heavy Driver"}, {"v": "26", "t": "IT & Internet Engineer"}, {"v": "27", "t": "Leisure & Tourism"}, {"v": "28", "t": "Light Driver"}, {"v": "29", "t": "Mason"}, {"v": "30", "t": "President"}, {"v": "31", "t": "Labour"}, {"v": "32", "t": "Plumber"}, {"v": "33", "t": "Doctor"}, {"v": "34", "t": "Family"}, {"v": "35", "t": "Steel Fixer"}, {"v": "36", "t": "Aluminum Technician"}, {"v": "37", "t": "Nurse"}, {"v": "38", "t": "Male Nurse"}, {"v": "39", "t": "Ward Boy"}, {"v": "40", "t": "Shovel Operator"}, {"v": "41", "t": "Dozer Operator"}, {"v": "42", "t": "Car Mechanic"}, {"v": "43", "t": "Petrol Mechanic"}, {"v": "44", "t": "Diesel Mechanic"}, {"v": "45", "t": "Student"}, {"v": "46", "t": "Accountant"}, {"v": "47", "t": "Lab Technician"}, {"v": "48", "t": "Drafts man"}, {"v": "49", "t": "Auto-Cad Operator"}, {"v": "50", "t": "Painter"}, {"v": "51", "t": "Tailor"}, {"v": "52", "t": "Welder"}, {"v": "53", "t": "X-ray Technician"}, {"v": "54", "t": "Lecturer"}, {"v": "55", "t": "A.C Technician"}, {"v": "56", "t": "Business"}, {"v": "57", "t": "Cleaner"}, {"v": "58", "t": "Security Guard"}, {"v": "59", "t": "House Maid"}, {"v": "60", "t": "Manager"}, {"v": "61", "t": "Hospital Cleaning"}, {"v": "62", "t": "Mechanic"}, {"v": "63", "t": "Computer Operator"}, {"v": "64", "t": "House Driver"}, {"v": "65", "t": "Driver"}, {"v": "66", "t": "Cleaning Labour"}, {"v": "67", "t": "Building Electrician"}, {"v": "68", "t": "Salesman"}, {"v": "69", "t": "Plastermason"}, {"v": "70", "t": "Servant"}, {"v": "71", "t": "Barber"}, {"v": "72", "t": "Residence"}, {"v": "73", "t": "Shepherds"}, {"v": "74", "t": "Employment"}, {"v": "75", "t": "Fuel Filler"}, {"v": "76", "t": "Worker"}, {"v": "77", "t": "House Boy"}, {"v": "78", "t": "House Wife"}, {"v": "79", "t": "RCC Fitter"}, {"v": "80", "t": "Clerk"}, {"v": "81", "t": "Microbiologist"}, {"v": "82", "t": "Teacher"}, {"v": "83", "t": "Helper"}, {"v": "84", "t": "Hajj Duty"}, {"v": "85", "t": "Shuttering"}, {"v": "86", "t": "Supervisor"}, {"v": "87", "t": "Medical Specialist"}, {"v": "88", "t": "Office Secretary"}, {"v": "89", "t": "Technician"}, {"v": "90", "t": "Butcher"}, {"v": "91", "t": "Arabic Food Cook"}, {"v": "92", "t": "Agricultural Worker"}, {"v": "93", "t": "Service"}, {"v": "94", "t": "Studio CAD Designer"}, {"v": "95", "t": "Financial Analyst"}, {"v": "96", "t": "Cabin Appearance (AIR LINES)"}, {"v": "97", "t": "Car Washer"}, {"v": "98", "t": "Surveyor"}, {"v": "99", "t": "Electrical Technician"}, {"v": "100", "t": "Waiter"}, {"v": "103", "t": "Nursing helper"}, {"v": "104", "t": "Anesthesia technician"}, {"v": "107", "t": "Construction worker"}, {"v": "108", "t": "Other"}]
};

/* scope: profile = بتتظبط في ملف الضبط · person = لكل شخص · both = افتراضي في الملف ويتغلب في الشخص.
   بيانات التأشيرة (الرقم، الموحد، النوع، الممثلية، الجهة…) بقت both: تأشيرة لشخص واحد بتتكتب في الشخص نفسه، وتأشيرة لكذا شخص في الدفعة (طلب أحمد 30-11) */
const GROUPS = [
  { id: 'lookup', title: 'رقم التأشيرة والرقم الموحد', fields: [
    { k: 'visaNumber', label: 'رقم التأشيرة (رقم الصادر)', type: 'text', scope: 'both', max: 20, ltr: true, hint: 'مثلاً: 1306025676' },
    { k: 'unifiedNumber', label: 'الرقم الموحد (رقم السجل)', type: 'text', scope: 'both', max: 10, ltr: true, hint: 'مثلاً: 7011022865' }
  ] },
  { id: 'letters', title: 'خطابات الترشيح (السويس / القاهرة)', fields: [
    { k: 'visaDate', label: 'تاريخ التأشيرة (هجري)', type: 'text', scope: 'both', max: 12, ltr: true, hint: 'مثلاً: 1448/02/30 — بيتملي من «بحث وجلب المهن»' },
    { k: 'boxNumber', label: 'رقم الصندوق (خطاب القاهرة)', type: 'text', scope: 'both', max: 10, ltr: true, auto: 'لو فاضي: 464' },
    { k: 'agencyNumber', label: 'رقم الوكالة (خطاب القاهرة)', type: 'text', scope: 'both', max: 20, ltr: true, hint: 'بيتملي من اختيار التفويض' }
  ] },
  { id: 'visa', title: 'بيانات التأشيرة', fields: [
    { k: 'visaKind', label: 'نوع التأشيرة', type: 'select', opt: 'visaKind', scope: 'both', req: true },
    { k: 'nationality', label: 'الجنسية', type: 'select', opt: 'nationality', scope: 'both', req: true },
    { k: 'embassy', label: 'أقرب ممثلية', type: 'select', opt: 'embassy', scope: 'both', req: true },
    { k: 'entriesText', label: 'عدد مرات الدخول (زي ما بتظهر في المنصة)', type: 'text', scope: 'both', hint: 'مثلاً: سفرة واحدة' },
    { k: 'entryDays', label: 'صلاحية التأشيرة (يوم)', type: 'text', scope: 'both', hint: 'مثلاً: 365' },
    { k: 'residence', label: 'مدة الإقامة', type: 'text', scope: 'both', hint: 'مثلاً: 90' }
  ] },
  { id: 'medical', title: 'الفحص الطبي (موقع وافد)', fields: [
    { k: 'medCity', label: 'مدينة الفحص', type: 'select', opt: 'medCity', scope: 'both', auto: 'لو فاضية: القاهرة' },
    { k: 'medVisa', label: 'نوع التأشيرة في وافد', type: 'select', opt: 'medVisa', scope: 'both', auto: 'بيمشي ورا نوع التأشيرة في إنجاز (عمل / عمل مؤقت ← تأشيرة عمل، حج وعمرة ← عمل موسمية)' },
    { k: 'medPosition', label: 'الوظيفة المتقدم إليها (اختياري)', type: 'select', opt: 'medPosition', scope: 'both' }
  ] },
  { id: 'lab', title: 'حجز المعمل (معامل الصحة العامة)', fields: [
    { k: 'labDest', label: 'جهة السفر في المعمل (لو فاضية: السعودية)', type: 'select', opt: 'labDest', scope: 'both' },
    { k: 'labJob', label: 'الوظيفة في المعمل (اختياري)', type: 'select', opt: 'labJob', scope: 'both' }
  ] },
  { id: 'declare', title: 'الإقرارات', fields: [
    { k: 'autoDeclare', label: 'تعليم «أقر بأن المعلومات صحيحة» و«أوافق على سياسة الخصوصية» تلقائياً', type: 'select', opt: 'autoDeclare', scope: 'profile', fixed: true, auto: 'ثابت: موافق (طلب أحمد 30-11)' }
  ] },
  { id: 'sponsor', title: 'جهة العمل', fields: [
    { k: 'sponsorName', label: 'اسم الجهة', type: 'text', scope: 'both', max: 100 },
    { k: 'sponsorNumber', label: 'رقم السجل/الهوية', type: 'text', scope: 'both', max: 10 },
    { k: 'sponsorAddress', label: 'عنوان الجهة', type: 'text', scope: 'both', max: 150 },
    { k: 'sponsorPhone', label: 'هاتف الجهة', type: 'text', scope: 'both', max: 20 }
  ] },
  { id: 'entry', title: 'الوصول', fields: [
    { k: 'comingThrough', label: 'وسيلة الوصول', type: 'select', opt: 'comingThrough', scope: 'both', fixed: true, auto: 'ثابت: جوا (غيّره للشخص بس لو مختلف)' },
    { k: 'entryPoint', label: 'منفذ الدخول', type: 'select', opt: 'entryPoint', scope: 'both', req: true, fixed: true, auto: 'ثابت: مطار الملك عبدالعزيز الدولي' },
    { k: 'expectedEntryDate', label: 'التاريخ المتوقع للدخول (لو التلقائي متقفل)', type: 'date', scope: 'both', hint: 'تلقائي: يوم عمل الطلب + 17 يوم' },
    { k: 'purpose', label: 'الغرض (لو فاضي: «نوع التأشيرة لدى الجهة الطالبة»)', type: 'text', scope: 'both', max: 100 },
    { k: 'carNumber', label: 'رقم الرحلة/السيارة', type: 'text', scope: 'both', max: 20, fixed: true, auto: 'ثابت: 0' }
  ] },
  { id: 'accounts', title: 'الحسابات', fields: [
    { k: 'fee', label: 'تكلفة الفرد (ج) — إجمالي اللي بيدفعه الشخص', type: 'number', scope: 'both', hint: 'مثلاً: 4500 (فحص طبي + معمل + باقي الإجراءات)' }
  ] },
  { id: 'defaults', title: 'قيم افتراضية للأشخاص', fields: [
    { k: 'passportType', label: 'نوع الجواز', type: 'select', opt: 'passportType', scope: 'both', req: true, fixed: true, auto: 'ثابت: عادي' },
    { k: 'issueCountry', label: 'دولة الإصدار', type: 'select', opt: 'country', scope: 'both', req: true, fixed: true, auto: 'ثابت: مصر' },
    { k: 'religion', label: 'الديانة', type: 'select', opt: 'religion', scope: 'both', req: true, fixed: true, auto: 'ثابت: الإسلام (لو الشخص غير مسلم غيّرها له هنا)' },
    { k: 'social', label: 'الحالة الاجتماعية', type: 'select', opt: 'social', scope: 'both', req: true, fixed: true, auto: 'ثابت: متزوج (غيّرها للشخص لو مختلف)' },
    { k: 'degree', label: 'المؤهل العلمي', type: 'text', scope: 'both', max: 50, req: true, fixed: true, auto: 'ثابت: بدون (غيّره للشخص لو عنده مؤهل)' },
    { k: 'degreeSource', label: 'مصدر المؤهل', type: 'text', scope: 'both', max: 50, req: true, fixed: true, auto: 'ثابت: بدون' },
    { k: 'homeAddress', label: 'عنوان السكن داخل السعودية', type: 'text', scope: 'both', max: 200, req: true, fixed: true, auto: 'ثابت: بدون' },
    { k: 'email', label: 'البريد الإلكتروني', type: 'text', scope: 'both', req: true, hint: 'لو فاضي: nisrelkhaleeg2@gmail.com', auto: 'لو فاضي: nisrelkhaleeg2@gmail.com' },
    { k: 'jobClass', label: 'التصنيف المهني', type: 'select', opt: 'jobClass', scope: 'both', auto: 'بيتحدد لوحده في المنصة من اسم المهنة (سيبه فاضي)' },
    { k: 'jobText', label: 'المهنة (اسمها زي ما بتظهر في المنصة)', type: 'text', scope: 'both', req: true }
  ] }
];

const PERSON_GROUPS = [
  { id: 'passport', title: 'الجواز', fields: [
    { k: 'passportNo', label: 'رقم الجواز', type: 'text', max: 10, req: true, ltr: true },
    { k: 'issueDate', label: 'تاريخ الإصدار', type: 'date', req: true },
    { k: 'expiryDate', label: 'تاريخ الانتهاء', type: 'date', req: true },
    { k: 'birthDate', label: 'تاريخ الميلاد', type: 'date', req: true },
    { k: 'birthPlace', label: 'مكان الميلاد', type: 'text', max: 20, req: true },
    { k: 'nationalId', label: 'الرقم القومي', type: 'text', max: 20, ltr: true },
    { k: 'issuePlace', label: 'مكان إصدار الجواز (للفحص الطبي)', type: 'text', max: 50 },
    { k: 'phone', label: 'رقم الموبايل (للفحص الطبي وتساهيل)', type: 'text', max: 20, ltr: true, auto: 'لو فاضي: 01070915081' },
    { k: 'sex', label: 'الجنس', type: 'select', opt: 'sex', req: true }
  ] },
  { id: 'names', title: 'الأسماء (كل خانة 15 حرف بالكتير)', fields: [
    { k: 'nameAr', label: 'الاسم بالعربي كامل', type: 'text', req: true },
    { k: 'nameArFirst', label: 'عربي: الاسم الأول', type: 'text', max: 15 }, { k: 'nameArFather', label: 'عربي: الأب', type: 'text', max: 15 },
    { k: 'nameArGrand', label: 'عربي: الجد', type: 'text', max: 15 }, { k: 'nameArFamily', label: 'عربي: العائلة', type: 'text', max: 15 },
    { k: 'nameEnFirst', label: 'English: First Name', type: 'text', max: 15, req: true, ltr: true }, { k: 'nameEnFather', label: 'English: Father', type: 'text', max: 15, ltr: true },
    { k: 'nameEnGrand', label: 'English: Grand Father', type: 'text', max: 15, ltr: true }, { k: 'nameEnFamily', label: 'English: Family Name', type: 'text', max: 15, req: true, ltr: true }
  ] }
];

const PROFILE_KEYS = GROUPS.flatMap(g => g.fields.map(f => f.k));
/* بيانات التأشيرة اللي ممكن تبقى على الشخص أو على الدفعة. لما الشخص يتحط على دفعة: قيم الدفعة هي اللي بتمشي (بنشيل نسخة الشخص من أي خانة الدفعة فيها قيمة) */
const VISA_KEYS = GROUPS.filter(g => ['lookup', 'letters', 'visa', 'sponsor'].includes(g.id)).flatMap(g => g.fields.filter(f => f.scope === 'both' && !f.fixed).map(f => f.k));
function adoptBatch(personData, profileData) {
  const d = { ...(personData || {}) }; const p = profileData || {}; const dropped = [];
  for (const k of VISA_KEYS) if (p[k] != null && String(p[k]).trim() !== '' && k in d) { delete d[k]; dropped.push(k); }
  return { data: d, dropped };
}
const PERSON_KEYS = [...PERSON_GROUPS.flatMap(g => g.fields.map(f => f.k)), ...GROUPS.flatMap(g => g.fields.filter(f => f.scope === 'both').map(f => f.k)), 'notes'];

/* كل خانة بتتستخدم في إيه: mofa منصة التأشيرات · wafid الفحص الطبي · lab المعمل · letter خطابات الترشيح · tash ملف تساهيل */
const USES = {
  passportNo: ['mofa', 'wafid', 'lab', 'letter', 'tash'], issueDate: ['mofa', 'wafid', 'tash'], expiryDate: ['mofa', 'wafid', 'tash'], birthDate: ['mofa', 'wafid', 'tash'], birthPlace: ['mofa'], nationalId: ['mofa', 'wafid', 'lab'],
  issuePlace: ['wafid', 'tash'], phone: ['wafid', 'lab', 'tash'], sex: ['mofa', 'wafid', 'tash'], nameAr: ['mofa', 'letter'], nameArFirst: ['mofa'], nameArFather: ['mofa'], nameArGrand: ['mofa'], nameArFamily: ['mofa'],
  nameEnFirst: ['mofa', 'wafid', 'lab', 'tash'], nameEnFather: ['mofa', 'lab', 'tash'], nameEnGrand: ['mofa', 'lab', 'tash'], nameEnFamily: ['mofa', 'wafid', 'lab', 'tash'],
  visaKind: ['mofa'], nationality: ['mofa', 'tash'], embassy: ['mofa'], entriesText: ['mofa'], entryDays: ['mofa'], residence: ['mofa'], medCity: ['wafid'], medVisa: ['wafid'], medPosition: ['wafid'], autoDeclare: ['mofa', 'wafid'],
  sponsorName: ['mofa', 'letter'], sponsorNumber: ['mofa', 'letter'], sponsorAddress: ['mofa'], sponsorPhone: ['mofa'], comingThrough: ['mofa'], entryPoint: ['mofa'], expectedEntryDate: ['mofa'], purpose: ['mofa'], carNumber: ['mofa'],
  passportType: ['mofa'], issueCountry: ['mofa'], religion: ['mofa'], social: ['mofa', 'wafid'], degree: ['mofa', 'letter'], degreeSource: ['mofa'], homeAddress: ['mofa'], email: ['mofa', 'wafid', 'lab', 'tash'], jobClass: ['mofa'], jobText: ['mofa', 'lab', 'letter'],
  visaNumber: ['letter', 'lab'], unifiedNumber: ['letter'], visaDate: ['letter'], boxNumber: ['letter'], agencyNumber: ['letter'], labDest: ['lab'], labJob: ['lab'], fee: ['accounts']
};
/* كل خانة في أنهي تبويب بتظهر (صفحة الشخص وصفحة الدفعة): personal بيانات الشخص · visa التأشيرة (إنجاز) · wafid · lab · letters · accounts */
const TABS = [
  { id: 'personal', title: 'بيانات الشخص' }, { id: 'visa', title: 'التأشيرة (إنجاز)' }, { id: 'wafid', title: 'الفحص الطبي (وافد)' },
  { id: 'lab', title: 'المعامل' }, { id: 'letters', title: 'الخطابات' }, { id: 'accounts', title: 'الحسابات' }
];
const TAB_OF = (() => {
  const byGroup = { passport: 'personal', names: 'personal', defaults: 'personal', lookup: 'visa', visa: 'visa', sponsor: 'visa', entry: 'visa', declare: 'visa', medical: 'wafid', lab: 'lab', letters: 'letters', accounts: 'accounts' };
  const o = {}; for (const g of [...GROUPS, ...PERSON_GROUPS]) for (const f of g.fields) o[f.k] = byGroup[g.id] || 'personal';
  o.jobClass = 'visa'; o.jobText = 'visa'; return o;
})();
const meta = () => ({ visaKeys: VISA_KEYS, tabs: TABS, tabOf: TAB_OF, uses: USES, groups: GROUPS, personGroups: PERSON_GROUPS, options: OPT, maxName: names.MAX, fixed: FIXED });

const pick = (src, keys) => { const o = {}; for (const k of keys) if (src && src[k] !== undefined && src[k] !== null) o[k] = typeof src[k] === 'string' ? src[k].trim() : src[k]; return o; };
const sanitizeProfile = (d) => pick(d, PROFILE_KEYS);
const sanitizePerson = (d) => pick(d, PERSON_KEYS);

/* التاريخ المخزّن YYYY-MM-DD ← yyyy/mm/dd (صيغة المنصة) */
const mofaDate = (iso) => (/^\d{4}-\d{2}-\d{2}$/.test(String(iso || '')) ? String(iso).replace(/-/g, '/') : '');
const text = (list, v) => { const o = (list || []).find(x => String(x.v) === String(v)); return o ? o.t : ''; };

const DEFAULT_PHONE = '01070915081'; /* موبايل المكتب: لو الشخص مالوش رقم */
const DEFAULT_EMAIL = 'nisrelkhaleeg2@gmail.com'; /* إيميل المكتب: بيتكتب في المنصة ووافد والمعمل لو الشخص مالوش إيميل */
const MED_VISA_OF = { 1: 'wv', 38: 'wv', 13: 'hu' };
/* قيم ثابتة لكل الأشخاص (الشخص بس يقدر يغيّرها): دولة الإصدار مصر، الديانة الإسلام، متزوج، جواز عادي، جوا، مطار الملك عبدالعزيز، رقم الرحلة 0 */
const FIXED = { issueCountry: 'مصر', religion: '1', social: '2', passportType: '1', comingThrough: '2', entryPoint: '2', carNumber: '0', degree: 'بدون', degreeSource: 'بدون', homeAddress: 'بدون', autoDeclare: '1' /* الإقرارين: موافق دايماً (طلب أحمد صراحة 30-11) */ };
/* مكان الميلاد بالعربي (المنصة): لو مكتوب بالإنجليزي من الجواز بنحوّل المحافظات المصرية */
const PLACE_AR = { CAIRO: 'القاهرة', GIZA: 'الجيزة', GIZEH: 'الجيزة', ALEXANDRIA: 'الإسكندرية', ALEX: 'الإسكندرية', DAKAHLIA: 'الدقهلية', DAKAHLYA: 'الدقهلية', DAQAHLIA: 'الدقهلية', SHARKIA: 'الشرقية', SHARQIA: 'الشرقية', SHARKIYA: 'الشرقية', QALYUBIA: 'القليوبية', KALYOUBIA: 'القليوبية', QALIUBIYA: 'القليوبية', GHARBIA: 'الغربية', GHARBIYA: 'الغربية', MENOFIA: 'المنوفية', MONUFIA: 'المنوفية', MENOUFIA: 'المنوفية', BEHEIRA: 'البحيرة', BEHERA: 'البحيرة', BUHAYRAH: 'البحيرة', 'KAFR ELSHEIKH': 'كفر الشيخ', 'KAFR EL SHEIKH': 'كفر الشيخ', KAFRELSHEIKH: 'كفر الشيخ', DAMIETTA: 'دمياط', 'PORT SAID': 'بورسعيد', PORTSAID: 'بورسعيد', ISMAILIA: 'الإسماعيلية', SUEZ: 'السويس', FAYOUM: 'الفيوم', FAIYUM: 'الفيوم', 'BENI SUEF': 'بني سويف', BENISUEF: 'بني سويف', MINYA: 'المنيا', MENIA: 'المنيا', ASSIUT: 'أسيوط', ASYUT: 'أسيوط', SOHAG: 'سوهاج', SOHAGE: 'سوهاج', QENA: 'قنا', KENA: 'قنا', LUXOR: 'الأقصر', ASWAN: 'أسوان', 'RED SEA': 'البحر الأحمر', 'NEW VALLEY': 'الوادي الجديد', MATROUH: 'مطروح', MATRUH: 'مطروح', 'NORTH SINAI': 'شمال سيناء', 'SOUTH SINAI': 'جنوب سيناء' };
const placeAr = (v) => { const t = String(v || '').trim(); if (!t || /[\u0600-\u06FF]/.test(t)) return t; const k = t.toUpperCase().replace(/[^A-Z ]/g, ' ').replace(/\s+/g, ' ').replace(/^(EL|AL) /, '').trim(); return PLACE_AR[k] || PLACE_AR[k.replace(/ /g, '')] || PLACE_AR[k.replace(/^(EL|AL)/, '').trim()] || t; }; /* نوع التأشيرة في إنجاز ← نوع التأشيرة في وافد */
/* التاريخ المتوقع للدخول بيتحسب تلقائي وقت عمل الطلب: النهارده (بتوقيت مصر) + عدد أيام (الافتراضي 17، 0 = متقفل) — بيتظبط من الإعدادات */
let AUTO_ENTRY_DAYS = 17;
const setAutoEntryDays = (n) => { const x = parseInt(n, 10); AUTO_ENTRY_DAYS = Number.isFinite(x) && x >= 0 && x <= 365 ? x : 17; };
const getAutoEntryDays = () => AUTO_ENTRY_DAYS;
function autoEntryDate(now = new Date()) {
  if (!AUTO_ENTRY_DAYS) return '';
  const d = new Date(now.getTime() + AUTO_ENTRY_DAYS * 86400000);
  return d.toLocaleDateString('en-CA', { timeZone: 'Africa/Cairo' }); /* YYYY-MM-DD */
}
/* بيدمج ملف الضبط + بيانات الشخص ويرجّع: القيم النهائية + الحقول بأسماء المنصة + مشاكل (blocking) وتنبيهات */
function resolve(person, profile, files = {}) {
  const prof = profile || {};
  const p = person || {};
  const v = {};
  for (const k of new Set([...PROFILE_KEYS, ...PERSON_KEYS])) {
    const own = p[k]; v[k] = own !== undefined && own !== null && String(own).trim() !== '' ? String(own).trim() : (prof[k] !== undefined && prof[k] !== null ? String(prof[k]).trim() : '');
  }
  { const auto = autoEntryDate(); if (auto) v.expectedEntryDate = auto; } /* تلقائي: النهارده + 17 يوم */
  /* قيم تلقائية (طلب أحمد): الديانة الإسلام · الإيميل إيميل المكتب · مدينة الفحص في وافد القاهرة — لو الشخص أو الدفعة كاتبين قيمة تانية بتغلب.
     نوع التأشيرة في وافد بيمشي ورا نوع التأشيرة في إنجاز (عمل / عمل مؤقت ← تأشيرة عمل، العمل المؤقت للحج والعمرة ← عمل موسمية) */
  /* قيم ثابتة (طلب أحمد): بتتطبّق على كل الناس، والدفعة مش بتغيّرها — بس الشخص نفسه ممكن يتغيّر (مثلاً غير مسلم أو أعزب) */
  for (const [k, val] of Object.entries(FIXED)) { const own = p[k]; v[k] = own !== undefined && own !== null && String(own).trim() !== '' ? String(own).trim() : val; }
  if (!v.religion) v.religion = '1';
  if (!v.email) v.email = DEFAULT_EMAIL;
  if (!v.phone) v.phone = DEFAULT_PHONE;
  if (!v.boxNumber) v.boxNumber = '464'; /* رقم الصندوق (خطاب القاهرة): ثابت 464 لو مش مكتوب (طلب أحمد 01-12) */
  if (!v.medCity) v.medCity = 'القاهرة';
  { const mv = MED_VISA_OF[String(v.visaKind)]; if (mv) v.medVisa = mv; }
  /* الغرض: لو الشخص ما كتبش غرض بإيده، بيتكتب «نوع التأشيرة لدى الجهة الطالبة» زي ما المنصة بتطبعه */
  { const own = String((p.purpose === undefined || p.purpose === null) ? '' : p.purpose).trim(); const kind = text(OPT.visaKind, v.visaKind); v.purpose = own || [kind, v.sponsorName ? 'لدى ' + v.sponsorName : ''].filter(Boolean).join(' ').slice(0, 100); }
  const ar = names.splitArabic(v.nameAr);
  const arParts = { first: v.nameArFirst || ar.first, father: v.nameArFather || ar.father, grand: v.nameArGrand || ar.grand, family: v.nameArFamily || ar.family };
  const enParts = { first: v.nameEnFirst, father: v.nameEnFather, grand: v.nameEnGrand, family: v.nameEnFamily };

  const mofa = {
    VisaKind: v.visaKind, NATIONALITY: v.nationality || 'EGY', EmbassyCode: v.embassy,
    AUTO_DECLARE: v.autoDeclare === '1' ? '1' : '',
    NUMBER_OF_ENTRIES: v.entriesText, Number_Entry_Day: v.entryDays, RESIDENCY_IN_KSA: v.residence,
    AFIRSTNAME: arParts.first, AFATHER: arParts.father, AGRAND: arParts.grand, AFAMILY: arParts.family,
    EFIRSTNAME: enParts.first, EFATHER: enParts.father, EGRAND: enParts.grand, EFAMILY: enParts.family,
    PASSPORTnumber: v.passportNo.toUpperCase(), PASSPORType: v.passportType, PASSPORT_ISSUE_PLACE: v.issueCountry,
    PASSPORT_ISSUE_DATE: mofaDate(v.issueDate), PASSPORT_EXPIRY_DATe: mofaDate(v.expiryDate),
    BIRTH_PLACE: placeAr(v.birthPlace), BIRTH_DATE: mofaDate(v.birthDate), PersonId: v.nationalId,
    RELIGION: v.religion, SOCIAL_STATUS: v.social, Sex: v.sex,
    Classify_Occupations_Id: v.jobClass, jobText: v.jobText, DEGREE: v.degree, DEGREE_SOURCE: v.degreeSource,
    ADDRESS_HOME: v.homeAddress, Personal_Email: v.email,
    SPONSER_NAME: v.sponsorName, SPONSER_NUMBER: v.sponsorNumber || v.unifiedNumber, SPONSER_ADDRESS: v.sponsorAddress, SPONSER_PHONE: v.sponsorPhone,
    COMING_THROUGH: v.comingThrough, entryPointText: text(OPT.entryPoint, v.entryPoint) || v.entryPoint, ENTRY_POINT: v.entryPoint,
    ExpectedEntryDate: mofaDate(v.expectedEntryDate), porpose: v.purpose, car_number: v.carNumber, DocumentNumber: String(v.visaKind) === '1' ? (v.visaNumber || v.docNumber || '') : '' /* رقم المستند = رقم التأشيرة دايماً (أحمد 01-12)، وبيتطلب لتأشيرة «عمل» بس */
  };

  /* المشاكل المانعة (blocking) والتنبيهات */
  const issues = [], warns = [];
  const need = (k, label) => { if (!String(mofa[k] || '').trim()) issues.push(`${label} ناقص`); };
  const len = (k, label, max) => { if (String(mofa[k] || '').length > max) issues.push(`${label} أطول من ${max} حرف (${String(mofa[k]).length})`); };
  need('VisaKind', 'نوع التأشيرة'); need('EmbassyCode', 'الممثلية');
  if (String(v.visaKind) === '1' && !v.visaNumber && !v.docNumber) issues.push('رقم التأشيرة ناقص (تأشيرة «عمل» بتطلبه في «رقم المستند»)');
  need('EFIRSTNAME', 'الاسم الإنجليزي (الأول)'); need('EFAMILY', 'اسم العائلة بالإنجليزي');
  need('PASSPORTnumber', 'رقم الجواز'); need('PASSPORType', 'نوع الجواز'); need('PASSPORT_ISSUE_PLACE', 'دولة الإصدار');
  need('PASSPORT_ISSUE_DATE', 'تاريخ الإصدار'); need('PASSPORT_EXPIRY_DATe', 'تاريخ الانتهاء'); need('BIRTH_PLACE', 'مكان الميلاد'); need('BIRTH_DATE', 'تاريخ الميلاد');
  need('RELIGION', 'الديانة'); need('SOCIAL_STATUS', 'الحالة الاجتماعية'); need('Sex', 'الجنس');
  need('jobText', 'المهنة'); /* التصنيف المهني مش لازم: الإضافة بتلاقيه من اسم المهنة */ need('DEGREE', 'المؤهل'); need('DEGREE_SOURCE', 'مصدر المؤهل');
  need('ADDRESS_HOME', 'عنوان السكن'); need('Personal_Email', 'البريد الإلكتروني'); need('ENTRY_POINT', 'منفذ الدخول'); need('ExpectedEntryDate', 'تاريخ الدخول المتوقع');
  for (const [k, label, max] of [['AFIRSTNAME', 'الاسم الأول (عربي)', 15], ['AFATHER', 'الأب (عربي)', 15], ['AGRAND', 'الجد (عربي)', 15], ['AFAMILY', 'العائلة (عربي)', 15],
    ['EFIRSTNAME', 'First Name', 15], ['EFATHER', 'Father', 15], ['EGRAND', 'Grand Father', 15], ['EFAMILY', 'Family Name', 15],
    ['PASSPORTnumber', 'رقم الجواز', 10], ['BIRTH_PLACE', 'مكان الميلاد', 20], ['DEGREE', 'المؤهل', 50], ['DEGREE_SOURCE', 'مصدر المؤهل', 50], ['ADDRESS_HOME', 'عنوان السكن', 200],
    ['SPONSER_NAME', 'اسم الجهة', 100], ['SPONSER_NUMBER', 'رقم الجهة', 10], ['SPONSER_ADDRESS', 'عنوان الجهة', 150], ['SPONSER_PHONE', 'هاتف الجهة', 20]]) len(k, label, max);
  if (mofa.PASSPORTnumber && !/^[A-Z0-9]{1,10}$/.test(mofa.PASSPORTnumber)) issues.push('رقم الجواز لازم حروف وأرقام إنجليزي بس (حد أقصى 10)');
  if (mofa.Personal_Email && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(mofa.Personal_Email)) issues.push('البريد الإلكتروني غير صحيح');
  if (v.expiryDate && v.issueDate && v.expiryDate <= v.issueDate) issues.push('تاريخ الانتهاء قبل الإصدار');
  if (v.expiryDate && new Date(v.expiryDate) < new Date()) issues.push('الجواز منتهي');
  { const ex = expiryInfo(v.expiryDate, v.expectedEntryDate); if (!ex.expired && ex.short) warns.push('الجواز ينتهي بعد ' + ex.days + ' يوم، أقل من 6 شهور من تاريخ الدخول: المنصة غالباً هترفضه'); }
  if (!files.personalPhoto) issues.push('الصورة الشخصية ناقصة');
  else if (files.personalPhotoSize && files.personalPhotoSize > 1024 * 1024) issues.push('الصورة الشخصية أكبر من 1 ميجا');
  if (!files.passportImage) warns.push('صورة الجواز مش مرفوعة (مش بتتبعت للمنصة، للتوثيق بس)');
  if (/^\s*مطار/.test(mofa.entryPointText || '') && mofa.COMING_THROUGH && mofa.COMING_THROUGH !== '2') warns.push('منفذ الدخول مطار لكن وسيلة الوصول مش «جوا»: الإضافة هتختار «جوا» تلقائياً عشان المنصة تعرض المطارات');
  if (!mofa.NUMBER_OF_ENTRIES || !mofa.Number_Entry_Day || !mofa.RESIDENCY_IN_KSA) warns.push('عدد الدخول/الصلاحية/مدة الإقامة فاضيين: الإضافة هتاخد أول اختيار متاح، راجعه');
  if (!mofa.SPONSER_NAME) warns.push('بيانات جهة العمل فاضية');
  if (!mofa.COMING_THROUGH) warns.push('وسيلة الوصول فاضية');
  if (!v.nationalId) warns.push('الرقم القومي فاضي');
  return { values: v, mofa, issues, warns, ready: issues.length === 0 };
}

/* الجواز لازم يكون صالح 6 شهور على الأقل وقت الدخول: بنقارن بتاريخ الدخول المتوقع (أو النهارده لو مش موجود) */
function expiryInfo(expiryDate, entryDate, now = new Date()) {
  if (!expiryDate) return { days: null, short: false, expired: false };
  const exp = new Date(expiryDate + 'T00:00:00Z'); if (isNaN(exp)) return { days: null, short: false, expired: false };
  const today = new Date(Date.UTC(now.getFullYear(), now.getMonth(), now.getDate()));
  let base = today; const en = entryDate ? new Date(entryDate + 'T00:00:00Z') : null; if (en && !isNaN(en) && en > today) base = en;
  const limit = new Date(base); limit.setUTCMonth(limit.getUTCMonth() + 6);
  return { days: Math.round((exp - today) / 86400000), short: exp < limit, expired: exp < today };
}

module.exports = { VISA_KEYS, adoptBatch, placeAr, FIXED, setAutoEntryDays, getAutoEntryDays, autoEntryDate, expiryInfo, meta, resolve, sanitizeProfile, sanitizePerson, PROFILE_KEYS, PERSON_KEYS, OPT, mofaDate };
