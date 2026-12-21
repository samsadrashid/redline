// Theme: saved choice wins, else the system setting. Runs in <head> to avoid a flash.
(function () {
  var root = document.documentElement;
  var saved = null;
  try { saved = localStorage.getItem('redline-theme'); } catch (e) {}
  var mq = window.matchMedia('(prefers-color-scheme: dark)');
  function apply(t) {
    root.setAttribute('data-theme', t);
    var btns = document.querySelectorAll('[data-set-theme]');
    for (var i = 0; i < btns.length; i++) btns[i].setAttribute('aria-pressed', String(btns[i].getAttribute('data-set-theme') === t));
  }
  apply(saved || (mq.matches ? 'dark' : 'light'));
  mq.addEventListener('change', function (e) { if (!saved) apply(e.matches ? 'dark' : 'light'); });
  document.addEventListener('DOMContentLoaded', function () {
    apply(root.getAttribute('data-theme'));
    document.addEventListener('click', function (e) {
      var b = e.target.closest('[data-set-theme]');
      if (!b) return;
      saved = b.getAttribute('data-set-theme');
      try { localStorage.setItem('redline-theme', saved); } catch (err) {}
      apply(saved);
    });
  });
})();

// Close the nav download menu on outside click or Escape.
document.addEventListener('click', function (e) {
  document.querySelectorAll('details.dl[open]').forEach(function (d) { if (!d.contains(e.target)) d.removeAttribute('open'); });
});
document.addEventListener('keydown', function (e) {
  if (e.key !== 'Escape') return;
  document.querySelectorAll('details.dl[open]').forEach(function (d) { d.removeAttribute('open'); d.querySelector('summary').focus(); });
});
