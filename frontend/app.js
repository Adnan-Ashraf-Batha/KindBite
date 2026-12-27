'use strict';
/* =====================================================================================
   KindBite front-end logic. (The admin dashboard and "Report a problem" live in admin.js, loaded right after this file.)

   The page used to keep ALL its data in the browser (localStorage). Now the Node.js + MySQL
   backend is the single source of truth and this file only talks to it through /api/...
   Nothing important is stored in the browser any more:
     - login           -> an HttpOnly cookie that JavaScript cannot even read
     - donations, users, notifications, audit log -> MySQL (via the API)
   The only browser storage left is harmless:
     kbsound / kbIntroSeen (sound + intro preferences), kb.hint (so the intro is skipped on a
     reload), kb.pushOwner + kb.pushTip (which account switched phone alerts on here, and whether
     the one-time tip was shown). Phone alerts themselves are delivered by the server, never by localStorage.
   ===================================================================================== */

const $ = (s) => document.querySelector(s);
const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => '&#' + c.charCodeAt(0) + ';');
const ST = ['available', 'requested', 'assigned', 'delivered'];
const STEP = ['Listed', 'Requested', 'Assigned', 'Delivered'];
const LB = { available: 'Available', requested: 'Requested', assigned: 'Volunteer assigned', delivered: 'Delivered' };
const TABS = { donor: ['donor', 'records'], ngo: ['ngo', 'records'], volunteer: ['volunteer', 'records'], admin: ['admin', 'records'] };
// Which role may press which button. This only saves a trip to the server: the SERVER checks everything again.
const NEED = { list: 'donor', del: 'donor', req: 'ngo', take: 'volunteer', done: 'volunteer', approve: 'admin', adm: 'admin', reset: 'admin' };

/* ---------------------------------------------------------------- state (memory only) */
const S = {
  me: null, // the logged-in user, as sent by the server
  role: 'donor', // the tab that is open
  stats: { available: 0, inProgress: 0, portionsDelivered: 0 },
  notes: [],
  unread: 0,
  list: { mine: [], available: [], open: [], records: { rows: [], total: 0, delivered: 0 } },
  reports: [], // the reports this person sent ("Your reports" on the Records page)
  demoReset: false, // true only when an admin is signed in on a development server with DEMO_RESET=true
  loaded: {}, // which tabs have received their first data
  cfg: { demoHint: false, idleMinutes: 10, push: false },
  skew: 0, // server clock minus this device's clock (ms), so "5 min ago" is right even if the phone clock is off
};
let Q = '';
let nOpen = false;
let mode = 'in';
let fx = 1;
let onLogin = 0;
let lastActive = Date.now();
let lastPing = 0;
let lastRefresh = 0;
let launch = null; // set when the page was opened by tapping a phone alert

try {
  const p = new URLSearchParams(location.search);
  if (p.get('push') === '1') {
    launch = { tab: p.get('tab') || '' };
    history.replaceState(null, '', location.pathname + location.hash); // tidy the address bar
  }
} catch (e) {
  /* old browser: ignore */
}

/* ---------------------------------------------------------------- the only storage left: a harmless hint */
const HINT = 'kb.hint';
const hasHint = () => {
  try {
    const s = JSON.parse(localStorage.getItem(HINT) || 'null');
    return Boolean(s && Date.now() - (s.last || 0) <= 6e5);
  } catch (e) {
    return false;
  }
};
const touchHint = () => {
  try {
    localStorage.setItem(HINT, JSON.stringify({ last: Date.now() }));
  } catch (e) {
    /* private mode: nothing to do */
  }
};
const clearHint = () => {
  try {
    localStorage.removeItem(HINT);
  } catch (e) {
    /* nothing to do */
  }
};

/* ---------------------------------------------------------------- talking to the server */
async function api(method, url, body, opts = {}) {
  const init = { method, credentials: 'same-origin', headers: { Accept: 'application/json' } };
  if (opts.background) init.headers['X-KB-Background'] = '1'; // automatic refreshes must not count as activity
  if (method !== 'GET') {
    init.headers['Content-Type'] = 'application/json';
    init.body = JSON.stringify(body || {});
  }
  let res;
  try {
    res = await fetch(url, init);
  } catch (e) {
    const err = new Error('Cannot reach the server. Check your internet connection and try again.');
    err.network = true;
    throw err;
  }
  const serverTime = Date.parse(res.headers.get('date') || '');
  if (!Number.isNaN(serverTime)) S.skew = serverTime - Date.now();
  let data = null;
  try {
    data = await res.json();
  } catch (e) {
    /* not JSON */
  }
  if (!res.ok || !data || data.ok === false) {
    const err = new Error((data && data.error && data.error.message) || 'Something went wrong. Please try again.');
    err.status = res.status;
    err.code = data && data.error && data.error.code;
    if (res.status === 401 && S.me && !opts.quiet) {
      err.handled = true;
      sessionEnded(err.code === 'ACCOUNT_DEACTIVATED' ? err.message : err.code === 'SESSION_EXPIRED' ? 'Logged out after ' + S.cfg.idleMinutes + ' minutes of inactivity.' : 'Please log in again.');
    }
    throw err;
  }
  return data;
}

function fail(e) {
  if (!e || e.handled) return;
  say(e.message || 'Something went wrong. Please try again.');
}

/* ---------------------------------------------------------------- small helpers */
const btn = (a, id, t, c = '') => `<button class="btn ${c}" data-a="${a}" data-id="${esc(id)}">${t}</button>`;
const list = (arr, fn, empty) => (arr.length ? arr.map(fn).join('') : `<p class="empty">${empty}</p>`);
const ago = (iso) => {
  const m = Math.round((Date.now() + S.skew - Date.parse(iso)) / 6e4);
  if (m < 1) return 'just now';
  if (m < 60) return m + ' min ago';
  const h = Math.round(m / 60);
  return h < 48 ? h + ' h ago' : Math.round(h / 24) + ' days ago';
};
function say(m) {
  const c = $('#toasts'),
    t = document.createElement('div');
  t.className = 'toast';
  t.textContent = m;
  t.onclick = () => t.remove();
  c.appendChild(t);
  while (c.children.length > 4) c.firstChild.remove();
  setTimeout(() => {
    t.classList.add('out');
    setTimeout(() => t.remove(), 300);
  }, Math.max(4500, m.length * 90));
}

const PHONE_ICON = `<svg viewBox='0 0 24 24' width='16' height='16' fill='none' stroke='currentColor' stroke-width='1.8' stroke-linejoin='round' stroke-linecap='round'><path d='M6.6 3h3l1.4 4-2 1.3a11 11 0 0 0 5.7 5.7L16 12l4 1.4v3A2.6 2.6 0 0 1 17.4 19 14.4 14.4 0 0 1 5 6.6 2.6 2.6 0 0 1 6.6 3z'/></svg>`;
// The server only includes a phone number / code when this person is allowed to see it.
const call = (d) => (d.volunteerPhone ? `<a class='callbtn' href='tel:${esc(d.volunteerPhone)}'>${PHONE_ICON}Call volunteer ${esc(d.volunteer)}: ${esc(d.volunteerPhone)}</a>` : '');
const dcall = (d) => (d.donorPhone ? `<a class='callbtn' href='tel:${esc(d.donorPhone)}'>${PHONE_ICON}Call donor ${esc(d.donor)}: ${esc(d.donorPhone)}</a>` : '');
const hc = (d) => (d.handoverCode ? `<p class='code'>Handover code: <b>${esc(d.handoverCode)}</b>. Give it to the volunteer only when they arrive.</p>` : '');

