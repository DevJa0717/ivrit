/* עברית navigation (from the Ελληνικά course) and theme enhancement v1. No dependencies and no network requests. */
(function () {
  'use strict';
  if (document.getElementById('ell-global-nav')) return;
  const KEY = 'ivrit.ui.theme.v1';
  const root = document.documentElement;
  let saved = null;
  try { saved = localStorage.getItem(KEY); } catch (_) { /* private browsing */ }
  root.dataset.ellTheme = saved === 'dark' ? 'dark' : 'light';

  const links = [
    ['today', '#daily-words', 'היום', 'Today', '◷'],
    ['course', '#', 'שיעורים', 'Course', 'א'],
    ['practice', '#practicehub', 'תרגול', 'Practice', '✎'],
    ['alefbet', '#a1-alefbet', 'אלף־בית', 'Alef-bet', '▤'],
  ];
  const nav = document.createElement('nav');
  nav.id = 'ell-global-nav';
  nav.className = 'ell-nav';
  nav.setAttribute('aria-label', 'Primary navigation');
  nav.innerHTML = '<div class="ell-nav-inner">' + links.map(([id, hash, el, en, glyph]) =>
    '<a href="' + hash + '" data-ell-dest="' + id + '">' +
    '<span class="ell-nav-mark" aria-hidden="true">' + glyph + '</span>' +
    '<span class="ell-nav-el" lang="he" dir="rtl">' + el + '</span>' +
    '<span class="ell-nav-en">' + en + '</span></a>').join('') +
    '<div class="ell-theme-wrap"><button type="button" class="ell-theme" id="ell-theme-toggle"></button></div></div>';
  const main = document.querySelector('main#view');
  if (!main) return;
  main.parentNode.insertBefore(nav, main);

  const toggle = document.getElementById('ell-theme-toggle');
  const describeTheme = () => {
    const dark = root.dataset.ellTheme === 'dark';
    toggle.textContent = dark ? '☼ Light' : '◐ Dark';
    toggle.setAttribute('aria-label', dark ? 'Switch to light theme' : 'Switch to dark theme');
    toggle.setAttribute('aria-pressed', String(dark));
  };
  describeTheme();
  toggle.addEventListener('click', () => {
    root.dataset.ellTheme = root.dataset.ellTheme === 'dark' ? 'light' : 'dark';
    try { localStorage.setItem(KEY, root.dataset.ellTheme); } catch (_) { /* private browsing */ }
    describeTheme();
  });

  const activeSection = () => {
    const h = decodeURIComponent(location.hash.slice(1)).split('.')[0];
    if (h === 'daily-words') return 'today';
    if (h === 'practicehub') return 'practice';
    if (h === 'a1-alefbet') return 'alefbet';
    return 'course';
  };
  const updateActive = () => {
    const current = activeSection();
    nav.querySelectorAll('a[data-ell-dest]').forEach((a) => {
      if (a.dataset.ellDest === current) a.setAttribute('aria-current', 'page');
      else a.removeAttribute('aria-current');
    });
  };
  window.addEventListener('hashchange', updateActive);
  window.addEventListener('load', updateActive); // add-on scripts register after this one
  updateActive();

  const sections = [
    ['מילים · Vocabulary', 'Spaced recall of the core word list',
      [['Word recall', '#daily-words']]],
    ['כתב וצליל · Script and sound', 'Letters, vowel points, dagesh and final letters, reading without points',
      [['The alef-bet', '#a1-alefbet'], ['Vowel points', '#a1-niqqud'], ['Dagesh and final letters', '#a1-dagesh'], ['Reading without points', '#a1-ktiv-male']]],
  ];
  const esc = (v) => String(v).replace(/[&<>"']/g, (c) =>
    ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const routes = window.IvritAddons = window.IvritAddons || {};
  routes.practicehub = () => {
    const app = window.Ivrit;
    if (!app?.view) return;
    document.title = 'Practice · עברית';
    const meta = document.getElementById('bar-meta');
    if (meta) meta.textContent = 'תרגול · Practice';
    app.view.innerHTML = '<p class="crumbs"><a href="#">← Course</a></p>' +
      '<header class="intro"><span class="eyebrow" lang="he" dir="rtl">תרגול</span><h1>Practice studio</h1>' +
      '<p class="sub">Choose a skill. Your existing exercises and saved progress stay intact.</p></header>' +
      '<div class="ell-practice-grid">' + sections.map(([title, sub, dest]) =>
        '<section class="card ell-practice-group"><h3>' + esc(title) + '</h3>' +
        '<p>' + esc(sub) + '</p><div class="ell-practice-links">' + dest.map(([label, hash]) =>
          '<a href="' + hash + '">' + esc(label) + '</a>').join('') + '</div></section>').join('') + '</div>';
    window.scrollTo(0, 0);
  };
})();
