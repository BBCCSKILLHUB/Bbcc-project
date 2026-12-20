/* BBCC SKILL HUB — PWA bootstrap: service worker, install helper, standalone detection */
(function () {
  'use strict';

  if ('serviceWorker' in navigator) {
    var hadController = !!navigator.serviceWorker.controller;
    var reloadedForSw = false;
    navigator.serviceWorker.addEventListener('controllerchange', function () {
      if (!hadController || reloadedForSw) return;
      try {
        var last = Number(sessionStorage.getItem('bbcc_sw_reloaded_at') || 0);
        if (Date.now() - last < 5000) return;
        sessionStorage.setItem('bbcc_sw_reloaded_at', String(Date.now()));
      } catch (e) {}
      reloadedForSw = true;
      window.location.reload();
    });
    window.addEventListener('load', function () {
      navigator.serviceWorker.register('/sw.js', { updateViaCache: 'none' }).then(function (reg) {
        try { reg.update(); } catch (e) {}
        document.addEventListener('visibilitychange', function () {
          if (document.visibilityState === 'visible') {
            try { reg.update(); } catch (e) {}
          }
        });
      }).catch(function () {});
    });
  }

  function isAppMode() {
    try {
      var q = new URLSearchParams(window.location.search);
      if (q.get('source') === 'pwa' || q.get('app') === '1') return true;
      if (window.location.pathname === '/app') return true;
      if (window.matchMedia && window.matchMedia('(display-mode: standalone)').matches) return true;
      if (window.navigator.standalone === true) return true;
      if (document.referrer && document.referrer.indexOf('android-app://') === 0) return true;
    } catch (e) {}
    return false;
  }

  var standalone = isAppMode();
  window.__isBbccAppMode = standalone;

  if (standalone) {
    document.documentElement.classList.add('app-mode');
    var st = document.createElement('style');
    st.textContent =
      'html,body{overscroll-behavior-y:contain;-webkit-tap-highlight-color:transparent}' +
      'button,a,.btn{-webkit-user-select:none;user-select:none;-webkit-touch-callout:none}' +
      'body{padding-top:env(safe-area-inset-top);padding-bottom:env(safe-area-inset-bottom)}';
    document.head.appendChild(st);
    return;
  }

  // Single clean PWA install prompt (prevents duplicate Chrome shortcut banners)
  var deferred = null;
  var dismissed = false;
  var alreadyInstalled = false;
  try {
    dismissed = localStorage.getItem('bbcc_install_dismissed') === '1';
    alreadyInstalled = localStorage.getItem('bbcc_app_installed') === '1';
  } catch (e) {}

  function removeBanner() {
    var old = document.getElementById('bbccInstallBar');
    if (old) old.remove();
  }

  window.__bbccInstall = {
    isReady: function () { return !!deferred && !alreadyInstalled; },
    promptInstall: function () {
      if (!deferred || alreadyInstalled) return Promise.resolve(false);
      var d = deferred;
      deferred = null;
      removeBanner();
      return d.prompt().then(function () {
        return d.userChoice.then(function (res) {
          if (res && res.outcome === 'accepted') {
            alreadyInstalled = true;
            try { localStorage.setItem('bbcc_app_installed', '1'); } catch (ex) {}
            return true;
          }
          return false;
        });
      }).catch(function () { return false; });
    }
  };

  window.addEventListener('beforeinstallprompt', function (e) {
    e.preventDefault();
    if (standalone || alreadyInstalled) { removeBanner(); return; }
    deferred = e;
    window.dispatchEvent(new CustomEvent('bbcc:installready'));
    if (dismissed || document.getElementById('bbccInstallBar')) return;
    var bar = document.createElement('div');
    bar.id = 'bbccInstallBar';
    bar.setAttribute('style',
      'position:fixed;left:12px;right:12px;bottom:calc(12px + env(safe-area-inset-bottom));z-index:99999;' +
      'display:flex;align-items:center;gap:10px;background:#0b1220;border:1px solid #f5c542;color:#f1f5f9;' +
      'border-radius:16px;padding:10px 12px;box-shadow:0 8px 30px rgba(0,0,0,.5);font-family:system-ui,sans-serif');
    bar.innerHTML =
      '<img src="/icons/icon-192.png?v=3" alt="" style="width:40px;height:40px;border-radius:10px">' +
      '<div style="flex:1;font-size:.9rem;line-height:1.25"><b>BBCC Hub ऐप इंस्टॉल करें</b><br>' +
      '<span style="color:#94a3b8;font-size:.78rem">सीधा Full-Screen ऐप (एक ही आइकन)</span></div>' +
      '<button id="bbccInstallBtn" style="background:#f5c542;color:#1a1200;border:0;border-radius:10px;padding:9px 14px;font-weight:700">Install</button>' +
      '<button id="bbccInstallX" aria-label="Close" style="background:none;border:0;color:#94a3b8;font-size:1.2rem;padding:4px 6px">✕</button>';
    document.body.appendChild(bar);
    document.getElementById('bbccInstallBtn').onclick = function () {
      window.__bbccInstall.promptInstall();
    };
    document.getElementById('bbccInstallX').onclick = function () {
      bar.remove();
      try { localStorage.setItem('bbcc_install_dismissed', '1'); } catch (ex) {}
    };
  });

  window.addEventListener('appinstalled', function () {
    deferred = null;
    alreadyInstalled = true;
    try { localStorage.setItem('bbcc_app_installed', '1'); } catch (ex) {}
    removeBanner();
  });
})();