/* NGO location. Who sees what is decided by the server: the NGO itself, admins and the volunteer who
   accepted the delivery get the full address; volunteers browsing open pickups get only area and city. */
const locIn = (g) => {
  const f = (i) => g(i).replace(/\s+/g, ' '),
    l = { address: f('addr'), area: f('area'), city: f('city'), pin: g('pin').replace(/\s/g, '') };
  if ([l.address, l.area, l.city].some((x) => /[<>]/.test(x))) return 'Address fields cannot contain < or >.';
  if (l.address.length < 5 || l.address.length > 100) return 'Enter the street address (5 to 100 characters).';
  if (l.area.length < 2 || l.area.length > 50) return 'Enter the area or locality (2 to 50 characters).';
  if (l.city.length < 2 || l.city.length > 40) return 'Enter the city (2 to 40 characters).';
  if (!/^[1-9]\d{5}$/.test(l.pin)) return 'Enter a valid 6-digit PIN code.';
  return l;
};
const areaTxt = (l) => [l.area, l.city].filter(Boolean).join(', ');
const addrTxt = (l) => [l.address, areaTxt(l)].filter(Boolean).join(', ') + (l.pin ? ' ' + l.pin : '');
const destLine = (d) =>
  d.destination
    ? `<p class='dst'><b>Deliver to</b> ${esc(d.destination.text)}${d.destination.partial ? `<small>The full address is shared when you accept this pickup.</small>` : ''}</p>`
    : '';
const locCard = (l) =>
  `<details class='panel locp'${l ? '' : ' open'}><summary><span><b>Organisation location</b><small>${l ? esc(areaTxt(l)) : 'Add it to start requesting food'}</small></span><span class='ed'>${l ? 'Edit' : 'Add'}</span></summary><div class='lb'><p class='m'>Volunteers deliver donations here. Your full address is private: only you, admins and the volunteer who accepts your delivery can see it. Other volunteers see just the area and city.</p><div class='grid'><label>Street address<input id='n-addr' maxlength='100' autocomplete='address-line1' value='${esc(l ? l.address : '')}'></label><label>Area or locality<input id='n-area' maxlength='50' autocomplete='address-level3' value='${esc(l ? l.area : '')}'></label><label>City<input id='n-city' maxlength='40' autocomplete='address-level2' value='${esc(l ? l.city : '')}'></label><label>PIN code<input id='n-pin' inputmode='numeric' maxlength='7' autocomplete='postal-code' placeholder='560038' value='${esc(l ? l.pin : '')}'></label></div><div class='acts'>${btn('loc', '', 'Save location', 'pri')}</div></div></details>`;

/* the pickup day: "today", "tomorrow" or "Sat 27 Dec"; listings without a date show only the times, as before */
const isoDay = (ahead) => {
  const t = new Date();
  t.setDate(t.getDate() + ahead);
  return t.getFullYear() + '-' + String(t.getMonth() + 1).padStart(2, '0') + '-' + String(t.getDate()).padStart(2, '0');
};
const dayLabel = (iso) => {
  if (!iso) return '';
  if (iso === isoDay(0)) return 'today';
  if (iso === isoDay(1)) return 'tomorrow';
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(y, m - 1, d).toLocaleDateString([], { weekday: 'short', day: 'numeric', month: 'short' });
};
const windowText = (date, from, until) => (date ? dayLabel(date) + ' ' : '') + from + '–' + until;

const RPT = (d) => (window.KBAdmin ? KBAdmin.rptBtn(d) : '');
const statusChip = (d) => (d.removed ? '<span class="chip st-removed">Removed</span>' : `<span class="chip ${d.status}">${LB[d.status]}</span>`);
const card = (d, a = '') => {
  const acts = (d.removed ? '' : a) + RPT(d); // a removed listing keeps only the "Report a problem" button
  return `<article class="card"><div class="row"><h3>${esc(d.food)}</h3>${statusChip(d)}</div><p><b>${Number(d.portions)}</b> portions from ${esc(d.donor)}</p><p class="m">Pickup at ${esc(d.pickupLocation)}, ${esc(windowText(d.availableDate, d.availableFrom, d.availableUntil))}</p>${d.ngo ? `<p class="m">For ${esc(d.ngo)}${d.volunteer ? `, carried by ${esc(d.volunteer)}` : ''}</p>` : ''}${destLine(d)}${call(d)}${dcall(d)}${hc(d)}${d.removed ? `<p class='rmn'><b>Removed by an admin.</b> ${esc(d.removed.reason)}</p>` : ''}<ol class="trk">${STEP.map((l, i) => `<li${i <= ST.indexOf(d.status) ? ' class="on"' : ''}>${l}</li>`).join('')}</ol>${acts ? `<div class="acts">${acts}</div>` : ''}</article>`;
};
const avail = () => list(S.list.available, (d) => card(d, btn('req', d.id, 'Request this food', 'pri')), 'No matching donations right now. New listings appear here as donors post them.');
const stats = () =>
  `<div><b>${S.stats.available}</b>Waiting for an NGO</div><div><b>${S.stats.inProgress}</b>In progress</div><div><b>${S.stats.portionsDelivered}</b>Portions delivered</div>`;
