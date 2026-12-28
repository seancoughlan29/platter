import { api, signIn, signOut, isSignedIn, redirectUri } from './spotify.js';
import { demoItems } from './demo.js';
import { createScene } from './scene.js';

const $ = (id) => document.getElementById(id);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const clamp = (n, lo, hi) => Math.min(hi, Math.max(lo, n));
const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;

// Tonearm angles in degrees: parked, first groove, last groove.
const REST = 10, OUTER = 32.5, INNER = 51;

const S = {
  demo: false, record: null, playing: false, pos: 0, dur: 0, at: 0,
  tracking: false,   // needle is in the groove and follows the song
  busy: 0,           // ignore Spotify's (lagging) status until this time
  removed: false,    // you took the record off, so leave the platter empty
  volume: 50, device: null, seq: 0,
};
const prefs = { auto: true, crackle: true, fire: 70, fireSound: true, ...(await chrome.storage.local.get('prefs')).prefs };
const savePrefs = () => chrome.storage.local.set({ prefs });

let deck;
try { deck = window.deck = await createScene($('scene')); } catch (e) {
  console.error(e);
  $('noGl').hidden = false;
  throw e;
}

/* ---------- drawing records ---------- */

function drawVinyl() {
  const size = 420, c = document.createElement('canvas');
  c.width = c.height = size;
  const g = c.getContext('2d'), m = size / 2;
  g.fillStyle = '#121413';
  g.beginPath(); g.arc(m, m, m, 0, 7); g.fill();
  for (let r = m * 0.37; r < m * 0.965; r += 2.6) {
    const v = 22 + Math.random() * 20;
    g.strokeStyle = `rgb(${v},${v + 2},${v + 1})`;
    g.lineWidth = 1.2;
    const start = Math.random() * 7;          // tiny gaps make the spin visible
    g.beginPath(); g.arc(m, m, r, start, start + 5.6 + Math.random() * 0.6); g.stroke();
  }
  for (const r of [0.52, 0.66, 0.81]) {
    g.strokeStyle = '#0b0c0c'; g.lineWidth = 6;
    g.beginPath(); g.arc(m, m, m * r, 0, 7); g.stroke();
  }
  return new Promise((done) => c.toBlob((b) => done(URL.createObjectURL(b))));
}
const vinyl = await drawVinyl();
const vinylCss = document.createElement('style');
vinylCss.textContent = `.disc{background-image:url(${vinyl})}`;
document.head.append(vinylCss);

const LABELS = ['#a8322d', '#235d8c', '#7a3b75', '#2c7350', '#b4551c', '#47508f', '#8c2f54', '#5f6420'];
const colours = new Map();

// Label colour: the strongest colour in the sleeve, darkened so white text reads on it.
async function labelColour(item) {
  if (colours.has(item.uri)) return colours.get(item.uri);
  let hash = 0;
  for (const ch of item.uri) hash = (hash * 31 + ch.charCodeAt(0)) | 0;
  let colour = LABELS[Math.abs(hash) % LABELS.length];
  if (item.thumb) try {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.src = item.thumb;
    await img.decode();
    const c = document.createElement('canvas');
    c.width = c.height = 20;
    const g = c.getContext('2d', { willReadFrequently: true });
    g.drawImage(img, 0, 0, 20, 20);
    const px = g.getImageData(0, 0, 20, 20).data;
    const bins = {};
    for (let i = 0; i < px.length; i += 4) {
      const [r, gr, b] = [px[i], px[i + 1], px[i + 2]];
      const hi = Math.max(r, gr, b), d = hi - Math.min(r, gr, b);
      if (d < 40) continue;
      const h = Math.round((hi === r ? ((gr - b) / d + 6) % 6 : hi === gr ? (b - r) / d + 2 : (r - gr) / d + 4) * 60);
      const bin = (bins[Math.floor(h / 30) % 12] ??= { w: 0, h: 0, s: 0 });
      const s = d / hi;
      bin.w += s; bin.h += h * s; bin.s += s * s;
    }
    const best = Object.values(bins).sort((a, b) => b.w - a.w)[0];
    if (best && best.w > 6) colour = `hsl(${best.h / best.w} ${clamp((best.s / best.w) * 80, 35, 75)}% 32%)`;
  } catch { /* keep the fallback colour */ }
  colours.set(item.uri, colour);
  return colour;
}

