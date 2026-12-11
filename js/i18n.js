/* CADIQQ - Song ngữ Việt / Anh.
   Mã nguồn viết bằng tiếng Việt; khi chọn tiếng Anh, mọi chữ hiển thị (DOM, lời nhắc, thông báo,
   chữ vẽ trên canvas) được dịch qua từ điển CAD.LANG_EN. Khoá từ điển là câu tiếng Việt;
   "{}" là chỗ giá trị thay đổi (số, tên…), bản dịch dùng "{}" theo thứ tự hoặc "{0}", "{1}"… để đổi chỗ. */
(function (CAD) {
  'use strict';
  const KEY = 'cadiqq.lang';
  const store = (() => { try { return globalThis.localStorage || null; } catch (e) { return null; } })();
  let lang = 'vi'; try { lang = (store && store.getItem(KEY)) || 'vi'; } catch (e) { /* không có bộ nhớ */ }
  if (lang !== 'en' && lang !== 'vi') lang = 'vi';

  let exact = null, patterns = null, builtFrom = null, builtSize = -1;
  const stripColon = (s) => s.replace(/\s*:$/, '');
  const reEsc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  function build() {
    exact = new Map(); patterns = [];
    const D = CAD.LANG_EN || {}; builtFrom = CAD.LANG_EN; builtSize = Object.keys(D).length;
    for (const [vi, en] of Object.entries(D)) {
      const k = vi.trim(), v = en.trim();
      if (k.includes('{}')) {
        for (const [kk, vv] of [[k, v], [stripColon(k), stripColon(v)]]) {
          if (patterns.some((p) => p.k === kk)) continue;
          const re = new RegExp('^' + kk.split('{}').map(reEsc).join('([\\s\\S]*?)') + '$');
          patterns.push({ k: kk, re, en: vv });
        }
      } else {
        exact.set(k, v);
        const c = stripColon(k); if (c !== k && !exact.has(c)) exact.set(c, stripColon(v));
      }
    }
    patterns.sort((a, b) => b.k.length - a.k.length);
  }
  const fill = (tpl, vals) => { let n = 0; return tpl.replace(/\{(\d*)\}/g, (_, i) => { const v = vals[i === '' ? n++ : +i]; return v == null ? '' : v; }); };

  function core(s, depth) {
    const hit = exact.get(s); if (hit != null) return hit;
    if (depth > 3) return null;
    for (const p of patterns) {
      const m = p.re.exec(s); if (!m) continue;
      return fill(p.en, m.slice(1).map((v) => trans(v, depth + 1)));
    }
    return null;
  }
  /** Dịch một chuỗi (giữ khoảng trắng đầu/cuối, dịch từng dòng) */
  function trans(s, depth = 0) {
    if (s == null) return s; s = String(s);
    if (!/[^\s\d.,:;+\-–—×°%()[\]<>/=@*#]/.test(s)) return s;
    if (s.includes('\n')) return s.split('\n').map((l) => trans(l, depth)).join('\n');
    const m = /^(\s*)([\s\S]*?)(\s*)$/.exec(s); const body = m[2]; if (!body) return s;
    let r = core(body, depth);
    if (r == null && /:$/.test(body)) { const r2 = core(stripColon(body), depth); if (r2 != null) r = r2 + ':'; }
    return r == null ? s : m[1] + r + m[3];
  }
  function t(s) {
    if (lang === 'vi' || s == null) return s;
    if (!exact || builtFrom !== CAD.LANG_EN) build();
    return trans(s);
  }

  /* ---------- Dịch DOM tự động ---------- */
  const ATTRS = ['title', 'placeholder', 'aria-label'];
  const origText = new WeakMap(), doneText = new WeakMap();
  const origAttr = new WeakMap(), doneAttr = new WeakMap();
  const skip = (el) => { for (let e = el; e; e = e.parentElement) { const tg = e.tagName; if (tg === 'SCRIPT' || tg === 'STYLE' || tg === 'TEXTAREA' || (e.hasAttribute && e.hasAttribute('data-noi18n'))) return true; } return false; };
  function doText(n) {
    if (!n.data || skip(n.parentElement)) return;
    if (doneText.get(n) !== n.data) origText.set(n, n.data); // nội dung mới do chương trình đặt
    const o = origText.get(n); const v = lang === 'en' ? t(o) : o;
    doneText.set(n, v); if (n.data !== v) n.data = v;
  }
  function doAttr(el, a) {
    if (!el.hasAttribute(a) || skip(el)) return;
    let o = origAttr.get(el); if (!o) origAttr.set(el, (o = {}));
    let d = doneAttr.get(el); if (!d) doneAttr.set(el, (d = {}));
    const cur = el.getAttribute(a); if (d[a] !== cur) o[a] = cur;
    const v = lang === 'en' ? t(o[a]) : o[a]; d[a] = v; if (cur !== v) el.setAttribute(a, v);
  }
  function walk(root) {
    if (!root) return;
    if (root.nodeType === 3) { doText(root); return; }
    if (root.nodeType !== 1 && root.nodeType !== 9 && root.nodeType !== 11) return;
    if (root.nodeType === 1) { if (skip(root)) return; ATTRS.forEach((a) => doAttr(root, a)); }
    const tw = document.createTreeWalker(root, 5 /* ELEMENT|TEXT */);
    for (let n = tw.nextNode(); n; n = tw.nextNode()) { if (n.nodeType === 3) doText(n); else ATTRS.forEach((a) => doAttr(n, a)); }
  }
  let observer = null;
  function observe() {
    if (observer || typeof MutationObserver === 'undefined' || !document.body) return;
    observer = new MutationObserver((list) => {
      for (const m of list) {
        if (m.type === 'childList') m.addedNodes.forEach(walk);
        else if (m.type === 'characterData') doText(m.target);
        else if (m.type === 'attributes') doAttr(m.target, m.attributeName);
      }
    });
    observer.observe(document.body, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ATTRS });
    walk(document.body);
  }

  const listeners = [];
  function setLang(l) {
    l = l === 'en' ? 'en' : 'vi'; if (l === lang) return;
    lang = l; if (store) try { store.setItem(KEY, l); } catch (e) { /* bỏ qua */ }
    if (typeof document !== 'undefined' && document.body) { document.documentElement.lang = l; walk(document.body); }
    listeners.forEach((f) => { try { f(l); } catch (e) { console.error(e); } });
  }

  CAD.I18N = { t, setLang, get lang() { return lang; }, onChange: (f) => listeners.push(f), observe, walk, rebuild: () => { exact = null; } };
  CAD.t = t;
  if (typeof document !== 'undefined') {
    document.documentElement.lang = lang;
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', observe); else setTimeout(observe, 0);
  }
})(globalThis.CAD = globalThis.CAD || {});