/* ---------------------------------------------------------------- screens */
const V = {
  donor() {
    const mine = S.list.mine;
    return `<section class="panel"><h2 style="margin-top:0">List surplus food</h2><div class="grid"><label>Business name<input id="f-donor" readonly value="${esc(S.me.name)}"></label><label>Food type<input id="f-food" maxlength="60" placeholder="Vegetable curry and rice"></label><label>Portions<input id="f-qty" type="number" min="1" inputmode="numeric" placeholder="40"></label><label>Pickup location<input id="f-loc" maxlength="80" placeholder="Street and area"></label><label>Pickup date<input id="f-date" type="date" value="${isoDay(0)}" min="${isoDay(0)}" max="${isoDay(30)}"></label><label>Available from<input id="f-from" type="time" value="18:00"></label><label>Available until<input id="f-until" type="time" value="20:00"></label></div><label class='chk'><input type='checkbox' id='f-safe'>I confirm this food was prepared today, stored safely and is safe to eat.</label>${btn('list', '', 'List surplus food', 'pri')}</section><section class='panel'><h2 style='margin-top:0'>Your contact number</h2><p class='m'>The NGO and volunteer on your active pickups can see this number and call you.</p><label>Phone number<input id='f-phone' type='tel' inputmode='tel' maxlength='20' value='${esc(S.me.phone || '')}' placeholder='+91 98765 43210'></label><div class='acts'>${btn('phone', '', 'Save number', 'pri')}</div></section><h2>Your listings</h2>${list(mine, (d) => card(d, d.status === 'available' ? btn('del', d.id, 'Withdraw', 'ghost') : ''), 'Nothing listed yet. Fill in the form above to share surplus food with NGOs.')}`;
  },
  ngo() {
    const mine = S.list.mine;
    const banner = S.me.status === 'verified' ? '' : (window.KBAdmin && KBAdmin.ngoBanner(S.me)) || `<p class='empty'>Pending verification: an admin must verify your organisation before you can request food. You can still browse donations.</p>`;
    return `${banner}<label class="who">Your organisation<input readonly value="${esc(S.me.name)}"></label>${locCard(S.me.location)}<h2>Available donations</h2><input id="q" class="srch" placeholder="Search by food, donor or area" value="${esc(Q)}"><div id="avail">${avail()}</div><h2>Your requests</h2>${list(mine, (d) => card(d), 'No requests yet. Request a donation above and a volunteer will be asked to collect it.')}`;
  },
  volunteer() {
    const open = S.list.open;
    const mine = S.list.mine.filter((d) => d.status === 'assigned' && !d.removed);
    return `<label class="who">Your name<input readonly value="${esc(S.me.name)}"></label><section class='panel'><h2 style='margin-top:0'>Your contact number</h2><p class='m'>Donors and NGOs on your active deliveries can see this number and call you.</p><label>Phone number<input id='f-phone' type='tel' inputmode='tel' maxlength='20' value='${esc(S.me.phone || '')}' placeholder='+91 98765 43210'></label><div class='acts'>${btn('phone', '', 'Save number', 'pri')}</div></section><h2>Open pickups</h2>${list(open, (d) => card(d, btn('take', d.id, 'Accept pickup', 'pri')), 'No pickups waiting. When an NGO requests food, the delivery task shows up here.')}<h2>Your deliveries</h2>${list(mine, (d) => card(d, `<input id='c-${esc(d.id)}' inputmode='numeric' maxlength='4' autocomplete='off' placeholder='Handover code'>` + btn('done', d.id, 'Mark delivered', 'pri')), 'You have no active deliveries.')}`;
  },
  admin() {
    return `<p class="empty">Loading…</p>`; // admin.js replaces this with the dashboard
  },
  records() {
    const R = S.list.records;
    return `<h2>Donation records</h2><div class="tw"><table><tr><th>Food</th><th>Donor</th><th>NGO</th><th>Volunteer</th><th>Portions</th><th>Status</th></tr>${R.rows.map((d) => `<tr><td>${esc(d.food)}</td><td>${esc(d.donor)}</td><td>${esc(d.ngo || 'None yet')}</td><td>${esc(d.volunteer || 'None yet')}</td><td>${Number(d.portions)}</td><td>${statusChip(d)}</td></tr>`).join('')}</table></div><p class="m">${R.delivered} of ${R.total} donations delivered.${R.rows.length < R.total ? ' Showing the latest ' + R.rows.length + '.' : ''}</p>${S.me.role === 'admin' && S.demoReset ? btn('reset', '', 'Reset demo data', 'ghost') : ''}`;
  },
};

const authView = () => {
  const up = mode === 'up';
  return `<section class='panel'><h2 style='margin-top:0'>${up ? 'Create an account' : 'Log in'}</h2><div class='grid'>${up ? `<label>Name or organisation<input id='a-name' maxlength='40' autocomplete='organization'></label><label>I am a<select id='a-role'><option value='donor'>Food donor</option><option value='ngo'>NGO</option><option value='volunteer'>Volunteer</option></select></label><label id='a-phw'>Phone number<input id='a-phone' type='tel' inputmode='tel' maxlength='20' autocomplete='tel' placeholder='+91 98765 43210'></label><div id='a-ngw' class='ngw' role='group' aria-label='Organisation location' hidden><p class='ngt'><b>Organisation location</b><span>Volunteers deliver food here. Your full address is private: only you, admins and the volunteer on your delivery can see it.</span></p><label>Street address<input id='a-addr' maxlength='100' autocomplete='address-line1'></label><label>Area or locality<input id='a-area' maxlength='50' autocomplete='address-level3'></label><label>City<input id='a-city' maxlength='40' autocomplete='address-level2'></label><label>PIN code<input id='a-pin' inputmode='numeric' maxlength='7' autocomplete='postal-code' placeholder='560038'></label></div>` : ''}<label>Username<input id='a-user' maxlength='20' autocomplete='username'></label><label>Password<span class='pw'><input id='a-pass' type='password' maxlength='64' autocomplete='${up ? 'new-password' : 'current-password'}'><button type='button' class='eye' aria-label='Show password' aria-pressed='false'><svg viewBox='0 0 24 24'><path d='M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z'/><circle cx='12' cy='12' r='3'/><path class='slash' d='M4 4l16 16'/></svg></button></span></label></div>${up ? `<p class='m'>Use 8 or more characters with a letter and a number. NGO accounts are verified by an admin before they can request food. Donors and volunteers add a phone number so the people on a delivery can call them. NGOs add their address, area, city and PIN code so volunteers know where to deliver; it is never shown to the public.</p>` : ''}<div class='acts' style='margin-top:0'>${btn(up ? 'signup' : 'login', '', up ? 'Create account' : 'Log in', 'pri')}${btn('mode', '', up ? 'I have an account' : 'Create an account', 'ghost')}${btn('home', '', 'Back to home', 'ghost')}</div>${S.cfg.demoHint ? `<p class='m'>Demo accounts: bakery (donor), hope (NGO), dan (volunteer), admin. Password for all: Demo@2026</p>` : ''}</section>`;
};

/* ---------------------------------------------------------------- phone alerts (Web Push) */
const PUSH = { state: 'checking', msg: '', busy: false };
let swReg = null;

const isIOS = () => /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const isStandalone = () => (window.matchMedia && matchMedia('(display-mode: standalone)').matches) || navigator.standalone === true;
function pushSupport() {
  if (!window.isSecureContext) return 'insecure';
  if (!('serviceWorker' in navigator) || !('PushManager' in window) || !('Notification' in window)) return 'unsupported';
  return 'ok';
}
const pushOwner = () => {
  try {
    return localStorage.getItem('kb.pushOwner');
  } catch (e) {
    return null;
  }
};
const setPushOwner = (id) => {
  try {
    if (id == null) localStorage.removeItem('kb.pushOwner');
    else localStorage.setItem('kb.pushOwner', String(id));
  } catch (e) {
    /* private mode: alerts still work, they just will not auto-reconnect */
  }
};
const b64ToBytes = (b64) => {
  const pad = '='.repeat((4 - (b64.length % 4)) % 4);
  const raw = atob((b64 + pad).replace(/-/g, '+').replace(/_/g, '/'));
  return Uint8Array.from(raw, (c) => c.charCodeAt(0));
};

async function registerSW() {
  if (!('serviceWorker' in navigator)) return null;
  try {
    swReg = await navigator.serviceWorker.register('/sw.js');
  } catch (e) {
    swReg = null;
  }
  return swReg;
}
/** The registration once it is active. Gives up after 5 seconds instead of waiting forever. */
function swReady() {
  return Promise.race([navigator.serviceWorker.ready, new Promise((r) => setTimeout(() => r(null), 5000))]);
}
async function browserSub() {
  if (pushSupport() !== 'ok') return null;
  try {
    const reg = await swReady();
    return reg ? await reg.pushManager.getSubscription() : null;
  } catch (e) {
    return null;
  }
}
function setPush(state, msg = '') {
  PUSH.state = state;
  PUSH.msg = msg;
  PUSH.busy = state === 'busy';
  if (S.me && nOpen) render();
}

