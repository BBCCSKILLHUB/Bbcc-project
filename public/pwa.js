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
      if (window.Capacitor) return true;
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
    isReady: function () { return false; },
    promptInstall: function () { return Promise.resolve(false); }
  };

  window.addEventListener('beforeinstallprompt', function (e) {
    e.preventDefault();
    removeBanner();
  });

  window.addEventListener('appinstalled', function () {
    deferred = null;
    alreadyInstalled = true;
    try { localStorage.setItem('bbcc_app_installed', '1'); } catch (ex) {}
    removeBanner();
  });
})();
