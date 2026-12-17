/* BBCC SKILL HUB — PWA bootstrap: service worker, install button, native-app feel */
(function () {
  'use strict';

  if ('serviceWorker' in navigator) {
    window.addEventListener('load', function () {
      navigator.serviceWorker.register('/sw.js').catch(function () {});
    });
  }

  var standalone = window.matchMedia('(display-mode: standalone)').matches || window.navigator.standalone === true;

  // Native-app feel when launched from the home screen
  if (standalone) {
    var st = document.createElement('style');
    st.textContent =
      'html,body{overscroll-behavior-y:contain;-webkit-tap-highlight-color:transparent}' +
      'button,a,.btn{-webkit-user-select:none;user-select:none;-webkit-touch-callout:none}' +
      'body{padding-top:env(safe-area-inset-top);padding-bottom:env(safe-area-inset-bottom)}';
    document.head.appendChild(st);
    return;
  }

  // Install button (Android / Chrome / Edge)
  var deferred = null;
  var dismissed = false;
  try { dismissed = localStorage.getItem('bbcc_install_dismissed') === '1'; } catch (e) {}

  window.addEventListener('beforeinstallprompt', function (e) {
    e.preventDefault();
    deferred = e;
    if (dismissed) return;
    var bar = document.createElement('div');
    bar.setAttribute('style',
      'position:fixed;left:12px;right:12px;bottom:calc(12px + env(safe-area-inset-bottom));z-index:99999;' +
      'display:flex;align-items:center;gap:10px;background:#0b1220;border:1px solid #f5c542;color:#f1f5f9;' +
      'border-radius:16px;padding:10px 12px;box-shadow:0 8px 30px rgba(0,0,0,.5);font-family:system-ui,sans-serif');
    bar.innerHTML =
      '<img src="/icons/icon-192.png" alt="" style="width:40px;height:40px;border-radius:10px">' +
      '<div style="flex:1;font-size:.9rem;line-height:1.25"><b>BBCC Hub ऐप इंस्टॉल करें</b><br>' +
      '<span style="color:#94a3b8;font-size:.78rem">फुल-स्क्रीन ऐप की तरह चलाएं</span></div>' +
      '<button id="bbccInstallBtn" style="background:#f5c542;color:#1a1200;border:0;border-radius:10px;padding:9px 14px;font-weight:700">Install</button>' +
      '<button id="bbccInstallX" aria-label="Close" style="background:none;border:0;color:#94a3b8;font-size:1.2rem;padding:4px 6px">✕</button>';
    document.body.appendChild(bar);
    document.getElementById('bbccInstallBtn').onclick = function () {
      bar.remove();
      deferred.prompt();
      deferred.userChoice.finally(function () { deferred = null; });
    };
    document.getElementById('bbccInstallX').onclick = function () {
      bar.remove();
      try { localStorage.setItem('bbcc_install_dismissed', '1'); } catch (e) {}
    };
  });

  window.addEventListener('appinstalled', function () {
    var b = document.getElementById('bbccInstallBtn');
    if (b && b.parentNode) b.parentNode.remove();
  });
})();