/** Works out what the alert box in the bell panel should say, without changing anything. */
async function refreshPushState() {
  if (!S.me) return;
  const sup = pushSupport();
  if (sup === 'insecure') return setPush('insecure');
  if (sup === 'unsupported') return setPush(isIOS() && !isStandalone() ? 'needs-install' : 'unsupported');
  if (!S.cfg.push) return setPush('unavailable');
  if (Notification.permission === 'denied') return setPush('blocked');
  const sub = await browserSub();
  return setPush(sub && pushOwner() === String(S.me.id) ? 'on' : 'off');
}

/**
 * Runs after every login / page load. Alerts follow the account that switched them on:
 *  - same account on this device -> quietly reconnect it (the server forgets nothing, but this keeps it fresh)
 *  - a DIFFERENT account logged in -> stop the old alerts on this device so they do not show someone else's news
 */
async function syncPush() {
  try {
    if (pushSupport() === 'ok' && S.cfg.push) {
      const sub = await browserSub();
      if (sub) {
        if (pushOwner() === String(S.me.id)) {
          try {
            await api('POST', '/api/push/subscribe', { subscription: sub.toJSON() }, { quiet: true });
          } catch (e) {
            if (e.status === 401) return;
            await sub.unsubscribe().catch(() => {});
            setPushOwner(null);
          }
        } else {
          await sub.unsubscribe().catch(() => {});
          setPushOwner(null);
        }
      }
    }
    await refreshPushState();
    maybeTip();
  } catch (e) {
    /* alerts are optional: never break the app */
  }
}

/** One friendly reminder per device, the first time it makes sense. */
function maybeTip() {
  try {
    if (PUSH.state !== 'off' || localStorage.getItem('kb.pushTip') === '1') return; // 'off' = supported, not blocked, not switched on yet
    localStorage.setItem('kb.pushTip', '1');
    say('Tip: tap the bell to turn on alerts, so you hear about pickups and deliveries even when KindBite is closed.');
  } catch (e) {
    /* ignore */
  }
}

async function enablePush() {
  if (PUSH.busy) return;
  const sup = pushSupport();
  if (sup !== 'ok') return refreshPushState();
  // The permission question must be asked straight from the tap, so it is the first thing we do.
  let perm = Notification.permission;
  if (perm === 'default') {
    setPush('busy', 'Waiting for your answer…');
    try {
      perm = await Notification.requestPermission();
    } catch (e) {
      perm = Notification.permission;
    }
  }
  if (perm === 'denied') {
    setPush('blocked');
    return say('Alerts are blocked for KindBite in your browser settings.');
  }
  if (perm !== 'granted') return setPush('off', 'No problem. You can turn alerts on later from here.');
  setPush('busy', 'Turning on…');
  try {
    const cfg = await api('GET', '/api/push/config');
    if (!cfg.enabled) return setPush('unavailable');
    const reg = await swReady();
    if (!reg) throw Object.assign(new Error('Could not start the background helper for alerts. Reload the page and try again.'), { friendly: true });
    let sub = await reg.pushManager.getSubscription();
    const subscribe = () => reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64ToBytes(cfg.publicKey) });
    try {
      sub = sub || (await subscribe());
    } catch (e) {
      if (e && e.name === 'InvalidStateError' && sub) {
        await sub.unsubscribe(); // an old subscription was made with a different key: replace it
        sub = await subscribe();
      } else {
        throw e;
      }
    }
    await api('POST', '/api/push/subscribe', { subscription: sub.toJSON() });
    setPushOwner(S.me.id);
    setPush('on');
    say('Alerts are on for this device.');
  } catch (e) {
    const name = e && e.name;
    if (name === 'NotAllowedError') setPush('blocked');
    else if (name === 'AbortError' || name === 'NetworkError') setPush('off', 'This browser could not reach its alert service. Check your connection and try again.');
    else if (e && (e.friendly || e.status)) setPush('off', e.message);
    else setPush('off', 'Could not turn alerts on. Please try again.');
  }
}

async function disablePush({ quiet = false } = {}) {
  try {
    const sub = await browserSub();
    if (sub) {
      try {
        await api('POST', '/api/push/unsubscribe', { endpoint: sub.endpoint }, { quiet: true });
      } catch (e) {
        /* the server will drop it by itself when the push service reports it gone */
      }
      await sub.unsubscribe().catch(() => {});
    }
  } finally {
    setPushOwner(null);
    setPush('off');
    if (!quiet) say('Alerts are off for this device.');
  }
}

async function testPush() {
  try {
    const r = await api('POST', '/api/push/test', {});
    if (r.sent > 0) say('Test alert sent. It should appear in a few seconds.');
    else if (r.failed > 0) say('The alert service did not accept the test. Please try again in a moment.');
    else say('This device is not registered for alerts. Turn alerts on again.');
  } catch (e) {
    fail(e);
  }
}

function pushBox() {
  const p = PUSH;
  let text = '';
  let acts = '';
  if (p.state === 'checking') text = 'Checking alert settings…';
  else if (p.state === 'insecure') text = 'Alerts need a secure (https) connection, so they are not available here.';
  else if (p.state === 'needs-install') text = 'To get alerts on an iPhone or iPad: tap the Share button, choose Add to Home Screen, then open KindBite from your Home Screen and turn alerts on here.';
  else if (p.state === 'unsupported') text = 'This browser cannot show alerts when KindBite is closed. The notifications below still work while you are using the app.';
  else if (p.state === 'unavailable') text = 'Alerts are not set up on this server yet. The notifications below still work.';
  else if (p.state === 'blocked') {
    text = 'Alerts are blocked for KindBite in your browser settings. Allow notifications for this site in your browser, then check again.';
    acts = btn('push-check', '', 'Check again', 'ghost');
  } else if (p.state === 'on') {
    text = 'Alerts are on for this device. You will hear about pickups and deliveries even when KindBite is closed.';
    acts = btn('push-test', '', 'Send a test alert', 'ghost') + btn('push-off', '', 'Turn off', 'ghost');
  } else if (p.state === 'busy') {
    text = p.msg || 'Working…';
  } else {
    text = p.msg || 'Get an alert on this phone or computer when something happens, even when KindBite is closed.';
    acts = btn('push-on', '', 'Turn on alerts', 'pri');
  }
  return `<div class='nt ps' data-state='${esc(p.state)}'><p>${text}</p>${acts ? `<div class='acts'>${acts}</div>` : ''}</div>`;
}

/** A phone alert arrived (or was tapped) while KindBite is open. */
if ('serviceWorker' in navigator) {
  navigator.serviceWorker.addEventListener('message', (e) => {
    const m = e.data || {};
    if (!S.me) return;
    if (m.type === 'kb-push') refresh({ background: true });
    if (m.type === 'kb-open') goToTab(m.tab);
  });
}
function goToTab(tab) {
  if (!S.me) return;
  if (tab && TABS[S.me.role].includes(tab)) {
    S.role = tab;
    nOpen = false;
    fx = 1;
    render();
  }
  refresh();
}

