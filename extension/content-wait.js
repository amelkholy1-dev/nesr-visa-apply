'use strict';
/* «انتظار الموقع» في وافد والمعمل (طلب أحمد 07-12):
   الموقع ممكن يقفل الشخص نص ساعة لو كود التأكيد اتأخر أو الصفحة هنّجت. ده قفل من الموقع نفسه (زي الكابتشا) ومش بنتخطّاه.
   اللي بنعمله:
   1) لو ظهرت رسالة انتظار (أو دسّت «⏳ الموقع قفلني») بنسجّل الوقت في النظام، والنظام بيعدّ وبينبّه بصوت.
   2) لما الوقت يخلص النظام بيفتح الصفحة ويملاها لوحده.
   3) لو فيه طابور، الإضافة بتفتح الشخص اللي بعده وإنت مستني.
   4) زرار «إرسال الكود» مبيتداسش مرتين ورا بعض خلال دقيقتين (عشان الموقع ميقفلكش). */
(function () {
  if (window.__nesrWait) return; window.__nesrWait = 1;
  const send = (msg) => new Promise((res) => { try { chrome.runtime.sendMessage(msg, (r) => res(r || {})); } catch (e) { res({}); } });
  const esc = (v) => String(v == null ? '' : v).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const shown = (x) => !!(x && (x.offsetParent || x.getClientRects().length)) && getComputedStyle(x).visibility !== 'hidden';
  const norm = (t) => String(t || '').replace(/\s+/g, ' ').trim();
  const OTP_GAP = 120; /* ثانية بين طلبين للكود */

  /* رسالة انتظار من الموقع (عربي/إنجليزي) */
  const WAIT_RE = /(حاول|المحاولة)[^.]{0,25}(بعد|لاحق)|بعد\s*\d+\s*(دقيقة|دقائق|ساعة|ساعات)|انتظر\s*\d+|تم\s*(إيقاف|ايقاف|حظر|قفل)|try\s*again\s*(in|after|later)|please\s*wait\s*\d+|wait\s*\d+\s*min|too\s*many\s*(attempts|requests|tries)|temporarily\s*(locked|blocked|suspended)|locked\s*for/i;
  const minutesOf = (t) => {
    let m = /(\d+)\s*(دقيقة|دقائق|min)/i.exec(t); if (m) return Math.min(180, Math.max(1, +m[1]));
    m = /(\d+)\s*(ساعة|ساعات|hour)/i.exec(t); if (m) return Math.min(180, +m[1] * 60);
    if (/نص\s*ساعة|نصف\s*ساعة|half\s*an\s*hour/i.test(t)) return 30;
    return 30;
  };
  const ALERTS = '.ui.message, .alert, .errorlist, .messages, [role="alert"], .t-Alert, #APEX_ERROR_MESSAGE, .a-Notification, .toast, .swal2-popup, .modal.in, .modal.show, .ui.modal.visible, .t-Dialog, .ui-dialog-content';

  function note(html, kind) {
    let b = document.getElementById('nesr-wait-note'); if (!b) { b = document.createElement('div'); b.id = 'nesr-wait-note'; document.body.appendChild(b); }
    b.setAttribute('dir', 'rtl');
    b.style.cssText = 'position:fixed;z-index:2147483647;right:12px;top:12px;max-width:min(92vw,420px);padding:10px 14px;border-radius:12px;font:600 13px Tahoma,Arial,sans-serif;color:#fff;box-shadow:0 6px 20px rgba(0,0,0,.3);background:' + (kind === 'warn' ? '#a65c00' : kind === 'ok' ? '#0f7b43' : '#1d4486');
    b.innerHTML = html; return b;
  }

  (async function run() {
    let ctx = null; for (let k = 0; k < 6 && !ctx; k++) { ({ ctx } = await send({ kind: 'get-wait-ctx' })); if (!ctx) await new Promise((r) => setTimeout(r, 500)); }
    if (!ctx) return; /* التبويب ده مش مفتوح من النظام */
    const label = ctx.service === 'lab' ? 'المعمل' : 'وافد';
    let registered = false;

    async function register(min, auto, text) {
      if (registered) return; registered = true;
      const r = await send({ kind: 'wait-start', minutes: min });
      const until = new Date(Date.now() + min * 60e3).toLocaleTimeString('ar-EG', { hour: '2-digit', minute: '2-digit' });
      const n = note('<div><b>⏳ ' + esc(label) + ' قفل ' + esc(ctx.name || 'الشخص') + ' ' + min + ' دقيقة (لحد ' + until + ')</b></div>' +
        (auto && text ? '<div style="font-weight:400;margin-top:4px">رسالة الموقع: «' + esc(text.slice(0, 120)) + '»</div>' : '') +
        '<div style="margin-top:6px">النظام هيعدّ وينبّهك بصوت، وأول ما الوقت يخلص هيفتح الصفحة ويملاها لوحده.' + (r && r.next ? ' وبنفتح الشخص اللي بعده دلوقتي.' : '') + '</div>' +
        (r && r.ok === false ? '<div style="margin-top:4px">⚠️ ' + esc(r.error || 'صفحة النظام مش مفتوحة: افتحها عشان التنبيه يشتغل') + '</div>' : '') +
        '<div style="margin-top:8px"><button id="nesr-wait-undo" style="background:#ffffff33;color:#fff;border:0;border-radius:8px;padding:5px 12px;font:700 12px Tahoma;cursor:pointer">مش صح؟ الغي</button></div>', 'warn');
      const u = n.querySelector('#nesr-wait-undo'); if (u) u.onclick = async () => { await send({ kind: 'wait-cancel' }); registered = false; n.remove(); };
    }

    /* زرار يدوي صغير */
    const btn = document.createElement('button'); btn.id = 'nesr-wait-btn'; btn.type = 'button'; btn.textContent = '⏳ الموقع قفلني';
    btn.title = 'لو الموقع طلب منك تستنى (كود التأكيد اتأخر/هنّج): دوس هنا والنظام هينبّهك ويفتح الصفحة لوحده لما الوقت يخلص';
    btn.style.cssText = 'position:fixed;z-index:2147483646;left:12px;top:12px;background:#1d4486;color:#fff;border:0;border-radius:10px;padding:7px 12px;font:700 12px Tahoma,Arial;cursor:pointer;box-shadow:0 3px 10px rgba(0,0,0,.25)';
    btn.onclick = () => {
      const n = note('<div><b>الموقع طالب تستنى قد إيه؟</b></div><div style="margin-top:8px;display:flex;gap:6px;align-items:center"><input id="nesr-wait-min" type="number" min="1" max="180" value="30" style="width:70px;padding:5px;border-radius:6px;border:0;font:700 14px Tahoma"> دقيقة <button id="nesr-wait-go" style="background:#fff;color:#1d4486;border:0;border-radius:8px;padding:5px 12px;font:700 12px Tahoma;cursor:pointer">سجّل</button><button id="nesr-wait-x" style="background:#ffffff33;color:#fff;border:0;border-radius:8px;padding:5px 10px;font:700 12px Tahoma;cursor:pointer">إلغاء</button></div>');
      n.querySelector('#nesr-wait-go').onclick = () => { const m = Math.min(180, Math.max(1, parseInt(n.querySelector('#nesr-wait-min').value, 10) || 30)); registered = false; register(m, false); };
      n.querySelector('#nesr-wait-x').onclick = () => n.remove();
    };
    document.body.appendChild(btn);

    /* بنراقب رسايل الموقع: لو فيها انتظار بنسجّله لوحده */
    const scan = () => {
      if (registered) return;
      const el = [...document.querySelectorAll(ALERTS)].filter(shown).find((x) => WAIT_RE.test(norm(x.textContent)));
      if (el) { const t = norm(el.textContent); register(minutesOf(t), true, t); }
    };
    try { new MutationObserver(() => { clearTimeout(scan.t); scan.t = setTimeout(scan, 400); }).observe(document.body, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ['class', 'style'] }); } catch (e) { /* مش مهم */ }
    setInterval(scan, 3000); scan();

    /* محاولة حجز تانية لنفس الجواز خلال نص ساعة = الموقع بيقفل نص ساعة تانية. بنفتكر آخر «استمرار/تأكيد» لكل جواز (في المعمل)
       ولو صفحة جديدة لنفس الجواز اتداس فيها «تأكيد» قبل ما النص ساعة تخلص بننبّهك الأول (وإنت اللي بتقرر) */
    if (ctx.service === 'lab') {
      const pass = () => String((document.getElementById('P2_PASSPORT_NUMBER') || {}).value || '').toUpperCase().replace(/\s+/g, '');
      const k = (p) => 'nesr_lab_try_' + p; let started = false; let allowOnce = false;
      document.addEventListener('click', (ev) => {
        const b = ev.target && ev.target.closest && ev.target.closest('button, a, [role="button"], input[type="button"], input[type="submit"]'); if (!b) return;
        const t = norm(b.textContent || b.value || ''); const p = pass(); if (!p) return;
        if (t === 'استمرار') { started = true; try { localStorage.setItem(k(p), String(Date.now())); } catch (e) { /* مش مهم */ } return; }
        if (t !== 'تأكيد' || started || allowOnce) return;
        let last = 0; try { last = +localStorage.getItem(k(p)) || 0; } catch (e) { /* مش مهم */ }
        const mins = Math.round((Date.now() - last) / 60000);
        if (!last || mins >= 30) return;
        ev.preventDefault(); ev.stopImmediatePropagation();
        const n = note('<b>✋ الجواز ده (' + esc(p) + ') اتعمله محاولة حجز من ' + mins + ' دقيقة</b><div style="margin-top:4px">لو المحاولة الأولى لسه معلّقة (الكود ما وصلش/الصفحة هنّجت)، محاولة جديدة دلوقتي غالباً هتخلّي الموقع يقفل نص ساعة. الأحسن تستنى ' + (30 - mins) + ' دقيقة، والنظام هينبّهك. لو متأكد إن الأولى فشلت خالص دوس «حاول برضه».</div>' +
          '<div style="margin-top:8px"><button id="nesr-try-anyway" style="background:#fff;color:#a65c00;border:0;border-radius:8px;padding:5px 12px;font:700 12px Tahoma;cursor:pointer">حاول برضه</button> <button id="nesr-try-wait" style="background:#ffffff33;color:#fff;border:0;border-radius:8px;padding:5px 12px;font:700 12px Tahoma;cursor:pointer">استنى ونبّهني</button></div>', 'warn');
        n.querySelector('#nesr-try-anyway').onclick = () => { allowOnce = true; n.remove(); b.click(); };
        n.querySelector('#nesr-try-wait').onclick = () => { registered = false; register(30 - mins, false); };
      }, true);
    }

    /* «إرسال الكود»: مرة واحدة كل دقيقتين (الطلب المتكرر هو اللي بيقفل الموقع) */
    const OTP_RE = /((إ|ا)رسال|(إ|ا)عادة\s*(إ|ا)رسال|طلب)\s*(رمز|الرمز|كود|الكود)|send\s*(otp|code|verification)|resend|get\s*otp|request\s*(otp|code)/i;
    const key = 'nesr_otp_' + location.host;
    document.addEventListener('click', (ev) => {
      const b = ev.target && ev.target.closest && ev.target.closest('button, a, input[type="button"], input[type="submit"], [role="button"]'); if (!b) return;
      const t = norm(b.textContent || b.value || b.getAttribute('aria-label') || ''); if (!OTP_RE.test(t) || t.length > 60) return;
      let last = 0; try { last = +sessionStorage.getItem(key) || 0; } catch (e) { /* مش مهم */ }
      const ago = Math.round((Date.now() - last) / 1000);
      if (last && ago < OTP_GAP) {
        ev.preventDefault(); ev.stopImmediatePropagation();
        note('<b>✋ الكود اتطلب من ' + ago + ' ثانية</b><div style="margin-top:4px">استنى لحد ما يوصل (بص على الرسايل والإيميل). تقدر تطلبه تاني بعد ' + (OTP_GAP - ago) + ' ثانية. الطلب المتكرر هو اللي بيخلّي الموقع يقفلك نص ساعة.</div>', 'warn');
        return;
      }
      try { sessionStorage.setItem(key, String(Date.now())); } catch (e) { /* مش مهم */ }
      note('<b>📩 الكود اتطلب</b><div style="margin-top:4px">استنى دقيقتين على الأقل قبل ما تطلبه تاني، عشان الموقع ميقفلكش.</div>', 'ok');
    }, true);
  })();
})();
