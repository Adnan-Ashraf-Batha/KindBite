/* ---- scroll animations ported from the reference site. Additive only: every DOM change is recorded and undone if an effect fails, nothing from the original page is removed. ---- */
(function () {
  'use strict';
  var D = document, H = D.documentElement, B = D.body, more = D.getElementById('more');
  if (!more || !B || !window.IntersectionObserver || !(window.CSS && CSS.supports && CSS.supports('position', 'sticky'))) return;
  var bs = B.style;
  if (!('translate' in bs) || !('rotate' in bs) || !('scale' in bs)) return;
  var mqRM = null;
  try { mqRM = matchMedia('(prefers-reduced-motion:reduce)'); if (mqRM.matches) return; } catch (x) {}

  var LOGO = 'M16 2A14 14 0 1 0 30 16 5 5 0 0 1 25 11 5 5 0 0 1 20 6 5 5 0 0 1 16 2z';
  var NS = 'http://www.w3.org/2000/svg', PI = Math.PI;
  var clamp = function (v, a, b) { return v < a ? a : v > b ? b : v; };
  var eOut = function (t) { return 1 - Math.pow(1 - t, 3); };
  var eIO = function (t) { return t < .5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2; };
  var $ = function (s, r) { return (r || D).querySelector(s); };
  var $$ = function (s, r) { return Array.prototype.slice.call((r || D).querySelectorAll(s)); };
  var el = function (tag, cls, txt) { var n = D.createElement(tag); if (cls) n.className = cls; if (txt != null) n.textContent = txt; return n; };
  var sv = function (tag, at) { var n = D.createElementNS(NS, tag); for (var k in at) n.setAttribute(k, at[k]); return n; };
  var docTop = function (n) { var y = 0; while (n) { y += n.offsetTop; n = n.offsetParent; } return y; }; // layout position, unaffected by transforms
  var pad2 = function (n) { return (n < 10 ? '0' : '') + n; };
  var fine = function () { try { return matchMedia('(hover:hover) and (pointer:fine)').matches; } catch (x) { return false; } };
  var desk = function () { try { return matchMedia('(min-width:760px)').matches; } catch (x) { return innerWidth >= 760; } };

  /* ---------- engine: one rAF loop that only runs while something is moving ---------- */
  var vh = innerHeight, vw = innerWidth, sy = 0, lastSy = 0, dir = 1, vel = 0, raf = 0, mRaf = 0, booted = false, torn = false;
  var E = [], G = [], fails = [];
  var landing = function () { return B.dataset.view === 'landing'; };
  var introOn = function () { return H.classList.contains('kb-intro'); };
  var schedule = function () { if (!raf && !torn) raf = requestAnimationFrame(frame); };

  function frame(t) {
    raf = 0; if (torn) return;
    sy = window.pageYOffset || 0;
    var d = sy - lastSy; lastSy = sy; if (d) dir = d > 0 ? 1 : -1;
    vel = vel * .8 + d * .2;
    var go = false, on = landing();
    for (var i = 0; i < E.length; i++) {
      var e = E[i]; if (e.dead || !e.update) continue;
      try { if (e.update(t, d, on)) go = true; } catch (x) { fails.push(e.name + ': ' + x.message); kill(e); }
    }
    if (go || d || Math.abs(vel) > .2) schedule();
  }
  function remeasure() {
    vh = innerHeight; vw = innerWidth; sy = window.pageYOffset || 0;
    if (!landing()) return;
    for (var i = 0; i < E.length; i++) {
      var e = E[i]; if (e.dead || !e.measure) continue;
      try { e.measure(); } catch (x) { fails.push(e.name + ': ' + x.message); kill(e); }
    }
    schedule();
  }
  function measureSoon() { if (mRaf || torn) return; mRaf = requestAnimationFrame(function () { mRaf = 0; remeasure(); }); }

  // an effect records an undo step for everything it touches
  function Fx(name) {
    var e = { name: name, u: [], dead: false, update: null, measure: null };
    e.undo = function (f) { e.u.push(f); };
    e.cls = function (n, c) { if (!n.classList.contains(c)) { n.classList.add(c); e.u.push(function () { n.classList.remove(c); }); } };
    e.uncls = function (n, c) { if (n.classList.contains(c)) { n.classList.remove(c); e.u.push(function () { n.classList.add(c); }); } };
    e.ins = function (parent, node, ref) { parent.insertBefore(node, ref || null); e.u.push(function () { if (node.parentNode) node.parentNode.removeChild(node); }); return node; };
    e.mv = function (node, parent) { var p = node.parentNode, nx = node.nextSibling; parent.appendChild(node); e.u.push(function () { if (p) p.insertBefore(node, nx && nx.parentNode === p ? nx : null); }); };
    e.html = function (n) { var h = n.innerHTML; e.u.push(function () { n.innerHTML = h; }); };
    e.on = function (t, ty, fn, o) { t.addEventListener(ty, fn, o); e.u.push(function () { t.removeEventListener(ty, fn, o); }); };
    return e;
  }
  function kill(e) {
    if (e.dead) return; e.dead = true;
    for (var i = e.u.length - 1; i >= 0; i--) { try { e.u[i](); } catch (x) {} }
    e.u.length = 0; e.update = e.measure = null;
  }
  function add(name, make) {
    var e = Fx(name);
    try { make(e); } catch (x) { fails.push(name + ': ' + (x && x.message)); kill(e); return; }
    E.push(e);
  }
  function listen(t, ty, fn, o) { t.addEventListener(ty, fn, o); G.push(function () { t.removeEventListener(ty, fn, o); }); }

  // run fn once the intro overlay is gone (now, if it already is)
  function onIntroEnd(fn) {
    if (!introOn()) { fn(); return; }
    var done = false, mo = null;
    var go = function () { if (done) return; done = true; if (mo) { try { mo.disconnect(); } catch (x) {} } fn(); };
    try { mo = new MutationObserver(function () { if (!introOn()) go(); }); mo.observe(H, { attributes: true, attributeFilter: ['class'] }); } catch (x) { setTimeout(go, 6000); }
    setTimeout(go, 20000);
  }

  // split the text nodes under root into word elements, keeping the markup (<em> and so on) around them
  function splitText(root, make) {
    var tw = D.createTreeWalker(root, NodeFilter.SHOW_TEXT, null), list = [], out = [], n;
    while ((n = tw.nextNode())) list.push(n);
    list.forEach(function (t) {
      if (!/\S/.test(t.data)) return;
      var frag = D.createDocumentFragment();
      t.data.split(/(\s+)/).forEach(function (p) {
        if (!p) return;
        if (/^\s+$/.test(p)) frag.appendChild(D.createTextNode(' '));
        else { var w = make(p); frag.appendChild(w); out.push(w); }
      });
      t.parentNode.replaceChild(frag, t);
    });
    return out;
  }
  // moves the inline-style properties of node back to normal if the effect is undone
  function resetStyle(e, node, props) { e.undo(function () { props.forEach(function (p) { node.style[p] = ''; }); }); }

  /* ---------- 1. floating pill nav with a scroll-spy indicator ---------- */
  function fxNav(e) {
    var names = { about: 'About', how: 'How it works', roles: 'Roles', trust: 'Trust', faq: 'FAQ' };
    var secs = ['about', 'how', 'roles', 'trust', 'faq'].map(function (i) { return D.getElementById(i); }).filter(Boolean);
    if (!secs.length) throw new Error('no sections');
    var nav = el('div', 'kx-nav');
    nav.setAttribute('role', 'navigation'); nav.setAttribute('aria-label', 'Page sections'); nav.setAttribute('aria-hidden', 'true'); nav.inert = true;
    nav.innerHTML = '<button type="button" class="kx-logo" aria-label="Back to top"><svg viewBox="0 0 32 32" aria-hidden="true"><path d="' + LOGO + '"/></svg></button><span class="kx-ind"></span><button type="button" class="kx-cur" aria-expanded="false" aria-haspopup="true">KindBite</button><span class="kx-links">' +
      secs.map(function (s) { return '<a href="#' + s.id + '">' + names[s.id] + '</a>'; }).join('') + '</span>' +
      '<button type="button" class="btn pri" data-a="go">Get started</button>';
    e.ins(B, nav);
    var links = $$('a', nav), ind = $('.kx-ind', nav), cur = $('.kx-cur', nav), top = [], bot = [], act = -2, shown = false, endEl = null, endTop = 1e9, away = false;
    e.on($('.kx-logo', nav), 'click', function () { try { window.scrollTo({ top: 0, behavior: 'smooth' }); } catch (x) { window.scrollTo(0, 0); } });
    var open = function (v) { nav.classList.toggle('kx-open', v); cur.setAttribute('aria-expanded', v ? 'true' : 'false'); };
    e.on(cur, 'click', function (ev) { ev.stopPropagation(); open(!nav.classList.contains('kx-open')); });
    e.on(nav, 'click', function (ev) { if (ev.target.closest && ev.target.closest('.kx-links a')) open(false); });
    e.on(D, 'click', function (ev) { if (nav.classList.contains('kx-open') && !nav.contains(ev.target)) open(false); });
    function place(i) {
      var l = links[i];
      if (!l || !l.offsetWidth) { ind.style.opacity = '0'; return; }
      ind.style.width = l.offsetWidth + 'px'; ind.style.translate = l.offsetLeft + 'px 0'; ind.style.opacity = '1';
    }
    e.measure = function () { top = secs.map(docTop); bot = secs.map(function (s, i) { return top[i] + s.offsetHeight; }); place(act); endEl = $('.kx-end') || $('.cta2'); endTop = endEl ? docTop(endEl) : 1e9; };
    e.update = function () {
      away = endTop - sy < (away ? 92 : 68); // the pill tucks away once the closing panel reaches it, so it never covers the closing words
      var on = sy > vh * .6 && !away;
      if (on !== shown) { shown = on; nav.classList.toggle('on', on); nav.inert = !on; nav.setAttribute('aria-hidden', on ? 'false' : 'true'); if (!on) open(false); }
      var probe = sy + vh * .4, a = -1;
      for (var i = 0; i < secs.length; i++) if (probe >= top[i] && probe < bot[i]) a = i;
      if (a !== act) {
        act = a;
        links.forEach(function (l, i) { l.classList.toggle('on', i === a); if (i === a) l.setAttribute('aria-current', 'location'); else l.removeAttribute('aria-current'); });
        cur.textContent = a >= 0 ? names[secs[a].id] : 'KindBite';
        place(a);
      }
    };
  }

  /* ---------- 2. hero: sticker pills, and the hero drifts and fades as you scroll ---------- */
  function fxHero(e) {
    var hero = $('.hero'), lt = $('.hero .lt'), li = $('.hero .li'), h1 = lt && $('h1', lt);
    if (!hero || !lt || !li || !h1) throw new Error('no hero');
    e.cls(lt, 'kx-rel');
    var scene = $('.scene', li) || li; // the stickers sit on the illustration, so they can never cover the headline
    var stk = ['Share a bite', 'No food left behind'].map(function (t, i) {
      var s = el('span', 'kx-stk kx-s' + i, t); s.setAttribute('aria-hidden', 'true'); s.style.setProperty('--r', (i ? 4 : -5) + 'deg'); return e.ins(scene, s);
    });
    var h0 = 800, last = '';
    e.measure = function () { h0 = hero.offsetHeight || 800; };
    e.update = function (t, d, on) {
      if (!on) return false;
      var p = clamp(sy / (h0 * .85), 0, 1), k = p.toFixed(3);
      if (k === last) return false; last = k;
      if (!p) { lt.style.translate = lt.style.opacity = li.style.translate = li.style.scale = li.style.rotate = li.style.opacity = ''; return false; }
      lt.style.translate = '0 ' + (sy * .2).toFixed(1) + 'px';
      lt.style.opacity = (1 - eIO(clamp((p - .15) / .75, 0, 1))).toFixed(3);
      li.style.translate = '0 ' + (sy * .1).toFixed(1) + 'px';
      li.style.scale = (1 + p * .2).toFixed(3);
      li.style.opacity = (1 - eIO(clamp((p - .3) / .65, 0, 1))).toFixed(3);
      return false;
    };
    resetStyle(e, lt, ['translate', 'opacity']); resetStyle(e, li, ['translate', 'scale', 'rotate', 'opacity']);
    var tm = [];
    onIntroEnd(function () { stk.forEach(function (s, i) { tm.push(setTimeout(function () { s.classList.add('kx-on'); }, 450 + i * 220)); }); });
    e.undo(function () { tm.forEach(clearTimeout); });
  }

  /* ---------- 3. the curved band: text runs along an arch, drifts with time and with the scroll, and swings in from the side ---------- */
  function fxBand(e) {
    var tick = $('.tick', more); if (!tick) throw new Error('no ticker');
    var seen = [];
    $$('.tk span', tick).forEach(function (s) { var t = s.textContent.trim(); if (t && seen.indexOf(t) < 0) seen.push(t); });
    if (!seen.length) seen.push('Feed a smile');
    var SEP = '  •  ', unitTxt = seen.join(SEP).toUpperCase() + SEP;
    var band = el('div', 'kx-band'); band.setAttribute('aria-hidden', 'true');
    var svg = sv('svg', { focusable: 'false' }), arc = sv('path', { id: 'kx-arc', 'class': 'kx-arc', fill: 'none' }), txt = sv('text', { 'class': 'kx-bt' }), tp = sv('textPath', { href: '#kx-arc' });
    txt.appendChild(tp); svg.appendChild(arc); svg.appendChild(txt); band.appendChild(svg);
    e.ins(more, band, tick); e.cls(tick, 'kx-off');
    var sig = '', unit = 0, T = 0, bh = 0;
    function build() {
      var w = band.clientWidth, h = band.clientHeight; if (!w || !h) return;
      var s = w + 'x' + h; if (s === sig) return; sig = s;
      var sw = clamp(h * .42, 52, 96), a = clamp(h * .22, 16, 54), yE = h - sw / 2 - 6, fs = clamp(sw * .38, 18, 34);
      svg.setAttribute('viewBox', '0 0 ' + w + ' ' + h);
      arc.setAttribute('d', 'M-110 ' + yE.toFixed(1) + ' C' + (w * .26).toFixed(1) + ' ' + (yE - a * 1.45).toFixed(1) + ' ' + (w * .74).toFixed(1) + ' ' + (yE - a * 1.45).toFixed(1) + ' ' + (w + 110) + ' ' + (yE - a * .15).toFixed(1));
      arc.setAttribute('stroke-width', sw.toFixed(1));
      txt.style.fontSize = fs + 'px'; txt.setAttribute('dy', (fs * .35).toFixed(1));
      var m = sv('text', { 'class': 'kx-bt' }); m.style.fontSize = fs + 'px'; m.style.visibility = 'hidden'; m.textContent = unitTxt;
      svg.appendChild(m); unit = m.getComputedTextLength(); svg.removeChild(m);
      if (!(unit > 20)) { unit = 0; return; }
      var reps = Math.ceil((arc.getTotalLength() + unit * 2) / unit) + 1, str = ''; for (var i = 0; i < reps; i++) str += unitTxt;
      tp.textContent = str;
    }
    e.measure = function () { build(); T = docTop(band); bh = band.offsetHeight; };
    e.update = function (t, d, on) {
      if (!on || !unit || !(T < sy + vh && T + bh > sy)) return false;
      tp.setAttribute('startOffset', (-((sy * .55) % unit)).toFixed(1)); // moves with the scroll only: no per-frame work while idle
      var k = eOut(clamp((sy + vh - T) / (vh * .55), 0, 1));
      svg.style.rotate = ((1 - k) * -4).toFixed(2) + 'deg';
      svg.style.translate = ((1 - k) * vw * .08).toFixed(1) + 'px ' + ((1 - k) * 34).toFixed(1) + 'px';
      return false;
    };
    resetStyle(e, svg, ['rotate', 'translate']);
  }

  /* ---------- 4. headings: each word slides up out of its own mask when it scrolls into view ---------- */
  function fxHeads(e) {
    var io = new IntersectionObserver(function (en) { en.forEach(function (x) { if (x.isIntersecting) { x.target.classList.add('kx-in'); io.unobserve(x.target); } }); }, { threshold: .3, rootMargin: '0px 0px -6% 0px' });
    e.undo(function () { io.disconnect(); $$('.kx-in', more).forEach(function (n) { n.classList.remove('kx-in'); }); });
    $$('.big', more).forEach(function (h) {
      e.uncls(h, 'rv'); e.html(h);
      var n = 0;
      splitText(h, function (w) { var o = el('span', 'kx-hw'), i = el('span', null, w); o.style.setProperty('--i', n++); o.appendChild(i); return o; });
      io.observe(h);
    });
    $$('.eyb', more).forEach(function (s) { e.uncls(s, 'rv'); e.cls(s, 'kx-e'); io.observe(s); });
  }

  /* ---------- 5. about: the section pins and the paragraph lights up word by word, with pills popping in over it ---------- */
  function fxAbout(e) {
    var sec = $('#about'), wrap = sec && $('.wrap', sec), two = wrap && $('.two', wrap), chips = wrap ? $$('.chips li', wrap) : [];
    if (!sec || !wrap || !two) throw new Error('no about');
    e.cls(sec, 'kx-about'); e.uncls(two, 'rv'); e.html(two);
    var words = splitText(two, function (w) { return el('span', 'kx-wd', w); }), NW = words.length, chars = [], wAt = [];
    if (NW < 6) throw new Error('too few words');
    words.forEach(function (w) { var tx = w.textContent; w.textContent = ''; wAt.push(chars.length); for (var k = 0; k < tx.length; k++) chars.push(w.appendChild(el('span', 'kx-ch', tx[k]))); }); // one span per letter: the light-up wave travels letter by letter
    var N = chars.length;
    var row = el('div', 'kx-pills'); e.ins(wrap, row); // the stickers sit in a row under the text, so they never cover a word
    var pills = chips.map(function (c, i) {
      var p = el('span', 'kx-pill', c.textContent.trim()); p.setAttribute('aria-hidden', 'true'); p.style.setProperty('--r', [-4, 3, -2.5][i % 3] + 'deg'); row.appendChild(p); return p;
    });
    var T = 0, span = 1, st = new Int8Array(N), last = -1;
    e.measure = function () { T = docTop(sec); span = Math.max(1, sec.offsetHeight - wrap.offsetHeight); };
    e.update = function (t, d, on) {
      if (!on) return false;
      var cur = Math.round(clamp((sy - T) / span / .88, 0, 1) * (N + 12) * 2) / 2;
      if (cur === last) return false; last = cur;
      for (var i = 0; i < N; i++) {
        var s = i + 1 <= cur - 10 ? 3 : i + 1 <= cur - 5 ? 2 : i < cur ? 1 : 0, c = chars[i].classList; // 0 waiting, 1 lit (coral), 2 fading, 3 done
        if (s !== st[i]) { st[i] = s; c.toggle('kx-cd', s === 3); c.toggle('kx-cf', s === 2); c.toggle('kx-ca', s === 1); }
      }
      pills.forEach(function (p, i) { p.classList.toggle('kx-on', cur > N * (.62 + i * .12)); });
      return false;
    };
  }

  /* ---------- 6. how it works: one ribbon winds around the four steps, is drawn as you scroll, and a round marker leads it, rolling as it goes ---------- */
  function fxHow(e) {
    var sec = $('#how'), steps = sec && $('.steps', sec), cards = steps ? $$('.st', steps) : [];
    if (cards.length < 2) throw new Error('no steps');
    e.cls(sec, 'kx-how');
    cards.forEach(function (c) {
      e.uncls(c, 'rv');
      var td = c.style.transitionDelay; if (td) { c.style.transitionDelay = ''; e.undo(function () { c.style.transitionDelay = td; }); }
    });
    e.undo(function () { cards.forEach(function (c) { c.classList.remove('kx-on'); }); });
    var svg = sv('svg', { 'class': 'kx-path', 'aria-hidden': 'true', focusable: 'false' }), pb = sv('path', { 'class': 'kx-pb' }), pd = sv('path', { 'class': 'kx-pd', pathLength: '1' }), hd = sv('g', { 'class': 'kx-head' });
    var hl = sv('path', { 'class': 'kx-hl', d: LOGO, transform: 'translate(-11.2 -11.2) scale(.7)' });
    hd.appendChild(sv('circle', { 'class': 'kx-hb', r: '15' })); hd.appendChild(hl);
    // The logo rolls along the ribbon like a wheel: it turns clockwise as it moves down, back the other way as you scroll up, and stands still when you stop.
    // In your reference recording it turns by the distance it has travelled, about 4.9 degrees per px (one full turn per ~73 px of ribbon), so that is the rate used here.
    // This ribbon winds, so on a long sweep the marker covers far more ribbon than page: there the turn is capped at CAP px of ribbon per px of scroll,
    // which keeps it about as fast as in your recording (and stops it flickering on a wide screen). The turn is worked out from the scroll position alone, so it always reverses cleanly.
    var ROLL = 4.9, CAP = 1.2, rollA = [0];
    svg.appendChild(pb); svg.appendChild(pd); svg.appendChild(hd);
    e.ins(steps, svg); // last child, so the :nth-child zigzag of the cards is untouched
    var pts = [], cum = [], nodeL = [], anch = [], Ltot = 1, sig = '', T = 0, onS = [], lastK = '';

    // The ribbon is a snake: it sweeps across the gap above a card, turns round the card's outer side (the badge sits on that turn),
    // sweeps back across the gap below it, and so on down the page. Every sweep is an S with a small loop in the middle.
    function build() {
      var SW = steps.offsetWidth, rc = steps.getBoundingClientRect(), vwE = H.clientWidth || vw;
      var exL = Math.max(0, rc.left), exR = Math.max(0, vwE - rc.right); // room from the steps box to the edges of the screen
      var nodes = cards.map(function (c, k) {
        var b = $('i', c), L = c.offsetLeft, Tp = c.offsetTop, w = c.offsetWidth, h = c.offsetHeight;
        return { sd: k % 2 ? 1 : -1, L: L, R: L + w, T: Tp, B: Tp + h, x: L + b.offsetLeft + b.offsetWidth / 2, y: Tp + b.offsetTop + b.offsetHeight / 2 };
      });
      var s = SW + '|' + exL.toFixed(0) + '|' + exR.toFixed(0) + '|' + steps.offsetHeight + '|' + nodes.map(function (n) { return [n.L, n.R, n.T, n.B, n.x, n.y].join(','); }).join('|');
      if (s === sig) return; sig = s;
      pts = []; cum = []; nodeL = [];
      function pt(x, y) {
        var n = pts.length;
        if (n) { var dd = Math.hypot(x - pts[n - 1][0], y - pts[n - 1][1]); if (dd < .05) return; cum.push(cum[n - 1] + dd); } else cum.push(0);
        pts.push([x, y]);
      }
      function bez(x0, y0, x1, y1, x2, y2, x3, y3) {
        var n = Math.max(8, Math.ceil((Math.hypot(x1 - x0, y1 - y0) + Math.hypot(x2 - x1, y2 - y1) + Math.hypot(x3 - x2, y3 - y2)) / 5));
        for (var i = 1; i <= n; i++) { var t = i / n, u = 1 - t, a = u * u * u, b = 3 * u * u * t, c = 3 * u * t * t, d = t * t * t; pt(a * x0 + b * x1 + c * x2 + d * x3, a * y0 + b * y1 + c * y2 + d * y3); }
      }
      var m = nodes.length, gapMin = 1e9, k, n;
      for (k = 0; k < m - 1; k++) gapMin = Math.min(gapMin, nodes[k + 1].T - nodes[k].B);
      var clr = clamp(gapMin * .2, 24, 40);              // how far the ribbon keeps from a card above or below it
      var rl = clamp(gapMin * .2, 16, 50);               // radius of the loops
      var tipD = Math.abs(nodes[0].x - (nodes[0].sd < 0 ? nodes[0].L : nodes[0].R));
      var ah = clamp(tipD * 1.8, 34, 104);               // how far the turn reaches back from its outermost point
      // one sweep from (x0, y0) to (x1, y1): flat at both ends, drifting down in a gentle S wave, with a round loop that hangs below the line.
      // The loop is an excursion in the moving frame of the line itself (it leaves and rejoins the line with the same heading), so there is no kink.
      function sweep(x0, y0, x1, y1, loop) {
        var dir = x1 > x0 ? 1 : -1, dx = x1 - x0, adx = Math.abs(dx), dy = y1 - y0, A = clamp(dy * .2, 0, 30), i, j;
        var bp = [], bs = [0], nb = Math.max(8, Math.ceil(adx / 2.5));
        for (i = 0; i <= nb; i++) {
          var u = i / nb, sm = u * u * (3 - 2 * u);
          bp.push([x0 + dx * u, y0 + dy * sm + A * Math.sin(2 * PI * u) * Math.sin(PI * u)]);
          if (i) bs.push(bs[i - 1] + Math.hypot(bp[i][0] - bp[i - 1][0], bp[i][1] - bp[i - 1][1]));
        }
        var tot = bs[nb], v = rl * .36, adv = 2 * PI * v;
        function at(sv) { // point and unit tangent on the base line at arc length sv
          var lo = 0, hi = nb; while (lo < hi - 1) { var mid = (lo + hi) >> 1; if (bs[mid] <= sv) lo = mid; else hi = mid; }
          var sg = bs[hi] - bs[lo] || 1, f = clamp((sv - bs[lo]) / sg, 0, 1), tx = bp[hi][0] - bp[lo][0], ty = bp[hi][1] - bp[lo][1], tl = Math.hypot(tx, ty) || 1;
          return [bp[lo][0] + tx * f, bp[lo][1] + ty * f, tx / tl, ty / tl];
        }
        if (!loop || adx < rl * 5.5 || tot < adv * 2.4) { for (i = 1; i <= nb; i++) pt(bp[i][0], bp[i][1]); return; }
        var s0 = tot * .3, s1 = s0 + adv, side = dir > 0 ? 1 : -1, ns = 56;
        for (i = 1; i <= nb && bs[i] <= s0; i++) pt(bp[i][0], bp[i][1]);
        for (j = 1; j <= ns; j++) {
          var th = 2 * PI * j / ns, q = at(s0 + adv * j / ns), o1 = rl * Math.sin(th), o2 = rl * (1 - Math.cos(th)) * side;
          pt(q[0] + q[2] * o1 - q[3] * o2, q[1] + q[3] * o1 + q[2] * o2);
        }
        for (i = 1; i <= nb; i++) if (bs[i] > s1) pt(bp[i][0], bp[i][1]);
        pt(bp[nb][0], bp[nb][1]);
      }
      // the turn round card j: from above it, out to the badge, back below it. sd: -1 turns on the left, +1 on the right
      function turn(nd) {
        var sd = nd.sd, tx = nd.x, cy = nd.y, bt = cy - (nd.T - clr), bb = nd.B + clr - cy, K = .5523, xe = tx - sd * ah;
        bez(xe, cy - bt, xe + sd * K * ah, cy - bt, tx, cy - K * bt, tx, cy);
        return function () { bez(tx, cy, tx, cy + K * bb, xe + sd * K * ah, cy + bb, xe, cy + bb); };
      }
      var n0 = nodes[0], nl = nodes[m - 1], SH = steps.offsetHeight;
      var yIn = n0.T - clr, lead = Math.max(40, Math.min(170, yIn - 22));
      pt(SW + exR + 5, yIn - lead);
      sweep(SW + exR + 5, yIn - lead, n0.x - n0.sd * ah, yIn, true);
      var apex = [];
      for (k = 0; k < m; k++) {
        n = nodes[k];
        var rest = turn(n); apex[k] = pts.length - 1; rest();
        if (k < m - 1) { var nx2 = nodes[k + 1]; sweep(n.x - n.sd * ah, n.B + clr, nx2.x - nx2.sd * ah, nx2.T - clr, true); }
      }
      var yOut = nl.B + clr, tail = Math.max(40, Math.min(170, SH - yOut - 26));
      sweep(nl.x - nl.sd * ah, yOut, nl.sd < 0 ? SW + exR + 5 : -exL - 5, yOut + tail, true);
      // The line was sampled every few pixels (about 2,300 points); painting that many segments on every scroll frame made scrolling choppy.
      // Thin it to the same curve within 0.2px (about a quarter of the points). Everything below (the marker, the lit steps, the drawn length) is measured on the thinned line.
      (function () {
        var N = pts.length, keep = new Uint8Array(N), must = [0].concat(apex, [N - 1]).sort(function (a, b) { return a - b; }), st = [], i, q;
        for (i = 0; i < must.length; i++) keep[must[i]] = 1;
        for (i = 0; i < must.length - 1; i++) if (must[i + 1] - must[i] > 1) st.push([must[i], must[i + 1]]);
        while (st.length) {
          q = st.pop(); var a = q[0], c = q[1], ax = pts[a][0], ay = pts[a][1], dx = pts[c][0] - ax, dy = pts[c][1] - ay, dl = Math.hypot(dx, dy) || 1, mx = -1, mi = -1;
          for (i = a + 1; i < c; i++) { var dd = Math.abs((pts[i][0] - ax) * dy - (pts[i][1] - ay) * dx) / dl; if (dd > mx) { mx = dd; mi = i; } }
          if (mx > .2) { keep[mi] = 1; if (mi - a > 1) st.push([a, mi]); if (c - mi > 1) st.push([mi, c]); }
        }
        var np = [], map = [];
        for (i = 0; i < N; i++) if (keep[i]) { map[i] = np.length; np.push(pts[i]); }
        pts = np; cum = [0];
        for (i = 1; i < pts.length; i++) cum.push(cum[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
        nodeL = apex.map(function (ix) { return cum[map[ix]]; });
      })();
      Ltot = cum[cum.length - 1] || 1;
      // scroll position -> length along the ribbon, piece by piece: the marker is on a badge exactly when that step lights up
      anch = [[pts[0][1] - vh * .3, 0]]; nodes.forEach(function (nd, j) { anch.push([nd.y, nodeL[j]]); }); anch.push([pts[pts.length - 1][1] + 24, Ltot]);
      rollA = [0]; // degrees turned at each of those anchors
      for (var ri = 1; ri < anch.length; ri++) rollA.push(rollA[ri - 1] + ROLL * Math.min(anch[ri][1] - anch[ri - 1][1], CAP * Math.max(1, anch[ri][0] - anch[ri - 1][0])));
      var d = 'M' + pts.map(function (p) { return p[0].toFixed(1) + ' ' + p[1].toFixed(1); }).join('L');
      pb.setAttribute('d', d); pd.setAttribute('d', d);
      onS = []; lastK = '';
    }
    function lenAt(ty) {
      var a = anch, i = 1;
      if (ty <= a[0][0]) return 0; if (ty >= a[a.length - 1][0]) return Ltot;
      while (i < a.length && a[i][0] < ty) i++;
      var p = a[i - 1], q = a[i]; return p[1] + (q[1] - p[1]) * (ty - p[0]) / Math.max(1, q[0] - p[0]);
    }
    function rollAt(ty) { // how far the logo has turned (degrees) at this scroll position: the same piecewise-linear lookup as lenAt
      var a = anch, i = 1;
      if (ty <= a[0][0]) return 0; if (ty >= a[a.length - 1][0]) return rollA[rollA.length - 1];
      while (i < a.length && a[i][0] < ty) i++;
      return rollA[i - 1] + (rollA[i] - rollA[i - 1]) * (ty - a[i - 1][0]) / Math.max(1, a[i][0] - a[i - 1][0]);
    }
    function pointAt(L) {
      var lo = 0, hi = cum.length - 1;
      while (lo < hi - 1) { var mid = (lo + hi) >> 1; if (cum[mid] <= L) lo = mid; else hi = mid; }
      var sg = cum[hi] - cum[lo] || 1, u = clamp((L - cum[lo]) / sg, 0, 1);
      return [pts[lo][0] + (pts[hi][0] - pts[lo][0]) * u, pts[lo][1] + (pts[hi][1] - pts[lo][1]) * u];
    }
    e.measure = function () { build(); T = docTop(steps); };
    e.update = function (t, d, on) {
      if (!on || pts.length < 2) return false;
      var ty = sy + vh * .62 - T, L = lenAt(ty), k = L.toFixed(1);
      if (k === lastK) return false; lastK = k;
      pd.style.strokeDashoffset = String(1 - L / Ltot);
      var p = pointAt(L);
      hd.setAttribute('transform', 'translate(' + p[0].toFixed(1) + ' ' + p[1].toFixed(1) + ')');
      hl.setAttribute('transform', 'rotate(' + (rollAt(ty) % 360).toFixed(1) + ') translate(-11.2 -11.2) scale(.7)');
      hd.style.opacity = L > 2 && L < Ltot - 2 ? '1' : '0';
      for (var i = 0; i < cards.length; i++) { var o = L >= nodeL[i] - 24; if (o !== onS[i]) { onS[i] = o; cards[i].classList.toggle('kx-on', o); } }
      return false;
    };
  }

  /* ---------- 7. roles: the heading stays put while the cards slide up over it; a coral blob grows from the pointer on hover ---------- */
  function fxRoles(e) {
    var sec = $('#roles'), wrap = sec && $('.wrap', sec), eyb = wrap && $('.eyb', wrap), big = wrap && $('.big', wrap), rls = wrap && $('.rls', wrap), cards = rls ? $$('.rl', rls) : [];
    if (!cards.length || !eyb || !big) throw new Error('no roles');
    e.cls(sec, 'kx-roles');
    var stk = el('div', 'kx-sticky'); e.ins(wrap, stk, eyb); e.mv(eyb, stk); e.mv(big, stk);
    cards.forEach(function (c) {
      e.uncls(c, 'rv');
      var td = c.style.transitionDelay; if (td) { c.style.transitionDelay = ''; e.undo(function () { c.style.transitionDelay = td; }); }
      resetStyle(e, c, ['translate']);
    });
    var tops = [], fac = [1, .45, .8, .3], last = [], hTop = 0, hH = 1, lastO = '';
    resetStyle(e, stk, ['opacity']);
    e.measure = function () { tops = cards.map(docTop); hH = Math.max(1, stk.offsetHeight); hTop = parseFloat(getComputedStyle(stk).top) || 0; lastO = ''; };
    e.update = function (t, d, on) {
      if (!on) return false;
      var top = 1e9;
      for (var i = 0; i < cards.length; i++) {
        var u = clamp((sy + vh - tops[i]) / (vh * .6), 0, 1), v = vw < 600 ? '0.0' : ((1 - eOut(u)) * 110 * fac[i % fac.length]).toFixed(1);
        if (v !== last[i]) { last[i] = v; cards[i].style.translate = v === '0.0' ? '' : '0 ' + v + 'px'; }
        top = Math.min(top, tops[i] + (parseFloat(v) || 0) - sy);
      }
      var o = clamp((top - hTop) / hH, 0, 1).toFixed(2); // the heading fades out as the cards slide over it, so no stray letters show in the gaps between them
      if (o !== lastO) { lastO = o; stk.style.opacity = o === '1.00' ? '' : o; }
      return false;
    };
    if (fine()) cards.forEach(function (c) {
      var set = function (ev) { var r = c.getBoundingClientRect(); c.style.setProperty('--kx', (ev.clientX - r.left).toFixed(0) + 'px'); c.style.setProperty('--ky', (ev.clientY - r.top).toFixed(0) + 'px'); };
      e.on(c, 'pointerenter', function (ev) { if (ev.pointerType && ev.pointerType !== 'mouse') return; set(ev); c.classList.add('kx-hv'); });
      e.on(c, 'pointerleave', function (ev) { set(ev); c.classList.remove('kx-hv'); });
      e.undo(function () { c.classList.remove('kx-hv'); c.style.removeProperty('--kx'); c.style.removeProperty('--ky'); });
    });
  }

  /* ---------- 8. trust: the cards pin as a stack on a coral panel, the top one flicks away as you scroll; a pointer-following arrow cursor ---------- */
  function fxTrust(e) {
    var sec = $('#trust'), wrap = sec && $('.wrap', sec), tfs = wrap && $('.tfs', wrap), cards = tfs ? $$('.tf', tfs) : [], N = cards.length;
    if (N < 3) throw new Error('no cards');
    e.cls(sec, 'kx-trust');
    var track = el('div', 'kx-track'); track.style.setProperty('--kn', N - 1);
    e.ins(wrap, track, tfs); e.mv(tfs, track);
    cards.forEach(function (c, i) {
      e.uncls(c, 'rv');
      var td = c.style.transitionDelay; if (td) { c.style.transitionDelay = ''; e.undo(function () { c.style.transitionDelay = td; }); }
      e.ins(c, el('span', 'kx-no', pad2(i + 1) + ' / ' + pad2(N)), c.firstChild);
      c.style.zIndex = String(N - i);
      resetStyle(e, c, ['zIndex', 'translate', 'rotate', 'scale', 'opacity', 'visibility']);
    });
    var pg = el('div', 'kx-pg'); pg.setAttribute('aria-hidden', 'true');
    var ticks = cards.map(function () { var i = el('i'); pg.appendChild(i); return i; });
    e.ins(tfs, pg);
    var cur = el('div', 'kx-cursor'); cur.setAttribute('aria-hidden', 'true'); cur.innerHTML = '<svg viewBox="0 0 24 24"><path d="M12 5v14M6 13l6 6 6-6"/></svg>'; e.ins(B, cur);
    var rs = [-3, 2.6, -2, 3, -2.6, 1.8], T = 0, span = 1, topOff = 0, stageH = 600, lastT = -1, lastIdx = -1;
    e.measure = function () {
      T = docTop(track); span = Math.max(1, track.offsetHeight - tfs.offsetHeight); stageH = tfs.offsetHeight; topOff = parseFloat(getComputedStyle(tfs).top) || 0; lastT = -1;
    };
    function paint(t) {
      for (var i = 0; i < N; i++) {
        var c = cards[i], d = i - t, y = 0, r = rs[i % rs.length], s = 1, o = 1, vis = true;
        if (d <= -1) vis = false;
        else if (d < 0) { var f = -d; y = -f * f * stageH * 1.05; r += f * (i % 2 ? 9 : -9); s = 1 - f * .04; }
        else { var k = Math.min(d, 3); y = k * 16; s = 1 - k * .045; r = rs[i % rs.length] * Math.min(1, .35 + k * .65); if (d > 2.6) o = clamp(1 - (d - 2.6) * 2.5, 0, 1); }
        c.style.visibility = vis ? '' : 'hidden';
        c.style.translate = '-50% calc(-50% + ' + y.toFixed(1) + 'px)'; c.style.rotate = r.toFixed(2) + 'deg'; c.style.scale = s.toFixed(3); c.style.opacity = o.toFixed(2);
      }
      var a = Math.round(t); if (a !== lastIdx) { lastIdx = a; ticks.forEach(function (x, i) { x.classList.toggle('on', i === a); }); }
    }
    var cx = 0, cy = 0, tx = 0, ty = 0, inside = false;
    if (fine()) {
      e.cls(tfs, 'kx-nocur');
      e.on(tfs, 'pointerenter', function (ev) { if (ev.pointerType && ev.pointerType !== 'mouse') return; inside = true; tx = cx = ev.clientX; ty = cy = ev.clientY; cur.style.translate = cx + 'px ' + cy + 'px'; cur.classList.add('on'); schedule(); });
      e.on(tfs, 'pointermove', function (ev) { if (!inside) return; tx = ev.clientX; ty = ev.clientY; schedule(); });
      e.on(tfs, 'pointerleave', function () { inside = false; cur.classList.remove('on'); });
    }
    resetStyle(e, cur, ['translate']);
    e.update = function (t, d, on) {
      if (!on) return false;
      var p = clamp((sy + topOff - T) / span, 0, 1), tt = clamp(p / .94, 0, 1) * (N - 1);
      if (Math.abs(tt - lastT) > .0005) { lastT = tt; paint(tt); }
      if (!inside) return false;
      cx += (tx - cx) * .22; cy += (ty - cy) * .22;
      cur.style.translate = cx.toFixed(1) + 'px ' + cy.toFixed(1) + 'px'; cur.classList.toggle('up', dir < 0);
      return Math.abs(tx - cx) + Math.abs(ty - cy) > .4;
    };
  }

  /* ---------- 9. faq: sticky heading with a calm plate (the ring turns with the scroll), answers fade in ---------- */
  function fxFaq(e) {
    var sec = $('#faq'), wrap = sec && $('.wrap', sec), eyb = wrap && $('.eyb', wrap), big = wrap && $('.big', wrap), list = wrap && $('.faq', wrap);
    if (!eyb || !big || !list) throw new Error('no faq');
    e.cls(sec, 'kx-faq');
    var fh = el('div', 'kx-fh'); e.ins(wrap, fh, eyb); e.mv(eyb, fh); e.mv(big, fh);
    var plate = el('div', 'kx-plate'); plate.setAttribute('aria-hidden', 'true');
    var RING = 'NO FOOD LEFT BEHIND • SHARE A BITE • FEED A SMILE • KIND TO FOOD • ';
    plate.innerHTML = '<svg viewBox="0 0 250 250" focusable="false"><defs><path id="kx-ringp" d="M125 125m-104 0a104 104 0 1 1 208 0a104 104 0 1 1-208 0"/></defs>' +
      '<g class="kx-rg"><text><textPath href="#kx-ringp">' + RING + '</textPath></text></g>' +
      '<g class="kx-bd"><path class="kx-pbody" transform="translate(45 45) scale(5)" d="' + LOGO + '"/>' +
      '<text class="kx-q" x="125" y="158" text-anchor="middle">?</text><path class="kx-ok" d="M96 128l20 20 38-42"/></g></svg>';
    e.ins(fh, plate);
    var ring = $('.kx-rg', plate), rtext = $('.kx-rg text', plate), fitSig = '', last = '';
    function fit() { // stretch the ring text so it closes exactly around the circle
      if (!plate.offsetWidth) return;
      var s = plate.offsetWidth + '|' + (D.fonts && D.fonts.status); if (s === fitSig) return; fitSig = s;
      var m = sv('text', {}); m.textContent = RING; m.style.visibility = 'hidden'; ring.appendChild(m);
      var len = m.getComputedTextLength(), ls = parseFloat(getComputedStyle(m).letterSpacing) || 0; ring.removeChild(m);
      var n = RING.length; if (len > 40) rtext.style.letterSpacing = (ls + (2 * PI * 104 - len) / n).toFixed(2) + 'px';
    }
    e.measure = fit;
    var vis = true; // the ring only turns while its plate is on screen: restyling an off-screen SVG group costs a layout on every scroll frame for nothing
    try { var io = new IntersectionObserver(function (en) { vis = en[en.length - 1].isIntersecting; }, { rootMargin: '160px 0px' }); io.observe(plate); e.undo(function () { io.disconnect(); }); } catch (x) {}
    e.on(list, 'toggle', function () { plate.classList.toggle('kx-aha', !!$('details[open]', list)); }, true);
    e.undo(function () { plate.classList.remove('kx-aha'); });
    e.update = function (t, d, on) {
      if (!on) return false;
      if (!vis) return false;
      var k = (sy * .12 % 360).toFixed(1); if (k === last) return false; last = k;
      ring.style.rotate = k + 'deg'; return false;
    };
  }

  /* ---------- 10. the closing panel: coral, rounded, with a swirl behind and a giant wordmark that rises into place ---------- */
  function fxEnd(e) {
    var cta = $('.cta2', more), foot = $('.foot', more);
    if (!cta || !foot) throw new Error('no ending');
    var end = el('div', 'kx-end'); e.ins(more, end, cta); e.mv(cta, end); e.mv(foot, end);
    var sw = sv('svg', { 'class': 'kx-sw', 'aria-hidden': 'true', focusable: 'false' }), pa = sv('path', {}), pc = sv('path', {}); sw.appendChild(pa); sw.appendChild(pc); e.ins(end, sw, end.firstChild);
    var g = el('div', 'kx-giant'), gs = el('span', null, 'KindBite'); g.setAttribute('aria-hidden', 'true'); g.appendChild(gs); e.ins(end, g);
    var T = 0, gT = 0, gH = 1, swSig = '', fitSig = '', last = '';
    function trochoid(w, y0, R, sp, amp, ph) {
      var out = [], max = (w + 4 * R) / sp;
      for (var th = 0; th <= max; th += .09) out.push((-2 * R + sp * th - R * Math.sin(th + ph)).toFixed(1) + ' ' + (y0 + amp * Math.sin(th * .16 + ph) - R * Math.cos(th + ph)).toFixed(1));
      return 'M' + out.join('L');
    }
    function swirl() {
      var w = end.clientWidth, h = end.offsetHeight; if (!w || !h) return;
      var s = w + 'x' + h; if (s === swSig) return; swSig = s;
      sw.setAttribute('viewBox', '0 0 ' + w + ' ' + h);
      pa.setAttribute('d', trochoid(w, h * .2, 58, 34, 26, 0)); pc.setAttribute('d', trochoid(w, h * .56, 44, 28, 34, 2));
    }
    function fit() { // the wordmark spans the panel
      var w = end.clientWidth; if (!w) return;
      var s = w + '|' + (D.fonts && D.fonts.status); if (s === fitSig) return; fitSig = s;
      g.style.fontSize = '100px'; var gw = gs.offsetWidth; if (!gw) return;
      g.style.fontSize = clamp(100 * (w * .94) / gw, 40, 520).toFixed(1) + 'px';
    }
    e.measure = function () { fit(); swirl(); T = docTop(end); gT = docTop(g); gH = g.offsetHeight || 1; };
    e.update = function (t, d, on) {
      if (!on) return false;
      var p = clamp((sy + vh - T) / (vh * .75), 0, 1), q = clamp((sy + vh - gT) / (gH * .95), 0, 1), k = p.toFixed(3) + '|' + q.toFixed(3);
      if (k === last) return false; last = k;
      end.style.scale = p >= 1 ? '' : (.93 + .07 * eOut(p)).toFixed(4);
      g.style.translate = q >= 1 ? '' : '0 ' + ((1 - eOut(q)) * 62).toFixed(1) + '%';
      sw.style.translate = '0 ' + (-p * 26).toFixed(1) + 'px';
      return false;
    };
    resetStyle(e, end, ['scale']); resetStyle(e, g, ['translate', 'fontSize']); resetStyle(e, sw, ['translate']);
  }

  /* ---------- start ---------- */
  function teardown() {
    torn = true; E.forEach(kill); E.length = 0; G.forEach(function (f) { try { f(); } catch (x) {} }); G.length = 0; H.classList.remove('kb-fx');
  }
  function boot() {
    if (booted || torn) return; booted = true;
    vh = innerHeight; vw = innerWidth; sy = lastSy = window.pageYOffset || 0;
    H.classList.add('kb-fx');
    add('nav', fxNav); add('hero', fxHero); add('band', fxBand); add('heads', fxHeads); add('about', fxAbout);
    add('how', fxHow); add('roles', fxRoles); add('trust', fxTrust); add('faq', fxFaq); add('end', fxEnd);
    listen(window, 'scroll', schedule, { passive: true });
    listen(window, 'resize', measureSoon);
    listen(window, 'orientationchange', measureSoon);
    listen(window, 'load', measureSoon);
    try { var mo = new MutationObserver(measureSoon); mo.observe(B, { attributes: true, attributeFilter: ['data-view', 'data-auth'] }); G.push(function () { mo.disconnect(); }); } catch (x) {}
    try { if (window.ResizeObserver) { var ro = new ResizeObserver(measureSoon); ro.observe(more); G.push(function () { ro.disconnect(); }); } } catch (x) {}
    try { if (D.fonts) { if (D.fonts.ready) D.fonts.ready.then(measureSoon); if (D.fonts.addEventListener) listen(D.fonts, 'loadingdone', measureSoon); } } catch (x) {}
    remeasure(); frame(performance.now());
  }
  // while the intro covers the page, get everything ready once the page and its fonts have settled; otherwise start now
  function early() {
    var go = function () { if (booted) return; if (window.requestIdleCallback) requestIdleCallback(boot, { timeout: 900 }); else setTimeout(boot, 120); };
    var fonts = function () { var p = D.fonts && D.fonts.ready; if (!p) return go(); var t = setTimeout(go, 2500); p.then(function () { clearTimeout(t); go(); }, go); };
    if (D.readyState === 'complete') fonts(); else window.addEventListener('load', fonts, { once: true });
  }
  try { var rm = function (ev) { if (ev.matches) teardown(); }; if (mqRM.addEventListener) mqRM.addEventListener('change', rm); else if (mqRM.addListener) mqRM.addListener(rm); } catch (x) {}
  window.kbFx = {
    list: function () { return E.map(function (e) { return e.name + (e.dead ? ':dead' : ''); }); },
    fails: function () { return fails.slice(); }, booted: function () { return booted; }, remeasure: remeasure, teardown: teardown,
    kill: function (n) { E.forEach(function (e) { if (e.name === n) kill(e); }); }
  };
  if (introOn()) { onIntroEnd(boot); early(); } else boot();
}());