/* ---------------------------------------------------------------- showing the data */
function render() {
  const u = S.me;
  document.body.dataset.auth = u ? 'in' : 'out';
  if (u) document.body.dataset.view = 'app';
  if (!u) {
    document.body.dataset.view = onLogin ? 'login' : 'landing';
    $('#notes').hidden = true;
    $('#main').innerHTML = authView();
    return;
  }
  $('#who').textContent = u.name;
  const ok = TABS[u.role];
  if (!ok.includes(S.role)) S.role = ok[0];
  document.querySelectorAll('.tab').forEach((t) => {
    t.hidden = !ok.includes(t.dataset.id);
    t.setAttribute('aria-pressed', t.dataset.id === S.role);
  });
  $('#stats').innerHTML = stats();
  $('#main').innerHTML = S.loaded[S.role] ? V[S.role]() : `<p class="empty">Loading…</p>`;
  if (fx && !matchMedia('(prefers-reduced-motion:reduce)').matches) {
    [...$('#stats').children, ...$('#main').children].forEach((c, i) => {
      c.style.animation = 'up .5s cubic-bezier(.2,.7,.2,1) ' + i * 0.06 + 's backwards';
    });
  }
  fx = 0;
  const c = S.unread;
  $('#bc').textContent = c;
  $('#bc').hidden = !c;
  $('#notes').hidden = !nOpen;
  if (nOpen) {
    $('#notes').innerHTML = '<h2>Notifications</h2>' + pushBox() + list(S.notes, (n) => `<div class='nt'><p>${esc(n.message)}</p><span>${ago(n.createdAt)}</span></div>`, 'No notifications yet.');
  }
}

/** Re-draws the page but keeps what the person is typing, so an automatic refresh never wipes a half-filled form. */
function keepForm(draw) {
  const m = $('#main');
  const vals = {};
  const open = [];
  m.querySelectorAll('input[id],select[id],textarea[id]').forEach((el) => {
    vals[el.id] = el.type === 'checkbox' ? el.checked : el.value;
  });
  m.querySelectorAll('details').forEach((d) => open.push(d.open));
  const a = document.activeElement;
  const focusId = a && m.contains(a) && a.id ? a.id : null;
  let range = null;
  try {
    if (focusId && a.selectionStart != null) range = [a.selectionStart, a.selectionEnd];
  } catch (e) {
    /* some input types have no cursor position */
  }
  draw();
  const m2 = $('#main');
  Object.keys(vals).forEach((id) => {
    const el = document.getElementById(id);
    if (!el || !m2.contains(el) || el.readOnly) return;
    if (el.type === 'checkbox') el.checked = vals[id];
    else el.value = vals[id];
  });
  m2.querySelectorAll('details').forEach((d, i) => {
    if (open[i] !== undefined) d.open = open[i];
  });
  if (focusId) {
    const el = document.getElementById(focusId);
    if (el) {
      el.focus({ preventScroll: true });
      try {
        if (range) el.setSelectionRange(range[0], range[1]);
      } catch (e) {
        /* ignore */
      }
    }
  }
}

/** Which data each tab needs. */
function jobsFor(view) {
  const j = [
    ['me', '/api/auth/me'], // your own profile: so a change made elsewhere (for example an admin verifying your NGO) shows up without logging in again
    ['stats', '/api/stats'],
    ['notes', '/api/notifications?limit=8'],
  ];
  if (view === 'donor') j.push(['mine', '/api/donations/mine']);
  if (view === 'ngo') j.push(['mine', '/api/donations/mine'], ['available', '/api/donations/available?q=' + encodeURIComponent(Q)]);
  if (view === 'volunteer') j.push(['mine', '/api/donations/mine'], ['open', '/api/donations/open-pickups']);
  // (the admin dashboard loads its own data: see KBAdmin.load() in refresh)
  if (view === 'records') {
    j.push(['records', '/api/records']);
    j.push(S.me.role === 'admin' ? ['ov', '/api/admin/overview'] : ['myreports', '/api/reports/mine']);
  }
  return j;
}
function applyData(results) {
  results.forEach(([key, r]) => {
    if (key === 'me') S.me = r.user;
    else if (key === 'stats') S.stats = r.stats;
    else if (key === 'notes') {
      S.notes = r.notifications;
      S.unread = r.unread;
    } else if (key === 'mine') S.list.mine = r.donations;
    else if (key === 'available') S.list.available = r.donations;
    else if (key === 'open') S.list.open = r.donations;
    else if (key === 'records') S.list.records = { rows: r.records, total: r.total, delivered: r.delivered };
    else if (key === 'myreports') S.reports = r.reports;
    else if (key === 'ov') S.demoReset = Boolean(r.demoReset);
  });
}

let seq = 0;
const sigs = {};
/** Fetches fresh data for the open tab and draws it. `background` = an automatic refresh (quiet, keeps your typing). */
async function refresh({ background = false } = {}) {
  if (!S.me) return;
  const my = ++seq;
  const view = S.role;
  let results;
  try {
    results = await Promise.all(jobsFor(view).map(([key, url]) => api('GET', url, null, { background }).then((r) => [key, r])));
  } catch (e) {
    if (!background) fail(e);
    return;
  }
  if (my !== seq || !S.me) return; // a newer refresh replaced this one, or the person logged out
  lastRefresh = Date.now();
  const sig = JSON.stringify(results);
  const changed = sig !== sigs[view];
  sigs[view] = sig;
  applyData(results);
  S.loaded[view] = true;
  if (nOpen && S.unread > 0) {
    S.unread = 0; // the panel is open, so everything counts as seen (on every device)
    api('POST', '/api/notifications/read', {}, { quiet: true }).catch(() => {});
  }
  if (background) {
    if (changed) keepForm(render);
  } else render();
  if (view === 'admin' && window.KBAdmin) await KBAdmin.load({ background });
}

/* ---------------------------------------------------------------- signing in and out */
function resetSession() {
  S.me = null;
  S.loaded = {};
  S.notes = [];
  S.unread = 0;
  S.list = { mine: [], available: [], open: [], records: { rows: [], total: 0, delivered: 0 } };
  S.reports = [];
  S.demoReset = false;
  if (window.KBAdmin) KBAdmin.reset();
  Object.keys(sigs).forEach((k) => delete sigs[k]);
  nOpen = false;
  onLogin = 0;
  PUSH.state = 'checking';
  PUSH.msg = '';
  clearHint();
}
/** The server ended the session (idle too long, or logged out elsewhere). Alerts stay on: the person is the same. */
function sessionEnded(message) {
  resetSession();
  render();
  say(message);
}
async function signOut(m, { automatic = false } = {}) {
  if (S.me) {
    // Pressing "Log out" also stops alerts on this device. (Being logged out automatically after 10 idle
    // minutes does NOT, otherwise there would be nothing left to alert you while the app is closed.)
    if (!automatic) await disablePush({ quiet: true }).catch(() => {});
    try {
      await api('POST', '/api/auth/logout', {}, { quiet: true });
    } catch (e) {
      /* the cookie is cleared by the server or expires by itself */
    }
  }
  resetSession();
  render();
  say(m);
}
function afterLogin(user, welcome) {
  S.me = user;
  S.loaded = {};
  fx = 1;
  lastActive = Date.now();
  touchHint();
  const ok = TABS[user.role];
  S.role = launch && ok.includes(launch.tab) ? launch.tab : ok[0];
  launch = null;
  render();
  if (welcome) say(welcome);
  refresh();
  syncPush();
}

