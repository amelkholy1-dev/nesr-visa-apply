'use strict';
/* الوسيط بين نظام طلبات التأشيرات وصفحة الفورم في المنصة. كل البيانات بتتنقل جوه المتصفح بين تبويبين، مفيش أي سيرفر تالت. */
const FORM_URL = 'https://visa.mofa.gov.sa/SmartForm/TraditionalApp';
const WAFID_URL = 'https://wafid.com/ar/book-appointment/';
const WAFID_RESULT_URL = 'https://wafid.com/en/medical-status-search/'; /* نتيجة الكشف الطبي */
const LAB_URL = 'https://clab.mohp.gov.eg/booking';
const VISAINFO_URL = 'https://visa.mofa.gov.sa/enjaz/getvisainformation/person';
const APPNO_URL = 'https://visa.mofa.gov.sa/visaperson/getapplicantdata'; /* «البحث عن طلب مقدم» (رقم الطلب / إنجاز) */
const VISADOC_URL = 'https://visa.mofa.gov.sa/Home/Index'; /* استعلام «مستند التأشيرة» (الخطوة 2) */
const ENJAZ_MAIN_URL = 'https://visa.mofa.gov.sa/Enjaz/Main'; /* «إنجاز»: طباعة الطلب (ورقة النت) برقم الطلب */
const LOGIN_URL = 'https://visa.mofa.gov.sa/Account/Login/enjazcompany';
const store = chrome.storage.session;
const APP_TAB_RE = /^https:\/\/[a-z0-9-]+\.nisrelkhaleeg\.com\//;

async function findAppTab(preferId) {
  if (preferId) { try { const t = await chrome.tabs.get(preferId); if (t && APP_TAB_RE.test(t.url || '')) return t; } catch (e) { /* اتقفل */ } }
  const tabs = await chrome.tabs.query({ url: ['https://*.nisrelkhaleeg.com/*'] });
  return tabs[0] || null;
}

