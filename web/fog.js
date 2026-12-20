// 3D fog background (Vanta.js on three.js). Purely decorative: if WebGL is missing, the user
// prefers reduced motion, or anything fails, the page keeps its plain night-blue background.
(function () {
  'use strict';
  var el = document.getElementById('fog-bg');
  if (!el || !window.VANTA || !window.VANTA.FOG || !window.THREE) return;
  if (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  try {
    var c = document.createElement('canvas');
    if (!(c.getContext('webgl') || c.getContext('experimental-webgl'))) return;
  } catch (e) { return; }

  var small = window.innerWidth < 600;
  var effect = null;

  function start() {
    if (effect) return;
    try {
      effect = window.VANTA.FOG({
        el: el,
        mouseControls: !small,
        touchControls: false,
        gyroControls: false,
        minHeight: 200,
        minWidth: 200,
        highlightColor: 0xffb661, // warm amber glow, like a distant platform lamp
        midtoneColor: 0x3b3f6b,
        lowlightColor: 0x1d2540,
        baseColor: 0x101629,
        blurFactor: 0.62,
        speed: small ? 0.7 : 1.1,
        zoom: small ? 0.6 : 0.85,
      });
      document.documentElement.classList.add('has-fog');
    } catch (e) {
      effect = null;
      document.documentElement.classList.remove('has-fog');
    }
  }

  function stop() {
    if (effect) { effect.destroy(); effect = null; }
  }

  start();
  // Save battery: stop rendering while the tab is hidden.
  document.addEventListener('visibilitychange', function () {
    if (document.hidden) stop(); else start();
  });
})();