async function doAuth(up) {
  const v = (i) => (($('#a-' + i) || {}).value || '').trim(),
    user = v('user').toLowerCase(),
    pass = ($('#a-pass') || {}).value || '';
  if (!/^[a-z0-9_]{3,20}$/.test(user)) return say('Username: 3 to 20 letters, numbers or underscores.');
  let payload = { username: user, password: pass };
  let role = '';
  if (up) {
    const name = v('name');
    role = v('role');
    if (name.length < 2 || name.length > 40 || /[<>]/.test(name)) return say('Enter a name of 2 to 40 characters without < or >.');
    if (!['donor', 'ngo', 'volunteer'].includes(role)) return say('Choose a valid role.');
    const phone = (($('#a-phone') || {}).value || '').replace(/[\s().-]/g, '');
    if ((role === 'volunteer' || role === 'donor') && !/^\+?\d{7,15}$/.test(phone)) return say('Enter a valid phone number (7 to 15 digits) so people on a delivery can reach you.');
    const lc = role === 'ngo' ? locIn(v) : null;
    if (typeof lc === 'string') return say(lc);
    if (pass.length < 8 || !/[a-z]/i.test(pass) || !/[0-9]/.test(pass)) return say('Password needs 8 or more characters with a letter and a number.');
    payload = { ...payload, name, role, ...(role === 'ngo' ? { location: lc } : { phone }) };
  }
  const r = await api('POST', up ? '/api/auth/register' : '/api/auth/login', payload);
  afterLogin(r.user, up ? (role === 'ngo' ? 'Account created. An admin must verify your NGO before you can request food.' : 'Account created. Welcome!') : '');
}

/* ---------------------------------------------------------------- buttons */
function guard(a, id) {
  const u = S.me;
  if (a === 'login' || a === 'signup' || a === 'mode' || a === 'go' || a === 'home') return false;
  if (!u) {
    say('Log in first.');
    return true;
  }
  if (a === 'role' && !TABS[u.role].includes(id)) {
    say('Your account cannot open that page.');
    return true;
  }
  if (NEED[a] && NEED[a] !== u.role) {
    say('Your account cannot do that.');
    return true;
  }
  if (a === 'req' && u.status !== 'verified') {
    say(
      u.status === 'suspended'
        ? 'Your organisation is suspended, so you cannot request food. Check your notifications for the reason.'
        : u.status === 'rejected'
          ? 'Your application was not approved, so you cannot request food. Check your notifications for the reason.'
          : 'An admin must verify your organisation before you can request food.'
    );
    return true;
  }
  if (a === 'del') {
    const d = S.list.mine.find((x) => String(x.id) === String(id));
    if (!d) {
      say('You can only withdraw your own listings.');
      return true;
    }
    if (d.status !== 'available' || d.removed) {
      say('Only a listing that is still waiting for an NGO can be withdrawn.');
      return true;
    }
  }
  return false;
}

async function run(a, id) {
  if (a === 'role') {
    S.role = id;
    nOpen = false;
    fx = 1;
    render();
    return refresh();
  }
  if (a === 'bell') {
    nOpen = !nOpen;
    if (nOpen && S.unread > 0) {
      S.unread = 0;
      api('POST', '/api/notifications/read', {}, { quiet: true }).catch(() => {});
    }
    render();
    if (nOpen) refreshPushState(); // the browser setting may have changed since last time
    return;
  }
  if (a === 'mode') {
    mode = mode === 'in' ? 'up' : 'in';
    return render();
  }
  if (a === 'go') {
    onLogin = 1;
    scrollTo(0, 0);
    return render();
  }
  if (a === 'home') {
    onLogin = 0;
    scrollTo(0, 0);
    return render();
  }
  if (a === 'login' || a === 'signup') return doAuth(a === 'signup');
  if (a === 'logout') return signOut('Logged out.');
  if (a === 'push-on') return enablePush();
  if (a === 'push-off') return disablePush();
  if (a === 'push-test') return testPush();
  if (a === 'push-check') return refreshPushState();

  // admin dashboard (admin.js): every button opens a screen or a confirmation dialog there
  if (a === 'approve') return window.KBAdmin && KBAdmin.ui('ngo.verify:' + id);
  if (a === 'adm') return window.KBAdmin && KBAdmin.ui(id);
  if (a === 'reset') return window.KBAdmin && KBAdmin.ui('system.reset:');
  if (a === 'rpt') return window.KBAdmin && KBAdmin.reportUi(id);
  if (a === 'list') {
    const v = (i) => $('#f-' + i).value.trim(),
      food = v('food'),
      loc = v('loc'),
      qty = Math.floor(+v('qty')),
      date = v('date'),
      from = v('from'),
      until = v('until');
    if (!food || !loc || !(qty > 0 && qty <= 5000)) return say('Add your business name, food type, portions (up to 5000) and pickup location.');
    if (!from || !until || from >= until) return say('The pickup window must end after it starts.');
    if (!$('#f-safe').checked) return say('Confirm the food safety statement first.');
    if (date && date < isoDay(0)) return say('Choose a pickup date that is today or later.');
    await api('POST', '/api/donations', { food, portions: qty, pickupLocation: loc, availableDate: date, availableFrom: from, availableUntil: until, foodSafetyConfirmed: true });
    say('Listed. NGOs have been notified.');
    return refresh();
  }
  if (a === 'req') {
    if (!S.me.location) return say('Add your organisation location first (the card at the top of this page), so volunteers know where to deliver.');
    await api('POST', `/api/donations/${encodeURIComponent(id)}/request`, {});
    say('Requested. Volunteers have been notified.');
    return refresh();
  }
  if (a === 'take') {
    const r = await api('POST', `/api/donations/${encodeURIComponent(id)}/accept`, {});
    const d = r.donation;
    say('Pickup accepted. Head to ' + d.pickupLocation + '.' + (d.destination && d.destination.hasAddress ? ' The delivery address is now on your card.' : ''));
    return refresh();
  }
  if (a === 'done') {
    const code = (($('#c-' + id) || {}).value || '').trim();
    await api('POST', `/api/donations/${encodeURIComponent(id)}/complete`, { code });
    say('Delivery recorded. Thank you!');
    return refresh();
  }
  if (a === 'loc') {
    const r = locIn((i) => (($('#n-' + i) || {}).value || '').trim());
    if (typeof r === 'string') return say(r);
    const res = await api('PUT', '/api/profile/location', { location: r });
    S.me = res.user;
    say('Location saved. Volunteers will deliver your food here.');
    return render();
  }
  if (a === 'phone') {
    const ph = (($('#f-phone') || {}).value || '').replace(/[\s().-]/g, '');
    if (!/^\+?\d{7,15}$/.test(ph)) return say('Enter a valid phone number (7 to 15 digits).');
    const res = await api('PUT', '/api/profile/phone', { phone: ph });
    S.me = res.user;
    say('Phone number saved.');
    return render();
  }
  if (a === 'del') {
    await api('POST', `/api/donations/${encodeURIComponent(id)}/withdraw`, {});
    say('Listing withdrawn.');
    return refresh();
  }
}