async function openLabTab(ctx) {
  if (ctx.multi) try { chrome.alarms.create('labNext', { delayInMinutes: 0.75 }); } catch (e) { /* مش مهم */ } /* لو التبويب ما خلصش في 45 ثانية: اللي بعده يتفتح برضه */
  const tab = await chrome.tabs.create({ url: LAB_URL, active: !ctx.bg && !(ctx.multi && ctx.multi.i > 0) });
  await store.set({ ['lctx_' + tab.id]: { ...ctx, at: Date.now() } });
  return tab;
}
async function labNext() {
  try { chrome.alarms.clear('labNext'); } catch (e) { /* مش مهم */ }
  const q = await store.get('labQueue'); const queue = q.labQueue || [];
  if (!queue.length) { await store.set({ labBusyUntil: 0 }); return; }
  const next = queue.shift(); await store.set({ labQueue: queue, labBusyUntil: Date.now() + 45000 });
  await openLabTab(next);
}
chrome.runtime.onMessage.addListener((msg, sender, reply) => {
  (async () => {
    if (msg.kind === 'open-fill') {
      const ctx = { ...msg.payload, originTabId: sender.tab && sender.tab.id, at: Date.now(), stage: 'opening' };
      let tab = null;
      const o = await store.get('formTab');
      if (o.formTab && !ctx.multi) { try { const t = await chrome.tabs.get(o.formTab); if (t && /^https:\/\/visa\.mofa\.gov\.sa\//.test(t.url || '')) tab = t; } catch (e) { /* اتقفل */ } }
      /* bg = «املاه في الخلفية» (من الإعدادات): التبويب مش بيظهر، والنظام بيقولك لما يخلص */
      if (tab) { await store.set({ ['ctx_' + tab.id]: ctx }); await chrome.tabs.update(tab.id, { url: FORM_URL, active: !ctx.bg }); }
      else if (ctx.multi) { tab = await chrome.tabs.create({ url: FORM_URL, active: !ctx.bg && ctx.multi.i === 0 }); await store.set({ ['ctx_' + tab.id]: ctx }); } /* «كلهم مع بعض»: كل شخص في تبويب جديد */
      else { tab = await chrome.tabs.create({ url: FORM_URL, active: !ctx.bg }); await store.set({ ['ctx_' + tab.id]: ctx, formTab: tab.id }); }
      reply({ ok: true });
    } else if (msg.kind === 'get-ctx') {
      const key = 'ctx_' + (sender.tab && sender.tab.id);
      const o = await store.get(key);
      reply({ ctx: o[key] || null });
    } else if (msg.kind === 'result') {
      const key = 'ctx_' + (sender.tab && sender.tab.id);
      const o = await store.get(key); const ctx = o[key] || {};
      const data = { ...(msg.data || {}), personId: ctx.personId };
      const t = await findAppTab(ctx.originTabId);
      if (!t) { await chrome.storage.local.set({ pendingResult: data }); reply({ ok: true, delivered: false }); return; }
      try { await chrome.tabs.sendMessage(t.id, { kind: 'va-result', data }); reply({ ok: true, delivered: true }); }
      catch (e) { await chrome.storage.local.set({ pendingResult: data }); reply({ ok: true, delivered: false }); }
    } else if (msg.kind === 'open-wafid') {
      /* حجز الفحص الطبي في وافد: تبويب جديد بنفس أسلوب فورم المنصة */
      const ctx = { ...msg.payload, originTabId: sender.tab && sender.tab.id, at: Date.now() };
      const tab = await chrome.tabs.create({ url: WAFID_URL, active: !ctx.bg && !(ctx.multi && ctx.multi.i > 0) });
      await store.set({ ['wctx_' + tab.id]: ctx });
      reply({ ok: true });
    } else if (msg.kind === 'get-wafid-ctx') {
      const key = 'wctx_' + (sender.tab && sender.tab.id); const o = await store.get(key); reply({ ctx: o[key] || null });
    } else if (msg.kind === 'open-visainfo') {
      /* «التفويض على تأشيرة»: بنفتح صفحة البحث، والإضافة بتكتب الأرقام، والكابتشا و«بحث» بإيدك، وبعدها بنقرا النتيجة ونرجّعها لملف الضبط */
      const ctx = { ...msg.payload, originTabId: sender.tab && sender.tab.id, at: Date.now() };
      /* التبويب بيتفتح في الخلفية: إنت فاضل في النظام، والإضافة بتبعتلك صورة الكابتشا هناك وإنت اللي بتكتبها */
      const o = await store.get('visainfoTab'); if (o.visainfoTab) { try { await chrome.tabs.remove(o.visainfoTab); } catch (e) { /* اتقفل */ } }
      /* زرار واحد: الأول «مستند التأشيرة» (نوع التأشيرة، عدد الدخول، مدة الإقامة، رقم المستند) وبعده «التفويض على تأشيرة» (الجهة والمهن) في نفس التبويب.
         mode = doc ← المستند بس · info ← التفويض بس */
      const infoOnly = ctx.mode === 'info'; const then = ctx.mode === 'doc' || infoOnly ? '' : 'enjaz';
      const tab = await chrome.tabs.create({ url: infoOnly ? VISAINFO_URL : VISADOC_URL, active: false });
      await store.set({ ['vctx_' + tab.id]: { ...ctx, inline: true, stage: '', phase: infoOnly ? 'enjaz' : 'inquiry', then }, visainfoTab: tab.id });
      reply({ ok: true });
    } else if (msg.kind === 'visainfo-set') {
      /* جهة القدوم اللي بنجرّبها في «التفويض على تأشيرة» (القاهرة ← السويس) */
      const key = 'vctx_' + (sender.tab && sender.tab.id); const o = await store.get(key); const v = String(msg.embTry || '');
      if (o[key] && /^\d{3}$/.test(v)) await store.set({ [key]: { ...o[key], embTry: v } }); reply({ ok: true });
    } else if (msg.kind === 'visainfo-ctl') {
      /* أوامر من صفحة النظام لتبويب المنصة: submit (الكابتشا اللي كتبتها) · refresh (صورة تانية) · open (افتح التبويب) · cancel */
      const o = await store.get('visainfoTab'); const tid = o.visainfoTab;
      if (!tid) { reply({ ok: false, error: 'مفيش بحث شغّال: دوس «بحث وجلب المهن» تاني' }); return; }
      try {
        if (msg.op === 'cancel') { await chrome.tabs.remove(tid); await store.remove('visainfoTab'); }
        else if (msg.op === 'open') { await chrome.tabs.update(tid, { active: true }); const t = await chrome.tabs.get(tid); if (t.windowId) await chrome.windows.update(t.windowId, { focused: true }); }
        else if (msg.op === 'refresh') await chrome.tabs.sendMessage(tid, { kind: 'vi-refresh' });
        else if (msg.op === 'enjaz') { const k = 'vctx_' + tid; const o2 = await store.get(k); await store.set({ [k]: { ...(o2[k] || {}), phase: 'enjaz', stage: '', then: '' } }); await chrome.tabs.update(tid, { url: VISAINFO_URL }); }
        else if (msg.op === 'submit') { const cap = String(msg.captcha || '').trim(); if (!/^[A-Za-z0-9]{1,8}$/.test(cap)) { reply({ ok: false, error: 'اكتب رمز الصورة زي ما هو' }); return; } await chrome.tabs.sendMessage(tid, { kind: 'vi-submit', captcha: cap }); }
        else { reply({ ok: false, error: 'أمر مش معروف' }); return; }
        reply({ ok: true });
      } catch (e) { await store.remove('visainfoTab'); reply({ ok: false, error: 'تبويب المنصة اتقفل: دوس «بحث وجلب المهن» تاني' }); }
    } else if (msg.kind === 'visainfo-next') {
      /* بعد المستند (أو لو المستند ما جابش بيانات): نفس التبويب بيروح لـ «التفويض على تأشيرة» */
      const key = 'vctx_' + (sender.tab && sender.tab.id); const o = await store.get(key); const ctx = o[key] || {};
      if (ctx.then === 'enjaz' && sender.tab) { await store.set({ [key]: { ...ctx, phase: 'enjaz', stage: '', then: '', embassy: (msg.data && msg.data.embassy) || ctx.embassy || '' } }); await chrome.tabs.update(sender.tab.id, { url: VISAINFO_URL }); reply({ ok: true, next: true }); }
      else reply({ ok: true, next: false });
    } else if (msg.kind === 'visainfo-captcha') {
      const key = 'vctx_' + (sender.tab && sender.tab.id); const o = await store.get(key); const ctx = o[key] || {};
      const t = await findAppTab(ctx.originTabId);
      if (!t) { reply({ ok: false }); return; }
      try { await chrome.tabs.sendMessage(t.id, { kind: 'va-visainfo-captcha', data: msg.data }); reply({ ok: true }); } catch (e) { reply({ ok: false }); }
    } else if (msg.kind === 'visainfo-status') {
      /* سجل بسيط بيوصل لصفحة النظام عشان نعرف الإضافة وصلت لحد فين */
      const key = 'vctx_' + (sender.tab && sender.tab.id); const o = await store.get(key); const ctx = o[key] || {};
      const t = await findAppTab(ctx.originTabId);
      if (t) { try { await chrome.tabs.sendMessage(t.id, { kind: 'va-visainfo-status', data: { text: String((msg.data && msg.data.text) || '').slice(0, 200) } }); } catch (e) { /* مش مهم */ } }
      reply({ ok: true });
    } else if (msg.kind === 'visainfo-doc') {
      const key = 'vctx_' + (sender.tab && sender.tab.id); const o = await store.get(key); const ctx = o[key] || {};
      const t = await findAppTab(ctx.originTabId);
      if (!t) { reply({ ok: false, error: 'افتح صفحة نظام طلبات التأشيرات (visa.nisrelkhaleeg.com) في تبويب وجرّب تاني' }); return; }
      try {
        await chrome.tabs.sendMessage(t.id, { kind: 'va-visainfo-doc', data: { ...msg.data, next: ctx.then === 'enjaz' } }); reply({ ok: true, next: ctx.then === 'enjaz' });
        if (ctx.inline && sender.tab) {
          if (ctx.then === 'enjaz') { const emb = { 'السويس': '320', 'القاهرة': '302', 'الاسكندرية': '321', 'الإسكندرية': '321' }; const embCode = (t) => emb[t] || (/القاهر/.test(t) ? '302' : /السويس/.test(t) ? '320' : /سكندري/.test(t) ? '321' : ''); const names = [...new Set(((msg.data && msg.data.rows) || []).map((r) => embCode(String(r.embassy || '').trim())).filter(Boolean))]; const code = names.length === 1 ? names[0] : ''; /* جهة القدوم من المستند ← نفس الجهة في التفويض */
            await store.set({ [key]: { ...ctx, phase: 'enjaz', stage: '', then: '', embassy: code || ctx.embassy || '', embDoc: code || '', embTry: '' } }); await chrome.tabs.update(sender.tab.id, { url: VISAINFO_URL }); }
          else { await store.remove('visainfoTab'); try { await chrome.tabs.remove(sender.tab.id); } catch (e) { /* اتقفل */ } }
        }
      }
      catch (e) { reply({ ok: false, error: 'صفحة النظام مش بتردّ. اعمل F5 فيها وجرّب تاني' }); }
    } else if (msg.kind === 'visainfo-stage') {
      const key = 'vctx_' + (sender.tab && sender.tab.id); const o = await store.get(key); if (o[key]) await store.set({ [key]: { ...o[key], stage: String(msg.stage || '') } }); reply({ ok: true });
    } else if (msg.kind === 'get-visainfo-ctx') {
      const key = 'vctx_' + (sender.tab && sender.tab.id); const o = await store.get(key); reply({ ctx: o[key] || null });
    } else if (msg.kind === 'visainfo-result') {
      const key = 'vctx_' + (sender.tab && sender.tab.id); const o = await store.get(key); const ctx = o[key] || {};
      const t = await findAppTab(ctx.originTabId);
      if (!t) { reply({ ok: false, error: 'افتح صفحة نظام طلبات التأشيرات (visa.nisrelkhaleeg.com) في تبويب وجرّب تاني' }); return; }
      try {
        await chrome.tabs.sendMessage(t.id, { kind: 'va-visainfo', data: msg.data }); reply({ ok: true });
        if (ctx.inline && sender.tab) {
          await store.remove('visainfoTab'); try { await chrome.tabs.remove(sender.tab.id); } catch (e) { /* اتقفل */ } /* المستند اتجاب قبلها: خلصنا */
        }
      }
      catch (e) { reply({ ok: false, error: 'صفحة النظام مش بتردّ. اعمل F5 فيها وجرّب تاني' }); }
    } else if (msg.kind === 'open-netprint') {
      /* طباعة ورقة النت من جوه النظام: تبويب في الخلفية على «إنجاز»، والورقة بترجع للنظام PDF (الصفحة الأولى بس) */
      const appNo = String((msg.payload && msg.payload.appNo) || '').replace(/\D/g, '').slice(0, 12);
      if (!appNo) { reply({ ok: false }); return; }
      const old = await store.get('netTab'); if (old.netTab) { try { await chrome.tabs.remove(old.netTab); } catch (e) { /* اتقفل */ } }
      const tab = await chrome.tabs.create({ url: ENJAZ_MAIN_URL, active: false });
      await store.set({ ['nctx_' + tab.id]: { appNo, name: String((msg.payload && msg.payload.name) || '').slice(0, 120), personId: String((msg.payload && msg.payload.personId) || '').slice(0, 12), originTabId: sender.tab && sender.tab.id, stage: '', at: Date.now() }, netTab: tab.id });
      reply({ ok: true });
    } else if (msg.kind === 'get-net-ctx') {
      const key = 'nctx_' + (sender.tab && sender.tab.id); const o = await store.get(key); reply({ ctx: o[key] || null });
    } else if (msg.kind === 'net-stage') {
      const key = 'nctx_' + (sender.tab && sender.tab.id); const o = await store.get(key); if (o[key]) await store.set({ [key]: { ...o[key], stage: String(msg.stage || '') } }); reply({ ok: true });
    } else if (['net-login', 'net-msg', 'net-status'].includes(msg.kind)) {
      /* صفحة الدخول (صورة الكابتشا) / رسالة / خطوة ← صفحة النظام */
      const key = 'nctx_' + (sender.tab && sender.tab.id); const o = await store.get(key); const ctx = o[key] || {};
      const t = await findAppTab(ctx.originTabId);
      const data = msg.kind === 'net-status' ? { text: String(msg.text || '').slice(0, 200) } : { ...(msg.data || {}) };
      if (t) { try { await chrome.tabs.sendMessage(t.id, { kind: 'va-' + msg.kind, data: { ...data, appNo: ctx.appNo, personId: ctx.personId } }); } catch (e) { /* مش مهم */ } }
      if (msg.kind === 'net-msg' && data.kind === 'fail') { try { await chrome.tabs.remove(sender.tab.id); await store.remove('netTab'); } catch (e) { /* اتقفل */ } }
      reply({ ok: true });
    } else if (msg.kind === 'net-ready') {
      /* الورقة جاهزة ← PDF للصفحة الأولى بنفس شكل المنصة (عن طريق طباعة Chrome نفسها)، وبعدين التبويب بيتقفل */
      const key = 'nctx_' + (sender.tab && sender.tab.id); const o = await store.get(key); const ctx = o[key] || {};
      const target = { tabId: sender.tab.id };
      let pdf = '';
      try {
        await chrome.debugger.attach(target, '1.3');
        try { const r = await chrome.debugger.sendCommand(target, 'Page.printToPDF', { printBackground: true, preferCSSPageSize: true, pageRanges: '1' }); pdf = r && r.data ? 'data:application/pdf;base64,' + r.data : ''; }
        finally { try { await chrome.debugger.detach(target); } catch (e) { /* مش مهم */ } }
      } catch (e) { reply({ ok: false, error: String(e && e.message || e).slice(0, 160) }); return; }
      if (!pdf) { reply({ ok: false, error: 'الـ PDF طلع فاضي' }); return; }
      const t = await findAppTab(ctx.originTabId);
      if (!t) { reply({ ok: false, error: 'صفحة النظام مقفولة' }); return; }
      try { await chrome.tabs.sendMessage(t.id, { kind: 'va-net-pdf', data: { appNo: ctx.appNo, name: ctx.name, personId: ctx.personId, pdf } }); } catch (e) { reply({ ok: false, error: 'صفحة النظام مش بتردّ' }); return; }
      reply({ ok: true });
      try { await chrome.tabs.remove(sender.tab.id); await store.remove('netTab'); } catch (e) { /* اتقفل */ }
    } else if (msg.kind === 'net-ctl') {
      /* أوامر من النظام: login (اليوزر والباسورد والكابتشا — بتتبعت لصفحة الدخول على طول ومبتتخزّنش) · refresh · open · cancel */
      const o = await store.get('netTab'); const tid = o.netTab;
      if (!tid) { reply({ ok: false, error: 'مفيش طباعة شغّالة: دوس «طباعة ورقة النت» تاني' }); return; }
      try {
        if (msg.op === 'cancel') { await chrome.tabs.remove(tid); await store.remove('netTab'); }
        else if (msg.op === 'open') { await chrome.tabs.update(tid, { active: true }); const tb = await chrome.tabs.get(tid); if (tb.windowId) await chrome.windows.update(tb.windowId, { focused: true }); }
        else if (msg.op === 'refresh') await chrome.tabs.sendMessage(tid, { kind: 'net-login-refresh' });
        else if (msg.op === 'login') {
          const user = String(msg.user || '').slice(0, 80), pass = String(msg.pass || '').slice(0, 120), cap = String(msg.captcha || '').trim().slice(0, 12);
          if (!user || !pass) { reply({ ok: false, error: 'اكتب اليوزر والباسورد' }); return; }
          const r = await chrome.tabs.sendMessage(tid, { kind: 'net-login-submit', user, pass, captcha: cap });
          if (!r || !r.ok) { reply({ ok: false, error: 'صفحة الدخول مش جاهزة: دوس «افتح التبويب»' }); return; }
        } else { reply({ ok: false, error: 'أمر مش معروف' }); return; }
        reply({ ok: true });
      } catch (e) { await store.remove('netTab'); reply({ ok: false, error: 'تبويب المنصة اتقفل: دوس «طباعة ورقة النت» تاني' }); }
    } else if (msg.kind === 'tab-ready') {
      /* الفورم اتملى في تبويب مخفي (منصة/وافد/معمل): بنبلّغ النظام عشان يوريك اللي فاضل وزرار «افتح الصفحة» */
      const tid = sender.tab && sender.tab.id; const o = await store.get(['ctx_' + tid, 'wctx_' + tid, 'lctx_' + tid]); const ctx = o['ctx_' + tid] || o['wctx_' + tid] || o['lctx_' + tid];
      if (!ctx || !ctx.bg) { reply({ ok: true, bg: false }); return; }
      let active = false; try { active = (await chrome.tabs.get(tid)).active; } catch (e) { /* اتقفل */ }
      if (active) { reply({ ok: true, bg: false }); return; }
      const t = await findAppTab(ctx.originTabId);
      if (t) { try { await chrome.tabs.sendMessage(t.id, { kind: 'va-tab-ready', data: { ...(msg.data || {}), tabId: tid, personId: ctx.personId, name: ctx.name } }); } catch (e) { /* مش مهم */ } }
      reply({ ok: true, bg: true });
    } else if (msg.kind === 'show-tab') {
      const tid = parseInt(msg.tabId, 10);
      try { await chrome.tabs.update(tid, { active: true }); const tb = await chrome.tabs.get(tid); if (tb.windowId) await chrome.windows.update(tb.windowId, { focused: true }); reply({ ok: true }); }
      catch (e) { reply({ ok: false, error: 'الصفحة اتقفلت: دوس الزرار تاني' }); }
    } else if (msg.kind === 'open-wafidres') {
      /* نتيجة الكشف الطبي في وافد: تبويب ظاهر على «Medical Examination Result» بالجواز والجنسية */
      const p = msg.payload || {};
      const ctx = { personId: String(p.personId || '').slice(0, 12), name: String(p.name || '').slice(0, 120), passportNo: String(p.passportNo || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 20), nationality: String(p.nationality || 'EGY').toUpperCase().replace(/[^A-Z]/g, '').slice(0, 3), print: p.print !== false, originTabId: sender.tab && sender.tab.id, stage: '', at: Date.now() };
      if (!ctx.passportNo) { reply({ ok: false }); return; }
      /* في الخلفية: بيظهر بس لو وافد محتاج منك حاجة */
      const old = await store.get('wresTab'); if (old.wresTab) { try { await chrome.tabs.remove(old.wresTab); } catch (e) { /* اتقفل */ } }
      const tab = await chrome.tabs.create({ url: WAFID_RESULT_URL, active: false });
      await store.set({ ['rctx_' + tab.id]: ctx, wresTab: tab.id });
      reply({ ok: true });
    } else if (msg.kind === 'get-wafidres-ctx') {
      const key = 'rctx_' + (sender.tab && sender.tab.id); const o = await store.get(key); reply({ ctx: o[key] || null });
    } else if (msg.kind === 'wafidres-stage') {
      const key = 'rctx_' + (sender.tab && sender.tab.id); const o = await store.get(key); if (o[key]) await store.set({ [key]: { ...o[key], stage: String(msg.stage || '') } }); reply({ ok: true });
    } else if (msg.kind === 'wafidres-result') {
      const key = 'rctx_' + (sender.tab && sender.tab.id); const o = await store.get(key); const ctx = o[key] || {};
      const t = await findAppTab(ctx.originTabId);
      if (!t) { reply({ ok: false }); return; }
      try { await chrome.tabs.sendMessage(t.id, { kind: 'va-wafidres', data: { ...(msg.data || {}), personId: ctx.personId } }); reply({ ok: true }); } catch (e) { reply({ ok: false }); return; }
      try { await chrome.tabs.remove(sender.tab.id); await store.remove('wresTab'); } catch (e) { /* اتقفل */ }
    } else if (msg.kind === 'wafidres-msg') {
      /* manual ← التبويب بيظهرلك · fail ← مفيش نتيجة: التبويب بيتقفل */
      const key = 'rctx_' + (sender.tab && sender.tab.id); const o = await store.get(key); const ctx = o[key] || {};
      const d = msg.data || {}; const t = await findAppTab(ctx.originTabId);
      if (t) { try { await chrome.tabs.sendMessage(t.id, { kind: 'va-wafidres-msg', data: { kind: d.kind === 'fail' ? 'fail' : 'manual', message: String(d.message || '').slice(0, 300), personId: ctx.personId } }); } catch (e) { /* مش مهم */ } }
      if (d.kind === 'fail') { try { await chrome.tabs.remove(sender.tab.id); await store.remove('wresTab'); } catch (e) { /* اتقفل */ } }
      else { try { await chrome.tabs.update(sender.tab.id, { active: true }); const tb = await chrome.tabs.get(sender.tab.id); if (tb.windowId) await chrome.windows.update(tb.windowId, { focused: true }); } catch (e) { /* مش مهم */ } }
      reply({ ok: true });
    } else if (msg.kind === 'open-appno') {
      /* رقم الطلب (إنجاز): تبويب مخفي بيفتح «البحث عن طلب مقدم»، والكابتشا بتتكتب في صفحة النظام */
      const ctx = { ...msg.payload, originTabId: sender.tab && sender.tab.id, at: Date.now(), stage: '' };
      const o = await store.get('appnoTab'); if (o.appnoTab) { try { await chrome.tabs.remove(o.appnoTab); } catch (e) { /* اتقفل */ } }
      const tab = await chrome.tabs.create({ url: APPNO_URL, active: false });
      await store.set({ ['actx_' + tab.id]: ctx, appnoTab: tab.id });
      reply({ ok: true });
    } else if (msg.kind === 'appno-ctl') {
      const o = await store.get('appnoTab'); const tid = o.appnoTab;
      if (!tid) { reply({ ok: false, error: 'مفيش بحث شغّال: دوس «هات رقم إنجاز» تاني' }); return; }
      try {
        if (msg.op === 'cancel') { await chrome.tabs.remove(tid); await store.remove('appnoTab'); }
        else if (msg.op === 'open') { await chrome.tabs.update(tid, { active: true }); const t = await chrome.tabs.get(tid); if (t.windowId) await chrome.windows.update(t.windowId, { focused: true }); }
        else if (msg.op === 'refresh') await chrome.tabs.sendMessage(tid, { kind: 'ap-refresh' });
        else if (msg.op === 'submit') { const cap = String(msg.captcha || '').trim(); if (!/^[A-Za-z0-9]{1,8}$/.test(cap)) { reply({ ok: false, error: 'اكتب رمز الصورة زي ما هو' }); return; } await chrome.tabs.sendMessage(tid, { kind: 'ap-submit', captcha: cap }); }
        else { reply({ ok: false, error: 'أمر مش معروف' }); return; }
        reply({ ok: true });
      } catch (e) { await store.remove('appnoTab'); reply({ ok: false, error: 'تبويب المنصة اتقفل: دوس «هات رقم إنجاز» تاني' }); }
    } else if (msg.kind === 'get-appno-ctx') {
      const key = 'actx_' + (sender.tab && sender.tab.id); const o = await store.get(key); reply({ ctx: o[key] || null });
    } else if (msg.kind === 'appno-stage') {
      const key = 'actx_' + (sender.tab && sender.tab.id); const o = await store.get(key); if (o[key]) await store.set({ [key]: { ...o[key], stage: String(msg.stage || '') } }); reply({ ok: true });
    } else if (msg.kind === 'appno-status') {
      const key = 'actx_' + (sender.tab && sender.tab.id); const o = await store.get(key); const ctx = o[key] || {};
      const t = await findAppTab(ctx.originTabId);
      if (t) { try { await chrome.tabs.sendMessage(t.id, { kind: 'va-appno-status', data: { text: String((msg.data && msg.data.text) || '').slice(0, 240) } }); } catch (e) { /* مش مهم */ } }
      reply({ ok: true });
    } else if (msg.kind === 'appno-captcha' || msg.kind === 'appno-result') {
      const key = 'actx_' + (sender.tab && sender.tab.id); const o = await store.get(key); const ctx = o[key] || {};
      const t = await findAppTab(ctx.originTabId);
      if (!t) { reply({ ok: false, error: 'افتح صفحة نظام طلبات التأشيرات (visa.nisrelkhaleeg.com) في تبويب وجرّب تاني' }); return; }
      try {
        const isRes = msg.kind === 'appno-result';
        await chrome.tabs.sendMessage(t.id, { kind: isRes ? 'va-appno-result' : 'va-appno-captcha', data: { ...(msg.data || {}), personId: ctx.personId } }); reply({ ok: true });
        if (isRes) { await store.remove('appnoTab'); try { await chrome.tabs.remove(sender.tab.id); } catch (e) { /* اتقفل */ } }
      } catch (e) { reply({ ok: false, error: 'صفحة النظام مش بتردّ. اعمل F5 فيها وجرّب تاني' }); }
    } else if (msg.kind === 'open-lab') {
      /* حجز المعمل (معامل الصحة العامة): تبويب جديد بنفس أسلوب وافد */
      const ctx = { ...msg.payload, originTabId: sender.tab && sender.tab.id, at: Date.now() };
      /* «كلهم مع بعض» في المعمل: موقع المعمل (APEX) بيشتغل بجلسة واحدة لكل التبويبات، فلو اتملوا في نفس اللحظة بيبوّظوا بعض.
         فبنفتح التبويبات ورا بعض: كل تبويب بيتفتح بعد ما اللي قبله يخلص ملء (lab-done)، أو بعد 45 ثانية بالكتير */
      if (ctx.multi) {
        const q = await store.get(['labQueue', 'labBusyUntil']); const queue = q.labQueue || [];
        if ((q.labBusyUntil || 0) > Date.now()) { queue.push(ctx); await store.set({ labQueue: queue }); reply({ ok: true, queued: queue.length }); return; }
        await store.set({ labBusyUntil: Date.now() + 45000 });
      }
      await openLabTab(ctx);
      reply({ ok: true });
    } else if (msg.kind === 'lab-done') {
      /* تبويب معمل خلص ملء: نفتح اللي عليه الدور */
      const key = 'lctx_' + (sender.tab && sender.tab.id); const o = await store.get(key); if (o[key]) await store.set({ [key]: { ...o[key], done: true } });
      await labNext();
      reply({ ok: true });
    } else if (msg.kind === 'get-lab-ctx') {
      const key = 'lctx_' + (sender.tab && sender.tab.id); const o = await store.get(key); reply({ ctx: o[key] || null });
    } else if (msg.kind === 'lab-set') {
      /* خانة تاريخ في صفحة المعمل (APEX): بنحطها بدالة الصفحة نفسها عشان أحداثها تشتغل. بنقبل خانة واحدة معروفة وقيمة تاريخ بس */
      const id = String(msg.id || ''); const value = String(msg.value || '');
      /* خانات معروفة بس: تاريخ الميلاد (تاريخ) والاسم بالكامل (حروف إنجليزي ومسافات) */
      const okVal = id === 'P2_DATE_OF_BIRTH' ? /^\d{2}-\d{2}-\d{4}$/.test(value) : id === 'P2_FULL_NAME' ? /^[A-Z][A-Z' -]{1,199}$/.test(value) : false;
      if (!okVal) { reply({ ok: false, why: 'قيمة غلط' }); return; }
      try {
        const [res] = await chrome.scripting.executeScript({ target: { tabId: sender.tab.id }, world: 'MAIN', args: [id, value], func: (elId, v) => {
          try {
            const el = document.getElementById(elId); if (!el) return { ok: false, why: 'الخانة مش موجودة' };
            if (window.apex && window.apex.item) window.apex.item(elId).setValue(v);
            else { el.value = v; el.dispatchEvent(new Event('change', { bubbles: true })); }
            return { ok: !!el.value, value: el.value };
          } catch (e) { return { ok: false, why: String(e && e.message || e) }; }
        } });
        reply(res && res.result ? res.result : { ok: false, why: 'مفيش رد' });
      } catch (e) { reply({ ok: false, why: String(e && e.message || e) }); }
    } else if (msg.kind === 'wafid-date') {
      /* تاريخ في تقويم وافد: بنستخدم تقويم الصفحة نفسه (في عالم الصفحة) عشان الشكل يطلع زي ما الموقع عايزه */
      const id = String(msg.id || ''); const iso = String(msg.iso || '');
      if (!/^id_[a-z_]+$/.test(id) || !/^\d{4}-\d{2}-\d{2}$/.test(iso)) { reply({ ok: false, why: 'قيمة غلط' }); return; }
      try {
        const [res] = await chrome.scripting.executeScript({ target: { tabId: sender.tab.id }, world: 'MAIN', args: [id, iso], func: (elId, isoDate) => {
          try {
            const el = document.getElementById(elId); const $ = window.jQuery || window.$;
            if (!el) return { ok: false, why: 'الخانة مش موجودة' };
            const d = new Date(isoDate + 'T12:00:00');
            if ($ && $.fn && $.fn.calendar) {
              const cal = $(el).closest('.calendar-js, .ui.calendar');
              if (cal.length) {
                /* بنجرّب من غير ما نشغّل أحداث الموقع الخاصة بالتقويم (ساعات بتوقع بخطأ)، وبعدين بأحداثها، وبعدين تاريخ بس */
                let lastErr = '';
                for (const a of [[d, true, false], [d, true, true], [d]]) {
                  try { cal.calendar('set date', ...a); if (el.value) { el.dispatchEvent(new Event('input', { bubbles: true })); el.dispatchEvent(new Event('change', { bubbles: true })); return { ok: true, value: el.value }; } } catch (e) { lastErr = String(e && e.message || e); }
                }
                return { ok: false, why: lastErr || 'التقويم ما غيّرش القيمة' };
              }
            }
            return { ok: false, why: 'مفيش تقويم' };
          } catch (e) { return { ok: false, why: String(e && e.message || e) }; }
        } });
        reply(res && res.result ? res.result : { ok: false, why: 'مفيش رد' });
      } catch (e) { reply({ ok: false, why: String(e && e.message || e) }); }
    } else if (msg.kind === 'get-wait-ctx') {
      /* «انتظار الموقع»: بيانات الشخص بتاع تبويب وافد/المعمل ده */
      const tid = sender.tab && sender.tab.id; const o = await store.get(['wctx_' + tid, 'lctx_' + tid]); const c = o['lctx_' + tid] || o['wctx_' + tid];
      reply({ ctx: c ? { service: o['lctx_' + tid] ? 'lab' : 'wafid', personId: c.personId, name: c.name, queue: (c.queue || []).length } : null });
    } else if (msg.kind === 'wait-start' || msg.kind === 'wait-cancel') {
      /* الموقع قفل الشخص لمدة: النظام بيسجّل ويعدّ وينبّه ويفتح الصفحة لما الوقت يخلص، ولو فيه طابور بنفتح اللي بعده */
      const tid = sender.tab && sender.tab.id; const o = await store.get(['wctx_' + tid, 'lctx_' + tid]); const c = o['lctx_' + tid] || o['wctx_' + tid];
      if (!c) { reply({ ok: false, error: 'التبويب ده مش مفتوح من النظام' }); return; }
      const service = o['lctx_' + tid] ? 'lab' : 'wafid';
      const t = await findAppTab(c.originTabId);
      if (!t) { reply({ ok: false, error: 'صفحة النظام مش مفتوحة: افتحها عشان العدّاد والتنبيه يشتغلوا' }); return; }
      try {
        if (msg.kind === 'wait-cancel') { await chrome.tabs.sendMessage(t.id, { kind: 'va-wait-cancel', data: { personId: c.personId, service } }); reply({ ok: true }); return; }
        await chrome.tabs.sendMessage(t.id, { kind: 'va-wait', data: { personId: c.personId, name: c.name, service, minutes: Math.min(180, Math.max(1, parseInt(msg.minutes, 10) || 30)) } });
        const queue = Array.isArray(c.queue) ? c.queue : []; let next = false;
        if (queue.length) { await chrome.tabs.sendMessage(t.id, { kind: 'va-next', data: { personId: queue[0].id, queue: queue.slice(1), total: c.queueTotal || (queue.length + 1), target: service } }); next = true; await store.set({ [(service === 'lab' ? 'lctx_' : 'wctx_') + tid]: { ...c, queue: [] } }); }
        if (service === 'lab' && c.multi && !c.done) { await store.set({ ['lctx_' + tid]: { ...c, done: true, queue: [] } }); await labNext(); }
        reply({ ok: true, next });
      } catch (e) { reply({ ok: false, error: 'صفحة النظام مش بتردّ: اعمل F5 فيها' }); }
    } else if (msg.kind === 'next') {
      /* الطابور: الشخص التالي بيتطلب من صفحة النظام (هي اللي معاها الصلاحية تجيب بياناته) */
      const tid = sender.tab && sender.tab.id; const o = await store.get(['ctx_' + tid, 'wctx_' + tid, 'lctx_' + tid]);
      const target = o['lctx_' + tid] ? 'lab' : (o['wctx_' + tid] && !o['ctx_' + tid]) ? 'wafid' : 'mofa'; const ctx = o['ctx_' + tid] || o['wctx_' + tid] || o['lctx_' + tid] || {};
      const queue = Array.isArray(ctx.queue) ? ctx.queue : [];
      if (!queue.length) { reply({ ok: false, error: 'الطابور خلص' }); return; }
      const t = await findAppTab(ctx.originTabId);
      if (!t) { reply({ ok: false, error: 'افتح صفحة نظام طلبات التأشيرات في تبويب (visa.nisrelkhaleeg.com) وجرّب تاني' }); return; }
      try { await chrome.tabs.sendMessage(t.id, { kind: 'va-next', data: { personId: queue[0].id, queue: queue.slice(1), total: ctx.queueTotal || (queue.length + 1), target } }); reply({ ok: true }); }
      catch (e) { reply({ ok: false, error: 'صفحة النظام مش بتردّ. اعمل F5 فيها وجرّب تاني' }); }
    } else if (msg.kind === 'app-ready') {
      const o = await chrome.storage.local.get('pendingResult');
      if (o.pendingResult) { await chrome.storage.local.remove('pendingResult'); reply({ pending: o.pendingResult }); } else reply({ pending: null });
    }
  })().catch((e) => reply({ error: String(e && e.message || e) }));
  return true;
});
/* المنصة بترجّع غير المسجّلين للرئيسية أو لصفحة الدخول. بنتابع تبويب الفورم:
   opening → (رجعنا للرئيسية) → login (بنفتح صفحة دخول الشركات) → المستخدم بيدخل بنفسه → retry (بنفتح الفورم تاني) → form.
   لو رجعنا تاني لغير الفورم: failed (بنقول للمستخدم يفتح الفورم بنفسه والإضافة هتملاه). */
chrome.tabs.onUpdated.addListener(async (tabId, info, tab) => {
  try {
    if (info.status !== 'complete') return;
    const key = 'ctx_' + tabId; const o = await store.get(key); const ctx = o[key];
    if (!ctx) return;
    const url = String(tab.url || '');
    if (!/^https:\/\/visa\.mofa\.gov\.sa\//.test(url)) return;
    let next = ctx.stage;
    if (/\/SmartForm\/TraditionalApp/i.test(url)) next = 'form';
    else if (/\/Account\/Login/i.test(url)) next = 'login';
    else if (ctx.stage === 'opening') {
      next = 'login'; await store.set({ [key]: { ...ctx, stage: next } });
      /* في الخلفية: صفحة الدخول محتاجاك ← النظام بيقولك تفتح الصفحة */
      if (ctx.bg && !tab.active) { const t = await findAppTab(ctx.originTabId); if (t) { try { await chrome.tabs.sendMessage(t.id, { kind: 'va-tab-ready', data: { service: 'mofa', login: true, tabId, personId: ctx.personId, name: ctx.name } }); } catch (e) { /* مش مهم */ } } }
      await chrome.tabs.update(tabId, { url: LOGIN_URL }); return;
    }
    else if (ctx.stage === 'login') { next = 'retry'; await store.set({ [key]: { ...ctx, stage: next } }); await chrome.tabs.update(tabId, { url: FORM_URL }); return; }
    else if (ctx.stage === 'retry') next = 'failed';
    if (next !== ctx.stage) await store.set({ [key]: { ...ctx, stage: next } });
  } catch (e) { /* مش مهم */ }
});
try { chrome.alarms.onAlarm.addListener((a) => { if (a.name === 'labNext') labNext().catch(() => {}); }); } catch (e) { /* مش مهم */ }
chrome.tabs.onRemoved.addListener((id) => { store.get('lctx_' + id).then((o) => { if (o['lctx_' + id] && o['lctx_' + id].multi && !o['lctx_' + id].done) labNext().catch(() => {}); }).catch(() => {}); });
chrome.tabs.onRemoved.addListener((id) => { store.remove(['ctx_' + id, 'wctx_' + id, 'lctx_' + id, 'vctx_' + id, 'actx_' + id, 'nctx_' + id, 'rctx_' + id]).catch(() => {}); });