const NS = 'http://www.w3.org/2000/svg';
function paintDisc(disc, item) {
  const label = document.createElement('div');
  label.className = 'label';
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('viewBox', '0 0 200 200');
  const put = (str, y, size, weight, max) => {
    const t = document.createElementNS(NS, 'text');
    t.setAttribute('x', 100); t.setAttribute('y', y);
    t.setAttribute('font-size', size); t.setAttribute('font-weight', weight);
    t.style.fontStretch = '80%';
    t.textContent = str.length > max ? str.slice(0, max - 1).trimEnd() + '…' : str;
    svg.append(t);
  };
  // title on one or two lines above the spindle, artist below
  const words = item.title.split(' ');
  let a = '', b = '';
  for (const w of words) (!b && (a + ' ' + w).trim().length <= 17) || !a ? a = (a + ' ' + w).trim() : b = (b + ' ' + w).trim();
  if (b) { put(a, 50, 17, 750, 18); put(b, 71, 17, 750, 20); } else put(a, 64, 19, 750, 18);
  put(item.artist, 140, 14, 500, 24);
  const ring = document.createElementNS(NS, 'circle');
  for (const [k, v] of Object.entries({ cx: 100, cy: 100, r: 93, fill: 'none', stroke: 'currentColor', 'stroke-opacity': .45 })) ring.setAttribute(k, v);
  svg.append(ring);
  label.append(svg);
  disc.replaceChildren(label);
  labelColour(item).then((c) => { label.style.background = c; });
}

/* ---------- motion: platter and tonearm ---------- */

let spin = 0, speed = 0, arm = REST, armMove = null, last = performance.now(), up = false, touched = 0;
const position = () => (S.playing ? Math.min(S.dur, S.pos + Date.now() - S.at) : S.pos);
const angleFor = (ms) => OUTER + (S.dur ? clamp(ms / S.dur, 0, 1) : 0) * (INNER - OUTER);
const setPos = (ms) => { S.pos = ms; S.at = Date.now(); };

function armTo(angle, ms) {
  S.tracking = false;
  armMove?.done();
  if (calm) ms = 1;
  return new Promise((done) => { armMove = { from: arm, to: angle, t0: performance.now(), ms, done }; });
}

function frame(now) {
  requestAnimationFrame(frame);
  // Nothing on and nobody touching it: the fire looks the same at half the frame rate, and your laptop stays cool.
  const idle = !S.playing && !S.spinning && !dragging && !armMove && now - touched > 4000;
  if (idle && now - last < 30) return;
  const dt = Math.min(0.1, (now - last) / 1000);
  last = now;
  const want = S.playing || S.spinning ? 200 : 0;               // 33⅓ rpm is 200 degrees a second
  speed += (want - speed) * (1 - Math.exp(-dt * 3.5));
  if (Math.abs(want - speed) < 0.5) speed = want;
  if (armMove) {
    const k = Math.min(1, (now - armMove.t0) / armMove.ms);
    arm = armMove.from + (armMove.to - armMove.from) * (k * k * (3 - 2 * k));
    if (k === 1) { const { done } = armMove; armMove = null; done(); }
  } else if (S.tracking) arm = angleFor(position());
  if (!calm && speed) deck.setSpin((spin = (spin + speed * dt) % 360));
  deck.setArm(arm, up);
  deck.setPlaying(S.playing || Boolean(S.spinning));
  deck.render(dt, idle);
}
const lift = (on) => { up = on; };

let audio;
function needleSound() {
  if (!prefs.crackle) return;
  wakeAudio();
  const rate = audio.sampleRate, buf = audio.createBuffer(1, rate * 1.6, rate), d = buf.getChannelData(0);
  for (let i = 0; i < rate * 0.12; i++) d[i] = Math.sin((i / rate) * 2 * Math.PI * 62) * Math.exp(-i / (rate * 0.03)) * 0.7;
  for (let i = 0; i < d.length; i++) d[i] += (Math.random() - 0.5) * 0.012 * (1 - i / d.length);
  for (let n = 0; n < 26; n++) {
    const at = Math.floor(Math.random() ** 1.5 * (d.length - 300)), v = Math.random() * 0.22;
    for (let j = 0; j < 90; j++) d[at + j] += (Math.random() - 0.5) * v * Math.exp(-j / 18);
  }
  const src = audio.createBufferSource(), gain = audio.createGain();
  gain.gain.value = 0.5;
  src.buffer = buf;
  src.connect(gain).connect(audio.destination);
  src.start();
}