async function act(a, id) {
  if (guard(a, id)) return;
  try {
    await run(a, id);
  } catch (e) {
    fail(e);
    // Somebody else may have changed things first (another NGO requested the food, another volunteer accepted...)
    if (e && (e.status === 404 || e.status === 409)) refresh({ background: true });
  }
}

/* ---------------------------------------------------------------- start up */
async function init() {
  registerSW(); // the background helper that shows phone alerts
  try {
    const c = await api('GET', '/api/config', null, { quiet: true });
    S.cfg = { demoHint: Boolean(c.demoHint), idleMinutes: c.sessionIdleMinutes || 10, push: Boolean(c.push) };
  } catch (e) {
    /* keep the defaults */
  }
  const hinted = hasHint();
  if (!hinted) render(); // show the landing page straight away for new visitors
  let user = null;
  try {
    user = (await api('GET', '/api/auth/session', null, { quiet: true })).user;
  } catch (e) {
    /* not logged in */
  }
  if (user) {
    afterLogin(user, '');
  } else if (hinted) {
    clearHint();
    render();
  }
}
init();

/* ---------------------------------------------------------------- page-wide listeners */
document.addEventListener('click', (e) => {
  const b = e.target.closest('[data-a]');
  if (!b || b.disabled) return;
  b.disabled = true; // stops a double tap from sending the same request twice
  act(b.dataset.a, b.dataset.id).finally(() => {
    b.disabled = false;
  });
});

// NGO search: wait a moment after typing, then ask the server (so it can search ALL listings, not just the first page)
let searchTimer = null;
let searchSeq = 0;
document.addEventListener('input', (e) => {
  if (e.target.id !== 'q') return;
  Q = e.target.value;
  clearTimeout(searchTimer);
  searchTimer = setTimeout(async () => {
    const my = ++searchSeq;
    try {
      const r = await api('GET', '/api/donations/available?q=' + encodeURIComponent(Q), null, { background: true });
      if (my !== searchSeq || !S.me || S.role !== 'ngo') return;
      S.list.available = r.donations;
      const box = $('#avail');
      if (box) box.innerHTML = avail();
    } catch (err) {
      /* the next automatic refresh will try again */
    }
  }, 250);
});

document.addEventListener('click', (e) => {
  const a = e.target.closest('.cta a'),
    t = a && $(a.getAttribute('href'));
  if (!t) return;
  e.preventDefault();
  const y0 = scrollY,
    y1 = Math.max(0, t.getBoundingClientRect().top + y0 - 16),
    d = y1 - y0;
  if (matchMedia('(prefers-reduced-motion:reduce)').matches) return scrollTo(0, y1);
  const T = Math.min(1200, 500 + Math.abs(d) * 0.4),
    t0 = performance.now(),
    f = (n) => {
      const p = Math.min(1, (n - t0) / T);
      scrollTo(0, y0 + d * (p < 0.5 ? 4 * p * p * p : 1 - Math.pow(-2 * p + 2, 3) / 2));
      if (p < 1) requestAnimationFrame(f);
    };
  requestAnimationFrame(f);
});
document.addEventListener('click', (e) => {
  const b = e.target.closest('.eye'),
    i = $('#a-pass');
  if (!b || !i) return;
  const s = i.type === 'password';
  i.type = s ? 'text' : 'password';
  b.classList.toggle('on', s);
  b.setAttribute('aria-pressed', s);
  b.setAttribute('aria-label', s ? 'Hide password' : 'Show password');
});
document.addEventListener('change', (e) => {
  if (e.target.id === 'a-role') {
    const n = e.target.value === 'ngo';
    $('#a-phw').hidden = n;
    $('#a-ngw').hidden = !n;
  }
});
document.addEventListener('keydown', (e) => {
  if (e.key === 'Enter' && e.target.id === 'a-pass') act(mode === 'up' ? 'signup' : 'login');
});

// "Activity" = the person is really using the page. Automatic refreshes do not count.
['click', 'keydown', 'input'].forEach((t) => document.addEventListener(t, () => (lastActive = Date.now())));

// Every 15 s: sign out after the idle time (like before), and tell the server once a minute that the person is still here.
setInterval(() => {
  if (!S.me) return;
  const now = Date.now(),
    idle = now - lastActive;
  if (idle > S.cfg.idleMinutes * 60000) return signOut('Logged out after ' + S.cfg.idleMinutes + ' minutes of inactivity.', { automatic: true });
  if (idle < 60000 && now - lastPing > 60000) {
    lastPing = now;
    touchHint();
    api('POST', '/api/auth/ping', {}, { quiet: true }).catch(() => {});
  }
}, 15e3);

// Every 30 s: pick up changes made on other devices (new pickups, status changes, new notifications).
setInterval(() => {
  if (S.me && !document.hidden) refresh({ background: true });
}, 30e3);
document.addEventListener('visibilitychange', () => {
  if (!document.hidden && S.me && Date.now() - lastRefresh > 5000) refresh({ background: true });
});

