/* Front-end helpers added with the redesign: the phone menu and headline fitting.
   Visual only. Nothing here reads or writes the app's data, login or dashboards. */
(function () {
  'use strict';
  var D = document, B = D.body;

  /* 1. the phone menu in the page header */
  var btn = D.getElementById('menuBtn'), menu = D.getElementById('kb-menu');
  if (btn && menu) {
    var set = function (open) { menu.hidden = !open; btn.setAttribute('aria-expanded', open ? 'true' : 'false'); btn.setAttribute('aria-label', open ? 'Close menu' : 'Open menu'); };
    btn.addEventListener('click', function (ev) { ev.stopPropagation(); set(menu.hidden); });
    menu.addEventListener('click', function (ev) { if (ev.target.closest && ev.target.closest('a,button')) set(false); });
    D.addEventListener('click', function (ev) { if (!menu.hidden && !menu.contains(ev.target) && ev.target !== btn && !btn.contains(ev.target)) set(false); });
    D.addEventListener('keydown', function (ev) { if (ev.key === 'Escape' && !menu.hidden) { set(false); btn.focus(); } });
    addEventListener('resize', function () { if (innerWidth >= 900 && !menu.hidden) set(false); });
  }

  /* 2. keep the big headline inside its column whatever font the browser ends up using */
  var h1 = D.querySelector('.lt h1'), fr = 0;
  function fit() {
    fr = 0; if (!h1 || !h1.offsetParent) return;
    h1.style.fontSize = '';
    var box = h1.clientWidth, w = 0, fs = parseFloat(getComputedStyle(h1).fontSize) || 64;
    [].forEach.call(h1.querySelectorAll('.ln'), function (l) { w = Math.max(w, l.scrollWidth); });
    if (box && w > box + 1) h1.style.fontSize = Math.max(26, fs * box / w * .98).toFixed(1) + 'px';
  }
  var later = function () { if (!fr) fr = requestAnimationFrame(fit); };
  if (h1) {
    later(); addEventListener('resize', later); addEventListener('load', later); addEventListener('orientationchange', later);
    try { if (D.fonts) { if (D.fonts.ready) D.fonts.ready.then(later); if (D.fonts.addEventListener) D.fonts.addEventListener('loadingdone', later); } } catch (e) {}
    try { new MutationObserver(later).observe(B, { attributes: true, attributeFilter: ['data-view', 'data-auth'] }); } catch (e) {}
  }
})();