const wakeAudio = () => { audio ??= new AudioContext(); audio.resume(); };

// Fire sound: a soft rumble with wood pops, made on the spot and looped.
let fireGain;
function fireSound() {
  const level = prefs.fireSound && !$('room').hidden ? (prefs.fire / 100) * 0.32 : 0;
  if (!fireGain) {
    if (!level || !audio) return;
    const rate = audio.sampleRate, n = rate * 14, buf = audio.createBuffer(2, n, rate), fade = rate * 0.5;
    for (let ch = 0; ch < 2; ch++) {
      const d = buf.getChannelData(ch);
      let low = 0, mid = 0;
      for (let i = 0; i < n; i++) {
        const w = Math.random() * 2 - 1;
        low += (w - low) * 0.012; mid += (w - mid) * 0.12;
        d[i] = low * 1.5 * (1 + 0.4 * Math.sin((i / rate) * 2.7)) + mid * 0.022;
      }
      for (let k = 0; k < 150; k++) {
        const at = Math.floor(Math.random() * (n - 3000)), big = Math.random() ** 5, len = 60 + big * 1400;
        for (let j = 0; j < len; j++) d[at + j] += (Math.random() * 2 - 1) * (0.06 + big * 0.5) * Math.exp((-5 * j) / len);
      }
      for (let i = 0; i < fade; i++) { const f = Math.min(1, i / fade); d[i] *= f; d[n - 1 - i] *= f; }
    }
    // two copies half a loop apart, so the fades never leave a gap
    fireGain = audio.createGain();
    fireGain.gain.value = 0;
    fireGain.connect(audio.destination);
    for (const off of [0, 7]) { const src = audio.createBufferSource(); src.buffer = buf; src.loop = true; src.connect(fireGain); src.start(0, off); }
  }
  fireGain.gain.setTargetAtTime(level, audio.currentTime, 0.6);
}
function setFire(v) { prefs.fire = v; deck.setFire(v / 70); $('fire').value = v; fireSound(); }

/* ---------- the deck ---------- */

function showNow(item) {
  $('title').textContent = item ? item.title : 'Nothing on the deck';
  $('artist').textContent = item ? item.artist : 'Pick a record from the crate and drop it on the platter.';
  $('open').hidden = !item?.url;
  if (item?.url) $('open').href = item.url;
  document.title = item ? `${item.title}, ${item.artist}` : 'Platter';
}

function mount(item) {
  S.record = item;
  if (item) labelColour(item).then((c) => { if (S.record === item) deck.setRecord(item, c); });
  else deck.setRecord(null);
  showNow(item);
}

// Put a record on. `start` is what actually tells Spotify to play; without it this is only the animation.
async function putOn(item, start) {
  const run = ++S.seq;
  S.removed = false;
  S.busy = Date.now() + 6000;
  S.spinning = true;
  lift(true);
  if (arm > OUTER - 2) await armTo(REST + 12, 380);
  if (run !== S.seq) return;
  if (start) { S.playing = false; setPos(0); S.now = item.kind === 'track' ? item : null; }
  mount(item);
  if (start) S.dur = item.dur || 0;
  await armTo(start ? OUTER : angleFor(position()), 800);
  if (run !== S.seq) return;
  await dropNeedle(run, start);
}

async function dropNeedle(run, start) {
  lift(false);
  needleSound();
  try {
    if (start) await start();
    if (run !== S.seq) return;
    S.playing = true;
    S.at = Date.now();
    S.tracking = true;
    S.spinning = false;
    S.busy = Date.now() + 1200;
  } catch (e) {
    if (run !== S.seq) return;
    await park();
    S.busy = 0;
    fail(e);
  }
}

function park() {
  setPos(position());
  S.playing = S.spinning = false;
  lift(true);
  return armTo(REST, 750).then(() => { if (!S.playing && !S.spinning) lift(false); });
}

async function stop() {
  S.seq++;
  S.busy = Date.now() + 1500;
  park();
  await command(() => api('PUT', '/me/player/pause'));
}