// ---- landing extras: scroll reveal, join buttons, and the biting logo with sound ----
(() => {
  const q = s => document.querySelector(s), reduce = matchMedia('(prefers-reduced-motion:reduce)').matches;

  // sections fade up as they scroll into view
  if ('IntersectionObserver' in window && !reduce) {
    const io = new IntersectionObserver(es => es.forEach(e => { if (e.isIntersecting) { e.target.classList.add('in'); io.unobserve(e.target); } }), { threshold: .12 });
    document.querySelectorAll('#more .st,#more .rl,#more .tf,#more details,#more .two,#more .chips,#more .big,#more .eyb,#more .cta2 .btn').forEach(el => {
      el.classList.add('rv'); el.style.transitionDelay = (Array.prototype.indexOf.call(el.parentNode.children, el) % 4) * 80 + 'ms'; io.observe(el);
    });
  }

  // "Join as ..." buttons open the sign-up form with that role already chosen
  document.addEventListener('click', e => {
    const b = e.target.closest('[data-join]'); if (!b) return;
    onLogin = 1; mode = 'up'; scrollTo(0, 0); render();
    const sel = q('#a-role'); if (sel) { sel.value = b.dataset.join; sel.dispatchEvent(new Event('change', { bubbles: true })); }
  });

  // the big logo: tap it to take a bite (new bite marks, flying crumbs, a crunch sound)
  const li = q('.li'), svg = li && li.querySelector('svg'), bm = svg && svg.querySelector('.bm');
  if (!svg || !bm) return;
  const NS = 'http://www.w3.org/2000/svg', MAX = 5, WORDS = ['CRUNCH!', 'NOM!', 'CHOMP!', 'YUM!', 'MMM!'];
  const mk = (t, a) => { const e = document.createElementNS(NS, t); for (const k in a) e.setAttribute(k, a[k]); return e; };
  const defs = mk('defs', {}), mask = mk('mask', { id: 'bm-mask', maskUnits: 'userSpaceOnUse', x: 0, y: 0, width: 320, height: 320 }), holes = mk('g', {});
  mask.append(mk('rect', { width: 320, height: 320, fill: '#fff' }), holes); defs.append(mask); svg.prepend(defs);
  bm.setAttribute('mask', 'url(#bm-mask)');
  svg.setAttribute('role', 'button'); svg.setAttribute('tabindex', '0'); svg.setAttribute('aria-label', 'Take a bite out of the KindBite logo');
  const bar = document.createElement('div'); bar.className = 'bitebar';
  bar.innerHTML = "<span id='bh'>Tap the plate to take a bite</span><button type='button' id='snd' aria-pressed='true'>Sound on</button>";
  const word = document.createElement('span'); word.className = 'biteword'; word.setAttribute('aria-hidden', 'true'); li.append(bar, word);
  const hint = q('#bh'), snd = q('#snd');
  let sound = true, AC, n = 0; const used = [];
  try { sound = localStorage.getItem('kbsound') !== '0'; } catch (e) {}
  const paint = () => { snd.textContent = sound ? 'Sound on' : 'Sound off'; snd.setAttribute('aria-pressed', sound); };
  paint();
  snd.addEventListener('click', () => { sound = !sound; try { localStorage.setItem('kbsound', sound ? '1' : '0'); } catch (e) {} paint(); crunch(); });

  // sounds are made in the browser (no audio file): crisp noise bursts plus a short low "chomp"
  function ctx() { try { AC = AC || new (window.AudioContext || window.webkitAudioContext)(); if (AC.state === 'suspended') AC.resume(); return AC; } catch (e) { return null; } }
  function crunch() {
    if (!sound) return; const a = ctx(); if (!a) return;
    const t = a.currentTime, p = .85 + Math.random() * .35, out = a.createGain(); out.gain.value = .85; out.connect(a.destination);
    const len = a.sampleRate * .2, buf = a.createBuffer(1, len, a.sampleRate), d = buf.getChannelData(0); for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    const burst = (at, f, qf, dur, v) => {
      const s = a.createBufferSource(), fl = a.createBiquadFilter(), g = a.createGain(); s.buffer = buf; fl.type = 'bandpass'; fl.frequency.value = f * p; fl.Q.value = qf;
      g.gain.setValueAtTime(0, t + at); g.gain.linearRampToValueAtTime(v, t + at + .004); g.gain.exponentialRampToValueAtTime(.001, t + at + dur);
      s.connect(fl); fl.connect(g); g.connect(out); s.start(t + at); s.stop(t + at + dur + .02);
    };
    [[0, 2600, 1.4, .05, 1], [.035, 1700, 1.2, .06, .9], [.07, 3300, 1.8, .04, .7], [.105, 1200, 1, .08, .8], [.15, 2200, 1.5, .05, .55]].forEach(x => burst(...x));
    const o = a.createOscillator(), g = a.createGain(); o.type = 'sine'; o.frequency.setValueAtTime(190 * p, t); o.frequency.exponentialRampToValueAtTime(55, t + .12);
    g.gain.setValueAtTime(.0001, t); g.gain.exponentialRampToValueAtTime(.6, t + .01); g.gain.exponentialRampToValueAtTime(.001, t + .17); o.connect(g); g.connect(out); o.start(t); o.stop(t + .2);
  }
  function chime() {
    if (!sound) return; const a = ctx(); if (!a) return; const t = a.currentTime;
    [523, 659, 784].forEach((f, i) => {
      const o = a.createOscillator(), g = a.createGain(), s = t + i * .09; o.type = 'sine'; o.frequency.value = f;
      g.gain.setValueAtTime(.0001, s); g.gain.exponentialRampToValueAtTime(.25, s + .02); g.gain.exponentialRampToValueAtTime(.001, s + .3); o.connect(g); g.connect(a.destination); o.start(s); o.stop(s + .32);
    });
  }

  // the look of a bite
  const grow = (cs, R, from, to) => {
    if (reduce) { cs.forEach(c => c.setAttribute('r', R * to)); return; }
    const t0 = performance.now(), f = t => { const p = Math.min(1, (t - t0) / 160), e = 1 - Math.pow(1 - p, 3); cs.forEach(c => c.setAttribute('r', R * (from + (to - from) * e))); if (p < 1) requestAnimationFrame(f); };
    requestAnimationFrame(f);
  };
  function crumbs(x, y, th) {
    if (reduce) return;
    for (let i = 0; i < 9; i++) {
      const c = mk('circle', { cx: x, cy: y, r: 2 + Math.random() * 3, style: 'fill:' + (i % 3 ? 'light-dark(#E8505B,#FF7A84)' : 'var(--cir)') }); svg.append(c);
      const ang = th + (Math.random() - .5) * 1.6, dist = 34 + Math.random() * 56, dx = Math.cos(ang) * dist, dy = Math.sin(ang) * dist + 26;
      c.animate([{ transform: 'translate(0,0) scale(1)', opacity: 1 }, { transform: `translate(${dx}px,${dy}px) scale(.3)`, opacity: 0 }], { duration: 550 + Math.random() * 350, easing: 'cubic-bezier(.15,.7,.3,1)' }).onfinish = () => c.remove();
    }
  }
  function say(t) {
    word.textContent = t || WORDS[Math.floor(Math.random() * WORDS.length)]; word.style.left = 4 + Math.random() * 14 + '%'; word.style.top = 8 + Math.random() * 22 + '%';
    if (reduce) { word.style.opacity = 1; setTimeout(() => { word.style.opacity = 0; }, 700); return; }
    word.animate([{ opacity: 0, transform: 'scale(.4) rotate(-14deg)' }, { opacity: 1, transform: 'scale(1.15) rotate(-8deg)', offset: .25 }, { opacity: 1, transform: 'scale(1) rotate(-8deg)', offset: .7 }, { opacity: 0, transform: 'translateY(-18px) rotate(-8deg)' }], { duration: 800 });
  }
  const shake = () => { if (!reduce) li.animate([{ transform: 'none' }, { transform: 'translate(-5px,2px) rotate(-1.2deg)' }, { transform: 'translate(4px,-2px) rotate(1deg)' }, { transform: 'translate(-2px,1px)' }, { transform: 'none' }], { duration: 280, easing: 'ease-out' }); };

  function bite() {
    if (n >= MAX) return refill();
    let th = 0, k = 0; do { th = 20 + Math.random() * 230; k++; } while (k < 25 && used.some(u => Math.abs(u - th) < 36));
    used.push(th); n++;
    const r = th * Math.PI / 180, cx = 160 + 74 * Math.cos(r), cy = 164 + 74 * Math.sin(r), tx = -Math.sin(r), ty = Math.cos(r);
    const cs = [-14, 14].map(s => mk('circle', { cx: cx + s * tx, cy: cy + s * ty, r: 0 })); cs.forEach(c => holes.append(c));
    grow(cs, 18, 0, 1); crunch(); crumbs(160 + 68 * Math.cos(r), 164 + 68 * Math.sin(r), r); shake(); say();
    hint.textContent = n >= MAX ? 'Almost gone! Tap for a fresh plate' : 'Bites taken: ' + n + ' of ' + MAX;
  }
  function refill() {
    grow([...holes.children], 18, 1, 0); setTimeout(() => { holes.textContent = ''; }, 200);
    n = 0; used.length = 0; chime(); say('FRESH!'); hint.textContent = 'Fresh plate! Tap to take a bite';
  }
  svg.addEventListener('click', bite);
  svg.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); bite(); } });
})();
