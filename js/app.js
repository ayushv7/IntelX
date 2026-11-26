(() => {
const { USE_CASES, TIER_ORDER, TIERS } = window.PROCESSOR_DATA;
const { sprite, hydrateSprites } = window.Sprites;
// Started early; if Three.js can't load, the rest of the site still works.
const GAME_COPY = window.LevelUpGame.COPY;
const gameModule = window.LevelUpGame.load().catch(err => { console.error('3D game failed to load', err); return null; });

const IDLE_MS = 60_000;
const IDLE_MS_END = 90_000;   // longer on the end screen so shoppers can scan the QR code
const TUTORIAL_MS = 5_000;

const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const state = {
  screen: 'landing',
  played: new Set(),   // minigames finished this session
  picks: new Set(),    // quiz answers
  tier: null,          // recommended tier key
  game: null,          // running game instance
  results: null,
};

/* ---------- Screen router ---------- */
let screenTimers = [];
const later = (fn, ms) => screenTimers.push(setTimeout(fn, ms));

function go(name, params = {}) {
  const next = $(`#screen-${name}`);
  if (!next) return;
  screenTimers.forEach(clearTimeout);
  screenTimers = [];
  if (state.game && name !== 'game') { state.game.destroy(); state.game = null; }

  const prev = $('.screen.is-active');
  if (prev && prev !== next) prev.classList.remove('is-active');
  state.screen = name;
  enter[name]?.(params);
  // next frame so the enter transition always plays
  requestAnimationFrame(() => next.classList.add('is-active'));
  const focusable = next.querySelector('button:not([disabled])');
  focusable?.focus({ preventScroll: true });
}

const enter = {
  landing() {
    state.played.clear();
    state.picks.clear();
    state.tier = null;
    state.results = null;
    renderSelect();
  },

  select: renderSelect,

  tutorial() {
    const bar = $('#tutorialBar');
    bar.classList.remove('run');
    bar.style.setProperty('--dur', `${TUTORIAL_MS}ms`);
    void bar.offsetWidth; // restart transition
    requestAnimationFrame(() => bar.classList.add('run'));
    later(() => go('game'), TUTORIAL_MS);
  },

  async game() {
    const onEnd = results => {
      state.results = results;
      state.played.add('gaming');
      go('gameover');
    };
    const mod = await gameModule;
    if (state.screen !== 'game') return; // user left while loading
    try {
      if (!mod) throw new Error('game module unavailable');
      state.game = mod.createGame($('#gameRoot'), { onEnd });
    } catch (err) {
      console.error(err);
      onEnd({ upgrades: GAME_COPY.upgrades.map(u => u.title), timeSec: 0, crashes: 0, frames: {} });
    }
  },

  gameover() {
    const r = state.results || { upgrades: GAME_COPY.upgrades.map(u => u.title), timeSec: 0, crashes: 0, frames: {} };
    const f = r.frames || {};
    // Before/after stills captured during the run (hidden if either is missing)
    $('#shots').hidden = !(f.before && f.after);
    if (f.before && f.after) { $('#shotBefore').src = f.before; $('#shotAfter').src = f.after; }
    $('#upgradeList').innerHTML = r.upgrades.map((u, i) => `
      <div class="hex upgrade-item" style="--i:${i}">
        <span data-sprite="coin"></span><span>${esc(u)}</span>
      </div>`).join('');
    hydrateSprites($('#upgradeList'));
    $('#gameStats').textContent = r.timeSec ? `Time ${r.timeSec}s · Crashes ${r.crashes}` : '';
  },

  placeholder({ mode = 'work' }) {
    $('#placeholderTitle').textContent = mode.toUpperCase();
    $('#placeholderIco').innerHTML = sprite(mode === 'work' ? 'briefcase' : 'book');
    state.played.add(mode); // reaching the end of any minigame unlocks NEXT
  },

  quiz: renderQuiz,
  rec: renderRec,
  compare: renderCompare,
  end: renderEnd,
  match: renderMatch,
};

/* ---------- Game select ---------- */
function renderSelect() {
  $$('#screen-select [data-mode]').forEach(btn =>
    btn.classList.toggle('is-played', state.played.has(btn.dataset.mode)));
  $('#nextBtn').hidden = state.played.size === 0;
}

/* ---------- Quiz ---------- */
function renderQuiz() {
  const grid = $('#quizGrid');
  grid.innerHTML = USE_CASES.map(u => `
    <button class="hex hex-btn quiz-opt" data-pick="${u.id}" aria-pressed="${state.picks.has(u.id)}">
      <span class="tick" aria-hidden="true"></span><span>${u.label}</span>
    </button>`).join('');
  updateFinish();
}

function updateFinish() { $('#finishBtn').disabled = state.picks.size === 0; }

function recommendTier(picks) {
  let best = -1;
  for (const id of picks) {
    const uc = USE_CASES.find(u => u.id === id);
    if (uc) best = Math.max(best, TIER_ORDER.indexOf(uc.tier));
  }
  return TIER_ORDER[best] ?? TIER_ORDER[0];
}

/* ---------- Recommendation ---------- */
function currentTier() { return TIERS[state.tier] || TIERS[TIER_ORDER[0]]; }

function renderRec() {
  const t = currentTier();
  $('#recImg').src = t.image;
  $('#recImg').alt = t.name;
  $('#recName').textContent = t.name;
  $('#recTagline').textContent = t.tagline;
  $('#recTags').innerHTML = USE_CASES.filter(u => state.picks.has(u.id))
    .map(u => `<span class="hex tag">${u.label}</span>`).join('');
  $('#recSpecs').innerHTML = t.specs.map((s, i) => `
    <div class="hex spec" style="--i:${i}">
      <span class="spec-value">${s.value}</span>
      <span class="spec-label">${s.label}</span>
    </div>`).join('');
}

/* ---------- Comparison ---------- */
function renderCompare() {
  const t = currentTier();
  const c = t.compare;
  $('#cmpIntelImg').src = t.image;
  $('#cmpIntelName').textContent = t.shortName || t.name;
  $('#cmpRivalImg').src = c.competitorImage;
  $('#cmpRivalName').textContent = c.competitorName;
  $('#cmpRows').innerHTML = c.rows.map((r, i) => `
    <div class="hex cmp-row is-${r.winner === 'intel' || r.winner === 'competitor' ? r.winner : 'tie'}" style="--i:${i}">
      <span class="cmp-val cmp-val--intel ${r.winner === 'intel' ? 'is-win' : ''}">${esc(r.intel)}</span>
      <span class="cmp-label">${esc(r.label)}${r.winner === 'tie' ? '<em class="tie-pill">Tie</em>' : ''}</span>
      <span class="cmp-val cmp-val--rival ${r.winner === 'competitor' ? 'is-win' : ''}">${esc(r.competitor)}</span>
    </div>`).join('');
  // Calculated from the data in processors.js
  const wins = c.rows.filter(r => r.winner === 'intel').length;
  const ties = c.rows.filter(r => r.winner === 'tie').length;
  $('#cmpVerdict').innerHTML = `Intel wins <strong class="gold">${wins} of ${c.rows.length}</strong> categories that matter to you`
    + (ties ? ` <span class="dim">(${ties} tied)</span>.` : '.');
}

/* ---------- Why-this-fits bullets (highest-tier picks first) ---------- */
function whyBullets(picks, max = 3) {
  return USE_CASES.filter(u => picks.has(u.id) && u.why)
    .sort((a, b) => TIER_ORDER.indexOf(b.tier) - TIER_ORDER.indexOf(a.tier))
    .slice(0, max)
    .map(u => `<li><strong>${esc(u.label)}:</strong> ${esc(u.why)}</li>`).join('');
}

/* ---------- QR code (vendored js/vendor/qrcode.js, no network) ---------- */
function matchUrl() {
  const base = location.href.split('#')[0];
  const picks = USE_CASES.filter(u => state.picks.has(u.id)).map(u => u.id).join(',');
  return `${base}#match=${encodeURIComponent(state.tier)}&picks=${encodeURIComponent(picks)}`;
}
function qrSvg(text) {
  const qr = qrcode(0, 'M');
  qr.addData(text);
  qr.make();
  const n = qr.getModuleCount();
  let d = '';
  for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) if (qr.isDark(r, c)) d += `M${c} ${r}h1v1h-1z`;
  return `<svg viewBox="-4 -4 ${n + 8} ${n + 8}" shape-rendering="crispEdges" role="img" aria-label="QR code linking to your AI PC match">
    <rect x="-4" y="-4" width="${n + 8}" height="${n + 8}" fill="#fff"/><path d="${d}" fill="#030814"/></svg>`;
}

/* ---------- End ---------- */
function renderEnd() {
  const t = currentTier();
  $('#endImg').src = t.image;
  $('#endName').textContent = t.name;
  $('#endWhy').innerHTML = whyBullets(state.picks);
  try { $('#qrBox').innerHTML = qrSvg(matchUrl()); }
  catch (err) { console.error('QR failed', err); $('#qrBox').closest('.qr-col').hidden = true; }
}

/* ---------- Phone page opened from the QR code ---------- */
function renderMatch() {
  const t = currentTier();
  $('#mImg').src = t.image;
  $('#mImg').alt = t.name;
  $('#mName').textContent = t.name;
  $('#mTagline').textContent = t.tagline;
  const why = whyBullets(state.picks, 6);
  $('#mWhy').innerHTML = why;
  $('#mWhy').closest('.why-panel').hidden = !why;
  $('#mSpecs').innerHTML = t.specs.map((s, i) => `
    <div class="hex spec" style="--i:${i}">
      <span class="spec-value">${esc(s.value)}</span>
      <span class="spec-label">${esc(s.label)}</span>
    </div>`).join('');
}

/* ---------- Events ---------- */
document.addEventListener('click', e => {
  const goBtn = e.target.closest('[data-go]');
  if (goBtn) return go(goBtn.dataset.go);

  const mode = e.target.closest('[data-mode]');
  if (mode) {
    return mode.dataset.mode === 'gaming' ? go('tutorial') : go('placeholder', { mode: mode.dataset.mode });
  }

  const pick = e.target.closest('[data-pick]');
  if (pick) {
    const id = pick.dataset.pick;
    state.picks.has(id) ? state.picks.delete(id) : state.picks.add(id);
    pick.setAttribute('aria-pressed', state.picks.has(id));
    return updateFinish();
  }
});

$('#finishBtn').addEventListener('click', () => {
  if (!state.picks.size) return;
  state.tier = recommendTier(state.picks);
  go('rec');
});

/* ---------- Kiosk: fullscreen ---------- */
$('#fullscreenBtn').addEventListener('click', () => {
  if (document.fullscreenElement) document.exitFullscreen?.();
  else document.documentElement.requestFullscreen?.().catch(() => {});
});

/* ---------- Kiosk: idle reset ---------- */
let lastInput = Date.now();
['pointerdown', 'keydown', 'wheel', 'touchstart'].forEach(ev =>
  window.addEventListener(ev, () => { lastInput = Date.now(); }, { passive: true, capture: true }));
setInterval(() => {
  const busy = state.screen === 'landing' || state.screen === 'tutorial' || state.screen === 'game' || state.screen === 'match';
  if (busy) { lastInput = Date.now(); return; }
  if (Date.now() - lastInput > (state.screen === 'end' ? IDLE_MS_END : IDLE_MS)) go('landing');
}, 1000);

document.addEventListener('contextmenu', e => e.preventDefault());

/* ---------- Landing decoration ---------- */
function buildFloaters() {
  const layer = $('.float-layer');
  const kinds = ['coin', 'star', 'star', 'chip', 'star', 'coin', 'star', 'bolt'];
  let html = '';
  for (let i = 0; i < 16; i++) {
    const k = kinds[i % kinds.length];
    const size = k === 'star' ? 10 + (i % 3) * 4 : 18 + (i % 3) * 6;
    html += `<span data-sprite="${k}" style="left:${(i * 61) % 100}%;width:${size}px;height:${size}px;
      animation-duration:${18 + (i * 7) % 16}s;animation-delay:-${(i * 3.7) % 20}s"></span>`;
  }
  layer.innerHTML = html;
}

buildFloaters();
hydrateSprites();
renderSelect();

/* ---------- Phone link from the QR code: #match=top&picks=gaming,creation ---------- */
const params = new URLSearchParams(location.hash.slice(1));
if (params.has('match')) {
  document.body.classList.add('is-phone');
  state.tier = TIERS[params.get('match')] ? params.get('match') : null;
  (params.get('picks') || '').split(',').filter(id => USE_CASES.some(u => u.id === id)).forEach(id => state.picks.add(id));
  if (!state.tier) state.tier = recommendTier(state.picks);
  go('match');
}

/* ---------- Dev shortcut: open any screen directly, e.g. index.html#quiz ---------- */
const devScreen = location.hash.slice(1).split('&')[0];
if (!params.has('match') && devScreen && $(`#screen-${devScreen}`)) {
  state.played.add('gaming');
  if (['rec', 'compare', 'end'].includes(devScreen)) {
    state.picks.add('gaming'); state.picks.add('work'); state.picks.add('browsing');
    state.tier = recommendTier(state.picks);
  }
  go(devScreen);
}
})();