async function resume(at = position()) {
  if (!S.record) return say('Drag a record onto the platter first.');
  const run = ++S.seq;
  S.busy = Date.now() + 4000;
  S.spinning = true;
  if (S.dur && at > S.dur - 1500) at = 0;
  lift(true);
  await armTo(angleFor(at), 650);
  if (run !== S.seq) return;
  setPos(at);
  await dropNeedle(run, async () => {
    if (S.demo) return;
    if (S.pending) { const go = S.pending; S.pending = null; return go(); }
    const dev = await pickDevice();
    await api('PUT', '/me/player/play' + dev).catch((e) => {
      // Nothing loaded in Spotify any more: load the song on the platter again.
      if (e.status !== 404 && e.status !== 403) throw e;
      return api('PUT', '/me/player/play' + dev, S.record.kind === 'track' ? { uris: [S.record.uri] } : { context_uri: S.record.uri });
    });
    await api('PUT', '/me/player/seek?position_ms=' + Math.round(at));
  });
}

async function command(fn) {
  if (S.demo) return;
  try { await fn(); } catch (e) { fail(e); }
}

/* ---------- talking to Spotify ---------- */

async function pickDevice() {
  const { devices } = await api('GET', '/me/player/devices');
  listDevices(devices);
  const usable = devices.filter((d) => d.id && !d.is_restricted);
  const dev = usable.find((d) => d.id === S.device) || usable.find((d) => d.is_active) || usable.find((d) => d.type === 'Computer') || usable[0];
  if (!dev) throw Object.assign(new Error('Spotify is not open anywhere. Open it, then drop the needle again.'), { openSpotify: true });
  return '?device_id=' + encodeURIComponent(dev.id);
}

function listDevices(devices) {
  const sel = $('device');
  if (document.activeElement === sel) return;
  sel.replaceChildren(...(devices.length ? devices.filter((d) => d.id).map((d) => new Option(d.name, d.id, false, d.id === S.device || (!S.device && d.is_active))) : [new Option('Open Spotify first', '')]));
}

function startFor(item) {
  return async () => {
    if (S.demo) return;
    let body;
    if (item.kind !== 'track') body = { context_uri: item.uri };
    else if (prefs.auto && item.context) body = { context_uri: item.context, offset: { uri: item.uri } };
    else if (prefs.auto && item.list) {
      const i = item.list.indexOf(item);
      body = { uris: item.list.slice(i, i + 100).map((t) => t.uri) };
    } else body = { uris: [item.uri] };
    const go = async () => api('PUT', '/me/player/play' + (await pickDevice()), body);
    S.pending = go;          // if this fails, the next needle drop tries the same record again
    await go();
    S.pending = null;
  };
}

const smallest = (images) => images?.at(-1)?.url;
const fromTrack = (t, extra) => ({
  kind: 'track', uri: t.uri, title: t.name, artist: t.artists.map((a) => a.name).join(', '), dur: t.duration_ms,
  art: t.album?.images?.[0]?.url, cover: t.album?.images?.[1]?.url || t.album?.images?.[0]?.url, thumb: smallest(t.album?.images),
  album: t.album?.uri, url: t.external_urls?.spotify, ...extra,
});
const fromSet = (kind) => (x) => ({
  kind, id: x.id, uri: x.uri, title: x.name, artist: kind === 'album' ? x.artists.map((a) => a.name).join(', ') : `Playlist by ${x.owner?.display_name || 'Spotify'}`,
  art: x.images?.[0]?.url, cover: x.images?.[1]?.url || x.images?.[0]?.url, thumb: smallest(x.images), images: x.images,
  album: kind === 'album' ? x.uri : null, url: x.external_urls?.spotify,
});
const sameSong = (a, b) => a && b && (a.uri === b.uri || (a.title === b.title && a.artist === b.artist));

async function sync() {
  if (S.demo || Date.now() < S.busy || dragging) return;
  const asked = Date.now(), run = S.seq;
  const p = await api('GET', '/me/player');
  if (asked < S.busy || run !== S.seq || dragging) return;    // you did something while we were asking
  if (!p?.item || p.item.type !== 'track') { if (S.playing) park(); return; }
  if (p.device?.volume_percent != null && !turning) setVolume(p.device.volume_percent);
  if (S.removed && !p.is_playing) return;
  const song = fromTrack(p.item);
  if (S.pending && !p.is_playing) return;
  S.dur = song.dur;
  const drift = Math.abs(position() - p.progress_ms) > 1500;
  if (!S.record || !sameSong(S.now || S.record, song)) {
    // An album or playlist stays on the platter as its songs go by, a single gets swapped.
    const sameLp = S.record && (S.record.kind !== 'track' || (S.record.album && S.record.album === song.album));
    S.now = song;
    setPos(p.progress_ms);
    if (sameLp || !p.is_playing) {
      mount(song);
      if (p.is_playing && S.tracking) { S.tracking = false; armTo(angleFor(p.progress_ms), 500).then(() => { S.tracking = S.playing; }); }
    } else { S.playing = true; return putOn(song); }
  } else if (drift || !p.is_playing) setPos(p.progress_ms);
  if (p.is_playing && !S.playing) { const n = ++S.seq; S.spinning = true; lift(true); await armTo(angleFor(position()), 650); if (n === S.seq) await dropNeedle(n); }
  else if (!p.is_playing && S.playing) park();
}

