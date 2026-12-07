'use strict';
/* واجهة نظام طلبات التأشيرات (JS عادي من غير بناء). الصفحات: الأشخاص · شخص · ملفات الضبط · المستخدمين · الإضافة */
(function () {
  const NA = (window.NA = window.NA || { pages: {} });
  const $ = (s, r = document) => r.querySelector(s);
  const view = $('#view');
  const e = (v) => String(v == null ? '' : v).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  let me = null, meta = null, extReady = false, extVersion = '';
  const STATUS = { draft: ['مسودة', ''], ready: ['جاهز', 'acc'], waiting: ['مستني تأمين الجواز', 'bad'], filled: ['اتملى في المنصة', 'warn'], submitted: ['اتبعت', 'ok'] };

  /* ===== شبكة وتنبيهات ===== */
  async function api(method, url, body) {
    const opt = { method, credentials: 'same-origin', headers: {} };
    if (body instanceof FormData) opt.body = body; else if (body !== undefined) { opt.headers['Content-Type'] = 'application/json'; opt.body = JSON.stringify(body); }
    let r = await fetch('/api' + url, opt); let j = await r.json().catch(() => ({}));
    /* السيرفر لسه بيصحى: بنستنى ونعيد لوحدنا بدل ما نطلّع رسالة (لحد دقيقة) */
    for (let i = 0; r.status === 503 && j.notReady && i < 6; i++) { toast('السيرفر بيصحى… ثواني', ''); await new Promise((res) => setTimeout(res, 2500)); r = await fetch('/api' + url, opt); j = await r.json().catch(() => ({})); }
    if (r.status === 401 && url !== '/login') { me = null; location.hash = '#/login'; throw new Error(j.error || 'سجّل الدخول'); }
    if (!r.ok) { const er = new Error(j.error || 'حصل خطأ (' + r.status + ')'); er.status = r.status; er.data = j; throw er; }
    const tt = $('#toast'); if (tt && /السيرفر بيصحى/.test(tt.textContent)) tt.hidden = true;
    return j;
  }
  let toastT;
  function toast(msg, kind) { const t = $('#toast'); t.textContent = msg; t.className = 'toast ' + (kind || ''); t.hidden = false; clearTimeout(toastT); toastT = setTimeout(() => { t.hidden = true; }, 4500); }
  const fail = (er) => { try { console.error(er && er.stack || er); } catch (x) { /* مش مهم */ } toast(er.message || String(er), 'err'); };

  /* ===== جسر الإضافة ===== */
  const bridge = { pending: [] };
  window.addEventListener('message', (ev) => {
    if (ev.source !== window || ev.origin !== location.origin) return;
    const m = ev.data; if (!m || m.source !== 'nesr-visaapply-ext') return;
    if (m.type === 'VA_READY') { extReady = true; extVersion = String(m.version || extVersion || ''); setExt(); }
    if (m.type === 'VA_ACK') { bridge.pending.splice(0).forEach((f) => f(true)); }
    if (m.type === 'VA_ERROR') { toast(m.data && m.data.message || 'مشكلة في الإضافة', 'err'); bridge.pending.splice(0).forEach((f) => f(false)); }
    if (m.type === 'VA_RESULT' && m.data) onResult(m.data);
    if (m.type === 'VA_WAFIDRES_RESULT' && m.data) onWafidResult(m.data);
    if (m.type === 'VA_TAB_READY' && m.data) onTabReady(m.data);
    if (m.type === 'VA_NET_LOGIN' && m.data && NA.net) NA.net.onLogin(m.data);
    if (m.type === 'VA_NET_MSG' && m.data && NA.net) NA.net.onMsg(m.data);
    if (m.type === 'VA_NET_STATUS' && m.data && NA.net) NA.net.onStatus(m.data);
    if (m.type === 'VA_NET_PDF' && m.data && NA.net) NA.net.onPdf(m.data);
    if (m.type === 'VA_WAFIDRES_MSG' && m.data) toast(m.data.message || 'وافد محتاج منك حاجة', m.data.kind === 'fail' ? 'err' : '');
    if (m.type === 'VA_VISAINFO_RESULT' && m.data) onVisaInfo(m.data);
    if (m.type === 'VA_VISAINFO_CAPTCHA' && m.data) onVisaCaptcha(m.data);
    if (m.type === 'VA_VISAINFO_DOC' && m.data) onVisaDoc(m.data);
    if (m.type === 'VA_VISAINFO_STATUS' && m.data) visaLogAdd('المنصة: ' + (m.data.text || ''));
    if (m.type === 'VA_WAIT' && m.data && m.data.personId) waitStart(m.data);
    if (m.type === 'VA_WAIT_CANCEL' && m.data && m.data.personId) waitCancel(m.data.personId, m.data.service);
    if (m.type === 'VA_NEXT' && m.data && m.data.personId && (m.data.target === 'wafid' || m.data.target === 'lab')) {
      /* الطابور: اللي مستني (الموقع قافله) بيتعدّى ونكمّل باللي بعده */
      const q = [{ id: m.data.personId }, ...(m.data.queue || [])]; let i = 0; while (i < q.length && waitLeft(q[i].id, m.data.target) > 0) i++;
      if (i > 0) toast('اتعدّى ' + i + ' شخص مستني (الموقع قافله)', '');
      if (i >= q.length) { toast('كل اللي فاضلين في الطابور مستنيين: النظام هينبّهك ويفتحهم لما الوقت يخلص', 'ok'); return; }
      m.data = { ...m.data, personId: q[i].id, queue: q.slice(i + 1) };
    }
    if (m.type === 'VA_NEXT' && m.data && m.data.personId) { if (m.data.target === 'wafid') wafidRequest(m.data.personId, m.data.queue || [], m.data.total || 0, true); else if (m.data.target === 'lab') labRequest(m.data.personId, m.data.queue || [], m.data.total || 0, true); else fillRequest(m.data.personId, m.data.queue || [], m.data.total || 0, true); }
  });
  /* ===== انتظار الموقع (وافد/المعمل): عدّاد + تنبيه بصوت + فتح الصفحة وملاها لوحده لما الوقت يخلص ===== */
  let waits = {}; /* { personId: { lab: ms, wafid: ms } } */
  const WAIT_AR = { lab: 'المعمل', wafid: 'وافد' };
  const waitLeft = (pid, svc) => { const u = (waits[String(pid)] || {})[svc]; return u ? Math.max(0, u - Date.now()) : 0; };
  NA.waitLeft = waitLeft;
  const loadWaits = async () => { try { const r = await api('GET', '/people/waits'); const skew = Date.now() - (r.now || Date.now()); waits = {}; for (const [pid, o] of Object.entries(r.waits || {})) { waits[pid] = {}; for (const [k, v] of Object.entries(o)) waits[pid][k] = v + skew; } drawWaitChips(); } catch (er) { /* مش مهم */ } };
  const hhmm = (ms) => new Date(ms).toLocaleTimeString('ar-EG', { hour: '2-digit', minute: '2-digit' });
  NA.waitChip = (pid) => Object.entries(waits[String(pid)] || {}).filter(([, u]) => u > Date.now()).map(([k, u]) => `<span class="chip warn" data-wait="${e(pid)}" title="الموقع قافل الشخص ده: النظام هينبّهك ويفتح الصفحة لوحده لما الوقت يخلص">⏳ ${WAIT_AR[k]} لحد ${hhmm(u)} (${Math.ceil((u - Date.now()) / 60000)} د)</span>`).join(' ');
  function drawWaitChips() { document.querySelectorAll('[data-wait-slot]').forEach((x) => { x.innerHTML = NA.waitChip(x.dataset.waitSlot); }); }
  async function waitStart(d) {
    try { const r = await api('POST', `/people/${d.personId}/wait`, { service: d.service, minutes: d.minutes }); waits[String(d.personId)] = { ...(waits[String(d.personId)] || {}), [d.service]: r.until }; drawWaitChips();
      toast(`⏳ ${WAIT_AR[d.service]} قفل ${d.name || 'الشخص'} ${d.minutes} دقيقة. هنبّهك ونفتحها لوحدنا الساعة ${hhmm(r.until)}`, 'ok'); } catch (er) { fail(er); }
  }
  async function waitCancel(pid, svc) { try { await api('DELETE', `/people/${pid}/wait/${svc}`); if (waits[String(pid)]) delete waits[String(pid)][svc]; drawWaitChips(); toast('اتلغى الانتظار', ''); } catch (er) { fail(er); } }
  const beep = () => { try { const A = new (window.AudioContext || window.webkitAudioContext)(); [0, 0.35, 0.7].forEach((t) => { const o = A.createOscillator(); const g = A.createGain(); o.frequency.value = 880; o.connect(g); g.connect(A.destination); g.gain.setValueAtTime(0.25, A.currentTime + t); g.gain.exponentialRampToValueAtTime(0.001, A.currentTime + t + 0.3); o.start(A.currentTime + t); o.stop(A.currentTime + t + 0.3); }); } catch (er) { /* مش مهم */ } };
  async function waitTick() {
    for (const [pid, o] of Object.entries(waits)) for (const [svc, u] of Object.entries(o)) {
      if (u > Date.now()) continue;
      delete o[svc];
      /* لو النظام مفتوح في أكتر من تبويب: واحد بس هو اللي يفتح الصفحة */
      const lk = 'waitFired_' + pid + '_' + svc + '_' + u; let mine = true; try { if (localStorage.getItem(lk)) mine = false; else localStorage.setItem(lk, '1'); } catch (er) { /* مش مهم */ }
      if (!mine) continue;
      api('DELETE', `/people/${pid}/wait/${svc}`).catch(() => {});
      beep(); const t0 = document.title; document.title = '⏰ خلص الانتظار — ' + t0; setTimeout(() => { document.title = t0; }, 15000);
      toast(`⏰ خلص انتظار ${WAIT_AR[svc]} للشخص #${pid}: بنفتح الصفحة ونملاها…`, 'ok');
      if (svc === 'lab') labRequest(pid, [], 0, true); else wafidRequest(pid, [], 0, true);
    }
    drawWaitChips();
  }
  setInterval(waitTick, 5000); setInterval(loadWaits, 60000); NA.loadWaits = loadWaits;
  const ping = () => window.postMessage({ source: 'nesr-visaapply', type: 'VA_PING' }, location.origin);
  function setExt() { const p = $('#extState'); p.className = 'pill ' + (extReady ? 'ok' : 'warn'); p.textContent = extReady ? 'الإضافة شغّالة' : 'الإضافة مش متركّبة'; }
  async function onResult(d) {
    if (!d.personId && d.passportNo && d.appNumber) {
      /* الإضافة لقت رقم الطلب من غير ما تعرف الشخص: بنطابقه بالجواز */
      try { const r = await api('POST', '/people/result-by-passport', { passportNo: d.passportNo, appNumber: d.appNumber }); toast('رقم الطلب ' + (r.appNumber || d.appNumber) + ' اتسجّل لصاحب الجواز ' + d.passportNo, 'ok'); if (/^#\/(people)?$/.test(location.hash) || location.hash === '#/people') render(); }
      catch (er) { toast('رقم الطلب ' + d.appNumber + ': ' + er.message, 'err'); }
      return;
    }
    if (!d.personId) return;
    try {
      if (d.status === 'submitted' && d.appNumber) { await api('POST', `/people/${d.personId}/result`, { status: 'submitted', appNumber: d.appNumber }); toast('✅ رقم الطلب ' + d.appNumber + ' اتسجّل', 'ok'); }
      else if (d.status === 'filled') { await api('POST', `/people/${d.personId}/result`, { status: 'filled' }); }
      if (/^#\/(people)?$/.test(location.hash) || location.hash === '#/people') render();
    } catch (er) { fail(er); }
  }
  /* بحث «التفويض على تأشيرة» من جوه النظام: الإضافة بتفتح المنصة في تبويب مخفي وبتبعتلنا صورة الكابتشا، وإنت اللي بتكتبها هنا وتدوس بحث (مفيش أي حل تلقائي للكابتشا) */
  let capTimer = null;
  /* الكابتشا: أول ما تكتب الرمز كامل (طوله من خانة المنصة، أو وقفة ثانية بعد 4 حروف) النظام بيدوس «بحث» لوحده */
  NA.autoCap = (inp, go, len, ready, btn) => {
    if (!inp) return; let t = null; const n = Number(len) || 0;
    inp.addEventListener('input', () => {
      clearTimeout(t); const v = inp.value.trim(); if (inp.dataset.sent === v) return;
      const fire = () => { if (!inp.isConnected || inp.disabled || inp.value.trim() !== v || (ready && !ready())) return; inp.dataset.sent = v; go(); };
      if (n && v.length >= n) return fire();
      if (v.length >= 4) t = setTimeout(fire, 1200);
    });
    /* لو دسّت «بحث» أو Enter بنفسك: مفيش إرسال تاني لنفس الرمز */
    const manual = () => { clearTimeout(t); inp.dataset.sent = inp.value.trim(); };
    inp.addEventListener('keydown', (ev) => { if (ev.key === 'Enter') manual(); });
    if (btn) btn.addEventListener('click', manual);
  };
  /* سجل الخطوات مش بيظهر على الشاشة: بيتحفظ في الذاكرة وبيظهر بس جوه رسالة المشاكل (تحت «تفاصيل») */
  const visaLogAdd = (t) => { (window.__visaLog = window.__visaLog || []).push(new Date().toLocaleTimeString('ar-EG', { hour12: false }) + ' — ' + t); };
  const visaReset = () => { window.__visaLog = []; window.__visaNoDoc = false; ['visaCapBox', 'visaInfoBox', 'visaDocBox'].forEach((id) => { const b = $('#' + id); if (b) b.innerHTML = ''; }); };
  const visaCtl = (op, captcha) => window.postMessage({ source: 'nesr-visaapply', type: 'VA_VISAINFO_CTL', data: { op, captcha: captcha || '' } }, location.origin);
  const capCard = (html) => { const b = $('#visaCapBox'); if (b) b.innerHTML = `<div class="card" style="background:var(--warn-bg);border-color:#ecd9a8;margin-top:8px">${html}</div>`; };
  const capWait = (msg, ms, late) => { clearTimeout(capTimer); capCard(`<b>${e(msg)}</b>`); capTimer = setTimeout(() => onVisaCaptcha({ message: late || 'المنصة اتأخرت في الرد.' }), ms || 30000); };
  function onVisaCaptcha(d) {
    clearTimeout(capTimer); if (!$('#visaCapBox')) return;
    const img = typeof d.image === 'string' && d.image.startsWith('data:image/png;base64,') ? d.image : '';
    /* المستند رجع فاضي: بندوّر في «التفويض على تأشيرة»، ولو لقينا هناك يبقى التأشيرة «عمل» (طريقة أحمد 01-12) */
    if (!img && d.next) { visaLogAdd(d.message || ''); window.__visaNoDoc = true; capWait('مفيش مستند للتأشيرة دي. بندوّر في «التفويض على تأشيرة» (القاهرة وبعدها السويس)…', 40000, 'الخطوة 2 (بيانات التأشيرة والمهن) ما ردّتش. افتح تبويب المنصة وشوف إيه اللي ظاهر.'); return; }
    if (!img) {
      visaLogAdd(d.message || 'مفيش صورة كابتشا');
      capCard(`<b>${e(d.message || 'مقدرتش أجيب صورة الكابتشا من المنصة.')}</b><div class="row" style="margin-top:8px"><button class="btn" id="capOpen">افتح تبويب المنصة واكتب الكابتشا هناك</button><button class="btn" id="capRetry">جرّب تاني</button></div>`);
      $('#capOpen').onclick = () => visaCtl('open'); $('#capRetry').onclick = () => { const b = $('#visaLookup') || $('#pvLookup'); if (b) b.click(); };
      return;
    }
    const step = d.step === 2 ? 2 : 1;
    visaLogAdd(img ? 'وصلت صورة الكابتشا (' + (d.only ? 'مستند التأشيرة' : 'الخطوة ' + step) + ')' : (d.message || 'مفيش صورة كابتشا'));
    capCard(`<b>${d.only ? 'مستند التأشيرة: ' : step === 2 ? 'الخطوة 1 من 2 (مستند التأشيرة): ' : window.__visaNoDoc ? 'التفويض على تأشيرة: ' : 'الخطوة 2 من 2 (بيانات التأشيرة والمهن): '}اكتب رمز الصورة (الكابتشا) — بيدوّر لوحده أول ما تخلّص</b>${d.error ? `<div class="pill bad" style="margin-inline-start:8px">${e(d.message || 'الكود غلط: اكتب الكود الجديد')}</div>` : ''}
      <div class="row" style="margin-top:8px;align-items:center"><img id="capImg" src="${img}" alt="الكابتشا" style="height:46px;border:1px solid var(--line);border-radius:6px;background:#fff"><button class="btn small" id="capRefresh" type="button">صورة تانية</button>
      <input id="capIn" maxlength="8" dir="ltr" autocomplete="off" inputmode="text" style="width:130px;padding:8px;font-size:20px;letter-spacing:3px"><button class="btn pri" id="capGo" type="button">بحث</button><button class="btn small" id="capCancel" type="button">${step === 2 ? 'تخطّي' : 'إلغاء'}</button></div><div class="muted small" id="capMsg" style="margin-top:4px"></div>`);
    const inp = $('#capIn'); inp.focus();
    const go = () => { const v = inp.value.trim(); if (!v) return toast('اكتب رمز الصورة الأول', 'err'); $('#capGo').disabled = true; $('#capMsg').textContent = 'بيدوّر في المنصة…'; visaCtl('submit', v); visaLogAdd('بعتّ الكابتشا للمنصة'); clearTimeout(capTimer); capTimer = setTimeout(() => onVisaCaptcha({ message: 'المنصة اتأخرت في الرد (أكتر من 25 ثانية). ممكن تكون بطيئة دلوقتي: دوس «جرّب تاني»، أو افتح تبويب المنصة وشوف إيه اللي ظاهر.' }), 25000); };
    $('#capGo').onclick = go; inp.onkeydown = (ev) => { if (ev.key === 'Enter') go(); }; NA.autoCap(inp, go, d.capLen, null, $('#capGo'));
    $('#capRefresh').onclick = () => { $('#capMsg').textContent = 'بنجيب صورة تانية…'; visaCtl('refresh'); };
    $('#capCancel').onclick = () => { visaCtl('cancel'); const b = $('#visaCapBox'); if (b) b.innerHTML = ''; };
  }
  /* نتيجة «التفويض على تأشيرة»: بيانات الجهة بتتحط في خانات ملف الضبط المفتوح، وقايمة التفاويض/المهن بتظهر تختار منها (من غير حفظ، إنت اللي بتراجع وتدوس حفظ) */
  /* «العنوان» في المنصة بيجي أرقام زي «0, 125322602, 0, 1»: الرقم التاني شكله تليفون الجهة (012-5322602) — بنحطه في «هاتف الجهة» للمراجعة. العنوان نفسه مش موجود */
  const phoneFromAddr = (raw) => { const parts = String(raw || '').split(/[,،]/).map((x) => x.replace(/\D/g, '')); const p = parts.find((x) => x.length >= 8 && x.length <= 10); return p ? (p.startsWith('0') ? p : '0' + p) : ''; };
  /* البيانات اللي جاية من المنصة بتتحط في: فورم الدفعة (#peditor) أو فورم الشخص نفسه (#personForm) */
  const visaTarget = () => $('#peditor') || $('#personForm');
  function onVisaInfo(d) {
    clearTimeout(capTimer); { const cb = $('#visaCapBox'); if (cb) cb.innerHTML = ''; } visaLogAdd('وصلت نتيجة التفويض على تأشيرة');
    const ed = visaTarget(); const has = (k) => ed && ed.querySelector(`[data-k="${k}"]`);
    if (!has('sponsorName')) return toast('اتجابت بيانات التأشيرة بس مفيش فورم مفتوح (دفعة أو شخص): افتحه وجرّب تاني.', 'err');
    const put = (k, v) => { const el = has(k); if (!el || !v) return false; if (el.tagName === 'SELECT' && ![...el.options].some((o) => o.value === String(v))) return false; el.value = v; return true; };
    const done = [];
    if (put('sponsorName', d.sponsorName)) done.push('اسم جهة العمل');
    if (put('sponsorNumber', d.unifiedNumber)) done.push('رقم الجهة');
    { const ph = phoneFromAddr(d.addressRaw); if (ph && !(has('sponsorPhone') || {}).value && put('sponsorPhone', ph)) done.push('هاتف الجهة (' + ph + ' — من «العنوان» في المنصة، راجعه)'); }
    if (put('visaDate', d.visaDate)) done.push('تاريخ التأشيرة');
    /* المستند ما لقاش حاجة والتفويض لقى: يبقى التأشيرة «عمل» */
    if (window.__visaNoDoc && (d.sponsorName || (d.jobs || []).length || (d.delegations || []).length) && put('visaKind', '1')) done.push('نوع التأشيرة: عمل (مفيش مستند ولقيناها في التفويض)');
    put('unifiedNumber', d.unifiedNumber); if (!(has('visaNumber') || {}).value) put('visaNumber', d.visaNumber);
    if (put('embassy', d.embassyCode)) done.push('الممثلية (' + (d.embassyName || d.embassyCode) + ')' + ((d.triedEmbassies || []).length > 1 ? ' — جرّبنا: ' + d.triedEmbassies.join('، ') : ''));
    if ((d.jobs || []).some((j) => /مصر/.test(j.nationality)) && put('nationality', 'EGY')) done.push('الجنسية (مصر)');
    const remainingOf = (job, emb) => { const j = (d.jobs || []).find((x) => x.job === job && (!emb || x.embassy === emb)) || (d.jobs || []).find((x) => x.job === job); return j ? j.remaining : ''; };
    const rows = ((d.delegations || []).length ? d.delegations.map((x) => ({ number: x.number, embassy: x.embassy, count: x.count, job: x.job, agency: x.agencyName, agencyNumber: x.agencyNumber })) : (d.jobs || []).map((j) => ({ number: '', embassy: j.embassy, count: j.count, job: j.job, agency: '' })));
    const box = $('#visaInfoBox'); if (!box) return;
    const rem = (r) => { const m = remainingOf(r.job, r.embassy); return m === '' ? '' : `${e(m)}${m === '0' ? '' : ''}`; };
    box.innerHTML = `<div class="card" style="background:var(--warn-bg);border-color:#ecd9a8;margin-top:8px"><b>بيانات التأشيرة من المنصة${d.visaDate ? ' (تاريخ التأشيرة ' + e(d.visaDate) + ')' : ''}</b>
      <div class="muted small">${done.length ? 'اتملّى في الملف: ' + e(done.join('، ')) : 'مفيش بيانات جديدة اتملّت'}</div>
      ${rows.length ? `<h3 style="margin:10px 0 4px">اختار التفويض / المهنة</h3><div style="overflow:auto"><table><thead><tr><th></th><th>رقم التفويض</th><th>جهة القدوم</th><th>عدد الأشخاص</th><th>المهنة</th><th>المتبقي</th><th>اسم الوكالة</th></tr></thead><tbody>${rows.map((r, i) => `<tr><td><input type="radio" name="visaPickRow" value="${i}"${rows.length === 1 ? ' checked' : ''}></td><td dir="ltr" style="text-align:right">${e(r.number)}</td><td>${e(r.embassy)}</td><td>${e(r.count)}</td><td><b>${e(r.job)}</b></td><td>${rem(r)}</td><td>${e(r.agency)}</td></tr>`).join('')}</tbody></table></div>
      <div class="row" style="margin-top:8px"><button class="btn pri" id="visaPick">موافق</button><span class="muted small">بيحط المهنة (والممثلية) في الملف</span></div>` : '<div style="margin-top:6px">مفيش تفاويض ولا مهن في النتيجة: اكتب المهنة بإيدك. (ده بيحصل لما الرقم اللي في «رقم التأشيرة» هو <b>رقم المستند</b> مش رقم الصادر: جدول التفاويض بيحتاج رقم الصادر. جرّب <b>مستند التأشيرة فقط</b>: بيجيب المهنة ونوع التأشيرة وعدد الدخول من المستند.)</div>'}</div>`;
    const apply = (r) => {
      const ok = [];
      if (put('jobText', r.job)) ok.push('المهنة (' + r.job + ')');
      if (r.agencyNumber && put('agencyNumber', r.agencyNumber)) ok.push('رقم الوكالة (' + r.agencyNumber + ')');
      const code = (opt('embassy').find((o) => o.t === r.embassy) || {}).v; if (code && put('embassy', code)) ok.push('الممثلية (' + r.embassy + ')');
      if (remainingOf(r.job, r.embassy) === '0') toast('تنبيه: العدد المتبقي لـ «' + r.job + '» صفر', 'err');
      return ok;
    };
    if (rows.length === 1) apply(rows[0]);
    const pk = $('#visaPick');
    if (pk) pk.onclick = () => { const c = box.querySelector('input[name=visaPickRow]:checked'); if (!c) return toast('اختار صف الأول', 'err'); const ok = apply(rows[Number(c.value)]); toast(ok.length ? 'اتحطّت: ' + ok.join('، ') + '. دوس حفظ بعد المراجعة' : 'ماحطّيتش حاجة', ok.length ? 'ok' : 'err'); };
    toast(rows.length > 1 ? 'اتجابت البيانات: اختار التفويض/المهنة وادوس موافق' : 'اتملّت بيانات التأشيرة في الملف: راجعها ودوس حفظ', 'ok');
    { const cb = $('#visaCapBox'); if (cb) cb.innerHTML = ''; } /* المستند اتجاب قبلها: خلصنا */
  }
  /* الخطوة 2: «مستند تأشيرة»: نوع التأشيرة، عدد الدخول، مدة الإقامة، المهنة، جهة القدوم */
  function onVisaDoc(d) {
    clearTimeout(capTimer); { const cb = $('#visaCapBox'); if (cb) cb.innerHTML = ''; } visaLogAdd('وصل مستند التأشيرة');
    const ed = visaTarget(); const has = (k) => ed && ed.querySelector(`[data-k="${k}"]`);
    if (!has('visaKind')) return toast('اتجاب مستند التأشيرة بس مفيش فورم مفتوح (دفعة أو شخص): افتحه وجرّب تاني.', 'err');
    const put = (k, v) => { const el = has(k); if (!el || !v) return false; if (el.tagName === 'SELECT' && ![...el.options].some((o) => o.value === String(v))) return false; el.value = v; return true; };
    const rows = d.rows || []; const uniq = (k) => [...new Set(rows.map((r) => r[k]).filter(Boolean))];
    const done = [], skipped = [];
    /* «عمل موسمي» في المستند = «تأشيرة العمل المؤقت لخدمات الحج والعمرة» عندنا (13) */
    const kindId = rows.some((r) => /موسمي/.test(r.visaKind)) ? '13' : String(d.visaKindId || '');
    const kind = (opt('visaKind').find((o) => o.v === kindId) || {}).t;
    if (put('visaKind', kindId)) done.push('نوع التأشيرة (' + (kind || kindId) + ')'); else skipped.push('نوع التأشيرة' + (rows[0] && rows[0].visaKind ? ' («' + rows[0].visaKind + '» مش في القايمة)' : ''));
    const ent = uniq('entries'); if (ent.length === 1 && put('entriesText', ent[0])) done.push('عدد الدخول (' + ent[0] + ')'); else if (ent.length > 1) skipped.push('عدد الدخول (فيه أكتر من قيمة: ' + ent.join('، ') + ')');
    const res = uniq('residence'); if (res.length === 1 && put('residence', res[0])) done.push('مدة الإقامة (' + res[0] + ')'); else if (!res.length) skipped.push('مدة الإقامة (فاضية في المستند)');
    if (rows.some((r) => /مصر/.test(r.nationality)) && put('nationality', 'EGY')) done.push('الجنسية (مصر)');
    const jobs = uniq('job'); if (jobs.length === 1 && !(has('jobText') || {}).value && put('jobText', jobs[0])) done.push('المهنة (' + jobs[0] + ')');
    const embs = uniq('embassy'); const code = embs.length === 1 ? (opt('embassy').find((o) => o.t === embs[0]) || {}).v : ''; if (code && !(has('embassy') || {}).value && put('embassy', code)) done.push('الممثلية (' + embs[0] + ')');
    if (d.sponsorName && !(has('sponsorName') || {}).value && put('sponsorName', d.sponsorName)) done.push('اسم الجهة');
    { const ph = phoneFromAddr(d.addressRaw); if (ph && !(has('sponsorPhone') || {}).value && put('sponsorPhone', ph)) done.push('هاتف الجهة (' + ph + ' — من «العنوان» في المنصة، راجعه)'); }
    const box = $('#visaDocBox');
    if (box) box.innerHTML = `<div class="card" style="background:var(--warn-bg);border-color:#ecd9a8;margin-top:8px"><b>من مستند التأشيرة${d.docNumber ? ' رقم ' + e(d.docNumber) : ''}${d.docDate ? ' (' + e(d.docDate) + ')' : ''}</b>
      <ul class="list">${done.length ? `<li>اتملّى في الملف: ${e(done.join('، '))}</li>` : '<li>مفيش حاجة اتملّت</li>'}${skipped.length ? `<li>كمّلها بإيدك: ${e(skipped.join('، '))}</li>` : ''}</ul></div>`;
    toast(d.next ? 'اتملّت بيانات مستند التأشيرة. دلوقتي بنجيب بيانات التأشيرة والمهن…' : 'اتملّت بيانات مستند التأشيرة في الملف: راجعها ودوس حفظ', 'ok');
    if (d.next) capWait('الخطوة 2 من 2: بنفتح «التفويض على تأشيرة» ونجيب الجهة والمهن…', 40000, 'الخطوة 2 (بيانات التأشيرة والمهن) ما ردّتش. افتح تبويب المنصة وشوف إيه اللي ظاهر.');
  }
  async function fillRequest(id, queue, total, quiet, multi) {
    try {
      const pl = await api('GET', `/people/${id}/payload`);
      if (!extReady) { ping(); await new Promise((r) => setTimeout(r, 700)); }
      if (!extReady) return toast('إضافة Chrome مش متركّبة. من «الإضافة» نزّلها وركّبها الأول.', 'err');
      let photo = '';
      if (pl.hasPhoto) { const blob = await (await fetch(`/api/people/${id}/file/photo`, { credentials: 'same-origin' })).blob(); photo = await new Promise((res) => { const fr = new FileReader(); fr.onload = () => res(fr.result); fr.readAsDataURL(blob); }); }
      if (!quiet && pl.issues.length && !confirm('فيه نواقص:\n- ' + pl.issues.join('\n- ') + '\n\nتفتح الفورم وتملا اللي موجود؟')) return;
      const ok = await new Promise((res) => { bridge.pending.push(res); window.postMessage({ source: 'nesr-visaapply', type: 'VA_FILL', data: { personId: id, name: pl.name, bg: !quiet && !!(meta.bgTabs || {}).mofa, mofa: pl.mofa, issues: pl.issues, warns: pl.warns, photo, queue: queue || [], queueTotal: total || 0, multi: multi || null } }, location.origin); setTimeout(() => res(false), 4000); });
      if (!ok) toast('الإضافة ما ردّتش. اعمل F5 للصفحة وجرّب تاني (أو Reload للإضافة).', 'err'); else if (!multi) toast(!quiet && (meta.bgTabs || {}).mofa ? 'بيملا فورم المنصة في الخلفية… هقولك لما يخلص' : 'اتفتح فورم المنصة وبيتملي…', 'ok');
    } catch (er) { fail(er); }
  }

  async function wafidRequest(id, queue, total, quiet, multi) {
    try {
      const pl = await api('GET', `/people/${id}/wafid`);
      if (!extReady) { ping(); await new Promise((r) => setTimeout(r, 700)); }
      if (!extReady) return toast('إضافة Chrome مش متركّبة. من «الإضافة» نزّلها وركّبها الأول.', 'err');
      if (!quiet && pl.issues.length && !confirm('فيه نواقص للفحص الطبي:\n- ' + pl.issues.join('\n- ') + '\n\nتفتح وافد وتملا اللي موجود؟')) return;
      const ok = await new Promise((res) => { bridge.pending.push(res); window.postMessage({ source: 'nesr-visaapply', type: 'VA_WAFID', data: { personId: id, name: pl.name, bg: !quiet && !!(meta.bgTabs || {}).wafid, wafid: pl.wafid, issues: pl.issues, warns: pl.warns, queue: queue || [], queueTotal: total || 0, multi: multi || null } }, location.origin); setTimeout(() => res(false), 4000); });
      if (!ok) toast('الإضافة ما ردّتش. اعمل F5 للصفحة (ولازم الإضافة تبقى 1.4.0 أو أحدث).', 'err'); else if (!multi) toast(!quiet && (meta.bgTabs || {}).wafid ? 'بيملا فورم وافد في الخلفية… هقولك لما يخلص' : 'اتفتح موقع وافد وبيتملي…', 'ok');
    } catch (er) { fail(er); }
  }

  async function labRequest(id, queue, total, quiet, multi) {
    try {
      const pl = await api('GET', `/people/${id}/lab`);
      if (!extReady) { ping(); await new Promise((r) => setTimeout(r, 700)); }
      if (!extReady) return toast('إضافة Chrome مش متركّبة. من «الإضافة» نزّلها وركّبها الأول.', 'err');
      if (!quiet && pl.issues.length && !confirm('فيه نواقص لحجز المعمل:\n- ' + pl.issues.join('\n- ') + '\n\nتفتح موقع المعمل وتملا اللي موجود؟')) return;
      const ok = await new Promise((res) => { bridge.pending.push(res); window.postMessage({ source: 'nesr-visaapply', type: 'VA_LAB', data: { personId: id, name: pl.name, bg: !quiet && !!(meta.bgTabs || {}).lab, lab: pl.lab, issues: pl.issues, warns: pl.warns, queue: queue || [], queueTotal: total || 0, multi: multi || null } }, location.origin); setTimeout(() => res(false), 4000); });
      if (!ok) toast('الإضافة ما ردّتش. اعمل F5 للصفحة (ولازم الإضافة تبقى 1.6.0 أو أحدث).', 'err'); else if (!multi) toast(!quiet && (meta.bgTabs || {}).lab ? 'بيملا فورم المعمل في الخلفية… هقولك لما يخلص' : 'اتفتح موقع المعمل وبيتملي…', 'ok');
    } catch (er) { fail(er); }
  }

  /* خطاب الترشيح (Word): بيفحص الناقص الأول وبيسأل قبل التحميل */
  async function letterDownload(id, kind) {
    try {
      const c = await api('GET', `/people/${id}/letter/${kind}?check=1`);
      const warn = [...(c.hints && c.hints.length ? c.hints : (c.issues || []).map((x) => x + ' (ناقص)')), ...(c.warns || []), ...(c.hasPhoto ? [] : ['الصورة الشخصية ناقصة: الخطاب هيطلع من غير صورة'])];
      if (warn.length && !confirm('الخطاب هيطلع ناقص:\n- ' + warn.join('\n- ') + '\n\nتحمّله كده؟ (دوس إلغاء، كمّل البيانات، وجرّب تاني)')) return;
      window.location.href = `/api/people/${id}/letter/${kind}`; toast('بيتحمّل خطاب الترشيح (Word)…', 'ok');
    } catch (er) { fail(er); }
  }
  const verLess = (a, b) => { const x = String(a).split('.').map(Number), y = String(b).split('.').map(Number); for (let i = 0; i < 3; i++) { if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) < (y[i] || 0); } return false; };

  /* نتيجة الكشف الطبي (وافد): الإضافة بتفتح «Medical Examination Result» بالجواز، تنزّل الـ PDF وتطبعه، وترجّع النتيجة هنا */
  async function wafidResult(id) {
    if (!extReady) { ping(); await new Promise((r) => setTimeout(r, 700)); }
    if (!extReady) return toast('إضافة Chrome مش متركّبة. من «إضافة Chrome» نزّلها وركّبها الأول.', 'err');
    if (extVersion && verLess(extVersion, '1.18.0')) return toast(`الإضافة عندك قديمة (${extVersion}). نتيجة وافد محتاجة 1.18.0: من «إضافة Chrome» نزّل الجديدة، وفي chrome://extensions دوس Reload، وبعدين F5 هنا.`, 'err');
    let d; try { d = await api('GET', `/people/${id}/appno-lookup`); } catch (er) { return fail(er); }
    if (!d.passportNo) return toast('رقم الجواز فاضي عند الشخص ده', 'err');
    const ok = await new Promise((res) => { bridge.pending.push(res); window.postMessage({ source: 'nesr-visaapply', type: 'VA_WAFIDRES', data: { personId: String(id), name: d.name, passportNo: d.passportNo, nationality: d.nationality || 'EGY' } }, location.origin); setTimeout(() => res(false), 4000); });
    if (ok) toast('بيجيب نتيجة الكشف من وافد لجواز ' + d.passportNo + ' (في الخلفية)…', 'ok'); else toast('الإضافة ما ردّتش: اعمل Reload للإضافة (لازم 1.18.0) وF5 للصفحة.', 'err');
  }
  /* النتيجة وصلت من وافد: بتتسجّل، والـ PDF بيتطبع من هنا على طول، وفيه زرار تنزيل */
  function pdfPrint(url) {
    const old = document.getElementById('naPdfFrame'); if (old) old.remove();
    const fr = document.createElement('iframe'); fr.id = 'naPdfFrame'; fr.style.cssText = 'position:fixed;left:-10000px;top:0;width:800px;height:1000px;border:0';
    fr.onload = () => setTimeout(() => { try { fr.contentWindow.focus(); fr.contentWindow.print(); } catch (e) { window.open(url, '_blank'); } }, 400);
    fr.src = url; document.body.appendChild(fr);
  }
  async function onWafidResult(d) {
    if (!d.personId) return;
    let r = {}; try { r = await api('POST', `/people/${d.personId}/wafid-result`, { status: d.status, statusText: d.statusText, examDate: d.examDate, center: d.center, passportNo: d.passportNo }); } catch (er) { fail(er); }
    let url = ''; if (d.pdf && /^data:application\/pdf;base64,/.test(d.pdf)) { try { const bin = atob(d.pdf.split(',')[1]); const u8 = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i); url = URL.createObjectURL(new Blob([u8], { type: 'application/pdf' })); } catch (e) { url = ''; } }
    if (location.hash === '#/people/' + d.personId) await pagePerson(d.personId);
    const fname = 'wafid-' + (d.passportNo || d.personId) + '.pdf';
    const st = d.status === 'fit' ? '<span class="chip ok">Fit — لائق</span>' : d.status === 'unfit' ? '<span class="chip bad">Unfit — غير لائق</span>' : `<span class="chip">${e(d.statusText || '—')}</span>`;
    NA.modal(`<h2>نتيجة الكشف الطبي (وافد)</h2>
      <div style="display:grid;gap:8px;font-size:14px"><div><b>${e(d.name || '')}</b> <span class="muted" dir="ltr">${e(d.passportNo || '')}</span></div><div>${st}</div>
      <div class="muted">تاريخ الكشف: <b dir="ltr">${e(d.examDate || '—')}</b>${d.center ? ' · ' + e(d.center) : ''}</div>
      ${r.status === 'fit' ? '<div class="small" style="color:var(--ok)">اتعلّم «تم الفحص الطبي» عند الشخص.</div>' : ''}
      ${url ? '' : `<div class="issues small">الـ PDF ما اتجابش${d.pdfError ? ' (' + e(d.pdfError) + ')' : ''}.</div>`}</div>
      <div class="foot"><button class="btn" id="wrX">قفل</button>${url ? `<a class="btn" id="wrDl" href="${url}" download="${e(fname)}">نزّل PDF</a><button class="btn pri" id="wrP">اطبع</button>` : ''}</div>`, (m, close) => {
      m.querySelector('#wrX').onclick = close;
      const p = m.querySelector('#wrP'); if (p) p.onclick = () => pdfPrint(url);
    });
    if (url) pdfPrint(url);
  }
  /* الفورم اتملى في الخلفية (منصة/وافد/معمل): اللي اتملى واللي فاضل عليك، وزرار يفتحلك الصفحة */
  function onTabReady(d) {
    const svc = { mofa: 'فورم المنصة (عمل إنجاز)', wafid: 'حجز الفحص الطبي (وافد)', lab: 'حجز المعمل' }[d.service] || 'الفورم';
    const li = (arr) => (arr && arr.length ? `<ul style="margin:4px 18px;padding:0">${arr.map((x) => `<li>${e(x)}</li>`).join('')}</ul>` : '');
    const body = d.login ? `<div class="card" style="background:var(--warn-bg)"><b>🔐 المنصة طالبة تسجيل الدخول</b><div class="small" style="margin-top:4px">افتح الصفحة وادخل بحساب الشركة، وبعدها الإضافة هتملى الفورم لوحدها.</div></div>`
      : `<div class="card" style="background:${(d.failed || []).length || (d.issues || []).length ? 'var(--warn-bg)' : 'var(--ok-bg)'}"><b>${(d.failed || []).length ? '⚠️' : '✅'} اتملى ${Number(d.filled) || 0} خانة</b>${(d.failed || []).length ? ` · ${d.failed.length} محتاجة مراجعة` : ''}</div>
        <div style="margin-top:10px"><b>فاضل عليك على الصفحة:</b><ol style="margin:4px 18px;padding:0">${(d.steps || []).map((x) => `<li>${e(x)}</li>`).join('')}</ol></div>
        ${(d.issues || []).length ? `<div class="small"><b>⛔ ناقص في النظام:</b>${li(d.issues)}</div>` : ''}${(d.failed || []).length ? `<div class="small"><b>❌ ما اتملاش:</b>${li(d.failed)}</div>` : ''}${(d.manual || []).length ? `<div class="small"><b>✋ اكتبه بإيدك:</b>${li(d.manual)}</div>` : ''}`;
    NA.modal(`<h2>${e(svc)}</h2><div class="muted small" style="margin-bottom:10px">${e(d.name || '')} — اتملى في الخلفية.</div>${body}
      <div class="foot"><button class="btn" id="trX">بعدين</button><button class="btn pri" id="trGo">افتح الصفحة وكمّل</button></div>`, (m, close) => {
      m.querySelector('#trX').onclick = close;
      m.querySelector('#trGo').onclick = () => { window.postMessage({ source: 'nesr-visaapply', type: 'VA_SHOW_TAB', data: { tabId: d.tabId } }, location.origin); close(); };
    });
  }
  /* ===== أدوات ===== */
  const opt = (name) => (meta.options[name] || []);
  const optText = (name, v) => { const o = opt(name).find((x) => String(x.v) === String(v)); return o ? o.t : v || ''; };
  function selectHtml(name, k, val, blank) {
    return `<select data-k="${k}"><option value="">${e(blank || '— اختار —')}</option>${opt(name).map((o) => `<option value="${e(o.v)}"${String(o.v) === String(val) ? ' selected' : ''}>${e(o.t)}</option>`).join('')}</select>`;
  }
  const TAGN = { mofa: 'منصة', wafid: 'وافد', lab: 'معمل', letter: 'خطاب', tash: 'تساهيل' };
  function fieldHtml(f, val, ph) {
    const uses = (meta.uses && meta.uses[f.k]) || [];
    const label = `${e(f.label)}${f.req ? ' <span class="req">*</span>' : ''}${f.max ? ` <span class="hint">(حد ${f.max})</span>` : ''}${uses.filter((t) => TAGN[t]).length ? `<span class="tags">${uses.filter((t) => TAGN[t]).map((t) => `<i class="tag ${t}" title="بتتستخدم في: ${TAGN[t]}">${TAGN[t]}</i>`).join('')}</span>` : ''}`;
    let inner;
    if (f.type === 'select') inner = selectHtml(f.opt, f.k, val, ph ? 'من ملف الضبط: ' + optText(f.opt, ph) : '');
    else if (f.type === 'date') inner = `<input type="date" data-k="${f.k}" value="${e(val || '')}">`;
    else if (f.type === 'number') inner = `<input type="number" min="0" step="any" inputmode="decimal" data-k="${f.k}" value="${e(val || '')}"${ph ? ` placeholder="${e(ph)}"` : f.hint ? ` placeholder="${e(f.hint)}"` : ''}>`;
    else inner = `<input type="text" data-k="${f.k}" value="${e(val || '')}"${f.max ? ` maxlength="${f.max + 30}"` : ''}${f.ltr ? ' class="ltr"' : ''}${ph ? ` placeholder="${e(ph)}"` : f.hint ? ` placeholder="${e(f.hint)}"` : ''}>`;
    return `<label class="f">${label}${inner}${f.auto ? `<span class="small muted" style="font-weight:600">${e(f.auto)}</span>` : ''}<span class="over" data-over="${f.k}"></span></label>`;
  }
  /* .nocollect = جزء جوه الصفحة ليه خاناته (زي فورم الدفعة الجديدة جوه صفحة الشخص) فمبيتجمعش مع بيانات الصفحة */
  const collect = (root) => { const o = {}; root.querySelectorAll('[data-k]').forEach((el) => { const nc = el.closest('.nocollect'); if (nc && nc !== root && root.contains(nc)) return; if (typeof el.value === 'string') o[el.dataset.k] = el.value.trim(); }); return o; };
  /* نفس تقسيم السيرفر (names.js): الأسماء المركّبة («عبد العزيز»، «نور الدين»…) بتفضل حتة واحدة */
  const AR_PRE = ['عبد', 'ابو', 'أبو', 'ابن', 'بن', 'ام', 'أم', 'آل'], AR_SUF = ['الله', 'الدين', 'الرحمن', 'الرحيم', 'الحق', 'النبي', 'الاسلام', 'الإسلام', 'العابدين', 'الرب', 'المسيح'];
  const splitArabic = (full) => { const w0 = String(full || '').replace(/[\u064B-\u0652\u0640]/g, '').replace(/\s+/g, ' ').trim().split(' ').filter(Boolean); const w = []; for (let i = 0; i < w0.length; i++) { let t = w0[i]; if (AR_PRE.includes(t) && i + 1 < w0.length) { t += ' ' + w0[++i]; } else if (AR_SUF.includes(t) && w.length && !w[w.length - 1].includes(' ')) { w[w.length - 1] += ' ' + t; continue; } w.push(t); } if (!w.length) return {}; if (w.length === 1) return { first: w[0] }; if (w.length === 2) return { first: w[0], family: w[1] }; if (w.length === 3) return { first: w[0], father: w[1], family: w[2] }; return { first: w[0], father: w[1], grand: w.slice(2, -1).join(' '), family: w[w.length - 1] }; };
  const fmtDate = (d) => { try { return d ? new Date(d).toLocaleString('ar-EG', { dateStyle: 'short', timeStyle: 'short' }) : ''; } catch (x) { return ''; } };

  /* الصورة الشخصية: لو «معالجة الصورة» شغّالة (من الإعدادات) بتتحط على خلفية بيضاء وبيتشال التشويش، وبعدها بتتصغّر تحت 1 ميجا */
  async function preparePhoto(file) {
    if (meta.photoProcess === 'clean' && file.type !== 'application/pdf') { try { const r = await NA.photo.clean(file); toast(r.note, r.applied ? 'ok' : ''); file = r.blob; } catch (er) { toast('معالجة الصورة فشلت (' + er.message + '): هرفعها زي ما هي', 'err'); } }
    return compress(file, 1048576, 900);
  }
  /* ضغط الصورة قبل الرفع: الشخصية أقل من 1 ميجا (شرط المنصة) */
  async function compress(file, maxBytes, maxSide) {
    if (file.type === 'application/pdf') return file;
    if (file.size <= maxBytes * 0.9 && file.type === 'image/jpeg' && !maxSide) return file;
    const img = await new Promise((res, rej) => { const u = URL.createObjectURL(file); const i = new Image(); i.onload = () => { URL.revokeObjectURL(u); res(i); }; i.onerror = () => rej(new Error('الصورة مش مفهومة')); i.src = u; });
    let side = maxSide || 2000;
    for (let attempt = 0; attempt < 8; attempt++) {
      const sc = Math.min(1, side / Math.max(img.naturalWidth, img.naturalHeight));
      const c = document.createElement('canvas'); c.width = Math.round(img.naturalWidth * sc); c.height = Math.round(img.naturalHeight * sc);
      const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.drawImage(img, 0, 0, c.width, c.height);
      for (let q = 0.92; q >= 0.5; q -= 0.1) {
        const blob = await new Promise((r) => c.toBlob(r, 'image/jpeg', q));
        if (blob && blob.size <= maxBytes * 0.92) return new File([blob], 'photo.jpg', { type: 'image/jpeg' });
      }
      side = Math.round(side * 0.8);
    }
    throw new Error('مقدرتش أصغّر الصورة تحت الحد. جرّب صورة تانية.');
  }

  /* ===== الصفحات ===== */
  async function pageLogin() {
    $('#top').hidden = true; document.body.classList.remove('app');
    const br = await fetch('/api/brand').then((r) => r.json()).catch(() => ({})); if (br.look) NA.applyLook(br.look);
    document.title = (br.brand || 'إنجاز') + ' — ' + (br.tag || 'نظام إدارة التأشيرات');
    view.innerHTML = `<div class="login-wrap"><div class="login-card">
      <div class="login-logo">${NA.logoSvg(document.documentElement.getAttribute('data-skin'))}</div><h1>${e(br.brand || 'إنجاز')}</h1><span class="tag">${e(br.tag || 'نظام إدارة التأشيرات')}</span>
      <label class="f">اسم المستخدم<input id="u" autocomplete="username"></label><br>
      <label class="f">كلمة السر<input id="p" type="password" autocomplete="current-password"></label><br>
      <button id="go" class="btn pri" style="width:100%">دخول</button><p id="err" class="issues muted"></p></div></div>`;
    const go = async () => {
      try { const r = await api('POST', '/login', { username: $('#u').value, password: $('#p').value }); me = r.user; location.hash = '#/'; render(); }
      catch (er) { $('#err').textContent = er.message; }
    };
    $('#go').onclick = go; $('#p').onkeydown = (ev) => { if (ev.key === 'Enter') go(); };
    $('#u').focus();
  }

  /* ===== مراحل الطلب ===== */
  const stageDots = (st) => (st && meta.stages ? `<span class="dots">${meta.stages.map((x) => { const c = st[x.k] || {}; return `<i class="dot ${c.state || ''}" title="${e(x.label)}: ${c.state === 'done' ? 'تم' : c.state === 'booked' ? 'محجوز' + (c.date ? ' ' + c.date : '') : 'لسه'}"></i>`; }).join('')}</span>` : '');
  const STATE_AR = { '': 'لسه', booked: 'محجوز', done: 'تم' };

  /* ===== قص من صورة الجواز (للصورة الشخصية أو لمنطقة MRZ) ===== */
  function openCropper({ src, aspect, title, hint, initial, maxSide, onDone }) {
    const ov = document.createElement('div'); ov.className = 'cropper';
    ov.innerHTML = `<div class="cropper-in"><div class="cropper-h"><b>${e(title)}</b><span class="muted small">${e(hint || '')}</span></div>
      <div class="cropper-stage"><img id="crImg" alt=""><div class="crop-sel" id="crSel"><i class="h tl" data-h="tl"></i><i class="h tr" data-h="tr"></i><i class="h bl" data-h="bl"></i><i class="h br" data-h="br"></i></div></div>
      <div class="row" style="margin-top:12px"><button class="btn pri" id="crOk">تأكيد</button><button class="btn" id="crNo">إلغاء</button></div></div>`;
    document.body.appendChild(ov);
    const img = ov.querySelector('#crImg'), sel = ov.querySelector('#crSel'); let b = { x: 0, y: 0, w: 0, h: 0 };
    const close = () => { document.removeEventListener('keydown', onKey); ov.remove(); };
    const onKey = (ev) => { if (ev.key === 'Escape') close(); }; document.addEventListener('keydown', onKey);
    const paint = () => { sel.style.left = b.x + 'px'; sel.style.top = b.y + 'px'; sel.style.width = b.w + 'px'; sel.style.height = b.h + 'px'; };
    const clamp = () => { const W = img.clientWidth, H = img.clientHeight; b.w = Math.max(24, Math.min(b.w, W)); b.h = Math.max(24, Math.min(b.h, H)); b.x = Math.max(0, Math.min(b.x, W - b.w)); b.y = Math.max(0, Math.min(b.y, H - b.h)); };
    img.onload = () => {
      const W = img.clientWidth, H = img.clientHeight; const i = initial || { x: 0.06, y: 0.25, w: 0.24, h: 0.5 };
      b = { x: i.x * W, y: i.y * H, w: i.w * W, h: aspect ? (i.w * W) / aspect : i.h * H }; if (aspect && b.h > H) { b.h = H * 0.9; b.w = b.h * aspect; } clamp(); paint();
    };
    img.src = src;
    let drag = null;
    ov.addEventListener('pointerdown', (ev) => {
      const h = ev.target.dataset && ev.target.dataset.h; if (!h && ev.target !== sel) return;
      ev.preventDefault(); drag = { h, sx: ev.clientX, sy: ev.clientY, b: { ...b } }; try { ov.setPointerCapture(ev.pointerId); } catch (er) { /* مش مهم */ }
    });
    ov.addEventListener('pointermove', (ev) => {
      if (!drag) return; const dx = ev.clientX - drag.sx, dy = ev.clientY - drag.sy; const o = drag.b; const W = img.clientWidth, H = img.clientHeight;
      if (!drag.h) { b.x = Math.max(0, Math.min(o.x + dx, W - o.w)); b.y = Math.max(0, Math.min(o.y + dy, H - o.h)); paint(); return; }
      let x1 = o.x, y1 = o.y, x2 = o.x + o.w, y2 = o.y + o.h;
      if (drag.h.includes('l')) x1 = Math.min(o.x + dx, x2 - 24); else x2 = Math.max(o.x + o.w + dx, x1 + 24);
      if (drag.h.includes('t')) y1 = Math.min(o.y + dy, y2 - 24); else y2 = Math.max(o.y + o.h + dy, y1 + 24);
      x1 = Math.max(0, x1); y1 = Math.max(0, y1); x2 = Math.min(W, x2); y2 = Math.min(H, y2);
      let w = x2 - x1, h = y2 - y1;
      if (aspect) { h = w / aspect; if (drag.h.includes('t')) y1 = y2 - h; else y2 = y1 + h; if (y1 < 0) { y1 = 0; h = y2 - y1; w = h * aspect; if (drag.h.includes('l')) x1 = x2 - w; else x2 = x1 + w; } if (y2 > H) { y2 = H; h = y2 - y1; w = h * aspect; if (drag.h.includes('l')) x1 = x2 - w; else x2 = x1 + w; } }
      b = { x: x1, y: y1, w: x2 - x1, h: y2 - y1 }; paint();
    });
    const up = () => { drag = null; }; ov.addEventListener('pointerup', up); ov.addEventListener('pointercancel', up);
    ov.querySelector('#crNo').onclick = close;
    ov.querySelector('#crOk').onclick = async () => {
      try {
        const kx = img.naturalWidth / img.clientWidth, ky = img.naturalHeight / img.clientHeight;
        let sw = Math.round(b.w * kx), sh = Math.round(b.h * ky); const sc = maxSide ? Math.min(1, maxSide / Math.max(sw, sh)) : 1;
        const c = document.createElement('canvas'); c.width = Math.round(sw * sc); c.height = Math.round(sh * sc);
        const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.imageSmoothingQuality = 'high'; g.drawImage(img, Math.round(b.x * kx), Math.round(b.y * ky), sw, sh, 0, 0, c.width, c.height);
        const blob = await new Promise((r) => c.toBlob(r, 'image/jpeg', 0.93)); close(); await onDone(blob);
      } catch (er) { fail(er); }
    };
  }

  async function pagePerson(id) {
    const isNew = id === 'new';
    let [profs] = await Promise.all([api('GET', '/profiles')]);
    let data = {}, profileId = '', resolved = null, person = null; /* شخص جديد: الدفعة بتختارها إنت (مفيش اختيار تلقائي) */
    const pending = { passport: null, photo: null }; /* صور مختارة لشخص لسه ما اتحفظش */
    const objUrl = (f) => (f ? URL.createObjectURL(f) : '');
    if (!isNew) { const r = await api('GET', `/people/${id}`); person = r.person; data = r.person.data; profileId = r.person.profileId || ''; resolved = r.resolved; }
    const profileData = () => (profs.profiles.find((p) => String(p.id) === String(profileId)) || { data: {} }).data;
    const stamp = Date.now(); const pv = { z: 1 };
    const allFields = meta.groups.flatMap((g) => g.fields);
    const bothFields = allFields.filter((f) => f.scope === 'both'); const profFields = allFields.filter((f) => f.scope === 'profile');
    const tabOfK = (k) => (meta.tabOf || {})[k] || 'personal';
    const TABS = meta.tabs.filter((t) => !(t.id === 'accounts' && (isNew || !can('payments.view'))));
    let curTab = 'personal'; try { curTab = sessionStorage.getItem('personTab') || 'personal'; } catch (x) { /* مش مهم */ } if (!TABS.some((t) => t.id === curTab)) curTab = 'personal';
    /* خطاب الترشيح على حسب ممثلية التأشيرة: القاهرة ← خطاب القاهرة بس، غير كده ← خطاب السويس بس (ولو الممثلية مش متحدّدة: الاتنين) */
    const curEmb = () => String((data && data.embassy) || (profileData() || {}).embassy || '');
    const SVC_OF = { visa: ['mofa'], wafid: ['wafid'], lab: ['lab'], get letters() { return NA.letterKindsFor(curEmb()); } };
    const STAGE_OF = { visa: 'sent', wafid: 'medical', lab: 'lab', letters: 'letter' };
    const missOf = (tab) => [...new Set((SVC_OF[tab] || []).flatMap((k) => ((person && person.service) || {})[k] || []))];
    /* صف مرحلة واحدة (لسه / محجوز / تم + تاريخ + ملاحظة) جوه تبويب الخدمة بتاعتها */
    const stageRow = (k) => {
      const x = (meta.stages || []).find((z) => z.k === k); if (!x || isNew) return '';
      const c = ((person.stages || {})[k]) || { state: '', date: '', note: '' };
      return `<div class="stg" data-stage="${x.k}"><b>حالة الإجراء</b><select class="stS">${['', ...(x.booking ? ['booked'] : []), 'done'].map((v) => `<option value="${v}"${c.state === v ? ' selected' : ''}>${STATE_AR[v]}</option>`).join('')}</select><input type="date" class="stD" value="${e(c.date || '')}"><input class="stN" placeholder="ملاحظة (مكان / رقم / …)" value="${e(c.note || '')}">
        ${x.k === 'sent' ? `<div class="stX small">رقم الطلب (إنجاز): <b dir="ltr">${e(person.appNumber || '—')}</b>${person.stages && person.stages.sent && person.stages.sent.appDate ? ` <span class="muted">(تاريخ الطلب ${e(person.stages.sent.appDate)})</span>` : ''} <input id="appNo" placeholder="E123456789" dir="ltr"> <button class="btn small" id="appNoBtn">سجّل الرقم</button> ${can('people.fill') ? '<button class="btn small" id="netPrint" type="button" title="يفتح طباعة الطلب من إنجاز برقم الطلب ويطبعها على ورقة واحدة">طباعة ورقة النت</button> ' : ''}${can('people.fill') ? '<button class="btn small pri" id="appNoFetch" type="button" title="يفتح «البحث عن طلب مقدم» في المنصة بنوع تأشيرة الشخص ويجيب أحدث رقم طلب بعد ما تكتب الكابتشا">هات رقم إنجاز من المنصة</button>' : ''}${(c.history || []).length ? `<div class="muted">أرقام سابقة (قبل إعادة الإرسال): ${c.history.map((h) => `<span dir="ltr">${e(h.app)}</span>`).join('، ')}</div>` : ''}</div>` : ''}</div>`;
    };
    /* رأس تبويب الخدمة: الجاهزية + الناقص + الأزرار + مرحلة الإجراء */
    const svcHead = (tab, title, actions, note) => {
      if (isNew) return `<div class="card muted small">${e(title)}: احفظ الشخص الأول عشان تظهر الأزرار وحالة الإجراء.</div>`;
      const miss = missOf(tab);
      return `<div class="card svh"><div class="svh-top"><div class="svh-t"><h2>${e(title)}</h2><span class="chip ${miss.length ? 'bad' : 'ok'}">${miss.length ? 'ناقص ' + miss.length : 'البيانات كاملة'}</span></div><div class="svh-act">${can('people.fill') ? actions : ''}</div></div>
        ${miss.length ? `<div class="miss-list"><b>ناقص:</b> ${miss.map(e).join('، ')}</div>` : ''}${note ? `<div class="muted small" style="margin-top:6px">${note}</div>` : ''}${stageRow(STAGE_OF[tab])}</div>`;
    };
    const fieldsCard = (title, fs, hint) => (fs.length ? `<div class="card"><h2>${e(title)}</h2>${hint ? `<div class="muted small" style="margin:-6px 0 10px">${hint}</div>` : ''}<div class="grid">${fs.map((f) => fieldHtml(f, data[f.k], f.fixed ? ((meta.fixed || {})[f.k] || '') : (profileData()[f.k] || ''))).join('')}</div></div>` : '');
    const tabBtn = (t) => { const m = SVC_OF[t.id] && !isNew ? missOf(t.id) : null; return `<button type="button" class="tabb${t.id === curTab ? ' on' : ''}" data-tab="${t.id}">${e(t.title)}${m ? `<span class="tbadge ${m.length ? 'bad' : 'ok'}">${m.length ? 'ناقص ' + m.length : 'جاهز'}</span>` : ''}</button>`; };
    const sideHtml = () => {
      const src = pending.passport ? { url: objUrl(pending.passport), pdf: pending.passport.type === 'application/pdf' } : (!isNew && person.hasPassport ? { url: `/api/people/${id}/file/passport?t=${stamp}`, pdf: false } : null);
      const photoSrc = pending.photo ? objUrl(pending.photo) : (!isNew && person.hasPhoto ? `/api/people/${id}/file/photo?t=${stamp}` : '');
      const viewer = src
        ? (src.pdf ? `<div class="pv-empty">صورة الجواز ملف PDF — <a href="${src.url}" target="_blank" rel="noopener">افتحه في تبويب جديد</a></div>`
          : `<div class="pv-bar"><button class="btn small" id="pvOut" title="تصغير">−</button><button class="btn small" id="pvIn" title="تكبير">+</button><button class="btn small" id="pvFit" title="ملاءمة العرض">ملاءمة</button><a class="btn small" href="${src.url}" target="_blank" rel="noopener" style="text-decoration:none">فتح بحجم كامل</a><button class="btn small" id="pvLens" type="button" title="عدسة تكبير: وقّف الماوس على الصورة، والبكرة بتكبّر/تصغّر العدسة">🔍 عدسة</button><span class="zl" id="pvZl"></span></div>
          <div class="pv-box" id="pvBox"><img id="pvImg" src="${src.url}" alt="صورة الجواز"></div><div class="pv-empty" id="pvErr" hidden>الملف مش صورة (ممكن PDF) — <a href="${src.url}" target="_blank" rel="noopener">افتحه</a></div>
          <div class="row" style="margin-top:8px"><button class="btn small" id="cropPhoto" title="اختار وش الشخص من صورة الجواز">قص الصورة الشخصية من الجواز</button><button class="btn small" id="cropMrz" title="لو القراءة التلقائية ضعيفة">تحديد سطري MRZ يدوياً</button></div>
          <div class="small muted" style="margin-top:6px">وقّف الماوس على الصورة تظهر العدسة (البكرة بتكبّر/تصغّر)، أو دوس عليها للتكبير. قارن الأرقام والتواريخ والاسم بالحقول اللي جنبها.</div>`)
        : '<div class="pv-empty">ارفع صورة الجواز (من المربع على اليمين) وهتظهر هنا جنب الحقول للمراجعة.</div>';
      return `<div class="card pv"><h2>صورة الجواز للمراجعة</h2>${viewer}</div>${photoSrc ? `<div class="card"><div class="row" style="align-items:flex-start"><img class="photo" src="${photoSrc}" alt="الصورة الشخصية"><div class="small muted">الصورة الشخصية اللي هتتبعت للمنصة.</div></div></div>` : ''}`;
    };
    const wirePv = () => {
      const img = $('#pvImg'); const box = $('#pvBox'); if (!img || !box) return;
      const apply = () => { img.style.width = Math.round(pv.z * 100) + '%'; box.classList.toggle('zoomed', pv.z > 1); const zl = $('#pvZl'); if (zl) zl.textContent = Math.round(pv.z * 100) + '%'; };
      img.onerror = () => { box.hidden = true; const bar = $('.pv-bar'); if (bar) bar.hidden = true; $('#pvErr').hidden = false; };
      $('#pvIn').onclick = () => { pv.z = Math.min(4, +(pv.z + 0.5).toFixed(2)); apply(); };
      $('#pvOut').onclick = () => { pv.z = Math.max(1, +(pv.z - 0.5).toFixed(2)); apply(); };
      $('#pvFit').onclick = () => { pv.z = 1; apply(); box.scrollTo(0, 0); };
      /* عدسة التكبير (طلب أحمد 07-12): لما توقف الماوس على الصورة دايرة بتكبّر المكان اللي تحتها، والبكرة بتغيّر التكبير */
      let lensOn = true, LZ = 2.5; try { lensOn = localStorage.getItem('pvLensOff') !== '1'; LZ = Math.min(6, Math.max(1.5, +localStorage.getItem('pvLensZ') || 2.5)); } catch (x) { /* مش مهم */ }
      const lb = $('#pvLens'); const lensBtn = () => { if (lb) lb.classList.toggle('pri', lensOn); };
      let lens = document.getElementById('pvLensEl'); if (!lens) { lens = document.createElement('div'); lens.id = 'pvLensEl'; lens.className = 'pv-lens'; lens.innerHTML = '<span></span>'; document.body.appendChild(lens); }
      lens.hidden = true;
      let last = null;
      const moveLens = (ev) => {
        if (!lensOn || pv.z > 1) { lens.hidden = true; return; }
        last = ev; const r = img.getBoundingClientRect(); const S = 190;
        if (ev.clientX < r.left || ev.clientX > r.right || ev.clientY < r.top || ev.clientY > r.bottom) { lens.hidden = true; return; }
        const fx = (ev.clientX - r.left) / r.width, fy = (ev.clientY - r.top) / r.height;
        lens.hidden = false; lens.style.left = (ev.clientX - S / 2) + 'px'; lens.style.top = (ev.clientY - S / 2) + 'px';
        lens.style.backgroundImage = `url("${img.currentSrc || img.src}")`; lens.style.backgroundSize = `${r.width * LZ}px ${r.height * LZ}px`;
        lens.style.backgroundPosition = `${-(fx * r.width * LZ - S / 2)}px ${-(fy * r.height * LZ - S / 2)}px`;
        lens.firstChild.textContent = (Math.round(LZ * 10) / 10) + 'x';
      };
      img.addEventListener('mousemove', moveLens); img.addEventListener('mouseleave', () => { lens.hidden = true; });
      img.addEventListener('wheel', (ev) => { if (!lensOn || lens.hidden) return; ev.preventDefault(); LZ = Math.min(6, Math.max(1.5, +(LZ + (ev.deltaY < 0 ? 0.5 : -0.5)).toFixed(1))); try { localStorage.setItem('pvLensZ', String(LZ)); } catch (x) { /* مش مهم */ } if (last) moveLens(last); }, { passive: false });
      if (lb) lb.onclick = () => { lensOn = !lensOn; lensBtn(); try { localStorage.setItem('pvLensOff', lensOn ? '0' : '1'); } catch (x) { /* مش مهم */ } if (!lensOn) lens.hidden = true; };
      lensBtn();
      img.onclick = (ev) => { const r = img.getBoundingClientRect(); const fx = (ev.clientX - r.left) / r.width, fy = (ev.clientY - r.top) / r.height; pv.z = pv.z > 1 ? 1 : 2.5; apply(); if (pv.z > 1) { const maxL = Math.max(0, img.clientWidth - box.clientWidth); const left = Math.max(0, Math.min(maxL, fx * img.clientWidth - box.clientWidth / 2)); box.scrollLeft = getComputedStyle(box).direction === 'rtl' ? left - maxL : left; box.scrollTop = fy * img.clientHeight - box.clientHeight / 2; } };
      apply();
    };
    const draw = () => {
      const pd = profileData();
      /* الأسماء (طلب أحمد 07-12): عربي فوق وإنجليزي تحته بالظبط في نفس العمود (الأول/الأب/الجد/العائلة) عشان المقارنة، وخط أكبر */
      const NM_COLS = [['first', 'الاسم الأول', 'First Name'], ['father', 'الأب', 'Father'], ['grand', 'الجد', 'Grand Father'], ['family', 'العائلة', 'Family Name']];
      const cap = (k) => k[0].toUpperCase() + k.slice(1);
      const namesCard = (g) => {
        const F = Object.fromEntries(g.fields.map((f) => [f.k, f])); const sp = splitArabic(data.nameAr);
        const cell = (k, ph, cls) => { const f = F[k] || {}; return `<label class="f nm-cell"><input type="text" data-k="${k}" class="${cls}" value="${e(data[k] || '')}"${f.max ? ` maxlength="${f.max + 30}"` : ''}${ph ? ` placeholder="${e(ph)}"` : ''}><span class="over" data-over="${k}"></span></label>`; };
        return `<div class="card names-card"><h2>الاسم <span class="hint">(كل خانة 15 حرف بالكتير)</span></h2>
          <label class="f nm-full">الاسم بالعربي كامل <span class="req">*</span><input type="text" data-k="nameAr" value="${e(data.nameAr || '')}"><span class="over" data-over="nameAr"></span></label>
          <div class="nm-grid">${NM_COLS.map(([k, ar, en]) => `<div class="nm-col"><div class="nm-h">${ar} <small>${en}</small></div>${cell('nameAr' + cap(k), sp[k] || '', 'nm-ar')}${cell('nameEn' + cap(k), '', 'ltr nm-en')}</div>`).join('')}</div>
          <div class="muted small" style="margin-top:8px">العربي الباهت اتقسّم لوحده من «الاسم بالعربي كامل»: اكتب في الخانة بس لو التقسيم غلط. الأول والعائلة بالإنجليزي لازم يتكتبوا.</div></div>`;
      };
      const personFields = meta.personGroups.map((g) => g.id === 'names' ? namesCard(g) : `<div class="card${g.id === 'passport' ? ' pp-card' : ''}"><h2>${e(g.title)}</h2><div class="grid">${g.fields.map((f) => fieldHtml(f, data[f.k], '')).join('')}</div></div>`).join('');
      const visible = (batch) => batch.filter((p) => !p.archived || String(p.id) === String(profileId));
      const PANELS = {
        personal: () => `<div class="split"><div class="main">
          <div class="card"><div class="row"><label class="f" style="min-width:260px">الدفعة (ملف الضبط)
            <select id="prof"><option value="">— من غير —</option>${visible(profs.profiles).map((p) => `<option value="${p.id}"${String(p.id) === String(profileId) ? ' selected' : ''}>${e(p.name)}</option>`).join('')}</select></label>
            ${isNew ? '' : `<label class="f" style="min-width:200px">الحالة
            <select id="stSel">${Object.entries(STATUS).map(([k, v]) => `<option value="${k}"${person.status === k ? ' selected' : ''}>${e(v[0])}</option>`).join('')}</select></label>`}${isNew ? '' : `<span data-wait-slot="${id}">${NA.waitChip(id)}</span>`}
            <a href="#/profiles" class="small">كل الدفعات</a></div>
            <div class="muted small" style="margin-top:6px">الدفعة اختيارية: اختارها لو التأشيرة فيها كذا شخص. لو التأشيرة للشخص ده لوحده سيبها فاضية واكتب بيانات التأشيرة هنا.</div></div>
          <div class="card"><h2>التأشيرة</h2><div class="grid">${['visaNumber', 'unifiedNumber'].map((k) => allFields.find((f) => f.k === k)).filter(Boolean).map((f) => fieldHtml(f, data[f.k], profileData()[f.k] || '')).join('')}
            <div class="f" style="align-self:end"><button class="btn pri" id="pvLookup" type="button" title="بيجيب مستند التأشيرة وبعده الجهة والمهن من المنصة، وبيحطهم في خانات الشخص ده (الكابتشا بتكتبها هنا)">هات بيانات التأشيرة من المنصة</button></div></div>
            <div class="muted small" style="margin-top:4px">لو الشخص في دفعة: الأرقام بتظهر رمادي من الدفعة، ولو كتبت هنا بتبقى للشخص ده بس. «هات البيانات» بيملا نوع التأشيرة والممثلية والجهة والمهنة في تبويب «التأشيرة (إنجاز)».</div>
            <div id="vbOut"></div><div id="visaCapBox"></div><div id="visaInfoBox"></div><div id="visaDocBox"></div></div>
          <div class="card"><h2>صورة الجواز وقراءة MRZ</h2><div class="row" style="align-items:flex-start">
            <div style="min-width:240px"><input type="file" id="pasF" accept="image/jpeg,image/png,application/pdf">
              <div class="small muted" style="margin-top:6px">${isNew ? 'اختار صورة الجواز (بتترفع أول ما تحفظ).' : 'صورة الجواز للتوثيق والقراءة (مش بتتبعت للمنصة).'}</div>
              <div class="row" style="margin-top:6px"><button class="btn pri" id="ocrLocal">اقرا الجواز واملى البيانات</button></div></div>
            <div style="flex:1;min-width:280px"><label class="f">سطري MRZ (آخر سطرين في صفحة بيانات الجواز) — بيتملوا لوحدهم بعد القراءة، أو الصقهم هنا قبل ما تدوس «اقرا الجواز»<textarea id="mrz" class="mrz" placeholder="P&lt;EGY....&#10;A12345678...."></textarea></label>
              <div class="row" style="margin-top:6px"><span id="mrzMsg" class="small"></span></div></div></div></div>
          ${personFields}
          ${fieldsCard('بيانات إضافية', bothFields.filter((f) => tabOfK(f.k) === 'personal'), 'بتتورّث من الدفعة. اكتب هنا بس لو الشخص ده مختلف.')}
          <div class="card"><h2>الصورة الشخصية (لازم أقل من 1 ميجا)</h2><div class="row" style="align-items:flex-start">
            <div>${pending.photo ? `<img class="photo" src="${objUrl(pending.photo)}">` : (!isNew && person.hasPhoto ? `<img class="photo" src="/api/people/${id}/file/photo?t=${Date.now()}">` : '<div class="photo"></div>')}</div>
            <div><input type="file" id="phF" accept="image/jpeg,image/png"><div class="small muted" style="margin-top:6px">${isNew ? 'بتترفع أول ما تحفظ.' : ''} بتتصغّر تلقائي لو أكبر من الحد.${meta.photoProcess === 'clean' ? ' <b>معالجة الصورة شغّالة:</b> بتتحط على خلفية بيضاء وبيتشال التشويش.' : ''}</div>${!isNew && person.hasPhoto ? '<button class="btn small danger" id="phDel" style="margin-top:8px">حذف الصورة</button>' : ''}</div></div></div>
          <div class="card"><label class="f">ملاحظات<input data-k="notes" value="${e(data.notes || '')}"></label></div>
        </div><aside class="side">${sideHtml()}</aside></div>`,
        visa: () => `${svcHead('visa', 'التأشيرة (إنجاز)', '<button class="btn pri" id="fill" title="يفتح منصة التأشيرات ويعمل الطلب بالبيانات دي">عمل إنجاز</button>')}
          ${resolved && resolved.warns.length ? `<div class="card"><ul class="list warns">${resolved.warns.map((x) => `<li>${e(x)}</li>`).join('')}</ul></div>` : ''}
          ${fieldsCard('بيانات التأشيرة والجهة والمهنة', bothFields.filter((f) => tabOfK(f.k) === 'visa' && !['visaNumber', 'unifiedNumber'].includes(f.k)), 'لو الشخص في دفعة القيم بتتورّث منها (رمادي). تأشيرة لشخص واحد: اكتبها هنا أو دوس «هات بيانات التأشيرة من المنصة» في «بيانات الشخص».')}`,
        wafid: () => `${svcHead('wafid', 'الفحص الطبي (وافد)', '<button class="btn pri" id="wafid" title="يفتح وافد ويملا فورم الحجز">احجز الفحص</button><button class="btn" id="wafidRes" title="يفتح «نتيجة الفحص الطبي» في وافد بالجواز، ينزّل الـ PDF ويفتح نافذة الطباعة، ويسجّل النتيجة">نتيجة الكشف (طباعة + PDF)</button>', 'رقم الموبايل ومكان إصدار الجواز والرقم القومي بتتكتب في تبويب «بيانات الشخص».')}
          ${fieldsCard('بيانات حجز وافد', bothFields.filter((f) => tabOfK(f.k) === 'wafid'), 'بتتورّث من الدفعة. اكتب هنا بس لو الشخص ده مختلف.')}`,
        lab: () => `${svcHead('lab', 'المعامل (معامل الصحة العامة)', '<button class="btn pri" id="lab" title="يفتح موقع المعامل ويملا فورم الحجز">احجز المعمل</button>', 'رقم الموبايل والرقم القومي بتتكتب في تبويب «بيانات الشخص»، ورقم الطلب (إنجاز) في تبويب التأشيرة.')}
          ${fieldsCard('بيانات حجز المعمل', bothFields.filter((f) => tabOfK(f.k) === 'lab'), 'بتتورّث من الدفعة. اكتب هنا بس لو الشخص ده مختلف.')}`,
        letters: () => `${svcHead('letters', 'الخطابات (خطاب الترشيح)', '<button class="btn pri" id="prep" title="باركود رقم الطلب + باركود التأشيرة (برنامج الطباعة) + خطاب الترشيح">تجهيز الطباعة</button>' + (NA.letterKindsFor(curEmb()).includes('suez') ? '<button class="btn" id="letSuez" title="يحمّل خطاب Word بنفس تنسيق نموذج المكتب">خطاب السويس (Word)</button>' : '') + (NA.letterKindsFor(curEmb()).includes('cairo') ? '<button class="btn" id="letCairo" title="يحمّل استمارة Word بنفس تنسيق نموذج المكتب">خطاب القاهرة (Word)</button>' : ''))}
          ${fieldsCard('بيانات الخطابات', bothFields.filter((f) => tabOfK(f.k) === 'letters'), 'رقم التأشيرة والجهة والمهنة بتتاخد من بيانات التأشيرة. لو الشخص في دفعة القيم دي بتتورّث منها.')}`,
        accounts: () => `${fieldsCard('تكلفة الفرد', bothFields.filter((f) => tabOfK(f.k) === 'accounts'), 'لو سيبتها فاضية بتاخد تكلفة الدفعة.')}<div id="payBox"><div class="card muted">بيحمّل الحسابات…</div></div>`
      };
      view.innerHTML = `<div class="page-head"><div><h1>${isNew ? 'شخص جديد' : e(data.nameAr || 'شخص') + ' <span class="pill ' + ((STATUS[person.status] || [0, ''])[1]) + '">' + e((STATUS[person.status] || [person.status])[0]) + '</span>'}</h1>${!isNew && person.appNumber ? `<div class="sub">رقم الطلب (إنجاز): <b dir="ltr">${e(person.appNumber)}</b></div>` : ''}</div></div>
      <div class="tabs" id="ptabs">${TABS.map(tabBtn).join('')}</div>
      <div id="personForm">${TABS.map((t) => `<section class="tp" data-tab="${t.id}"${t.id === curTab ? '' : ' hidden'}>${PANELS[t.id]()}</section>`).join('')}</div>
      <div class="row actions"><button class="btn pri" id="save">حفظ</button><a href="#/people" class="btn" style="text-decoration:none">رجوع</a>${!isNew && can('people.delete') ? '<button class="btn danger" id="del" style="margin-inline-start:auto">حذف الشخص</button>' : ''}</div>`;
      const setTab = (t) => { curTab = t; try { sessionStorage.setItem('personTab', t); } catch (x) { /* مش مهم */ } view.querySelectorAll('.tabb').forEach((b) => b.classList.toggle('on', b.dataset.tab === t)); view.querySelectorAll('.tp').forEach((p) => { p.hidden = p.dataset.tab !== t; }); if (t === 'accounts' && NA.payPanel) NA.payPanel($('#payBox'), id, { onChange: () => {} }); };
      view.querySelectorAll('.tabb').forEach((b) => { b.onclick = () => setTab(b.dataset.tab); });
      wire();
      wirePv();
      overCheck(); liveSplit();
      if (curTab === 'accounts' && NA.payPanel) NA.payPanel($('#payBox'), id, { onChange: () => {} });
    };
    /* الاسم العربي الكامل بيتقسّم وإنت بتكتب (في الخانات الباهتة) */
    const liveSplit = () => { const full = view.querySelector('.names-card [data-k="nameAr"]'); if (!full) return; full.addEventListener('input', () => { const sp = splitArabic(full.value); ['first', 'father', 'grand', 'family'].forEach((k) => { const el = view.querySelector(`[data-k="nameAr${k[0].toUpperCase() + k.slice(1)}"]`); if (el) el.placeholder = sp[k] || ''; }); }); };
    const overCheck = () => {
      view.querySelectorAll('[data-k]').forEach((el) => {
        const f = [...meta.personGroups, ...meta.groups].flatMap((g) => g.fields).find((x) => x.k === el.dataset.k);
        const o = view.querySelector(`[data-over="${el.dataset.k}"]`); if (!f || !f.max || !o) return;
        const check = () => { o.textContent = el.value.length > f.max ? `${el.value.length} حرف: أطول من الحد (${f.max})` : ''; };
        el.addEventListener('input', check); check();
      });
    };
    const save = async () => {
      data = { ...data, ...collect(view) }; profileId = $('#prof').value;
      const body = { profileId: profileId || null, data };
      if (isNew) {
        const r = await api('POST', '/people', body);
        for (const [kind, f] of [['passport', pending.passport], ['photo', pending.photo]]) { if (f) { const fd = new FormData(); fd.append('file', f); await api('POST', `/people/${r.id}/files/${kind}`, fd).catch((er) => toast('الصورة ما اترفعتش: ' + er.message, 'err')); } }
        toast('اتحفظ', 'ok'); location.hash = '#/people/' + r.id; return r.id;
      }
      await api('PUT', `/people/${id}`, body); toast('اتحفظ', 'ok'); return id;
    };
    const wire = () => {
      const stSel = $('#stSel'); if (stSel) stSel.onchange = async () => { try { await api('POST', `/people/${id}/result`, { status: stSel.value }); person.status = stSel.value; toast('اتغيّرت الحالة', 'ok'); } catch (er) { fail(er); } };
      $('#prof').onchange = () => {
        data = { ...data, ...collect(view) }; profileId = $('#prof').value;
        /* الدفعة الجديدة فيها بيانات تأشيرة: هي اللي بتمشي (بنفضّي نسخة الشخص من الخانات دي) */
        const pd = profileData(); let n = 0; (meta.visaKeys || []).forEach((k) => { if (pd[k] != null && String(pd[k]).trim() !== '' && data[k]) { delete data[k]; n++; } });
        draw(); if (n) toast('بيانات التأشيرة اتاخدت من الدفعة' + (pd.visaNumber ? ' (تأشيرة ' + pd.visaNumber + ')' : '') + ' — دوس حفظ', 'ok');
      };
      const pl = $('#pvLookup'); if (pl) pl.onclick = () => {
        const cur = { ...profileData() }; for (const [k, v] of Object.entries(collect($('#personForm')))) if (v) cur[k] = v;
        if (!cur.visaNumber || !cur.unifiedNumber) return toast('اكتب رقم التأشيرة والرقم الموحد الأول', 'err');
        personVisaFlow(cur.visaNumber, $('#vbOut'),
          async (pid, name) => { data = { ...data, ...collect(view) }; delete data.visaNumber; delete data.unifiedNumber; try { profs = await api('GET', '/profiles'); } catch (er) { /* مش مهم */ } profileId = String(pid); draw(); toast('الشخص اتربط بالدفعة «' + (name || '') + '» — دوس حفظ', 'ok'); },
          () => visaLookupStart($('#personForm'), data.nameAr || $('[data-k=nameAr]').value || 'شخص', '', profileData()));
      };
      $('#save').onclick = () => save().then(() => { if (!isNew) pagePerson(id); }).catch((er) => { if (er.data && er.data.duplicateId && confirm(er.message + '\nتفتحه؟')) location.hash = '#/people/' + er.data.duplicateId; else fail(er); });
      const applyMrz = (r, how) => {
        const cur = collect(view); if (r.suggest && r.suggest.nameAr) ['nameArFirst', 'nameArFather', 'nameArGrand', 'nameArFamily'].forEach((k) => { delete cur[k]; }); const gs = {}; Object.entries(r.guess || {}).forEach(([k, v]) => { if (v && !cur[k]) gs[k] = v; }); data = { ...cur, ...gs, ...Object.fromEntries(Object.entries(r.suggest).filter(([, v]) => v)) }; const keep = r.lines.join('\n'); draw();
        $('#mrz').value = keep;
        $('#mrzMsg').innerHTML = `<span class="pill ${r.confidence === 'high' ? 'ok' : r.confidence === 'medium' ? 'warn' : 'bad'}">${how || ''}دقة ${r.confidence === 'high' ? 'عالية (الأرقام سليمة)' : r.confidence === 'medium' ? 'متوسطة: راجع' : 'ضعيفة: راجع كل حاجة'}</span> ${r.warnings.map(e).join(' · ')}${gs.issueDate ? ' · <b>تاريخ الإصدار تقدير</b> (الانتهاء − 7 سنين): راجعه من الصورة' : ''}${r.retried ? ' · اتقرا MRZ مرتين وأخدنا الأدق' : ''} · <span class="muted">${r.suggest && r.suggest.nameAr ? 'الاسم العربي ومكان الميلاد اتقروا من الصفحة (مش من MRZ): راجعهم' : 'الاسم العربي ومكان الميلاد مش في MRZ، اكتبهم من الصورة'}</span>`;
        const re = $('#mrzMsg'); if (re) re.scrollIntoView({ block: 'nearest' });
      };
      const passportBlob = async () => {
        if (pending.passport) return pending.passport;
        if (!isNew && person.hasPassport) { const src = await fetch(`/api/people/${id}/file/passport`, { credentials: 'same-origin' }); if (src.ok) return src.blob(); }
        return null;
      };
      /* زرار واحد «اقرا الجواز واملى البيانات»: Gemini (كل البيانات) + قراءة MRZ المحلية + السطرين الملصوقين (لو فيه) شغّالين مع بعض،
         وبناخد أدق MRZ (أرقام التحقق) والباقي (الاسم العربي، مكان الميلاد، الإصدار، الرقم القومي، مكان الإصدار) من Gemini */
      const RANK = { high: 3, medium: 2, low: 1 };
      const localMrz = async (blob, msg) => {
        const texts = await window.MrzOcr.read(blob, (m) => { if (m.status === 'recognizing text' && typeof m.progress === 'number') msg.dataset.local = Math.round(m.progress * 100) + '%'; });
        let best = null;
        for (const t of texts) { try { const r = await api('POST', '/people/mrz', { text: t }); if (!best || RANK[r.confidence] > RANK[best.confidence]) best = r; if (r.confidence === 'high') break; } catch (er) { /* القصّة دي ما فيهاش MRZ */ } }
        return best;
      };
      const MRZ_KEYS = ['passportNo', 'birthDate', 'expiryDate', 'sex', 'nameEnFirst', 'nameEnFather', 'nameEnGrand', 'nameEnFamily'];
      const mergeReads = (gem, mrzBest) => {
        if (!mrzBest) return gem;
        if (!gem) return mrzBest;
        const sug = { ...(gem.suggest || {}) }; MRZ_KEYS.forEach((k) => { if (mrzBest.suggest[k]) sug[k] = mrzBest.suggest[k]; });
        if (!sug.nationalId && mrzBest.suggest.nationalId) sug.nationalId = mrzBest.suggest.nationalId;
        const warns = [...new Set([...(mrzBest.warnings || []), ...(gem.warnings || []).filter((w) => !/MRZ|رقم الجواز المطبوع|تاريخ الميلاد المطبوع|تاريخ الانتهاء المطبوع/.test(w) || RANK[mrzBest.confidence] < 3)])];
        return { ...mrzBest, suggest: sug, guess: gem.suggest && gem.suggest.issueDate ? {} : (mrzBest.guess || gem.guess || {}), warnings: warns };
      };
      let reading = false;
      const runRead = async () => {
        if (reading) return; const btn = $('#ocrLocal'), msg = $('#mrzMsg'); const pasted = $('#mrz').value.trim();
        let blob = null; try { blob = await passportBlob(); } catch (er) { /* مفيش صورة */ }
        if (!blob && !pasted) return toast('اختار صورة الجواز (أو الصق سطري MRZ) الأول', 'err');
        reading = true; btn.disabled = true; msg.textContent = blob ? (meta.ocr ? 'بيقرا الجواز (Gemini + MRZ مع بعض)…' : 'بيقرا سطري MRZ من الصورة (أول مرة بياخد دقيقة)…') : 'بيحلّل السطرين…';
        try {
          const pPaste = pasted ? api('POST', '/people/mrz', { text: pasted }).catch(() => null) : Promise.resolve(null);
          const pGem = blob && meta.ocr ? (async () => { const fd = new FormData(); fd.append('file', blob, 'p.jpg'); const r = await api('POST', '/people/ocr', fd); return r.mrz ? { ...r.mrz, _ok: r.mrzOk } : null; })().catch((er) => { toast('Gemini: ' + er.message + ' — بكمّل بقراءة MRZ', 'err'); return null; }) : Promise.resolve(null);
          const pLocal = blob ? localMrz(blob, msg).catch(() => null) : Promise.resolve(null);
          const [paste, gem] = await Promise.all([pPaste, pGem]);
          const gemMrz = gem && gem._ok ? gem : null;
          let best = [paste, gemMrz].filter(Boolean).sort((x, y) => RANK[y.confidence] - RANK[x.confidence])[0] || null;
          /* لو Gemini أو السطرين الملصوقين أرقامهم سليمة 100% مش بنستنى القراءة المحلية */
          if (!best || best.confidence !== 'high') {
            if (blob) msg.textContent = 'بيأكّد سطري MRZ من الصورة…';
            const loc = await pLocal; if (loc && (!best || RANK[loc.confidence] > RANK[best.confidence])) best = loc;
          }
          const out = mergeReads(gem, best);
          if (!out) { msg.textContent = ''; return toast('ما قدرتش أقرا الجواز. جرّب صورة أوضح (مسطّحة وإضاءة كويسة) أو الصق سطري MRZ.', 'err'); }
          applyMrz(out, gem && best && best !== gemMrz ? 'Gemini + MRZ — ' : gem ? 'Gemini — ' : blob ? 'من الصورة — ' : '');
        } catch (er) { fail(er); msg.textContent = ''; } finally { reading = false; btn.disabled = false; }
      };
      $('#ocrLocal').onclick = runRead;
      const mrzFromBlob = async (blob) => {
        const msg = $('#mrzMsg'); msg.textContent = 'بيجهّز محرك القراءة…';
        const texts = await window.MrzOcr.read(blob, (m) => { if (m.status === 'recognizing text' && typeof m.progress === 'number') msg.textContent = 'بيقرا… ' + Math.round(m.progress * 100) + '%'; }, { cropped: true });
        let best = null; const rank = { high: 3, medium: 2, low: 1 };
        for (const t of texts) { try { const r = await api('POST', '/people/mrz', { text: t }); if (!best || rank[r.confidence] > rank[best.confidence]) best = r; if (r.confidence === 'high') break; } catch (er) { /* مفيش MRZ في النص ده */ } }
        if (!best) { msg.textContent = ''; return toast('ما قدرتش أقرا السطرين من المنطقة دي. ظبط المربع على السطرين بالظبط أو الصقهم.', 'err'); }
        applyMrz(best, 'من المنطقة المحددة — ');
      };
      const srcUrl = () => (pending.passport ? objUrl(pending.passport) : `/api/people/${id}/file/passport?t=${stamp}`);
      const cp = $('#cropPhoto'); if (cp) cp.onclick = () => openCropper({ src: srcUrl(), aspect: 0.78, title: 'قص الصورة الشخصية', hint: 'حرّك المربع على وش الشخص، وكبّره أو صغّره من الأركان', initial: { x: 0.05, y: 0.24, w: 0.27 }, maxSide: 1000,
        onDone: async (blob) => {
          const f = await preparePhoto(new File([blob], 'photo.jpg', { type: 'image/jpeg' }));
          if (isNew) { pending.photo = f; data = { ...data, ...collect(view) }; draw(); return toast('اتحطّت كصورة شخصية (بتترفع أول ما تحفظ)', 'ok'); }
          const fd = new FormData(); fd.append('file', f); await api('POST', `/people/${id}/files/photo`, fd); toast('اتحفظت كصورة شخصية', 'ok'); data = { ...data, ...collect(view) }; pagePerson(id);
        } });
      const cm = $('#cropMrz'); if (cm) cm.onclick = () => openCropper({ src: srcUrl(), aspect: 0, title: 'حدّد سطري MRZ', hint: 'اسحب المربع على السطرين اللي في آخر صفحة البيانات (اللي فيهم < < <)', initial: { x: 0.02, y: 0.74, w: 0.96, h: 0.24 }, onDone: (blob) => mrzFromBlob(blob).catch(fail) });
      view.querySelectorAll('.stg').forEach((row) => {
        const k = row.dataset.stage;
        const send = async () => { try { const r = await api('PUT', `/people/${id}/stages/${k}`, { state: row.querySelector('.stS').value, date: row.querySelector('.stD').value, note: row.querySelector('.stN').value }); person.stages = r.stages; row.querySelector('.stD').value = r.stages[k].date; toast('اتحفظت المرحلة', 'ok'); } catch (er) { fail(er); } };
        ['.stS', '.stD', '.stN'].forEach((c) => { row.querySelector(c).onchange = send; });
      });
      const an = $('#appNoBtn'); if (an) an.onclick = async () => { const v = $('#appNo').value.trim().toUpperCase(); if (!/^[A-Z]?\d{6,12}$/.test(v)) return toast('رقم الطلب شكله غلط (أرقام، أو E وبعدها أرقام، زي E123456789)', 'err'); try { await api('POST', `/people/${id}/result`, { status: 'submitted', appNumber: v }); toast('اتسجّل رقم الطلب', 'ok'); pagePerson(id); } catch (er) { fail(er); } };
      const np = $('#netPrint'); if (np) np.onclick = () => NA.netPrint(person.appNumber, data.nameAr, id);
      const af = $('#appNoFetch'); if (af) af.onclick = () => NA.appno.start([String(id)], { onDone: (n) => { if (n) pagePerson(id); } });

      const pas = $('#pasF'); if (pas) pas.onchange = async () => {
        try {
          const f = await compress(pas.files[0], 3.5 * 1048576, 2200);
          if (isNew) { pending.passport = f; data = { ...data, ...collect(view) }; draw(); return; }
          const fd = new FormData(); fd.append('file', f); await api('POST', `/people/${id}/files/passport`, fd); toast('اترفعت صورة الجواز', 'ok'); data = { ...data, ...collect(view) }; pagePerson(id);
        } catch (er) { fail(er); }
      };
      const ph = $('#phF'); if (ph) ph.onchange = async () => {
        try {
          const f = await preparePhoto(ph.files[0]);
          if (isNew) { pending.photo = f; data = { ...data, ...collect(view) }; draw(); return; }
          const fd = new FormData(); fd.append('file', f); await api('POST', `/people/${id}/files/photo`, fd); toast('اترفعت الصورة (' + Math.round(f.size / 1024) + ' ك.ب)', 'ok'); data = { ...data, ...collect(view) }; pagePerson(id);
        } catch (er) { fail(er); }
      };
      const pd = $('#phDel'); if (pd) pd.onclick = async () => { if (!confirm('تحذف الصورة؟')) return; await api('DELETE', `/people/${id}/files/photo`).catch(fail); pagePerson(id); };
      const oc = $('#ocrBtn'); if (oc) oc.onclick = async () => {
        try {
          const src = await fetch(`/api/people/${id}/file/passport`, { credentials: 'same-origin' }); if (!src.ok) return toast('ارفع صورة الجواز الأول', 'err');
          const blob = await src.blob(); const fd = new FormData(); fd.append('file', blob, 'p.jpg'); oc.disabled = true; oc.textContent = 'بيقرا…';
          const r = await api('POST', '/people/ocr', fd);
          if (r.mrz) { data = { ...collect(view), ...Object.fromEntries(Object.entries(r.mrz.suggest).filter(([, v]) => v)) }; draw(); toast(r.mrz.confidence === 'high' ? 'اتقرا بدقة عالية' : 'اتقرا: راجع البيانات', r.mrz.confidence === 'high' ? 'ok' : ''); $('#mrz').value = r.mrz.lines.join('\n'); } else toast(r.note || 'ما اتقراش', 'err');
        } catch (er) { fail(er); } finally { oc.disabled = false; oc.textContent = 'قراءة تلقائية من الصورة'; }
      };
      const wf = $('#wafid'); if (wf) wf.onclick = async () => { try { await save(); wafidRequest(id); } catch (er) { fail(er); } };
      const wr = $('#wafidRes'); if (wr) wr.onclick = async () => { try { await save(); wafidResult(id); } catch (er) { fail(er); } };
      const letter = async (kind) => { try { await save(); } catch (er) { return fail(er); } return letterDownload(id, kind); };
      const pp = $('#prep'); if (pp) pp.onclick = async () => { try { await save(); } catch (er) { return fail(er); } NA.print.prepare([String(id)]); };
      const ls = $('#letSuez'); if (ls) ls.onclick = () => letter('suez'); const lc = $('#letCairo'); if (lc) lc.onclick = () => letter('cairo');
      const lb = $('#lab'); if (lb) lb.onclick = async () => { try { await save(); labRequest(id); } catch (er) { fail(er); } };
      const fl = $('#fill'); if (fl) fl.onclick = async () => { try { await save(); fillRequest(id); } catch (er) { fail(er); } };
      const dl = $('#del'); if (dl) dl.onclick = async () => { if (!confirm('تحذف الشخص ده نهائياً؟')) return; try { await api('DELETE', `/people/${id}`); location.hash = '#/people'; } catch (er) { fail(er); } };
    };
    draw();
  }

  /* ===== رفع جماعي لصور الجوازات ===== */
  async function readMrzFromBlob(blob, prog) {
    const rank = { high: 3, medium: 2, low: 1 }; let best = null; let extras = {}; let guess = {};
    if (meta.ocr) {
      try {
        const fd = new FormData(); fd.append('file', blob, 'p.jpg'); const r = await api('POST', '/people/ocr', fd);
        if (r.mrz) { extras = r.mrz.suggest || {}; guess = r.mrz.guess || {}; if (r.mrzOk) best = r.mrz; }
      } catch (er) { /* نكمّل بالقراءة المحلية */ }
    }
    if (!best || best.confidence !== 'high') {
      try {
        const texts = await window.MrzOcr.read(blob, prog);
        for (const t of texts) { try { const r = await api('POST', '/people/mrz', { text: t }); if (!best || rank[r.confidence] > rank[best.confidence]) { best = r; guess = r.guess || guess; } if (r.confidence === 'high') break; } catch (er) { /* مفيش MRZ في النص ده */ } }
      } catch (er) { /* محرك القراءة فشل */ }
    }
    if (!best && !extras.nameAr) return null;
    const sug = { ...extras }; Object.entries((best && best.suggest) || {}).forEach(([k, v]) => { if (v) sug[k] = v; });
    if (!sug.issueDate && guess.issueDate) sug.issueDate = guess.issueDate;
    return { confidence: best ? best.confidence : 'low', suggest: sug };
  }

  async function pageBulk() {
    const profs = (await api('GET', '/profiles')).profiles;
    view.innerHTML = `<h1>رفع جماعي لصور الجوازات</h1>
      <p class="muted">اختار صور جوازات كتير مرة واحدة. النظام بيقرا سطري MRZ من كل صورة، ويعمل لكل واحد شخص جديد (الاسم الإنجليزي، رقم الجواز، التواريخ، الجنس) وبيحفظ صورة الجواز. الاسم العربي ومكان الميلاد والصورة الشخصية بتكمّلهم بعدين من صفحة كل شخص. مفيش حاجة بتتبعت للمنصة هنا.</p>
      <div class="card"><div class="row">
        <label class="f" style="min-width:260px">ملف الضبط للكل<select id="bp">${profs.map((p) => `<option value="${p.id}"${p.isDefault ? ' selected' : ''}>${e(p.name)}</option>`).join('') || '<option value="">— من غير —</option>'}</select></label>
        <label class="f">صور الجوازات<input type="file" id="bf" accept="image/jpeg,image/png" multiple></label>
        <button class="btn pri" id="bgo">ابدأ القراءة والتسجيل</button></div>
        <div id="bsum" class="muted" style="margin-top:8px"></div></div>
      <div class="card" style="padding:0;overflow:auto"><table><thead><tr><th>م</th><th>الصورة</th><th>النتيجة</th><th>الشخص</th></tr></thead><tbody id="brows"><tr><td colspan="4" class="muted">اختار الصور وادوس ابدأ.</td></tr></tbody></table></div>`;
    let running = false;
    $('#bgo').onclick = async () => {
      const files = [...$('#bf').files]; if (!files.length) return toast('اختار صور الأول', 'err'); if (running) return; running = true; $('#bgo').disabled = true;
      $('#brows').innerHTML = files.map((f, i) => `<tr id="br${i}"><td>${i + 1}</td><td dir="ltr" style="text-align:right">${e(f.name)}</td><td class="bs">في الطابور</td><td class="bl"></td></tr>`).join('');
      let ok = 0, dup = 0, bad = 0; const set = (i, t, link, kind) => { const r = $('#br' + i); if (!r) return; r.querySelector('.bs').innerHTML = `<span class="pill ${kind || ''}">${e(t)}</span>`; if (link) r.querySelector('.bl').innerHTML = link; };
      const sum = () => { $('#bsum').textContent = `تم: ${ok} · مكرر: ${dup} · فشل: ${bad} · الباقي: ${files.length - ok - dup - bad}`; };
      for (let i = 0; i < files.length; i++) {
        sum();
        try {
          set(i, 'بيجهّز الصورة…', '', 'warn');
          const img = await compress(files[i], 3.5 * 1048576, 2200);
          set(i, 'بيقرا الجواز…', '', 'warn');
          const r = await readMrzFromBlob(img, (m) => { if (m.status === 'recognizing text' && typeof m.progress === 'number') set(i, 'بيقرا… ' + Math.round(m.progress * 100) + '%', '', 'warn'); });
          if (!r || !r.suggest.passportNo) { bad++; set(i, 'ما اتقراش — صورة مش واضحة. ضيفه يدوي', '', 'bad'); continue; }
          const created = await api('POST', '/people', { profileId: $('#bp').value || null, data: r.suggest, bulk: true }).catch((er) => er);
          if (created && created.status === 409) { dup++; set(i, 'مكرر: ' + (r.suggest.passportNo || ''), `<a href="#/people/${created.data.duplicateId}">فتح الموجود</a>`, 'warn'); continue; }
          if (created instanceof Error) throw created;
          const fd = new FormData(); fd.append('file', img); await api('POST', `/people/${created.id}/files/passport`, fd);
          ok++; set(i, r.confidence === 'high' ? 'اتسجّل (دقة عالية)' : 'اتسجّل — راجع البيانات (دقة ' + (r.confidence === 'medium' ? 'متوسطة' : 'ضعيفة') + ')', `<a href="#/people/${created.id}">${e(r.suggest.passportNo)} — فتح</a>`, r.confidence === 'high' ? 'ok' : 'warn');
        } catch (er) { bad++; set(i, 'فشل: ' + (er.message || er), '', 'bad'); }
      }
      sum(); running = false; $('#bgo').disabled = false; toast('خلص الرفع الجماعي', 'ok');
    };
  }

  /* ===== التقارير ===== */
  async function pageReports() {
    const today = new Date().toISOString().slice(0, 10); const ago = new Date(Date.now() - 29 * 86400000).toISOString().slice(0, 10);
    view.innerHTML = `<h1>التقارير</h1>
      <div class="card"><div class="row"><label class="f">من<input type="date" id="rf" value="${ago}"></label><label class="f">إلى<input type="date" id="rt" value="${today}"></label>
        <label class="f">الحالة (للتصدير)<select id="rs"><option value="">الكل</option>${Object.entries(STATUS).map(([k, v]) => `<option value="${k}">${e(v[0])}</option>`).join('')}</select></label>
        <button class="btn pri" id="rgo">تحديث</button><a class="btn" id="rx" href="#" style="text-decoration:none">تصدير Excel (CSV)</a></div></div>
      <div id="rbody"></div>`;
    const load = async () => {
      const f = $('#rf').value, t = $('#rt').value; const r = await api('GET', `/reports/summary?from=${f}&to=${t}`);
      $('#rx').href = `/api/reports/export.csv?from=${f}&to=${t}${$('#rs').value ? '&status=' + $('#rs').value : ''}`;
      const max = Math.max(1, ...r.daily.map((d) => Math.max(d.created, d.filled, d.submitted)));
      const bar = (n, c) => `<div style="display:inline-block;height:10px;width:${Math.round((n / max) * 120)}px;background:${c};border-radius:3px;vertical-align:middle"></div> ${n}`;
      const stagesCard = r.stages ? `<div class="card" style="padding:0;overflow:auto"><table><thead><tr><th>المرحلة</th><th>لسه</th><th>محجوز</th><th>تم</th></tr></thead><tbody>${Object.values(r.stages).map((x) => `<tr><td>${e(x.label)}</td><td>${x.pending}</td><td>${x.booked}</td><td>${x.done}</td></tr>`).join('')}</tbody></table></div>` : '';
      const upcomingCard = (r.upcoming || []).length ? `<div class="card"><h2>مواعيد خلال 7 أيام</h2><ul class="list">${r.upcoming.map((x) => `<li><a href="#/people/${x.personId}">${e(x.name || '#' + x.personId)}</a> — ${e(x.stage)}: ${e(x.date)}</li>`).join('')}</ul></div>` : '';
      $('#rbody').innerHTML = `<div class="card"><h2>الوضع الحالي (${r.total} شخص)</h2><div class="row">${Object.entries(STATUS).map(([k, v]) => `<span class="pill ${v[1]}">${e(v[0])}: ${r.byStatus[k] || 0}</span>`).join('')}
        ${r.expiring ? `<span class="pill warn">جوازات قريبة الانتهاء: ${r.expiring}</span>` : ''}${r.expired ? `<span class="pill bad">جوازات منتهية: ${r.expired}</span>` : ''}</div></div>
        ${upcomingCard}${stagesCard}
        <div class="card" style="padding:0;overflow:auto"><table><thead><tr><th>اليوم</th><th>اتسجّلوا</th><th>اتملوا في المنصة</th><th>اتبعتوا</th></tr></thead><tbody>${r.daily.map((d) => `<tr><td>${e(d.day)}</td><td>${bar(d.created, '#2f6f6f')}</td><td>${bar(d.filled, '#d49b1f')}</td><td>${bar(d.submitted, '#2b8a4a')}</td></tr>`).join('') || '<tr><td colspan="4" class="muted">مفيش نشاط في الفترة دي (السجل بيبدأ من أول تحديث).</td></tr>'}</tbody></table></div>
        <div class="card" style="padding:0;overflow:auto"><table><thead><tr><th>الموظف</th><th>سجّل</th><th>ملا الفورم</th><th>بعت</th></tr></thead><tbody>${r.users.map((u) => `<tr><td>${e(u.user)}</td><td>${u.created}</td><td>${u.filled}</td><td>${u.submitted}</td></tr>`).join('') || '<tr><td colspan="4" class="muted">—</td></tr>'}</tbody></table></div>`;
    };
    $('#rgo').onclick = () => load().catch(fail); $('#rs').onchange = () => load().catch(fail);
    await load();
  }

  /* ===== سجل النشاط (للمدير) ===== */
  async function pageActivity() {
    const st = JSON.parse(sessionStorage.getItem('actFilter') || '{}');
    const q = (o) => `/activity?limit=300${o.user ? '&user=' + encodeURIComponent(o.user) : ''}${o.action ? '&action=' + encodeURIComponent(o.action) : ''}`;
    let r = await api('GET', q(st));
    view.innerHTML = `<h1>سجل النشاط</h1><div class="card"><div class="row">
      <select id="au"><option value="">كل الموظفين</option>${r.users.map((u) => `<option${st.user === u ? ' selected' : ''}>${e(u)}</option>`).join('')}</select>
      <select id="aa"><option value="">كل العمليات</option>${Object.entries(r.labels).map(([k, v]) => `<option value="${k}"${st.action === k ? ' selected' : ''}>${e(v)}</option>`).join('')}</select></div></div>
      <div class="card" style="padding:0;overflow:auto"><table><thead><tr><th>الوقت</th><th>الموظف</th><th>العملية</th><th>الشخص</th><th>تفاصيل</th></tr></thead><tbody id="arows"></tbody></table></div>`;
    const draw = () => { $('#arows').innerHTML = r.rows.map((x) => `<tr><td>${e(fmtDate(x.at))}</td><td>${e(x.user)}</td><td>${e(x.label)}</td><td>${x.personId ? `<a href="#/people/${x.personId}">${e(x.person || '#' + x.personId)}</a>` : ''}</td><td dir="ltr" style="text-align:right">${e(x.detail)}</td></tr>`).join('') || '<tr><td colspan="5" class="muted">مفيش نشاط.</td></tr>'; };
    draw();
    const reload = async () => { const o = { user: $('#au').value, action: $('#aa').value }; sessionStorage.setItem('actFilter', JSON.stringify(o)); r = await api('GET', q(o)); draw(); };
    $('#au').onchange = () => reload().catch(fail); $('#aa').onchange = () => reload().catch(fail);
  }

  /* ===== حقول الدفعة/النموذج في تبويبات: تأشيرة · وافد · معامل · خطابات · افتراضيات الأشخاص · حسابات ===== */
  const PTABS = ['visa', 'wafid', 'lab', 'letters', 'personal', 'accounts'];
  const PTITLE = { visa: 'التأشيرة (إنجاز)', wafid: 'الفحص الطبي (وافد)', lab: 'المعامل', letters: 'الخطابات', personal: 'افتراضيات الأشخاص', accounts: 'الحسابات' };
  const secTitle = (g, tab) => (g.id === 'defaults' ? (tab === 'visa' ? 'المهنة' : 'قيم افتراضية لبيانات الأشخاص') : g.title);
  const LOOKUP_HTML = '<div class="f" style="align-self:end"><button class="btn pri" id="visaLookup" type="button" title="بيجيب الأول مستند التأشيرة (نوع التأشيرة، عدد الدخول، مدة الإقامة، رقم المستند) وبعدها بيانات التأشيرة (الجهة والمهن). الكابتشا بتظهرلك هنا">جلب بيانات التأشيرة من المنصة</button></div>';
  function profileTabsHtml(d, opts) {
    const tOf = (k) => (meta.tabOf || {})[k] || 'personal';
    const panel = (tab) => meta.groups.map((g) => { const fs = g.fields.filter((f) => tOf(f.k) === tab && !f.fixed); if (!fs.length) return ''; /* القيم الثابتة مش بتتغيّر من الدفعة */
      return `<div class="card"><h2>${e(secTitle(g, tab))}</h2><div class="grid">${fs.map((f) => fieldHtml(f, d[f.k])).join('')}${g.id === 'lookup' && opts && opts.lookup ? LOOKUP_HTML : ''}</div>${g.id === 'lookup' && opts && opts.lookup ? '<div id="visaCapBox"></div><div id="visaInfoBox"></div><div id="visaDocBox"></div>' : ''}</div>`; }).join('');
    let cur = (opts && opts.tab) || 'visa';
    return `<div class="tabs ptabs">${PTABS.map((t) => `<button type="button" class="tabb${t === cur ? ' on' : ''}" data-tab="${t}">${e(PTITLE[t])}</button>`).join('')}</div>${PTABS.map((t) => `<section class="tp" data-tab="${t}"${t === cur ? '' : ' hidden'}>${panel(t)}</section>`).join('')}`;
  }
  function wireTabs(root) { root.querySelectorAll('.ptabs .tabb').forEach((b) => { b.onclick = () => { root.querySelectorAll('.ptabs .tabb').forEach((x) => x.classList.toggle('on', x === b)); root.querySelectorAll('.tp').forEach((p) => { p.hidden = p.dataset.tab !== b.dataset.tab; }); }; }); }
  NA.profileTabsHtml = profileTabsHtml; NA.wireTabs = wireTabs;

  /* ===== صفحة دفعات التأشيرات: كروت + أرشفة ===== */
  async function pageProfiles() {
    const [r, ov] = await Promise.all([api('GET', '/profiles'), can('stats.view') ? api('GET', '/stats/overview').catch(() => null) : Promise.resolve(null)]);
    const vs = new Map(((ov && ov.visas) || []).map((v) => [v.id, v]));
    const money = (n) => Number(n).toLocaleString('en-US', { maximumFractionDigits: 2 });
    const vcard = (p) => { const v = vs.get(p.id); const d = p.data || {};
      const bar = (k, label) => { const s2 = v ? v.stages[k] : { done: 0, booked: 0, pending: 0 }; const t = Math.max(1, v ? v.total : 1); return `<div class="bar"><span class="lb" style="width:78px">${label}</span><span class="tr"><i class="i-done" style="width:${Math.round(s2.done / t * 100)}%"></i><i class="i-book" style="width:${Math.round(s2.booked / t * 100)}%"></i></span><span class="vl" style="width:60px">${s2.done}/${v ? v.total : 0}</span></div>`; };
      return `<div class="vcard${p.archived ? ' arch-row' : ''}"><div class="vt"><b>${e(p.name)}</b>${p.isDefault ? '<span class="chip">الافتراضية</span>' : ''}${p.archived ? '<span class="chip">مؤرشفة</span>' : ''}</div>
        <div class="vm">${d.visaNumber ? `<span>تأشيرة <b dir="ltr">${e(d.visaNumber)}</b></span>` : ''}${d.sponsorName ? `<span>${e(d.sponsorName)}</span>` : ''}${d.jobText ? `<span>${e(d.jobText)}</span>` : ''}${d.visaDate ? `<span dir="ltr">${e(d.visaDate)}</span>` : ''}${d.fee ? `<span>التكلفة ${e(money(d.fee))} ج</span>` : ''}</div>
        ${v ? `<div class="row"><span class="chip">${v.total} شخص</span>${v.expiring ? `<span class="chip warn">${v.expiring} جواز قريب الانتهاء</span>` : ''}${v.due !== undefined && v.due ? `<span class="chip ${v.remaining > 0 ? 'bad' : 'ok'}">مدفوع ${e(money(v.paid))} من ${e(money(v.due))}</span>` : ''}</div>${bar('sent', 'إنجاز')}${bar('medical', 'وافد')}${bar('lab', 'المعمل')}${bar('letter', 'الخطاب')}` : ''}
        <div class="row"><a class="btn small" href="#/profiles/${p.id}" style="text-decoration:none">فتح وتعديل</a><a class="btn small" href="#/people" data-pf="${p.id}" style="text-decoration:none">الأشخاص</a>${can('profiles.edit') ? `<button class="btn small arch" data-id="${p.id}" data-on="${p.archived ? 0 : 1}" style="margin-inline-start:auto">${p.archived ? 'إلغاء الأرشفة' : 'أرشفة'}</button>` : ''}</div></div>`; };
    const live = r.profiles.filter((p) => !p.archived), old = r.profiles.filter((p) => p.archived);
    view.innerHTML = `<div class="page-head"><div><h1>دفعات التأشيرات</h1><div class="sub">كل دفعة: بيانات التأشيرة وجهة العمل والقيم الافتراضية والتكلفة. الأرقام «تم / الإجمالي».</div></div>
      <div class="sp">${can('profiles.edit') ? '<a class="btn pri" href="#/profiles/new" style="text-decoration:none">+ دفعة جديدة</a><a class="btn" href="#/templates" style="text-decoration:none">ضبط النموذج</a>' : ''}</div></div>
      <div class="vgrid">${live.map(vcard).join('') || '<div class="card empty">لسه مفيش دفعات. دوس «دفعة جديدة» وابدأ.</div>'}</div>
      ${old.length ? `<details class="fold" style="margin-top:18px"><summary>الدفعات المؤرشفة (${old.length})</summary><div class="fb"><div class="vgrid">${old.map(vcard).join('')}</div></div></details>` : ''}`;
    view.onclick = async (ev) => {
      const g = ev.target.closest('[data-pf]'); if (g) { ev.preventDefault(); return NA.goPeople({ pf: g.dataset.pf }); }
      const a = ev.target.closest('.arch');
      if (a) { const on = a.dataset.on === '1'; if (on && !confirm('تأرشف الدفعة دي؟ الناس اللي فيها هيختفوا من القايمة والإحصائيات (وتقدر ترجّعهم في أي وقت).')) return; try { await api('PUT', `/profiles/${a.dataset.id}/archive`, { archived: on }); toast(on ? 'اتأرشفت الدفعة' : 'اتلغت الأرشفة', 'ok'); pageProfiles(); } catch (er) { fail(er); } }
    };
  }

  /* ===== صفحة دفعة واحدة (جديدة أو للتعديل) ===== */
  /* «بحث وجلب بيانات التأشيرة»: الإضافة بتفتح المنصة في الخلفية، والكابتشا بتظهر هنا (ed = فورم الدفعة اللي فيه خانات التأشيرة) */
  async function visaLookupStart(ed, name, mode, base) {
    const own = collect(ed); const dd = { ...(base || {}) }; for (const [k, v] of Object.entries(own)) if (v) dd[k] = v; /* قيمة الشخص، ولو فاضية من الدفعة */
    if (!dd.visaNumber || !dd.unifiedNumber) return toast('اكتب رقم التأشيرة والرقم الموحد الأول (في تبويب التأشيرة).', 'err');
    if (!extReady) { ping(); await new Promise((rr) => setTimeout(rr, 700)); }
    if (!extReady) return toast('إضافة Chrome مش متركّبة. من «الإضافة» نزّلها وركّبها الأول.', 'err');
    visaReset(); visaLogAdd(mode === 'doc' ? 'بدأ جلب مستند التأشيرة' : 'بدأ البحث');
    const ok = await new Promise((res) => { bridge.pending.push(res); window.postMessage({ source: 'nesr-visaapply', type: 'VA_VISAINFO', data: { name, visaNumber: dd.visaNumber, docNumber: dd.docNumber || '', unifiedNumber: dd.unifiedNumber, mode, embassy: dd.embassy } }, location.origin); setTimeout(() => res(false), 4000); });
    if (ok) { visaLogAdd('الإضافة فتحت المنصة في الخلفية'); capWait('الخطوة 1 من 2: بنفتح استعلام مستند التأشيرة في الخلفية ونجيب الكابتشا…', 25000, 'مفيش كابتشا وصلت من المنصة خلال 25 ثانية. افتح تبويب المنصة وشوف إيه اللي ظاهر.'); }
    else toast('الإضافة ما ردّتش. اعمل F5 للصفحة وجرّب تاني.', 'err');
  }
  /* من صفحة الشخص: «هات بيانات التأشيرة»: لو فيه دفعة بنفس رقم التأشيرة بنسأل تربطه بيها (تأشيرة لكذا شخص)،
     ولو لأ (أو اخترت «للشخص ده بس») البيانات بتتجاب من المنصة وبتتحط في خانات الشخص نفسه (تأشيرة لشخص واحد). out = مكان الرسالة */
  async function personVisaFlow(no, out, onLink, onFetch) {
    no = String(no || '').replace(/\D/g, '');
    let same = [];
    if (no) { try { same = (await api('GET', '/profiles')).profiles.filter((p) => String((p.data || {}).visaNumber || '').replace(/\D/g, '') === no); } catch (er) { /* نكمّل */ } }
    if (!same.length) { out.innerHTML = ''; return onFetch(); }
    out.innerHTML = `<div class="card" style="margin-top:10px;background:var(--ok-bg)"><b>التأشيرة دي ليها دفعة (فيها كذا شخص):</b> ${same.map((p, i) => `<label style="display:flex;gap:6px;align-items:center;margin-top:6px"><input type="radio" name="vbPick" value="${p.id}"${i === 0 ? ' checked' : ''}> ${e(p.name)}${p.archived ? ' (مؤرشفة)' : ''}</label>`).join('')}
      <div class="row" style="margin-top:10px"><button class="btn pri" id="vbLink" type="button">اربط الشخص بالدفعة</button><button class="btn" id="vbOwn" type="button">لأ، هات البيانات للشخص ده بس</button></div></div>`;
    out.querySelector('#vbLink').onclick = () => { const c = out.querySelector('input[name=vbPick]:checked'); out.innerHTML = ''; onLink(c.value, (same.find((p) => String(p.id) === c.value) || {}).name); };
    out.querySelector('#vbOwn').onclick = () => { out.innerHTML = ''; onFetch(); };
  }
  async function pageProfileEdit(pid) {
    const isNew = pid === 'new';
    const [r, tp] = await Promise.all([api('GET', '/profiles'), api('GET', '/batch-templates').catch(() => ({ templates: [] }))]);
    const p = isNew ? null : r.profiles.find((x) => String(x.id) === String(pid));
    if (!isNew && !p) { view.innerHTML = '<div class="card issues">الدفعة مش موجودة.</div>'; return; }
    const tpls = tp.templates || [];
    const d0 = (p && p.data) || {};
    view.innerHTML = `<div class="page-head"><div><h1>${p ? 'تعديل: ' + e(p.name) : 'دفعة جديدة'}</h1><div class="sub"><a href="#/profiles">كل الدفعات</a>${p && p.archived ? ' — <b>مؤرشفة</b>' : ''}</div></div></div>
      <div class="card"><div class="row"><label class="f" style="min-width:280px;flex:1">اسم الدفعة<input id="pname" value="${e(p ? p.name : '')}" placeholder="مثلاً: الشركة الوطنية — سويس"></label>
        ${isNew && tpls.length ? `<label class="f" style="min-width:240px">ابدأ من نموذج<select id="ptpl"><option value="">— فاضي —</option>${tpls.map((t) => `<option value="${e(t.id)}"${t.isDefault ? ' selected' : ''}>${e(t.name)}</option>`).join('')}</select></label>` : ''}
        <label style="display:flex;gap:6px;align-items:center;align-self:end;padding-bottom:9px"><input type="checkbox" id="pdef"${p && p.isDefault ? ' checked' : ''}> الدفعة الافتراضية للأشخاص الجداد</label></div></div>
      <div id="peditor">${profileTabsHtml(d0, { lookup: true })}</div>
      <div class="row actions"><button class="btn pri" id="psave">حفظ</button><a class="btn" href="#/profiles" style="text-decoration:none">رجوع</a>
        ${p && can('profiles.edit') ? `<button class="btn" id="parch" style="margin-inline-start:auto">${p.archived ? 'إلغاء الأرشفة' : 'أرشفة الدفعة'}</button>` : ''}${p && can('users.manage') ? '<button class="btn danger" id="pdel">حذف</button>' : ''}</div>`;
    wireTabs(view);
    const ed = $('#peditor');
    const applyTpl = (t) => { if (!t) return; for (const [k, v] of Object.entries(t.data || {})) { const el = ed.querySelector(`[data-k="${k}"]`); if (!el || v === '' || v === undefined) continue; if (el.tagName === 'SELECT' && ![...el.options].some((o) => o.value === String(v))) continue; el.value = v; } };
    if (isNew && $('#ptpl')) { const sel = $('#ptpl'); if (sel.value) applyTpl(tpls.find((t) => t.id === sel.value)); sel.onchange = () => { if (sel.value) { applyTpl(tpls.find((t) => t.id === sel.value)); toast('اتعبّت بيانات النموذج: كمّل الباقي', 'ok'); } }; }
    const startLookup = (mode) => visaLookupStart(ed, $('#pname').value, mode);
    if ($('#visaLookup')) $('#visaLookup').onclick = () => startLookup('');
    $('#psave').onclick = async () => {
      try {
        const body = { name: $('#pname').value, data: collect(ed), isDefault: $('#pdef').checked };
        if (p) { await api('PUT', `/profiles/${p.id}`, body); toast('اتحفظت الدفعة', 'ok'); pageProfileEdit(pid); }
        else { const x = await api('POST', '/profiles', body); toast('اتعملت الدفعة', 'ok'); location.hash = '#/profiles/' + x.id; }
      } catch (er) { fail(er); }
    };
    if (p && $('#parch')) $('#parch').onclick = async () => { try { await api('PUT', `/profiles/${p.id}/archive`, { archived: !p.archived }); toast(p.archived ? 'اتلغت الأرشفة' : 'اتأرشفت', 'ok'); location.hash = '#/profiles'; } catch (er) { fail(er); } };
    if (p && $('#pdel')) $('#pdel').onclick = async () => { if (!confirm('تحذف الدفعة؟')) return; try { await api('DELETE', `/profiles/${p.id}`); location.hash = '#/profiles'; } catch (er) { fail(er); } };
  }

  async function pageExtension() {
    const v = await api('GET', '/extension-version').catch(() => ({}));
    view.innerHTML = `<h1>إضافة Chrome</h1><div class="card"><p>الإضافة بتملا فورم «طلب تأشيرة» في منصة التأشيرات من بيانات الشخص (والصورة الشخصية). الكابتشا والإقرارات وزرار «حفظ» بتتم بإيدك. مفيش بيانات بتتبعت لأي سيرفر تالت: كله بين تبويب النظام وتبويب المنصة.</p>
      <a class="btn pri" href="/api/extension.zip" style="text-decoration:none">تحميل الإضافة${v.version ? ' (' + e(v.version) + ')' : ''}</a> <span id="extNow" class="pill"></span></div>
      <div class="card"><h2>التسطيب (مرة واحدة على كل كمبيوتر)</h2><ol class="steps">
        <li>فك الملف (كليك يمين ← Extract All). هيطلع فولدر <b>nesr-visa-apply-extension</b>. حطه في مكان مش هتمسحه (مثلاً Documents).</li>
        <li>افتح Chrome واكتب <b dir="ltr">chrome://extensions</b> وادوس Enter.</li>
        <li>فعّل <b>وضع المطور (Developer mode)</b> (فوق على اليمين).</li>
        <li>دوس <b>تحميل إضافة غير مضغوطة (Load unpacked)</b> واختار الفولدر.</li>
        <li>ارجع هنا واعمل تحديث للصفحة (F5). لازم تلاقي فوق «الإضافة شغّالة».</li></ol></div>
      <div class="card"><h2>الاستخدام</h2><ol class="steps">
        <li>ادخل منصة التأشيرات بحسابك (الإضافة مبتخزّنش أي كلمة سر).</li>
        <li>من «الأشخاص» دوس <b>الإجراءات</b> على الشخص ← <b>عمل إنجاز</b>.</li>
        <li>هيفتح فورم «طلب تأشيرة» ويتملي. راجع الخانات اللي حواليها إطار برتقالي.</li>
        <li>علّم على الإقرارات، اكتب رمز الصورة، ودوس <b>حفظ</b>.</li>
        <li>رقم الطلب بيرجع للنظام لوحده. لو ما رجعش، سجّله من صفحة الشخص.</li></ol></div>`;
    ping(); setTimeout(() => { const n = $('#extNow'); if (n) { n.className = 'pill ' + (extReady ? 'ok' : 'warn'); n.textContent = extReady ? 'شغّالة على المتصفح ده' : 'مش متركّبة على المتصفح ده'; } }, 800);
  }

  /* ===== التوجيه ===== */
  const can = (perm) => !!(me && me.perms && me.perms.includes(perm));
  /* القايمة الجانبية (زي نظام الجوازات): أقسام بتتفتح وتتقفل، وكل عنصر بصلاحيته، وبحث عن شاشة */
  const NAV = [
    ['home', 'الرئيسية', '#/', null, []],
    ['users', 'الأشخاص', null, null, [['#/people', 'كل الأشخاص', 'people.view'], ['#/bulk', 'رفع جماعي (صور جوازات)', 'people.edit']]],
    ['layers', 'التأشيرات', null, null, [['#/profiles', 'دفعات التأشيرات', 'people.view'], ['#/templates', 'ضبط النموذج', 'profiles.edit']]],
    ['wallet', 'الخزينة', null, null, [['#/treasury', 'المحافظ', 'payments.view'], ['#/treasury/log', 'سجل المعاملات', 'payments.view'], ['#/treasury/dues', 'مستحقات العملاء', 'payments.view']]],
    ['chart', 'المتابعة', null, null, [['#/reports', 'التقارير', 'stats.view'], ['#/activity', 'سجل النشاط', 'activity.view']]],
    ['shield', 'الإدارة', null, null, [['#/users', 'المستخدمين والصلاحيات', 'users.manage'], ['#/settings', 'الإعدادات', 'users.manage'], ['#/gemini', 'مفاتيح قراءة الجواز (Gemini)', 'users.manage'], ['#/extension', 'إضافة Chrome', null]]]
  ];
  const navOpen = (() => { try { return JSON.parse(localStorage.getItem('navOpen') || '{}'); } catch (x) { return {}; } })();
  const isOn = (href, h) => (href === '#/' ? (h === '#/' || h === '') : href === '#/treasury' ? (h === '#/treasury') : h === href || h.startsWith(href + '/') || h.startsWith(href + '?'));
  const drawNav = (h) => {
    const I = NA.icon; const q = (($('#navQ') || {}).value || '').trim();
    $('#nav').innerHTML = NAV.map(([ic, label, href, perm, kids], gi) => {
      if (href) return (!perm || can(perm)) && (!q || label.includes(q)) ? `<a href="${href}" class="nv${isOn(href, h) ? ' on' : ''}">${I(ic)}<span>${e(label)}</span></a>` : '';
      const vis = kids.filter((k) => !k[2] || can(k[2])).filter((k) => !q || k[1].includes(q) || label.includes(q)); if (!vis.length) return '';
      const active = vis.some((k) => isOn(k[0], h)); const open = q || active || navOpen[gi];
      return `<div class="ng${open ? ' open' : ''}${active ? ' act' : ''}" data-g="${gi}"><button type="button" class="nv nh">${I(ic)}<span>${e(label)}</span><i class="chev">${I('chevron', 14)}</i></button><div class="nk">${vis.map((k) => `<a href="${k[0]}" class="${isOn(k[0], h) ? 'on' : ''}">${e(k[1])}</a>`).join('')}</div></div>`;
    }).join('');
    $('#nav').querySelectorAll('.nh').forEach((b) => { b.onclick = () => { const g = b.closest('.ng'); g.classList.toggle('open'); navOpen[g.dataset.g] = g.classList.contains('open'); try { localStorage.setItem('navOpen', JSON.stringify(navOpen)); } catch (x) { /* مش مهم */ } }; });
  };
  /* أيقونة لكل صفحة في عنوانها (زي نظام الجوازات) */
  const HEAD_IC = [['#/people/', 'user'], ['#/people', 'users'], ['#/bulk', 'upload'], ['#/profiles', 'layers'], ['#/templates', 'template'], ['#/treasury', 'wallet'], ['#/accounts', 'wallet'], ['#/reports', 'chart'], ['#/activity', 'activity'], ['#/users', 'shield'], ['#/settings', 'settings'], ['#/extension', 'puzzle']];
  const decorateHead = (h) => {
    const ph = view.querySelector('.page-head'); if (ph && !ph.querySelector('.ph-ic')) { const ic = (HEAD_IC.find(([p]) => h.startsWith(p)) || [0, 'home'])[1]; const h1 = ph.querySelector('h1'); if (h1) { const wrap = h1.parentElement; const sp = document.createElement('span'); sp.className = 'ph-ic'; sp.innerHTML = NA.icon(ic, 22); wrap.parentElement === ph ? ph.insertBefore(sp, wrap) : wrap.insertBefore(sp, h1); } ph.classList.add('card-head'); }
    if (!ph) { const h1 = view.querySelector(':scope > h1'); if (h1) { const d2 = document.createElement('div'); d2.className = 'page-head card-head'; d2.innerHTML = `<span class="ph-ic">${NA.icon((HEAD_IC.find(([p]) => h.startsWith(p)) || [0, 'home'])[1], 22)}</span><div></div>`; h1.replaceWith(d2); d2.lastChild.appendChild(h1); } }
  };
  async function render() {
    document.querySelectorAll(".modal-bg").forEach((x) => x.remove());
    const h = location.hash || '#/';
    if (!me) { try { me = (await api('GET', '/me')).user; } catch (er) { /* مش داخل */ } }
    if (!me) return pageLogin();
    if (!meta) meta = await api('GET', '/meta');
    NA.applyLook(meta.look);
    document.body.classList.add('app'); { const rl = { admin: 'مدير', manager: 'مشرف', staff: 'موظف', viewer: 'مشاهد', custom: 'صلاحيات مخصّصة' }; const wr = $('#whoRole'); if (wr) wr.textContent = rl[me.role] || ''; } $('#top').hidden = false; $('#whoName').textContent = me.name; $('#whoAv').textContent = String(me.name || '?').trim().charAt(0);
    $('#brandName').textContent = meta.brand || 'إنجاز'; $('#brandTag').textContent = 'نظام إدارة التأشيرات'; document.title = (meta.brand || 'إنجاز') + ' — نظام إدارة التأشيرات';
    drawNav(h); setExt(); ping(); if (!waitTick.loaded) { waitTick.loaded = 1; loadWaits(); }
    try {
      let m;
      if ((m = h.match(/^#\/people\/(new|\d+)$/))) await pagePerson(m[1]);
      else if (h.startsWith('#/people')) await NA.pages.people();
      else if (h.startsWith('#/bulk')) await pageBulk();
      else if (h.startsWith('#/reports')) await pageReports();
      else if (h.startsWith('#/activity')) await pageActivity();
      else if ((m = h.match(/^#\/profiles\/(new|\d+)$/))) await pageProfileEdit(m[1]);
      else if (h.startsWith('#/profiles')) await pageProfiles();
      else if (h.startsWith('#/templates')) await NA.pages.templates();
      else if (h.startsWith('#/treasury')) await NA.pages.treasury((h.split('/')[2] || 'wallets').split('?')[0]);
      else if (h.startsWith('#/accounts')) { location.hash = '#/treasury/dues'; return; }
      else if (h.startsWith('#/settings')) await NA.pages.settings();
      else if (h.startsWith('#/gemini')) { view.innerHTML = '<div id="gemBox"></div>'; NA.geminiCard($('#gemBox')); }
      else if (h.startsWith('#/users')) await NA.pages.users();
      else if (h.startsWith('#/extension')) await pageExtension();
      else if (h === '#/login') { location.hash = '#/'; }
      else await NA.pages.dashboard();
      decorateHead(h);
    } catch (er) { if (er.status !== 401) view.innerHTML = `<div class="card issues">${e(er.message)}</div>`; }
  }
  /* بنشارك الأدوات مع ملفات الصفحات (pages-*.js) */
  /* ممثلية القاهرة (302) ← خطاب القاهرة، أي ممثلية تانية ← خطاب السويس، مش متحدّدة ← الاتنين */
  NA.letterKindsFor = (emb) => (String(emb || '') === '302' ? ['cairo'] : String(emb || '') ? ['suez'] : ['suez', 'cairo']);
  Object.assign(NA, { api, e, $, view, toast, fail, STATUS, can, ping, fillRequest, wafidRequest, labRequest, letterDownload, wafidResult, stageDots, fmtDate });
  Object.defineProperties(NA, { me: { get: () => me, configurable: true }, meta: { get: () => meta, configurable: true }, extReady: { get: () => extReady, configurable: true }, extVersion: { get: () => extVersion, configurable: true } });
  /* أزرار القايمة: رجوع/عودة، بحث عن شاشة، تصغير القايمة */
  NA.applyLook((() => { try { return JSON.parse(localStorage.getItem('look') || '{}'); } catch (e) { return {}; } })());
  $('#navBack').innerHTML = NA.icon('back', 16) + ' رجوع'; $('#navFwd').innerHTML = 'عودة ' + NA.icon('fwd', 16); $('#sbCol').innerHTML = NA.icon('collapse', 16);
  $('#navBack').onclick = () => history.back(); $('#navFwd').onclick = () => history.forward();
  $('#navQ').oninput = () => drawNav(location.hash || '#/');
  try { if (localStorage.getItem('sbMini') === '1') document.body.classList.add('sb-mini'); } catch (x) { /* مش مهم */ }
  $('#sbCol').onclick = () => { document.body.classList.toggle('sb-mini'); try { localStorage.setItem('sbMini', document.body.classList.contains('sb-mini') ? '1' : '0'); } catch (x) { /* مش مهم */ } };
  $('#logoutBtn').innerHTML = NA.icon('logout', 16); $('#logoutBtn').onclick = async () => { await api('POST', '/logout').catch(() => {}); me = null; location.hash = '#/login'; render(); };
  window.addEventListener('hashchange', render);
  render();
})();
