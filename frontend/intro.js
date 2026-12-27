// ---- intro: a full round logo takes a bite, then the page opens through the bite ----
// Every frame is drawn from one clock by render(t), and all timings (ms) are in the TL table below.
// The sound is synthesised in the browser (makeVoice: no audio files) and cued from that same clock. Browsers only allow sound after a
// tap, so the intro plays straight through on its own, and the sound joins in by itself where the browser allows it (or on the first tap or key).
// Handy in the console: kbIntro.seek(1500) scrubs to a moment, kbIntro.skip() jumps to the page.
(() => {
  const root = document.documentElement, ov = document.getElementById('kbi');
  if (!ov || !root.classList.contains('kb-intro')) return; // reduced motion, or no gate: nothing to do
  window.__kbOK = 1; clearTimeout(window.__kbFs);          // this script is running, so the head script's failsafe can stand down
  const release = () => root.classList.remove('kb-hold'), clear = () => root.classList.remove('kb-intro', 'kb-hold');
  // Shared state and the one exit door. finish() is safe to call at any moment, even if setup failed half way,
  // so no failure can ever leave the page covered, unclickable or unscrollable.
  let others = [], raf = 0, wd = 0, done = false, onKey = null, onResize = null;
  const AC = window.AudioContext || window.webkitAudioContext;
  let pref = true; try { pref = localStorage.getItem('kbsound') !== '0'; } catch (e) {} // the same switch as the page's own "Sound on" button
  let actx = null, bus = null, voice = null, noAudio = !AC, tapAt = 0;
  const live = () => !!actx && actx.state === 'running', wants = () => pref && !noAudio;
  function finish() {
    if (done) return; done = true; cancelAnimationFrame(raf); clearTimeout(wd); clear();
    others.forEach(n => { n.inert = false; }); root.style.overflow = ''; root.style.scrollbarGutter = '';
    if (onResize) removeEventListener('resize', onResize); if (onKey) removeEventListener('keydown', onKey); ov.remove();
    const c = actx; if (c) setTimeout(() => { try { c.close(); } catch (e) {} }, 2400); // let the last chime ring out, then free the audio
  }
  try {
    const $ = id => document.getElementById(id), NS = 'http://www.w3.org/2000/svg';
    const svg = $('kbs'), zoomG = $('kbz'), moveG = $('kbm'), logoG = $('kbl'), ring = $('kbr'), disc = $('kbf'), body = $('kbb'), chunk = $('kbp'),
      fx = $('kbx'), word = $('kbw'), tag = $('kbt'), chomp = $('kbc'), hint = $('kbh'), ping = $('kbn'), tog = $('kbq');

    // timeline (ms): pen draws the ring -> it fills into a full round logo -> wind-up -> BITE -> wordmark joins -> hold -> page opens through the bite
    const TL = { ring0: 300, ring1: 1000, disc0: 940, disc1: 1300, wind: 1520, bite: 1640, rise0: 1980, rise1: 2400, word: 2090, tag0: 2650, tag1: 3030, out0: 3430, out1: 3620, zoom0: 3570, zoom1: 4330, open: .5, end: 4370 };
    const HOLD = 3200, VOL = .7; // HOLD: how long the logo waits for a tap before it takes the bite on its own (silently). VOL: master volume

    const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x)), prog = (t, a, b) => clamp((t - a) / (b - a));
    const eOut = p => 1 - Math.pow(1 - p, 3), eIn = p => p * p * p, eIO = p => p < .5 ? 4 * p * p * p : 1 - Math.pow(-2 * p + 2, 3) / 2;
    const eBack = (p, s = 1.70158) => 1 + (s + 1) * Math.pow(p - 1, 3) + s * Math.pow(p - 1, 2);

    // ---- sound: every cue is a little synthesiser patch, scheduled on the audio clock ----
    const makeVoice = (c, out) => {
      const sr = c.sampleRate, nb = c.createBuffer(1, 3 * sr, sr), nd = nb.getChannelData(0);
      let s = 11, o = 0; for (let i = 0; i < nd.length; i++) { s = (s * 1664525 + 1013904223) % 4294967296; nd[i] = s / 2147483648 - 1; } // seeded noise: sounds the same every time
      const off = () => (o = (o + .37) % 1.6);
      const pan = (n, p) => { if (p && c.createStereoPanner) { const sp = c.createStereoPanner(); sp.pan.value = p; n.connect(sp); sp.connect(out); } else n.connect(out); };
      const shape = (g, t, a, peak, d) => { g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(peak, t + a); g.gain.exponentialRampToValueAtTime(.0001, t + a + d); }; // click-free: silence -> peak -> fade
      const tone = (t, f0, f1, gl, type, peak, a, d, p) => { // oscillator note, gliding from f0 to f1 over gl seconds
        const q = c.createOscillator(), g = c.createGain(); q.type = type; q.frequency.setValueAtTime(f0, t); if (f1 !== f0) q.frequency.exponentialRampToValueAtTime(f1, t + gl);
        shape(g, t, a, peak, d); q.connect(g); pan(g, p); q.start(t); q.stop(t + a + d + .03);
      };
      const hiss = (t, type, f0, f1, qf, gl, peak, a, d, p) => { // filtered noise burst, the filter sliding from f0 to f1 over gl seconds
        const n = c.createBufferSource(), f = c.createBiquadFilter(), g = c.createGain(); n.buffer = nb; f.type = type; f.Q.value = qf;
        f.frequency.setValueAtTime(f0, t); if (f1 !== f0) f.frequency.exponentialRampToValueAtTime(f1, t + gl);
        shape(g, t, a, peak, d); n.connect(f); f.connect(g); pan(g, p); n.start(t, off(), a + d + .05);
      };
      const NOTES = [523.25, 587.33, 659.25, 783.99, 880, 1046.5, 1174.66, 1318.51]; // C major pentatonic: one note per letter, so the run always sounds happy
      return {
        pen(t) { // a marker's "shhh" that follows the pen: slow, quick, slow
          const d = .7, N = 40, gc = new Float32Array(N), fc = new Float32Array(N);
          for (let i = 0; i < N; i++) { const p = i / (N - 1), v = p < .5 ? 4 * p * p : 4 * (1 - p) * (1 - p); gc[i] = .22 * v; fc[i] = 1500 + 2500 * v; }
          const n = c.createBufferSource(), f = c.createBiquadFilter(), am = c.createGain(), g = c.createGain(), lfo = c.createOscillator(), lg = c.createGain();
          n.buffer = nb; f.type = 'bandpass'; f.Q.value = 1.2; f.frequency.setValueCurveAtTime(fc, t, d); g.gain.setValueCurveAtTime(gc, t, d);
          am.gain.value = .7; lfo.frequency.value = 26; lg.gain.value = .3; lfo.connect(lg); lg.connect(am.gain); // a little scratchy flutter
          n.connect(f); f.connect(am); am.connect(g); pan(g, 0); n.start(t, off(), d + .02); lfo.start(t); lfo.stop(t + d + .02);
        },
        bloom(t) { hiss(t, 'lowpass', 500, 1800, .5, .3, .12, .2, .3, 0); }, // the colour soaking in: a soft airy swell
        inhale(t) { hiss(t, 'bandpass', 700, 2400, 1, .1, .25, .045, .07, 0); }, // a quick breath in before the bite
        chomp(t) { // the bite: a snap, a few crisp crunches, and the dull thud of the jaws closing
          hiss(t, 'bandpass', 4200, 4200, .6, 0, .4, .001, .012, 0);
          [[0, 2600, 1.4, .05, 1], [.014, 1700, 1.2, .06, .85], [.031, 3300, 1.8, .045, .7], [.05, 1200, 1, .08, .8], [.072, 2200, 1.5, .05, .5], [.098, 3000, 1.6, .045, .4], [.126, 1500, 1.1, .07, .35]]
            .forEach(([o2, f, q, d, v]) => hiss(t + o2, 'bandpass', f, f, q, 0, .95 * v, .003, d, 0));
          hiss(t, 'lowpass', 900, 260, .8, .14, .45, .004, .14, 0);
        },
        pop(t) { hiss(t, 'bandpass', 900, 2200, 3, .05, .22, .002, .05, 0); }, // "CHOMP!" pops out: a little lip-pop
        crumbs(t) { [[.17, 3900, -.5], [.23, 2800, .4], [.3, 4400, .2], [.38, 3300, -.3], [.46, 4800, .6], [.55, 3600, -.6], [.66, 4100, .3]].forEach(([o2, f, p]) => hiss(t + o2, 'bandpass', f, f, 5, 0, .35, .001, .02, p)); }, // tiny crumbs landing
        bass() {}, bell() {}, // no musical notes: only natural sounds
        note(t, i) { const f = 1700 + (i % 4) * 260; hiss(t, 'bandpass', f, f * .8, 3, .02, .22, .001, .025, ((i % 3) - 1) * .3); }, // a soft wooden tick as each letter drops in
        tag(t) { hiss(t, 'bandpass', 7000, 7000, .8, 0, .08, .12, .3, 0); }, // a faint airy shimmer under the tagline
        whoosh(t) { hiss(t, 'bandpass', 220, 3200, 2.2, .65, .6, .42, .34, 0); hiss(t + .3, 'bandpass', 6500, 9000, .8, .4, .08, .3, .2, 0); }, // air sweeping past as the page opens
        reveal(t) { hiss(t, 'highpass', 3000, 3000, .7, 0, .1, .05, .25, 0); }, // a last breath of air as the page appears
      };
    };
    // what plays when (ms on the intro clock)
    const CUES = [[TL.ring0, 'pen'], [TL.disc0, 'bloom'], [TL.wind, 'inhale'], [TL.bite, 'chomp'], [TL.bite + 50, 'pop'], [TL.bite, 'crumbs'], [TL.word, 'bass'], [TL.word + 7 * 48 + 20, 'bell'], [TL.tag0, 'tag'], [TL.zoom0, 'whoosh'], [TL.zoom0 + TL.open * (TL.zoom1 - TL.zoom0), 'reveal']];
    for (let i = 0; i < 8; i++) CUES.push([TL.word + i * 48, 'note', i]);
    CUES.sort((a, b) => a[0] - b[0]);
    const heard = [], heardT = []; let cueI = 0;

    // The audio is created inside the visitor's tap (browsers refuse before that). Returns false if this browser can't do it.
    function unlock() {
      if (noAudio) return false;
      try {
        if (!actx) {
          actx = new AC(); bus = actx.createGain(); bus.gain.value = pref ? VOL : 0;
          const comp = actx.createDynamicsCompressor(); comp.threshold.value = -16; comp.knee.value = 10; comp.ratio.value = 4; comp.attack.value = .004; comp.release.value = .14;
          bus.connect(comp); comp.connect(actx.destination); voice = makeVoice(actx, bus);
        }
        if (actx.state !== 'running') { const p = actx.resume(); if (p && p.catch) p.catch(() => {}); }
        const b = actx.createBuffer(1, 1, actx.sampleRate), n = actx.createBufferSource(); n.buffer = b; n.connect(actx.destination); n.start(0); // iOS wants something played inside the tap
        return true;
      } catch (e) { noAudio = true; return false; }
    }
    function fireCues(T, hold) {
      if (hold === 1) return; // frozen at the top of the wind-up
      const ok = !!voice && wants() && live(), lim = hold === 0 && wants() && !live() ? Math.min(T + 60, TL.wind - 1) : T + 60; // (the inhale waits for the tap)
      while (cueI < CUES.length && CUES[cueI][0] <= lim) {
        const c = CUES[cueI++];
        if (ok) { try { voice[c[1]](actx.currentTime + Math.max(0, c[0] - T) / 1000 + .01, c[2]); heard.push(c[1]); heardT.push(Math.round(performance.now())); } catch (e) {} }
      }
    }

    // the wordmark, one span per letter so the letters can pop in one after another
    const letters = [...'KindBite'].map(ch => { const s = document.createElement('span'); s.textContent = ch; word.append(s); return s; });

    // a loose, hand-drawn circle: starts at the top, runs counter-clockwise and overshoots a little
    let d = '';
    for (let i = 0; i <= 96; i++) { const q = i / 96, phi = -q * 372 * Math.PI / 180, r = 13.05 - .8 * q * q; d += (i ? 'L' : 'M') + (16 + r * Math.sin(phi)).toFixed(2) + ' ' + (16 - r * Math.cos(phi)).toFixed(2); }
    ring.setAttribute('d', d);

    let W, H, D, u, cx, cy, shift, Ox, Oy, K, crumbs = [], idleK = 0;
    function layout() {
      W = innerWidth; H = innerHeight;
      D = Math.round(clamp(Math.min(W, H) * .36, 124, 250)); u = D / 32; cx = W / 2; cy = H / 2; shift = .31 * D;
      Ox = cx + 9 * u; Oy = cy - shift - 10 * u; // middle scallop of the bite, where the lockup comes to rest: the page opens from here
      K = 1.12 * Math.hypot(Math.max(Ox, W - Ox), Math.max(Oy, H - Oy)) / (5 * u); // zoom far enough that the bite swallows the whole screen
      svg.setAttribute('viewBox', '0 0 ' + W + ' ' + H);
      logoG.setAttribute('transform', 'translate(' + (cx - 16 * u) + ' ' + (cy - 16 * u) + ') scale(' + u + ')');
      ov.style.setProperty('--kbd', D + 'px');
      word.style.top = (cy - shift + .5 * D + .1 * D) + 'px';
      tag.style.top = (cy - shift + .5 * D + .1 * D + .3 * D + .13 * D) + 'px';
      hint.style.top = (cy + .72 * D) + 'px'; ping.setAttribute('cx', cx); ping.setAttribute('cy', cy);
      chomp.style.left = Math.min(cx + .98 * D, W - .42 * D - 8) + 'px'; chomp.style.top = (cy - .04 * D) + 'px'; // clear of the plate's edge, and never off a narrow screen
      // crumbs (same seed every time, so the bite always looks the same)
      let s = 2026; const rnd = () => (s = (s * 1664525 + 1013904223) % 4294967296) / 4294967296, sc = D / 233;
      crumbs.forEach(c => c.el.remove()); crumbs = [];
      for (let i = 0; i < 12; i++) {
        const a = (-45 + (rnd() - .5) * 78) * Math.PI / 180, v = a + (rnd() - .5) * .8, sp = (200 + rnd() * 360) * sc, el = document.createElementNS(NS, 'circle');
        el.setAttribute('class', i % 4 === 3 ? 'kb-g' : 'kb-c'); el.style.display = 'none'; fx.append(el);
        crumbs.push({ el, x: cx + 11.6 * u * Math.cos(a), y: cy + 11.6 * u * Math.sin(a), vx: Math.cos(v) * sp, vy: Math.sin(v) * sp, g: 1500 * sc, r: (.4 + rnd() * .6) * u, d: rnd() * 50, l: .55 + rnd() * .4 });
      }
    }

    function render(t) {
      const bitten = t >= TL.bite;

      // 1. the pen draws a ring, then the colour floods in: a full round logo
      const pr = prog(t, TL.ring0, TL.ring1), pf = prog(t, TL.disc0, TL.disc1);
      ring.style.display = !bitten && pr > 0 ? '' : 'none';
      ring.setAttribute('stroke-dashoffset', (1 - eIO(pr)).toFixed(4));
      disc.style.display = !bitten && pf > 0 ? '' : 'none';
      disc.setAttribute('r', (14 * eBack(pf, 2.1)).toFixed(3));
      body.style.display = chunk.style.display = bitten ? '' : 'none';

      // 2. wind-up (squash and lean away), then the bite knocks the logo back and it springs home
      const tb = (t - TL.bite) / 1000;
      let dx = 0, dy = 0, rot = 0, sx = 1, sy = 1;
      if (!bitten) {
        const a = eIO(prog(t, TL.wind, TL.bite)); sx = 1 + .05 * a; sy = 1 - .05 * a; rot = -3 * a; dx = -.012 * D * a; dy = .01 * D * a;
        if (idleK) { const k = idleK * (1 - a), w = Math.sin(performance.now() * .0052); sx *= 1 + .022 * k * w; sy *= 1 - .022 * k * w; rot += 1.6 * k * Math.sin(performance.now() * .0026 + 1); } // a hungry little wobble while it waits for the tap
      } else {
        const s = Math.exp(-6.2 * tb) * Math.cos(2 * Math.PI * 3.2 * tb), q = Math.exp(-9 * tb) * Math.cos(2 * Math.PI * 5 * tb);
        dx = -.08 * D * s; dy = .06 * D * s; rot = -9 * s; sx = 1 + .09 * q; sy = 1 / sx;
      }
      const rise = eIO(prog(t, TL.rise0, TL.rise1)) * shift; // the mark glides up to make room for the wordmark
      moveG.setAttribute('transform', 'translate(' + dx + ' ' + (dy - rise) + ') translate(' + cx + ' ' + cy + ') rotate(' + rot + ') scale(' + sx + ' ' + sy + ') translate(' + -cx + ' ' + -cy + ')');

      // 3. the bitten-off piece flies away, tumbling and shrinking
      if (bitten) {
        const c = prog(t, TL.bite, TL.bite + 620), e = eOut(c), a = -50 * Math.PI / 180;
        chunk.setAttribute('transform', 'translate(' + Math.cos(a) * 12 * e + ' ' + Math.sin(a) * 12 * e + ') translate(23 8) rotate(' + 50 * e + ') scale(' + (1 - .5 * c) + ') translate(-23 -8)');
        chunk.style.opacity = 1 - clamp((c - .5) / .5);
      }

      // 4. crumbs and the "CHOMP!"
      crumbs.forEach(c => {
        const s = (t - TL.bite - c.d) / 1000;
        if (s <= 0 || s >= c.l) { c.el.style.display = 'none'; return; }
        const k = s / c.l;
        c.el.style.display = ''; c.el.setAttribute('cx', (c.x + c.vx * s).toFixed(1)); c.el.setAttribute('cy', (c.y + c.vy * s + .5 * c.g * s * s).toFixed(1));
        c.el.setAttribute('r', (c.r * (1 - .65 * k)).toFixed(2)); c.el.style.opacity = (1 - eIn(k)).toFixed(3);
      });
      const pc = (t - TL.bite - 50) / 900;
      if (pc > 0 && pc < 1) {
        chomp.style.opacity = (1 - clamp((pc - .62) / .38)).toFixed(3);
        chomp.style.transform = 'translate(-50%,-50%) translateY(' + (-pc * 14) + 'px) rotate(-9deg) scale(' + (.3 + .7 * eBack(clamp(pc / .22), 2.6)) + ')';
      } else chomp.style.opacity = 0;

      // 5. the wordmark pops in letter by letter (tilt and overshoot, like the reference lockup), then the tagline
      const out = prog(t, TL.out0, TL.out1);
      letters.forEach((l, i) => {
        const p = prog(t, TL.word + i * 48, TL.word + i * 48 + 560), e = eBack(p, 2.4);
        l.style.opacity = (clamp(p * 4) * (1 - out)).toFixed(3);
        l.style.transform = 'translateY(' + ((1 - eOut(p)) * .38 - out * .06).toFixed(3) + 'em) rotate(' + ((1 - e) * (i % 2 ? 9 : -11)).toFixed(2) + 'deg) scale(' + (.3 + .7 * e).toFixed(3) + ')';
      });
      const pt = eOut(prog(t, TL.tag0, TL.tag1));
      tag.style.opacity = (pt * (1 - out)).toFixed(3);
      tag.style.transform = 'translateY(' + ((1 - pt) * 10 - out * 6).toFixed(2) + 'px)';

      // 6. the hand-off: the logo zooms in through its own bite and the coral wipes off the screen (like the orange wipe in the reference).
      //    Halfway through, the cover turns see-through and the page's own entrance animations start, so the hero staggers in as the coral leaves.
      const pz = prog(t, TL.zoom0, TL.zoom1), k = Math.exp(Math.log(K) * eIO(pz)), open = pz >= TL.open;
      zoomG.setAttribute('transform', pz > 0 ? 'translate(' + Ox + ' ' + Oy + ') scale(' + k + ') translate(' + -Ox + ' ' + -Oy + ')' : '');
      ov.style.background = open ? 'transparent' : '';
      ov.classList.toggle('kb-sk', t > 500 && pz === 0);
      if (open) release();
    }

    // ---- run ----
    others = [...document.body.children].filter(n => n !== ov && n.tagName !== 'SCRIPT'); const sb = innerWidth - root.clientWidth;
    others.forEach(n => { n.inert = true; });
    root.style.overflow = 'hidden'; if (sb > 0) root.style.scrollbarGutter = 'stable'; // no scrolling behind the intro, and no layout jump when it ends
    let T = 0, last = performance.now(), waited = 0, fontsOK = true, skipped = false, hold = 0, holdAt = 0, hintK = 0; // hold: 0 not reached, 1 waiting for the tap, 2 over
    if (document.fonts && document.fonts.load) { // let the wordmark font arrive before the letters pop in (but never wait long)
      fontsOK = false; const ok = () => { fontsOK = true; };
      Promise.race([document.fonts.load('800 40px "Inter Tight"'), new Promise(r => setTimeout(r, 1500))]).then(ok, ok);
    }
    const stop = e => e.preventDefault();
    function skip() { // straight to the page
      if (skipped || done) return; skipped = true; cancelAnimationFrame(raf); release();
      if (bus && actx) { try { bus.gain.cancelScheduledValues(0); bus.gain.setTargetAtTime(0, actx.currentTime, .04); } catch (e) {} } // fade the sound out with the cover
      ov.style.transition = 'opacity .28s ease'; ov.style.opacity = '0'; setTimeout(finish, 300);
    }
    function tap() { tapAt = performance.now(); unlock(); } // the visitor's first tap: sound on (and the bite is taken)
    const canTap = () => wants() && !tapAt && !live() && hold < 2;
    function press() { // a tap on the cover, or Enter / Space
      if (done || skipped) return;
      if (canTap()) return tap();
      if (tapAt && performance.now() - tapAt < 900) return; // a double tap must not cut the bite short
      skip();
    }
    function toggle() { // the speaker button: sound on / off (and the page's own "Sound on" switch follows)
      pref = !pref; try { localStorage.setItem('kbsound', pref ? '1' : '0'); } catch (e) {}
      const s = document.getElementById('snd'); if (s && (s.getAttribute('aria-pressed') === 'true') !== pref) s.click();
      if (pref && !noAudio) { tapAt = tapAt || performance.now(); unlock(); }
      if (bus && actx) bus.gain.setTargetAtTime(pref ? VOL : 0, actx.currentTime, .03);
      paintTog();
    }
    function paintTog() { tog.setAttribute('aria-pressed', pref); tog.setAttribute('aria-label', pref ? 'Sound on. Tap to mute' : 'Sound off. Tap to turn on'); tog.hidden = noAudio; }
    onKey = e => {
      if (e.metaKey || e.ctrlKey || e.altKey || e.key === 'Shift' || e.key === 'Tab') return;
      if (e.target && e.target.closest && e.target.closest('button')) return; // a focused button handles its own Enter / Space
      if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); press(); } else skip();
    };
    ov.addEventListener('click', e => { const b = e.target.closest && e.target.closest('button'); if (b === tog) toggle(); else if (b) skip(); else press(); });
    onResize = () => { try { layout(); render(T); } catch (e) { finish(); } };
    function hintUI(now) {
      const on = hold === 1; hintK += ((on ? 1 : 0) - hintK) * (on ? .1 : .3); if (hintK < .004) hintK = 0;
      hint.style.opacity = (hintK * (.8 + .2 * Math.sin(now * .0052))).toFixed(3); hint.style.transform = 'translateY(' + ((1 - hintK) * 8).toFixed(1) + 'px)';
      const p = on ? ((now - holdAt) % 1300) / 1300 : 0; // a ring ripples out from the plate: "tap me"
      ping.setAttribute('r', (D * (.46 + .15 * eOut(p))).toFixed(1)); ping.style.opacity = (on ? .45 * (1 - p) * hintK : 0).toFixed(3);
    }
    function tick(now) {
      const dt = clamp(now - last, 0, 50); last = now;
      // The intro plays straight through: it never waits for a tap.
      if (hold === 0 && T + dt >= TL.wind) hold = 2;
      if (hold === 1 && (!wants() || (tapAt ? live() || now - tapAt > 450 : now - holdAt > HOLD))) hold = 2;
      idleK = hold === 0 ? 0 : hold === 1 ? clamp((now - holdAt) / 350) : 1;
      if (hold !== 1) { if (T >= TL.word - 100 && !fontsOK && waited < 1500) waited += dt; else T += dt; }
      try { fireCues(T, hold); render(T); hintUI(now); } catch (e) { finish(); return; }
      if (T >= TL.end) finish(); else raf = requestAnimationFrame(tick);
    }
    const arm = () => { wd = setTimeout(finish, 13000); }; // watchdog: whatever happens, the intro never outlives this
    if (document.visibilityState === 'hidden') document.addEventListener('visibilitychange', function f() { document.removeEventListener('visibilitychange', f); arm(); }); else arm();
    ov.addEventListener('wheel', stop, { passive: false }); ov.addEventListener('touchmove', stop, { passive: false });
    addEventListener('keydown', onKey); addEventListener('resize', onResize);
    paintTog(); layout(); render(0); hintUI(last);
    if (wants()) unlock(); // try to start the sound on its own; if the browser blocks it, the first tap or key joins in
    raf = requestAnimationFrame(tick);
    window.kbIntro = {
      TL, CUES, heard, heardT, makeVoice, skip,
      state: () => ({ T, hold, live: live(), pref, noAudio, tapAt }),
      seek(ms) { cancelAnimationFrame(raf); T = ms; hold = 2; idleK = 0; hintK = 0; hint.style.opacity = 0; ping.style.opacity = 0; cueI = Math.max(0, CUES.findIndex(c => c[0] >= ms)); if (CUES[CUES.length - 1][0] < ms) cueI = CUES.length; render(T); },
    };
  } catch (e) { finish(); }
})();