async function poll() {
  for (let n = 0; ; n++) {
    if (S.demo || await isSignedIn()) {
      try { await sync(); if (!S.demo && n % 10 === 0) listDevices((await api('GET', '/me/player/devices')).devices); }
      catch (e) { if (e.reason === 'signed_out') fail(e); }   // brief network drops fix themselves
    }
    // The next record normally lands right as the last one ends, so look sooner near the end.
    await sleep(S.playing && S.dur - position() < 4000 ? 1000 : 3000);
  }
}

function fail(e) {
  console.warn('Platter:', e);
  if (e.reason === 'signed_out') { location.reload(); return; }
  if (e.openSpotify || e.reason === 'NO_ACTIVE_DEVICE') return say('Spotify is not open anywhere. Open it, then drop the needle again.', true);
  if (e.status === 403 && /premium/i.test(e.message + e.reason)) return say('Spotify only lets Premium accounts be controlled this way.');
  if (e.status === 403) return say(`Spotify refused that: ${e.message}`);
  if (e instanceof TypeError) return say('No connection to Spotify. Check your internet.');
  say(e.message);
}

let toastTimer;
function say(msg, openLink) {
  $('toast').firstElementChild.textContent = msg;
  $('toast').lastElementChild.hidden = !openLink;
  $('toast').hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { $('toast').hidden = true; }, 8000);
}

/* ---------- dragging records and the tonearm ---------- */

let dragging = false;
// Follow the pointer until release. `begin` runs once the pointer has really moved.
function track(e, { begin, move, end, tap }) {
  if (e.button) return;
  const x0 = e.clientX, y0 = e.clientY;
  let live = false;
  const stopAll = new AbortController(), o = { signal: stopAll.signal };
  addEventListener('pointermove', (m) => {
    if (!live && Math.hypot(m.clientX - x0, m.clientY - y0) > 6) { live = dragging = true; begin?.(m); }
    if (live) move?.(m);
  }, o);
  const finish = (u) => {
    stopAll.abort();
    dragging = false;
    if (live) end?.(u, u.type === 'pointercancel'); else if (u.type === 'pointerup') tap?.(u);
  };
  addEventListener('pointerup', finish, o);
  addEventListener('pointercancel', finish, o);
}

function dragDisc(e, item, fromDeck, { begin, drop, miss, tap }) {
  track(e, {
    tap,
    begin(m) {
      deck.hold(item, colours.get(item.uri) || '#7a3a1c', m.clientX, m.clientY, fromDeck);
      document.body.classList.add('holding');
      begin?.();
    },
    move(m) { deck.drag(m.clientX, m.clientY); },
    async end(u, cancelled) {
      document.body.classList.remove('holding');
      const hit = !cancelled && deck.overPlatter(u.clientX, u.clientY);
      if (hit) {
        await deck.release(true);
        drop();
      } else { miss?.(); await deck.release(false); }
    },
  });
}

function grabRecord(e) {
  const item = S.record, was = S.playing, at = position();
  dragDisc(e, item, true, {
    begin() { if (was) stop(); else S.seq++; S.record = null; deck.setRecord(null); },
    drop() { setPos(at); mount(item); if (was) resume(at); },
    miss() { S.removed = true; S.now = S.pending = null; mount(null); setPos(0); $('clock').textContent = ''; },
  });
}

function grabArm(e) {
  const grab = deck.armAngleAt(e.clientX, e.clientY) - arm;
  track(e, {
    tap: toggle,
    begin() { if (S.playing) command(() => api('PUT', '/me/player/pause')); S.seq++; setPos(position()); S.playing = S.tracking = false; S.spinning = Boolean(S.record); S.busy = Date.now() + 1500; armMove?.done(); armMove = null; lift(true); },
    move(m) { arm = clamp(deck.armAngleAt(m.clientX, m.clientY) - grab, REST, INNER); },
    end() {
      if (S.record && arm > OUTER - 5) resume(S.dur * clamp((arm - OUTER) / (INNER - OUTER), 0, 0.98));
      else { S.busy = Date.now() + 1200; park(); }
    },
  });
}

