/* "‹ Apex homepage" bar at the top of every app: the way back to apexfoundryworks.com.
   - Opened from the homepage app folder (the folder sets apexFromFolder in sessionStorage
     when an icon is tapped): it says "‹ Apex apps" and goes back to the folder.
   - Opened any other way in a browser: it says "‹ Apex homepage".
   - Opened from the app's own Home Screen icon: no bar, because that is a separate app.
     The exception is the homepage itself installed as an app: it has no back button, so an
     app reached from one of the site's pages keeps the bar (apexFromSite in sessionStorage).
   All the apps load this file; BoltForge inlines it (rebuild BoltForge after changing it). */
(function () {
  'use strict';
  if (!/^https?:$/.test(location.protocol)) return; // e.g. the BoltForge Mac app
  function flag(k) { try { return sessionStorage.getItem(k) === '1'; } catch (e) { return false; } }
  var ref = document.referrer, here = location.origin + '/';
  // mahjong/index.html does the same check, because it redirects and would hide the site's page
  if (ref.indexOf(here) === 0 && !/^(mahjong|golf|boltforge|enigma|bombe|typewriter|punchcard)\//.test(ref.slice(here.length))) {
    try { sessionStorage.setItem('apexFromSite', '1'); } catch (e) { /* private mode */ }
  }
  var fromFolder = flag('apexFromFolder');
  var installed = navigator.standalone === true ||
    !!(window.matchMedia && matchMedia('(display-mode: standalone), (display-mode: minimal-ui), (display-mode: fullscreen)').matches);
  if (installed && !fromFolder && !flag('apexFromSite')) return;
  var label = fromFolder ? 'Apex apps' : 'Apex homepage';

  function mount() {
    if (document.querySelector('.apex-back')) return;
    var style = document.createElement('style');
    // A slim bar above the app, in the page flow and under any dialog, so it never covers the app's own title or buttons
    style.textContent =
      '.apex-back{position:relative;z-index:1;flex:none;display:flex;align-items:center;gap:4px;box-sizing:border-box;width:100%;min-height:36px;' +
      'padding:calc(env(safe-area-inset-top,0px) + 6px) 14px 6px calc(env(safe-area-inset-left,0px) + 10px);' +
      'background:#0b1f3a;color:#fff;font:600 14px/1 -apple-system,BlinkMacSystemFont,system-ui,sans-serif;text-decoration:none;' +
      '-webkit-tap-highlight-color:transparent}' +
      '.apex-back span{font-size:22px;line-height:14px;margin-top:-3px}' +
      '.apex-back:active{opacity:.7}' +
      '.apex-back:focus-visible{outline:2px solid #4fa8d8;outline-offset:-2px}' +
      '@media print{.apex-back{display:none}}';
    document.head.appendChild(style);
    var a = document.createElement('a');
    a.className = 'apex-back';
    a.href = fromFolder ? '/?view=app' : '/';
    a.setAttribute('aria-label', 'Back to ' + label);
    a.innerHTML = '<span aria-hidden="true">‹</span>' + label;
    document.body.insertBefore(a, document.body.firstChild);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', mount);
  else mount();
})();
