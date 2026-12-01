/* MXNestSpirit 4.4 — onglets : un petit rectangle propre au lieu d'une longue colonne. */
(function () {
  var TABS = { finitions: 'finitions', atelier: 'atelier', encres: 'encres' };
  var nav = document.getElementById('tabs');
  if (!nav) return;
  function show(t) {
    document.body.setAttribute('data-tab', t);
    var b = nav.querySelectorAll('button');
    for (var i = 0; i < b.length; i++) b[i].classList.toggle('on', b[i].getAttribute('data-tab') === t);
    if (TABS[t]) { var sec = document.getElementById(TABS[t]); if (sec) sec.classList.remove('folded'); }
    try { window.localStorage.setItem('mxns_tab', t); } catch (e) { }
    window.scrollTo(0, 0);
    try { window.dispatchEvent(new Event('resize')); } catch (e2) { }
  }
  nav.addEventListener('click', function (e) {
    var t = e.target && e.target.getAttribute && e.target.getAttribute('data-tab');
    if (t) show(t);
  });
  /* le message du panneau (« 12 logos posés », erreurs…) reste visible dans tous les onglets */
  var hint = document.getElementById('hint'), th = document.getElementById('tabhint');
  if (hint && th && window.MutationObserver) {
    new MutationObserver(function () { th.textContent = hint.textContent; th.className = hint.className; th.id = 'tabhint'; })
      .observe(hint, { childList: true, characterData: true, subtree: true, attributes: true });
  }
  var start = 'nest';
  try { start = window.localStorage.getItem('mxns_tab') || 'nest'; } catch (e3) { }
  show(start);
  /* la molette ne change plus une valeur par accident : il faut cliquer dans le champ */
  document.addEventListener('wheel', function () {
    var a = document.activeElement;
    if (a && a.tagName === 'INPUT' && a.type === 'number') a.blur();
  }, { passive: true });
})();