function grabKnob(e) {
  const y0 = e.clientY, x0 = e.clientX, v0 = S.volume;
  track(e, { move: (m) => setVolume(v0 + (y0 - m.clientY + m.clientX - x0) * 0.5, true) });
}

const stage = $('scene');
const stoke = () => { deck.stoke(); if (prefs.fire < 40) setFire(70); savePrefs(); };
stage.addEventListener('pointerdown', (e) => {
  e.preventDefault();
  document.activeElement?.blur();
  const what = deck.pick(e.clientX, e.clientY);
  if (what === 'record' && S.record) grabRecord(e);
  else if (what === 'arm') grabArm(e);
  else if (what === 'knob') grabKnob(e);
  else if (what === 'start' || what === 'prev' || what === 'next') { deck.press(what); what === 'start' ? toggle() : skip(what === 'next' ? 1 : -1); }
  else { // look around, or click the fire to throw a log on
    let x = e.clientX, y = e.clientY;
    track(e, { tap: () => what === 'fire' && stoke(), move(m) { deck.orbit(m.clientX - x, m.clientY - y); x = m.clientX; y = m.clientY; } });
  }
});
stage.addEventListener('pointermove', (e) => {
  if (dragging || e.buttons) return;
  const what = deck.pick(e.clientX, e.clientY);
  stage.style.cursor = { record: 'grab', arm: 'grab', knob: 'ns-resize', start: 'pointer', prev: 'pointer', next: 'pointer', fire: 'pointer' }[what] || 'default';
  stage.title = { fire: 'Throw a log on', knob: 'Volume' }[what] || '';
});
stage.addEventListener('dblclick', (e) => { if (!deck.pick(e.clientX, e.clientY)) deck.resetView(); });
stage.addEventListener('wheel', (e) => {
  e.preventDefault();
  if (deck.pick(e.clientX, e.clientY) === 'knob') setVolume(S.volume - Math.sign(e.deltaY) * 3, true);
  else deck.zoom(clamp(e.deltaY, -60, 60) * 0.0012);
}, { passive: false });
for (const t of ['pointermove', 'pointerdown', 'wheel', 'keydown']) addEventListener(t, () => { touched = performance.now(); }, { passive: true });
addEventListener('pointerdown', () => { wakeAudio(); fireSound(); });

const toggle = () => (S.playing || S.spinning ? stop() : resume());

async function skip(dir) {
  if (!S.record) return say('Drag a record onto the platter first.');
  if (S.demo) {
    const list = view.items.filter((i) => i.kind === 'track'), i = list.findIndex((t) => t.uri === S.record.uri);
    const to = list[(i + dir + list.length) % list.length];
    return to && putOn(to, startFor(to));
  }
  await command(async () => { await api('POST', dir > 0 ? '/me/player/next' : '/me/player/previous'); S.busy = Date.now() + 500; await sleep(550); await sync(); });
}

/* ---------- volume ---------- */

let turning = false, volTimer;
function setVolume(v, send) {
  S.volume = Math.round(clamp(v, 0, 100));
  deck.setVolume(S.volume);
  $('volume').value = S.volume;
  if (!send) return;
  $('volText').textContent = `Volume ${S.volume}%`;
  turning = true;
  clearTimeout(volTimer);
  volTimer = setTimeout(async () => {
    await command(() => api('PUT', '/me/player/volume?volume_percent=' + S.volume));
    await sleep(900);
    turning = false;
    $('volText').textContent = '';
  }, 180);
}
$('volume').oninput = (e) => setVolume(Number(e.target.value), true);

/* ---------- the crate ---------- */

const ROOTS = {
  songs: { path: '/me/tracks?limit=50', type: 'track', key: 'tracks', empty: 'No liked songs yet. Search for one above.' },
  albums: { path: '/me/albums?limit=50', type: 'album', key: 'albums', empty: 'No saved albums yet. Search for one above.' },
  playlists: { path: '/me/playlists?limit=50', type: 'playlist', key: 'playlists', empty: 'No playlists yet. Search for one above.' },
};
let tab = 'songs';
let view = { items: [], next: null };

