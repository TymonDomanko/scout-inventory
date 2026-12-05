(function () {
  'use strict';
  const L = window.ScoutLogic;
  const PREFS = 'scoutInv.prefs';
  const $ = s => document.querySelector(s);
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const todayStr = () => L.toISO(new Date());
  const fd = s => s ? L.parse(s).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' }) : '';

  let S = null, version = 0, me = null, groupName = '', needsSetup = false, authMode = '', admData = null, busy = false;
  const prefs = Object.assign({ soonDays: 7, notify: false }, JSON.parse(localStorage.getItem(PREFS) || '{}'));
  const savePrefs = () => localStorage.setItem(PREFS, JSON.stringify(prefs));
  const can = () => me && me.role !== 'viewer';
  const isAdmin = () => me && me.role === 'admin';
  async function api(path, body) {
    const opt = body === undefined ? {} : { method: 'POST', headers: { 'content-type': 'application/json', 'x-requested-with': 'scout' }, body: JSON.stringify(body) };
    if (body === undefined) opt.headers = { 'x-requested-with': 'scout' };
    let r;
    try { r = await fetch(path, opt); } catch (e) { return { ok: false, error: 'No connection to the server – check your internet and try again.' }; }
    const j = await r.json().catch(() => ({ ok: false, error: 'Unexpected server response.' }));
    if (r.status === 401 && me && path !== '/api/login') { me = null; S = null; render(); }
    return j;
  }
  // Run an inventory change on the server (same logic.js as here) and adopt the resulting shared state.
  async function call(op, ...args) {
    const r = await api('/api/op', { op, args, today: todayStr() });
    if (r.state) { S = r.state; version = r.version; render(); }
    return r;
  }
  async function refresh() {
    if (!me || busy) return;
    const r = await api('/api/state?since=' + version);
    if (r.ok && r.state) { S = r.state; version = r.version; render(); }
  }
  async function boot() {
    const r = await api('/api/me');
    if (r.ok) { needsSetup = r.needsSetup; groupName = r.group; me = r.user; }
    if (me) { const st = await api('/api/state'); if (st.ok) { S = st.state; version = st.version; } }
    if (!me && /^#join=/.test(location.hash)) authMode = 'join';
    render(); notifyUrgent();
  }
  const now = new Date();
  let view = 'dashboard', cal = { y: now.getFullYear(), m: now.getMonth(), item: '' }, bkTab = 'active', q = '';

  function toast(m) { const t = $('#toast'); t.textContent = m; t.classList.add('show'); clearTimeout(toast.t); toast.t = setTimeout(() => t.classList.remove('show'), 2500); }
  const item = id => S.items.find(i => i.id === id);
  const borrowers = () => [...new Set(S.bookings.map(b => b.borrower))].sort();

  /* ---------- dialog helper ---------- */
  function dialog(html, onSubmit) {
    const d = $('#dlg');
    d.innerHTML = html;
    d.querySelectorAll('[data-close]').forEach(b => b.onclick = e => { e.preventDefault(); d.close(); });
    const f = d.querySelector('form');
    if (f && onSubmit) f.onsubmit = async e => {
      e.preventDefault();
      const btn = f.querySelector('button.pri'); if (btn) btn.disabled = true;
      const r = await onSubmit(Object.fromEntries(new FormData(f)), f);
      if (r && r.error) { d.querySelector('.err').textContent = r.error; if (btn) btn.disabled = false; return; }
      d.close(); render();
    };
    if (!d.open) d.showModal();
  }
  const closeDlg = () => { const d = $('#dlg'); if (d.open) d.close(); };

  /* ---------- views ---------- */
  function alertsNow() { return S ? L.alerts(S, todayStr(), prefs.soonDays) : []; }

  function authView() {
    const join = authMode === 'join', code = join ? decodeURIComponent(location.hash.slice(6)) : '';
    if (needsSetup) return `<div class="card auth"><h2>Set up your group</h2><p class="muted">You're the first person here, so you'll be the admin. You can invite the other leaders afterwards.</p>
      <form data-form="setup"><label>Group name</label><input name="group" placeholder="e.g. 1st Anytown Scouts" required>
      <label>Your name</label><input name="name" autocomplete="username" required><label>Password (8+ characters)</label><input type="password" name="password" autocomplete="new-password" minlength="8" required>
      <div class="err"></div><button class="pri">Create group</button></form></div>`;
    if (join) return `<div class="card auth"><h2>Join ${esc(groupName)}</h2><form data-form="join"><input type="hidden" name="code" value="${esc(code)}">
      <label>Your name</label><input name="name" autocomplete="username" required><label>Choose a password (8+ characters)</label><input type="password" name="password" autocomplete="new-password" minlength="8" required>
      <div class="err"></div><button class="pri">Join</button> <a href="#" data-act="authmode" data-v="">I already have an account</a></form></div>`;
    return `<div class="card auth"><h2>${esc(groupName || 'Scout Inventory')}</h2><form data-form="login"><label>Name</label><input name="name" autocomplete="username" required>
      <label>Password</label><input type="password" name="password" autocomplete="current-password" required><div class="err"></div><button class="pri">Sign in</button></form>
      <p class="small muted">New leader? Ask an admin for an invite link.</p></div>`;
  }
  function render() {
    document.body.classList.toggle('viewer', !!me && me.role === 'viewer');
    $('#who').innerHTML = me ? `<span class="small">${esc(groupName)} · ${esc(me.name)} <span class="tag">${me.role}</span></span>` : '';
    if (!me) { $('#nav').innerHTML = ''; $('#view').innerHTML = authView(); return; }
    if (!S) { $('#nav').innerHTML = ''; $('#view').innerHTML = '<p class="muted">Loading…</p>'; return; }
    const al = alertsNow();
    const urgent = al.filter(a => a.level !== 'info').length;
    const tabs = [['dashboard', 'Dashboard'], ['calendar', 'Calendar'], ['bookings', 'Bookings'], ['items', 'Items'], ['maint', 'Maintenance'], ['settings', 'Settings']];
    $('#nav').innerHTML = tabs.map(([k, n]) => `<button data-act="nav" data-v="${k}" class="${view === k ? 'on' : ''}">${n}${k === 'dashboard' && urgent ? `<span class="badge">${urgent}</span>` : ''}</button>`).join('');
    $('#view').innerHTML = ({ dashboard, calendar, bookings, items, maint, settings }[view])(al);
  }

  function alertHtml(a) {
    const b = a.bookingId && S.bookings.find(x => x.id === a.bookingId);
    let btn = '';
    if (b && a.type === 'bookedSoon' && b.status === 'booked') btn = `<button class="sm pri" data-act="checkout" data-id="${b.id}">Check out</button><button class="sm" data-act="cancel" data-id="${b.id}">Cancel</button>`;
    else if (b && (a.type === 'overdue' || a.type === 'returnSoon')) btn = `<button class="sm pri" data-act="return" data-id="${b.id}">Return</button>`;
    else if (b && a.type === 'missed') btn = `<button class="sm" data-act="checkout" data-id="${b.id}">Check out</button><button class="sm" data-act="cancel" data-id="${b.id}">Cancel</button>`;
    else if (a.type === 'shortfall' && b) btn = `<button class="sm" data-act="cancel" data-id="${b.id}">Cancel booking</button>`;
    else if (a.itemId && (a.type === 'issue' || a.type === 'taskOverdue' || a.type === 'taskDue')) btn = `<button class="sm" data-act="nav" data-v="maint">Maintenance</button>`;
    else if (a.itemId) btn = `<button class="sm" data-act="item" data-id="${a.itemId}">View</button>`;
    return `<div class="alert ${a.level}"><div class="sp"><div class="t">${esc(a.title)}</div><div class="d">${esc(a.detail)}</div></div>${btn}</div>`;
  }

  function dashboard(al) {
    const t = todayStr();
    const units = S.items.reduce((a, i) => a + i.total, 0);
    const out = S.bookings.filter(b => b.status === 'out').reduce((a, b) => a + b.qty - b.returned, 0);
    const maintN = L.maintenanceList(S.items, t, 14).filter(m => m.state !== 'ok').length;
    const groups = [['danger', 'Needs action now'], ['warn', 'Attention'], ['info', 'Coming up']];
    return `<div class="row"><h2 class="sp">${fd(t)}</h2><button class="pri" data-act="newbooking">+ New booking</button></div>
    <div class="grid"><div class="stat"><b>${S.items.length}</b><span>item types</span></div><div class="stat"><b>${units}</b><span>total units</span></div>
    <div class="stat"><b>${out}</b><span>out right now</span></div><div class="stat"><b>${maintN}</b><span>need maintenance</span></div></div>
    ${S.items.length ? '' : `<div class="card">Welcome! Add your first item on the <a href="#" data-act="nav" data-v="items">Items</a> tab, or load example data in <a href="#" data-act="nav" data-v="settings">Settings</a>.</div>`}
    ${groups.map(([lv, name]) => { const xs = al.filter(a => a.level === lv); return xs.length ? `<h3>${name}</h3>${xs.map(alertHtml).join('')}` : ''; }).join('')}
    ${S.items.length && !al.length ? '<div class="card">✅ All clear – nothing overdue, nothing needing repair, nothing booked in the next ' + prefs.soonDays + ' days.</div>' : ''}
    <h3>Recent activity</h3><div class="card small">${S.log.slice(0, 8).map(l => `<div><span class="muted">${fd(l.t)}</span> ${esc(l.msg)}${l.who ? ` <span class="muted">– ${esc(l.who)}</span>` : ''}</div>`).join('') || '<span class="muted">Nothing yet.</span>'}</div>`;
  }

  /* calendar */
  function calendar() {
    const t = todayStr(), first = new Date(cal.y, cal.m, 1);
    const offset = (first.getDay() + 6) % 7;
    const start = new Date(cal.y, cal.m, 1 - offset);
    const maint = L.maintenanceList(S.items, t, 9999).filter(m => m.kind === 'task');
    let cells = '';
    for (let i = 0; i < 42; i++) {
      const d = new Date(start); d.setDate(start.getDate() + i);
      const ds = L.toISO(d);
      if (i >= 35 && d.getMonth() !== cal.m) break;
      const bs = S.bookings.filter(b => b.status !== 'cancelled' && b.start <= ds && b.end >= ds && (!cal.item || b.itemId === cal.item));
      const ms = maint.filter(m => m.due === ds && (!cal.item || m.item.id === cal.item));
      const chips = bs.map(b => {
        const cls = b.status === 'returned' ? 'returned' : b.status === 'out' ? (b.end < t ? 'overdue' : 'out') : 'booked';
        return `<span class="chip ${cls}" title="${esc(b.borrower)}">${b.qty}× ${esc((item(b.itemId) || {}).name)}</span>`;
      }).concat(ms.map(m => `<span class="chip maint">🔧 ${esc(m.item.name)}</span>`));
      cells += `<div class="d ${d.getMonth() !== cal.m ? 'o' : ''} ${ds === t ? 't' : ''}" data-act="day" data-d="${ds}"><div class="n">${d.getDate()}</div>${chips.slice(0, 3).join('')}${chips.length > 3 ? `<span class="chip returned">+${chips.length - 3} more</span>` : ''}</div>`;
    }
    return `<div class="row"><button data-act="calprev">‹</button><h2 class="sp" style="text-align:center">${first.toLocaleDateString('en-GB', { month: 'long', year: 'numeric' })}</h2><button data-act="calnext">›</button><button data-act="caltoday">Today</button></div>
    <div class="row" style="margin:.4rem 0"><select id="calitem" style="max-width:260px"><option value="">All items</option>${S.items.map(i => `<option value="${i.id}" ${cal.item === i.id ? 'selected' : ''}>${esc(i.name)}</option>`).join('')}</select>
    <span class="chip booked">booked</span><span class="chip out">out</span><span class="chip overdue">overdue</span><span class="chip returned">returned</span><span class="chip maint">🔧 maintenance due</span><span class="sp"></span><button class="pri" data-act="newbooking">+ New booking</button></div>
    <div class="cal">${['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map(d => `<div class="h">${d}</div>`).join('')}${cells}</div>`;
  }
  function dayDialog(ds) {
    const t = todayStr();
    const bs = S.bookings.filter(b => b.status !== 'cancelled' && b.start <= ds && b.end >= ds);
    const ms = L.maintenanceList(S.items, t, 9999).filter(m => m.kind === 'task' && m.due === ds);
    dialog(`<h2>${fd(ds)}</h2>${bs.map(bookingCard).join('') || '<p class="muted">No bookings.</p>'}
      ${ms.map(m => `<div class="card">🔧 ${esc(m.item.name)}: ${esc(m.task.name)} due</div>`).join('')}
      <div class="row"><button class="pri" data-act="newbooking" data-d="${ds}">+ Book something</button><span class="sp"></span><button data-close>Close</button></div>`);
  }

  /* bookings */
  function bookingStatus(b) {
    const t = todayStr();
    if (b.status === 'out') return b.end < t ? '<span class="tag red">OVERDUE</span>' : '<span class="tag grn">out</span>';
    if (b.status === 'booked') return b.end < t ? '<span class="tag amb">not collected</span>' : '<span class="tag blu">booked</span>';
    return `<span class="tag">${b.status}</span>`;
  }
  function bookingCard(b) {
    const it = item(b.itemId) || { name: '(deleted)' };
    const left = b.qty - (b.returned || 0);
    const btns = b.status === 'booked' ? `<button class="sm pri" data-act="checkout" data-id="${b.id}">Check out</button><button class="sm" data-act="cancel" data-id="${b.id}">Cancel</button>`
      : b.status === 'out' ? `<button class="sm pri" data-act="return" data-id="${b.id}">Return</button>` : '';
    return `<div class="card row"><div class="sp"><b>${b.qty}× ${esc(it.name)}</b> ${bookingStatus(b)}${b.status === 'out' && b.returned ? ` <span class="tag amb">${left} still out</span>` : ''}
      <div class="small muted">${esc(b.borrower)}${b.purpose ? ' · ' + esc(b.purpose) : ''} · ${fd(b.start)} → ${fd(b.end)}</div></div>${btns}</div>`;
  }
  function bookings() {
    const t = todayStr();
    const f = { active: b => b.status === 'out' || (b.status === 'booked' && b.end >= t),
      overdue: b => (b.status === 'out' && b.end < t) || (b.status === 'booked' && b.end < t),
      past: b => b.status === 'returned' || b.status === 'cancelled' }[bkTab];
    const xs = S.bookings.filter(f).sort((a, b) => bkTab === 'past' ? b.end.localeCompare(a.end) : a.start.localeCompare(b.start));
    return `<div class="row"><h2 class="sp">Bookings</h2><button class="pri" data-act="newbooking">+ New booking</button></div>
    <div class="tabs">${[['active', 'Out & upcoming'], ['overdue', 'Overdue'], ['past', 'History']].map(([k, n]) => `<button data-act="bktab" data-v="${k}" class="${bkTab === k ? 'on' : ''}">${n}</button>`).join('')}</div>
    ${xs.map(bookingCard).join('') || '<p class="muted">Nothing here.</p>'}`;
  }
  function bookingForm(pre) {
    pre = pre || {};
    const t = todayStr();
    if (!S.items.length) return toast('Add an item first.');
    dialog(`<h2>New booking</h2><form>
      <label>Item</label><select name="itemId" id="bk-item">${S.items.map(i => `<option value="${i.id}" ${pre.itemId === i.id ? 'selected' : ''}>${esc(i.name)}${i.code ? ' [' + esc(i.code) + ']' : ''}</option>`).join('')}</select>
      <div class="two"><div><label>From</label><input type="date" name="start" id="bk-start" value="${pre.start || t}" required></div>
      <div><label>Until (returned by)</label><input type="date" name="end" id="bk-end" value="${pre.end || pre.start || t}" required></div></div>
      <div class="two"><div><label>Quantity</label><input type="number" name="qty" id="bk-qty" min="1" value="1"></div>
      <div><label>Who / which section</label><input name="borrower" list="borrowers" placeholder="e.g. Beavers" required></div></div>
      <datalist id="borrowers">${borrowers().map(b => `<option value="${esc(b)}">`).join('')}</datalist>
      <label>Purpose (optional)</label><input name="purpose" placeholder="e.g. Summer camp">
      <div id="bk-av" class="small" style="margin-top:.5rem"></div><div class="err"></div>
      <div class="row"><span class="sp"></span><button type="button" data-close>Cancel</button><button class="pri">Book it</button></div></form>`,
      async d => { const r = await call('createBooking', d); if (r.ok) toast('Booked'); return r; });
    const upd = () => {
      const it = item($('#bk-item').value), s = $('#bk-start').value, e = $('#bk-end').value;
      if (!it || !s || !e || e < s) { $('#bk-av').textContent = ''; return; }
      const av = Math.max(0, L.available(it, S.bookings, s, e, todayStr()));
      $('#bk-av').innerHTML = `<span class="tag ${av ? 'grn' : 'red'}">${av} of ${it.total} available</span> for those dates`;
      $('#bk-qty').max = av || 1;
    };
    ['bk-item', 'bk-start', 'bk-end'].forEach(id => $('#' + id).oninput = upd);
    $('#bk-start').addEventListener('change', () => { if ($('#bk-end').value < $('#bk-start').value) $('#bk-end').value = $('#bk-start').value; upd(); });
    upd();
  }
  function returnForm(id) {
    const b = S.bookings.find(x => x.id === id), it = item(b.itemId), left = b.qty - (b.returned || 0);
    dialog(`<h2>Return ${esc(it.name)}</h2><p class="muted">${esc(b.borrower)} took ${b.qty}${b.returned ? ` · ${left} still out` : ''}</p><form>
      <label>How many are being returned now?</label><input type="number" name="qty" min="1" max="${left}" value="${left}">
      <div class="small muted">Return fewer than ${left} if some are missing – the rest stay marked as out.</div>
      ${it.checklist ? `<h3>Check on return</h3><div class="card small">${it.checklist.split('\n').map(l => `<label style="margin:0;color:inherit"><input type="checkbox"> ${esc(l)}</label>`).join('')}</div>` : ''}
      <h3>Any maintenance issues?</h3><div class="two"><div><label>How many damaged / need repair</label><input type="number" name="dq" min="0" value="0"></div>
      <div><label>What's wrong?</label><input name="dn" placeholder="e.g. torn flysheet, broken pole"></div></div>
      <div class="small muted">Damaged units are taken out of service and added to the maintenance list.</div>
      <div class="err"></div><div class="row"><span class="sp"></span><button type="button" data-close>Cancel</button><button class="pri">Confirm return</button></div></form>`,
      async d => { const r = await call('returnBooking', id, { qty: d.qty, damaged: [{ qty: d.dq, note: d.dn }] });
        if (r.ok) toast(r.flagged ? `Returned – ${r.flagged} added to maintenance list` : 'Returned'); return r; });
  }

  /* items */
  function items() {
    const t = todayStr(), qq = q.toLowerCase();
    const xs = S.items.filter(i => !qq || (i.name + ' ' + i.code + ' ' + i.category + ' ' + i.location).toLowerCase().includes(qq)).sort((a, b) => a.name.localeCompare(b.name));
    return `<div class="row"><h2 class="sp">Items</h2><button class="pri" data-act="additem">+ Add item</button></div>
    <input id="q" placeholder="Search name, code, category, location…" value="${esc(q)}" style="margin-bottom:.5rem">
    ${xs.map(i => { const s = L.stock(i, S.bookings, t), p = n => (n / i.total * 100).toFixed(1) + '%';
      return `<div class="card row" data-act="item" data-id="${i.id}" style="cursor:pointer"><div class="sp"><b>${esc(i.name)}</b> ${i.code ? `<span class="tag">${esc(i.code)}</span>` : ''}${i.category ? ` <span class="muted small">${esc(i.category)}</span>` : ''}
        <div class="small muted">${s.inStore} in store · ${s.out} out · ${s.oos} need repair · ${s.reserved} reserved${i.location ? ' · 📍 ' + esc(i.location) : ''}</div></div>
        <div style="width:160px"><div class="bar"><i class="b-in" style="width:${p(s.inStore)}"></i><i class="b-out" style="width:${p(s.out)}"></i><i class="b-bad" style="width:${p(s.oos)}"></i></div><div class="small muted" style="text-align:right">of ${i.total}</div></div></div>`; }).join('') || '<p class="muted">No items.</p>'}
    <div class="small muted"><span class="tag grn">green</span> in store · <span class="tag blu">blue</span> out · <span class="tag red">red</span> needs repair</div>`;
  }
  function itemForm(id) {
    const i = id ? item(id) : {};
    dialog(`<h2>${id ? 'Edit item' : 'Add item'}</h2><form>
      <label>Name (this is how it's tracked)</label><input name="name" value="${esc(i.name)}" required>
      <div class="two"><div><label>Code (optional)</label><input name="code" value="${esc(i.code)}" placeholder="e.g. TNT-01"></div>
      <div><label>Quantity owned</label><input type="number" name="total" min="1" value="${i.total || 1}"></div></div>
      <div class="two"><div><label>Category</label><input name="category" value="${esc(i.category)}" placeholder="Camping, Cooking…"></div>
      <div><label>Stored at</label><input name="location" value="${esc(i.location)}" placeholder="Shelf / cupboard"></div></div>
      <label>Warn me when fewer than this many are in store (optional)</label><input type="number" name="minLevel" min="0" value="${i.minLevel || 0}">
      <label>Return checklist (one check per line, shown when returned)</label><textarea name="checklist" rows="3" placeholder="All pegs present&#10;No tears or holes&#10;Clean and dry">${esc(i.checklist)}</textarea>
      <label>Notes</label><textarea name="notes" rows="2">${esc(i.notes)}</textarea>
      <div class="err"></div><div class="row">${id ? '<button type="button" class="dng" id="delitem">Delete</button>' : ''}<span class="sp"></span><button type="button" data-close>Cancel</button><button class="pri">Save</button></div></form>`,
      async d => { d.id = id; const r = await call('saveItem', d); if (r.ok) toast('Saved'); return r; });
    const del = $('#delitem');
    if (del) del.onclick = async () => { if (!confirm('Delete this item and its booking history?')) return; const r = await call('deleteItem', id); if (r.ok) closeDlg(); else $('#dlg .err').textContent = r.error; };
  }
  function itemDetail(id) {
    const i = item(id), t = todayStr(), s = L.stock(i, S.bookings, t);
    const bs = S.bookings.filter(b => b.itemId === id && (b.status === 'out' || b.status === 'booked')).sort((a, b) => a.start.localeCompare(b.start));
    dialog(`<div class="row"><h2 class="sp">${esc(i.name)} ${i.code ? `<span class="tag">${esc(i.code)}</span>` : ''}</h2><button data-act="edititem" data-id="${id}">Edit</button></div>
      <div class="grid"><div class="stat"><b>${s.total}</b><span>owned</span></div><div class="stat"><b>${s.inStore}</b><span>in store</span></div><div class="stat"><b>${s.out}</b><span>out</span></div><div class="stat"><b>${s.oos}</b><span>need repair</span></div></div>
      <h3>Bookings</h3>${bs.map(bookingCard).join('') || '<p class="muted small">None active.</p>'}
      <div class="row"><button class="pri" data-act="newbooking" data-item="${id}">+ Book</button><span class="sp"></span></div>
      ${maintBlock(i)}<div class="row" style="margin-top:1rem"><span class="sp"></span><button data-close>Close</button></div>`);
  }
  function maintBlock(i) {
    const t = todayStr();
    return `<h3>Maintenance</h3>${(i.issues || []).filter(x => !x.resolved).map(x => `<div class="alert warn"><div class="sp"><div class="t">${x.qty}× needs repair</div><div class="d">${esc(x.note)} · ${fd(x.date)}${x.by ? ' · returned by ' + esc(x.by) : ''}</div></div><button class="sm pri" data-act="resolve" data-item="${i.id}" data-id="${x.id}">Fixed</button></div>`).join('')}
      ${(i.tasks || []).map(k => { const due = L.taskDue(k), od = due < t; return `<div class="card row"><div class="sp">🔧 ${esc(k.name)} <span class="small muted">every ${k.everyDays} days</span><div class="small ${od ? '' : 'muted'}">${od ? '<span class="tag red">overdue</span> ' : ''}due ${fd(due)} · last done ${k.lastDone ? fd(k.lastDone) : 'never'}</div></div><button class="sm pri" data-act="taskdone" data-item="${i.id}" data-id="${k.id}">Done</button><button class="sm dng" data-act="taskdel" data-item="${i.id}" data-id="${k.id}">✕</button></div>`; }).join('')}
      <div class="row"><button class="sm" data-act="addtask" data-id="${i.id}">+ Regular maintenance task</button><button class="sm" data-act="issue" data-id="${i.id}">+ Report a problem</button></div>
      ${(i.history || []).length ? `<h3>Maintenance history</h3><div class="small">${i.history.slice(0, 8).map(h => `<div><span class="muted">${fd(h.date)}</span> ${esc(h.text)}</div>`).join('')}</div>` : ''}`;
  }

  /* maintenance */
  function maint() {
    const t = todayStr(), ms = L.maintenanceList(S.items, t, 14);
    const need = ms.filter(m => m.state !== 'ok'), sched = ms.filter(m => m.kind === 'task');
    return `<div class="row"><h2 class="sp">Maintenance</h2><button class="pri" data-act="addtask">+ Regular task</button></div>
    <h3>Needs attention (${need.length})</h3>
    ${need.map(m => m.kind === 'issue'
      ? `<div class="alert warn"><div class="sp"><div class="t">${m.issue.qty}× ${esc(m.item.name)} – repair</div><div class="d">${esc(m.issue.note) || 'No details'} · reported ${fd(m.issue.date)}${m.issue.by ? ' · returned by ' + esc(m.issue.by) : ''}</div></div><button class="sm pri" data-act="resolve" data-item="${m.item.id}" data-id="${m.issue.id}">Mark fixed</button></div>`
      : `<div class="alert ${m.state === 'overdue' ? 'danger' : 'info'}"><div class="sp"><div class="t">${esc(m.item.name)}: ${esc(m.task.name)}</div><div class="d">${m.state === 'overdue' ? 'Overdue – was due' : 'Due'} ${fd(m.due)} (every ${m.task.everyDays} days)</div></div><button class="sm pri" data-act="taskdone" data-item="${m.item.id}" data-id="${m.task.id}">Done</button></div>`).join('') || '<div class="card">✅ Nothing needs maintenance.</div>'}
    <h3>All regular maintenance</h3>
    ${sched.length ? `<table><tr><th>Item</th><th>Task</th><th>Every</th><th>Last done</th><th>Next due</th></tr>${sched.map(m => `<tr><td>${esc(m.item.name)}</td><td>${esc(m.task.name)}</td><td>${m.task.everyDays}d</td><td>${m.task.lastDone ? fd(m.task.lastDone) : '–'}</td><td>${fd(m.due)} ${m.state === 'overdue' ? '<span class="tag red">overdue</span>' : m.state === 'due' ? '<span class="tag amb">soon</span>' : ''}</td></tr>`).join('')}</table>` : '<p class="muted">None set up. Examples: "Check pegs & guylines" every 90 days, "Test stove & hoses" every 180 days, "Check first aid kit expiry" every 30 days.</p>'}`;
  }
  function taskForm(itemId) {
    dialog(`<h2>Regular maintenance task</h2><form>
      <label>Item</label><select name="itemId">${S.items.map(i => `<option value="${i.id}" ${i.id === itemId ? 'selected' : ''}>${esc(i.name)}</option>`).join('')}</select>
      <label>Task</label><input name="name" placeholder="e.g. Check pegs & guylines" required>
      <label>Repeat every (days)</label><input type="number" name="every" min="1" value="90">
      <div class="small muted">Common: 7 weekly · 30 monthly · 90 quarterly · 365 yearly</div>
      <div class="err"></div><div class="row"><span class="sp"></span><button type="button" data-close>Cancel</button><button class="pri">Add</button></div></form>`,
      d => call('addTask', d.itemId, d.name, d.every));
  }
  function textPrompt(title, label, cb) {
    dialog(`<h2>${title}</h2><form><label>${label}</label><input name="n"><div class="err"></div><div class="row"><span class="sp"></span><button type="button" data-close>Cancel</button><button class="pri">OK</button></div></form>`, d => cb(d.n));
  }
  function issueForm(id) {
    dialog(`<h2>Report a problem</h2><form><div class="two"><div><label>How many affected</label><input type="number" name="qty" min="1" value="1"></div><div><label>What's wrong?</label><input name="note" required></div></div>
      <div class="small muted">Affected units are taken out of service until marked fixed.</div><div class="err"></div><div class="row"><span class="sp"></span><button type="button" data-close>Cancel</button><button class="pri">Report</button></div></form>`,
      d => call('reportIssue', id, d.qty, d.note));
  }

  /* settings */
  function settings() {
    const perm = 'Notification' in window ? Notification.permission : 'unsupported';
    if (isAdmin() && !admData) loadAdmin();
    const roles = r => ['admin', 'leader', 'viewer'].map(x => `<option ${x === r ? 'selected' : ''}>${x}</option>`).join('');
    return `<h2>Settings</h2>
    <div class="card"><div class="row"><b class="sp">${esc(me.name)}</b><span class="tag">${me.role}</span><button data-act="chpw">Change password</button><button data-act="logout">Sign out</button></div>
      <div class="small muted" style="margin-top:.4rem">Admin: everything, plus team and data. Leader: bookings, items, maintenance. Viewer: look only.</div></div>
    <div class="card"><label style="margin-top:0">"Coming up" window – warn about bookings and returns within (days) <span class="muted">(this device)</span></label><input type="number" id="soon" min="1" max="60" value="${prefs.soonDays}" style="max-width:120px">
      <label>Browser notifications <span class="muted">(this device)</span></label><div class="row"><span>${prefs.notify && perm === 'granted' ? '<span class="tag grn">on</span>' : '<span class="tag">off</span>'}</span>
      <button data-act="notify">${prefs.notify ? 'Turn off' : 'Turn on'}</button><span class="small muted">Pops up urgent alerts while the page is open.</span></div></div>
    ${isAdmin() ? `<h3>Team</h3><div class="card">${admData ? `<table>${admData.users.map(u => `<tr><td>${esc(u.name)}</td><td><select data-role="${u.id}" style="width:auto">${roles(u.role)}</select></td><td style="text-align:right"><button class="sm" data-act="resetpw" data-id="${u.id}">Reset password</button> <button class="sm dng" data-act="rmuser" data-id="${u.id}">Remove</button></td></tr>`).join('')}</table>
      ${admData.invites.length ? `<h3>Pending invites</h3>${admData.invites.map(i => `<div class="row small"><span class="sp">${i.role} · expires ${fd(L.toISO(new Date(i.expires * 1000)))} · by ${esc(i.created_by)}</span><button class="sm" data-act="revoke" data-id="${i.id}">Revoke</button></div>`).join('')}` : ''}
      <div class="row" style="margin-top:.6rem"><select id="invrole" style="width:auto"><option>leader</option><option>viewer</option><option>admin</option></select><button class="pri" data-act="invite">+ Create invite link</button></div>` : '<span class="muted">Loading…</span>'}</div>` : ''}
    <h3>Data</h3><div class="card"><p class="small muted" style="margin-top:0">Shared by everyone in the group and saved on the server. Backups are a good habit.</p>
      <div class="row"><button data-act="export">⬇ Export backup (JSON)</button>${isAdmin() ? '<button data-act="import">⬆ Import backup</button>' : ''}<button data-act="csv">⬇ Items list (CSV)</button><button data-act="print">🖨 Print</button></div><input type="file" id="file" accept=".json" hidden></div>
    ${isAdmin() ? '<div class="card"><div class="row"><button data-act="demo">Load example data</button><span class="sp"></span><button class="dng" data-act="reset">Erase everything</button></div></div>' : ''}
    <h3>Activity log</h3><div class="card small">${S.log.slice(0, 60).map(l => `<div><span class="muted">${l.t}</span> ${esc(l.msg)}${l.who ? ` <span class="muted">– ${esc(l.who)}</span>` : ''}</div>`).join('') || '<span class="muted">Empty.</span>'}</div>`;
  }
  async function loadAdmin() { const r = await api('/api/admin', { action: 'list' }); if (r.ok) { admData = r; if (view === 'settings') render(); } }
  function demo() {
    const t = todayStr(), a = n => L.addDays(t, n), s = L.newState();
    const add = (d) => L.saveItem(s, d, t).item;
    const tent = add({ name: 'Patrol tent', code: 'TNT', total: 8, category: 'Camping', location: 'Container 1', minLevel: 2, checklist: 'All pegs present\nNo tears or holes\nDry before packing\nPoles complete' });
    const stove = add({ name: 'Trangia stove', code: 'STV', total: 10, category: 'Cooking', location: 'Kitchen cupboard', checklist: 'Burner clean\nAll parts present' });
    const gaz = add({ name: 'Gazebo', total: 2, category: 'Events', location: 'Shed' });
    const fak = add({ name: 'First aid kit', code: 'FAK', total: 4, category: 'Safety', location: 'Hall cupboard', minLevel: 2 });
    const ruck = add({ name: 'Rucksack 60L', total: 12, category: 'Hiking', location: 'Container 2' });
    L.addTask(s, tent.id, 'Check pegs, poles & guylines', 90, a(-120));
    L.addTask(s, stove.id, 'Test burners & fuel seals', 180, a(-60));
    L.addTask(s, fak.id, 'Check contents & expiry dates', 30, a(-45));
    L.addTask(s, gaz.id, 'Inspect frame & fabric', 365, a(-100));
    tent.tasks[0].lastDone = a(-95); fak.tasks[0].lastDone = a(-10); stove.tasks[0].lastDone = a(-20);
    const bk = (it, qty, st, en, who, why, out, ret) => { const b = L.createBooking(s, { itemId: it.id, qty, start: st, end: en, borrower: who, purpose: why }, a(-30)).booking; if (out) L.checkOut(s, b.id, st); if (ret) L.returnBooking(s, b.id, { qty }, en); return b; };
    bk(tent, 5, a(-9), a(-7), 'Scouts', 'Weekend camp', true, true);
    bk(tent, 4, a(-4), a(-2), 'Explorers', 'Hike & camp', true, false);   // overdue
    bk(tent, 5, a(2), a(4), 'Cubs', 'Sleepover', false);                   // short because Explorers late
    bk(stove, 6, a(1), a(3), 'Scouts', 'Cook-off', false);
    bk(gaz, 1, a(0), a(1), 'Beavers', 'Fete stall', true, false);
    bk(ruck, 8, a(10), a(12), 'Explorers', 'Duke of Edinburgh practice', false);
    bk(fak, 2, a(20), a(24), 'Scouts', 'Summer camp', false);
    L.reportIssue(s, stove.id, 1, 'Burner dented, leaking fuel', a(-3));
    return call('replaceState', s);
  }

  /* ---------- notifications ---------- */
  function notifyUrgent() {
    if (!prefs.notify || !('Notification' in window) || Notification.permission !== 'granted') return;
    const t = todayStr(), sent = JSON.parse(localStorage.getItem('scoutInv.sent') || '{}');
    for (const a of alertsNow().filter(a => a.level === 'danger' || (a.level === 'warn' && a.type !== 'issue' && a.type !== 'low'))) {
      const k = t + a.type + a.title; if (sent[k]) continue; sent[k] = 1;
      try { new Notification(a.title, { body: a.detail }); } catch (e) {}
    }
    localStorage.setItem('scoutInv.sent', JSON.stringify(Object.fromEntries(Object.entries(sent).filter(([k]) => k.startsWith(t)))));
  }

  /* ---------- events ---------- */
  const A = {
    nav: e => { view = e.v; closeDlg(); render(); window.scrollTo(0, 0); },
    calprev: () => { if (--cal.m < 0) { cal.m = 11; cal.y--; } render(); },
    calnext: () => { if (++cal.m > 11) { cal.m = 0; cal.y++; } render(); },
    caltoday: () => { const n = new Date(); cal.y = n.getFullYear(); cal.m = n.getMonth(); render(); },
    day: e => dayDialog(e.d),
    bktab: e => { bkTab = e.v; render(); },
    newbooking: e => bookingForm({ start: e.d, itemId: e.item }),
    checkout: async e => { const r = await call('checkOut', e.id); if (r.ok) { closeDlg(); toast('Checked out'); } else toast(r.error); },
    cancel: async e => { if (!confirm('Cancel this booking?')) return; const r = await call('cancelBooking', e.id); if (r.ok) closeDlg(); else toast(r.error); },
    return: e => returnForm(e.id),
    additem: () => itemForm(), edititem: e => itemForm(e.id), item: e => itemDetail(e.id),
    addtask: e => taskForm(e.id), issue: e => issueForm(e.id),
    taskdone: e => textPrompt('Mark task done', 'Notes (optional)', async n => { const r = await call('completeTask', e.item, e.id, n); if (r.ok) toast('Logged – next due date reset'); return r; }),
    taskdel: async e => { if (!confirm('Remove this regular task?')) return; const r = await call('deleteTask', e.item, e.id); if (r.ok) itemDetail(e.item); else toast(r.error); },
    resolve: e => textPrompt('Mark as fixed', 'What was done? (optional)', async n => { const r = await call('resolveIssue', e.item, e.id, n); if (r.ok) toast('Back in service'); return r; }),
    notify: async () => {
      if (prefs.notify) prefs.notify = false;
      else if (!('Notification' in window)) return toast('This browser does not support notifications');
      else { const p = await Notification.requestPermission(); prefs.notify = p === 'granted'; if (p !== 'granted') toast('Permission was not granted'); else notifyUrgent(); }
      savePrefs(); render();
    },
    authmode: e => { authMode = e.v; history.replaceState(null, '', location.pathname); render(); },
    logout: async () => { await api('/api/logout', {}); me = null; S = null; admData = null; render(); },
    chpw: () => dialog('<h2>Change password</h2><form><label>Current password</label><input type="password" name="old" required><label>New password (8+ characters)</label><input type="password" name="new" minlength="8" required><div class="err"></div><div class="row"><span class="sp"></span><button type="button" data-close>Cancel</button><button class="pri">Change</button></div></form>', async d => { const r = await api('/api/password', d); if (r.ok) toast('Password changed'); return r; }),
    invite: async () => {
      const r = await api('/api/admin', { action: 'invite', role: $('#invrole').value }); if (!r.ok) return toast(r.error);
      const link = location.origin + '/#join=' + r.code; await loadAdmin();
      dialog(`<h2>Invite link</h2><p>Send this to the new ${esc($('#invrole') ? $('#invrole').value : '')} – it works once and expires in 7 days:</p><input id="lnk" readonly value="${esc(link)}"><div class="row" style="margin-top:.6rem"><span class="sp"></span><button data-act="copylink" class="pri">Copy</button><button data-close>Close</button></div>`);
    },
    copylink: () => { const i = $('#lnk'); i.select(); try { navigator.clipboard.writeText(i.value); toast('Copied'); } catch (e) { document.execCommand('copy'); } },
    revoke: async e => { await api('/api/admin', { action: 'revokeInvite', id: e.id }); loadAdmin(); },
    rmuser: async e => { if (!confirm('Remove this user? They will be signed out.')) return; const r = await api('/api/admin', { action: 'remove', id: e.id }); if (!r.ok) toast(r.error); loadAdmin(); },
    resetpw: e => dialog('<h2>Reset password</h2><form><label>New temporary password (8+ characters)</label><input name="password" minlength="8" required><div class="err"></div><div class="row"><span class="sp"></span><button type="button" data-close>Cancel</button><button class="pri">Reset</button></div></form>', async d => { const r = await api('/api/admin', { action: 'resetPassword', id: e.id, password: d.password }); if (r.ok) toast('Password reset – tell them the new one'); return r; }),
    export: () => dl('scout-inventory-' + todayStr() + '.json', JSON.stringify(S, null, 1), 'application/json'),
    import: () => $('#file').click(),
    csv: () => dl('items-' + todayStr() + '.csv', ['Name,Code,Category,Location,Owned,In store,Out,Needs repair'].concat(S.items.map(i => { const s = L.stock(i, S.bookings, todayStr()); return [i.name, i.code, i.category, i.location, i.total, s.inStore, s.out, s.oos].map(v => '"' + String(v == null ? '' : v).replace(/"/g, '""') + '"').join(','); })).join('\n'), 'text/csv'),
    print: () => window.print(),
    demo: async () => { if (!S.items.length || confirm('Replace the group\'s data with example data?')) { const r = await demo(); if (!r.ok) toast(r.error); } },
    reset: async () => { if (confirm('Erase ALL items, bookings and history for everyone in the group?')) { const r = await call('replaceState', L.newState()); if (!r.ok) toast(r.error); } },
  };
  function dl(name, text, type) { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([text], { type })); a.download = name; a.click(); }

  document.addEventListener('click', e => {
    const el = e.target.closest('[data-act]'); if (!el) return;
    const inner = e.target.closest('button[data-act]'); const t = inner || el;
    e.preventDefault(); if (A[t.dataset.act]) A[t.dataset.act](t.dataset);
  });
  document.addEventListener('input', e => {
    if (e.target.id === 'q') { q = e.target.value; const p = e.target.selectionStart; render(); const n = $('#q'); n.focus(); n.setSelectionRange(p, p); }
    if (e.target.id === 'soon') { prefs.soonDays = Math.max(1, parseInt(e.target.value, 10) || 7); savePrefs(); }
  });
  document.addEventListener('submit', async e => {
    const f = e.target.closest('form[data-form]'); if (!f) return;
    e.preventDefault();
    const btn = f.querySelector('button.pri'); btn.disabled = true;
    const r = await api('/api/' + f.dataset.form, Object.fromEntries(new FormData(f)));
    if (!r.ok) { f.querySelector('.err').textContent = r.error; btn.disabled = false; return; }
    history.replaceState(null, '', location.pathname); authMode = '';
    await boot();
  });
  document.addEventListener('change', async e => {
    if (e.target.dataset.role) { const r = await api('/api/admin', { action: 'setRole', id: e.target.dataset.role, role: e.target.value }); if (!r.ok) toast(r.error); loadAdmin(); }
    if (e.target.id === 'calitem') { cal.item = e.target.value; render(); }
    if (e.target.id === 'file' && e.target.files[0]) {
      const r = new FileReader();
      r.onload = async () => { let j; try { j = JSON.parse(r.result); if (!j.items || !j.bookings) throw 0; } catch (x) { return toast('Not a valid backup file'); } if (!confirm('Replace the group\'s data with this backup?')) return; const res = await call('replaceState', j); toast(res.ok ? 'Imported' : res.error); };
      r.readAsText(e.target.files[0]); e.target.value = '';
    }
  });

  boot();
  setInterval(refresh, 20000); setInterval(() => { render(); notifyUrgent(); }, 3600000);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) refresh(); });
  if ('serviceWorker' in navigator && location.protocol.startsWith('http')) navigator.serviceWorker.register('sw.js');
})();