function convert(rows, v) {
  const songs = (list, extra) => list.filter((t) => t && t.type === 'track' && !t.is_local && t.uri).map((t) => fromTrack(t, extra));
  if (v.set?.kind === 'album') return songs(rows.map((t) => t && { ...t, album: { uri: v.set.uri, images: v.set.images } }), { context: v.set.uri });
  if (v.set) return songs(rows.map((r) => r?.item || r?.track), { context: v.set.uri });
  if (tab === 'songs') return songs(rows.map((r) => (v.query ? r : r?.track || r?.item)));
  if (tab === 'albums') return rows.map((r) => (v.query ? r : r?.album)).filter(Boolean).map(fromSet('album'));
  return rows.filter(Boolean).map(fromSet('playlist'));
}

function show(v) {
  view = { items: [], ...v };
  $('grid').replaceChildren();
  $('shelf').scrollTop = 0;
  $('opened').hidden = !v.set;
  if (v.set) $('openedName').textContent = v.set.title;
  $('search').placeholder = 'Search ' + tab;
  for (const b of document.querySelectorAll('#tabs button')) b.setAttribute('aria-pressed', b.dataset.tab === tab);
  more();
}

async function more() {
  const v = view;
  if (!v.next || v.loading) return;
  v.loading = true;
  if (!v.items.length) $('shelfMsg').textContent = 'Getting your records…';
  try {
    let rows, next = null;
    if (S.demo) rows = demoItems(tab, v);
    else {
      const res = await api('GET', v.next);
      const page = v.query ? res[ROOTS[tab].key] : res;
      rows = convert(page.items, v);
      // Search is capped at 10 a page; stop after 50 results.
      next = page.next && !(v.query && page.offset >= 40) ? page.next.replace('https://api.spotify.com/v1', '') : null;
    }
    if (v !== view) return;
    v.next = next;
    v.items.push(...rows);
    for (const it of rows) if (it.kind === 'track' && !v.query && !v.set) it.list = v.items;
    $('grid').append(...rows.map(sleeve));
    $('shelfMsg').textContent = v.items.length ? '' : v.query ? `Nothing found for "${v.query}".` : v.set ? 'There are no playable songs in here.' : ROOTS[tab].empty;
  } catch (e) {
    if (v !== view) return;
    v.next = null;
    if (e.reason === 'signed_out') return fail(e);
    $('shelfMsg').textContent = v.set && (e.status === 403 || e.status === 404)
      ? 'Spotify does not share the songs in this playlist. Go back and drag the whole playlist onto the deck instead.'
      : `Could not load records: ${e.message}`;
    return;
  } finally { v.loading = false; }
  if (view.next && $('shelf').scrollHeight <= $('shelf').clientHeight + 300) more();
}
$('shelf').addEventListener('scroll', () => { const s = $('shelf'); if (s.scrollHeight - s.scrollTop - s.clientHeight < 700) more(); });

function sleeve(item) {
  const b = document.createElement('button');
  b.className = 'sleeve';
  b.title = `${item.title}, ${item.artist}`;
  const pic = document.createElement('span'), disc = document.createElement('span');
  pic.className = 'pic';
  disc.className = 'disc';
  const img = document.createElement(item.cover ? 'img' : 'span');
  if (item.cover) { img.src = item.cover; img.alt = ''; img.loading = 'lazy'; img.draggable = false; } else img.className = 'noart';
  pic.append(disc, img);
  const t = document.createElement('b'), a = document.createElement('small');
  t.textContent = item.title;
  a.textContent = item.artist;
  b.append(pic, t, a);
  const on = () => putOn(item, startFor(item));
  // Click a song to play it, click an album or playlist to look inside.
  const choose = () => (item.kind === 'track' ? on() : show({ set: item, next: item.kind === 'album' ? `/albums/${item.id}/tracks?limit=50` : `/playlists/${item.id}/items?limit=50` }));
  b.addEventListener('pointerdown', (e) => {
    if (e.pointerType === 'mouse') e.preventDefault();
    labelColour(item);
    dragDisc(e, item, false, { drop: on, tap: choose });
  });
  b.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); choose(); } });
  return b;
}

const root = () => show({ next: ROOTS[tab].path });
$('tabs').onclick = (e) => { if (!e.target.dataset.tab) return; tab = e.target.dataset.tab; $('search').value.trim() ? search() : root(); };
$('back').onclick = () => ($('search').value.trim() ? search() : root());
function search() {
  const q = $('search').value.trim();
  if (!q) return root();
  show({ query: q, next: '/search?' + new URLSearchParams({ q, type: ROOTS[tab].type, limit: 10 }) });
}
let searchTimer;
$('search').oninput = () => { clearTimeout(searchTimer); searchTimer = setTimeout(search, 350); };

/* ---------- settings, layout, keys ---------- */

$('fire').oninput = (e) => { setFire(Number(e.target.value)); savePrefs(); };
$('fireSound').checked = prefs.fireSound;
$('fireSound').onchange = (e) => { prefs.fireSound = e.target.checked; savePrefs(); wakeAudio(); fireSound(); };

for (const k of ['auto', 'crackle']) { $(k).checked = prefs[k]; $(k).onchange = () => { prefs[k] = $(k).checked; savePrefs(); }; }
$('device').onchange = (e) => {
  S.device = e.target.value;
  if (S.device) command(() => api('PUT', '/me/player', { device_ids: [S.device], play: S.playing }));
  e.target.blur();
};
$('signOut').onclick = async () => { await signOut(); location.reload(); };
$('crateBtn').onclick = () => { $('crateBtn').textContent = $('room').classList.toggle('solo') ? 'Show crate' : 'Hide crate'; layout(); };
$('fullBtn').onclick = () => (document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen());
document.onfullscreenchange = () => { $('fullBtn').textContent = document.fullscreenElement ? 'Exit full screen' : 'Full screen'; };

function layout() {
  const side = !$('room').hidden && !$('room').classList.contains('solo') && innerWidth > innerHeight;
  const h = !side && !$('room').classList.contains('solo') && !$('room').hidden ? innerHeight * 0.6 : innerHeight;
  stage.style.height = h + 'px';
  deck.resize(innerWidth, h, side ? $('crate').offsetWidth : 0);
}
addEventListener('resize', layout);

addEventListener('keydown', (e) => {
  if ($('room').hidden || e.target.matches('input,select') || e.metaKey || e.ctrlKey || e.altKey) return;
  if (e.key === ' ') { e.preventDefault(); if (!e.repeat) toggle(); }
  else if (S.record && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) { e.preventDefault(); resume(clamp(position() + (e.key === 'ArrowUp' ? 10000 : -10000), 0, S.dur)); }
  else if (e.key === 'ArrowRight') skip(1);
  else if (e.key === 'ArrowLeft') skip(-1);
  else if (e.key === 'f') $('fullBtn').click();
  else if (e.key === 'c') $('crateBtn').click();
});
addEventListener('keyup', (e) => { if (e.key === ' ' && e.target.matches('button')) e.preventDefault(); });

const mmss = (ms) => `${Math.floor(ms / 60000)}:${String(Math.floor(ms / 1000) % 60).padStart(2, '0')}`;
setInterval(() => {
  if (!S.record || !S.dur) { $('clock').textContent = ''; return; }
  const p = position();
  $('clock').textContent = `${mmss(p)} of ${mmss(S.dur)}`;
  if (S.demo && S.playing && p >= S.dur) prefs.auto ? skip(1) : park();
}, 500);

/* ---------- start ---------- */

function openRoom(demo) {
  S.demo = demo;
  $('setup').hidden = true;
  $('room').hidden = false;
  if (demo) { $('signOut').textContent = 'Leave demo'; $('device').replaceChildren(new Option('Demo, no sound')); }
  layout();
  setVolume(50);
  setFire(prefs.fire);
  root();
  poll();
}

layout();
deck.setFire(1);
setVolume(50);
requestAnimationFrame(frame);
if (await isSignedIn()) openRoom(false);
else {
  $('setup').hidden = false;
  $('redirect').textContent = redirectUri;
  $('clientId').value = (await chrome.storage.local.get('clientId')).clientId || '';
  $('copy').onclick = async () => { await navigator.clipboard.writeText(redirectUri); $('copy').textContent = 'Copied'; };
  $('demo').onclick = () => openRoom(true);
  $('connect').onsubmit = async (e) => {
    e.preventDefault();
    const id = $('clientId').value.trim();
    if (!/^[0-9a-f]{32}$/i.test(id)) { $('setupErr').textContent = 'That does not look like a Client ID. It is 32 letters and numbers, on the app page in the dashboard.'; return; }
    $('setupErr').textContent = '';
    await chrome.storage.local.set({ clientId: id });
    try { await signIn(id); openRoom(false); }
    catch (err) { $('setupErr').textContent = `Could not connect: ${err.message} Check the Client ID, and that the redirect URI matches exactly.`; }
  };
}
