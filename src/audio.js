// 烟雨画舫湖堤音频系统：CC0 采样 + Web Audio 国风动态配乐/引擎/漂移合成。
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const finite = (v, fallback = 0) => (Number.isFinite(v) ? v : fallback);
const midi = (n) => 440 * Math.pow(2, (n - 69) / 12);
const rand = (a, b) => a + Math.random() * (b - a);

const FILES = {
  perfect_start: ['audio/perfect_start_1.ogg', 'audio/perfect_start_2.ogg'],
  ui_click: ['audio/ui_click_1.ogg', 'audio/ui_click_2.ogg'],
  item_hit: ['audio/item_hit_1.ogg', 'audio/item_hit_2.ogg'],
  warning_alert: ['audio/warning_alert_1.ogg', 'audio/warning_alert_2.wav'],
  bgm_victory: ['audio/bgm_victory.ogg'], bgm_defeat: ['audio/bgm_defeat.ogg'],
  wall_bump: ['audio/wall_bump_1.wav', 'audio/wall_bump_2.wav'],
  item_pickup: ['audio/item_pickup_1.wav', 'audio/item_pickup_2.wav'],
  shield_reflect: ['audio/shield_reflect.wav'], drift_slide: ['audio/drift_slide.wav'],
  nitro_burst: ['audio/nitro_burst.wav'], ramp_jump: ['audio/ramp_jump.wav'], ramp_land: ['audio/ramp_land.wav'],
  ui_hover: ['audio/ui_hover.wav'], ui_confirm: ['audio/ui_confirm.wav'], ui_back: ['audio/ui_back.wav'],
  checkpoint_lap: ['audio/checkpoint_lap.wav'], item_zap: ['audio/item_zap_1.ogg', 'audio/item_zap_2.ogg'],
};

// D 宫五声音阶（D E F# A B），主页清越江南，赛中加电子脉冲与更密鼓点。
const N = { D3: 50, E3: 52, Fs3: 54, A3: 57, B3: 59, D4: 62, E4: 64, Fs4: 66, A4: 69, B4: 71, D5: 74, E5: 76, Fs5: 78, A5: 81, B5: 83, D6: 86, E6: 88, Fs6: 90, A6: 93 };
const _ = null;
const MENU = {
  bpm: 100, bars: 8,
  chords: [[50, 57, 62, 66], [47, 54, 59, 62], [43, 50, 55, 59], [45, 52, 57, 61], [50, 57, 62, 66], [47, 54, 59, 62], [43, 50, 55, 59], [45, 52, 57, 64]],
  melody: [
    [74, _, 76, 78, _, 81, _, 78, 76, _, 74, _, 71, 74, _, _],
    [71, _, 74, 76, _, 74, _, 71, 69, _, 71, _, 74, _, _, _],
    [67, _, 69, 71, _, 74, _, 71, 69, _, 67, _, 69, 71, _, _],
    [69, _, 71, 74, _, 76, _, 74, 71, _, 69, _, 66, _, _, _],
    [74, _, 76, 78, _, 81, _, 83, 81, _, 78, _, 76, 78, _, _],
    [83, _, 81, 78, _, 76, _, 74, 76, _, 78, _, 74, _, _, _],
    [71, _, 74, 76, _, 79, _, 76, 74, _, 71, _, 69, 71, _, _],
    [69, _, 71, 74, _, 76, _, 81, 78, _, 76, _, 74, _, _, _],
  ],
  bass: [38, 35, 31, 33, 38, 35, 31, 33], arp: true, drums: 1,
};
const RACE = {
  bpm: 132, bars: 16,
  chords: [[50, 57, 62, 66], [50, 57, 62, 66], [47, 54, 59, 62], [45, 52, 57, 61], [43, 50, 55, 59], [43, 50, 55, 59], [45, 52, 57, 61], [47, 54, 59, 62],
    [50, 57, 62, 66], [52, 59, 64, 67], [47, 54, 59, 62], [45, 52, 57, 61], [43, 50, 55, 59], [45, 52, 57, 61], [47, 54, 59, 62], [45, 52, 57, 64]],
  melody: [
    [74, _, 74, 76, 78, _, 81, _, 78, _, 76, 74, _, 71, 74, _], [76, _, 78, 81, _, 83, _, 81, 78, _, 76, _, 74, _, _, _],
    [71, _, 74, 76, 74, _, 71, _, 69, _, 71, 74, _, 76, 74, _], [76, _, 74, 71, _, 69, _, 71, 73, _, 74, _, 76, _, _, _],
    [79, _, 78, 76, _, 74, _, 71, 74, _, 76, _, 79, 78, _, _], [79, _, 81, 83, _, 81, _, 79, 78, _, 76, _, 74, _, _, _],
    [76, _, 78, 81, _, 78, _, 76, 74, _, 76, _, 78, 76, _, _], [74, _, 71, 74, _, 76, _, 78, 76, _, 74, _, 71, _, _, _],
    [86, _, 83, 81, _, 78, _, 81, 83, _, 86, _, 88, _, 86, _], [88, _, 86, 83, _, 81, _, 83, 86, _, 88, _, 90, _, _, _],
    [83, _, 81, 78, _, 76, _, 74, 76, _, 78, _, 81, 78, _, _], [76, _, 78, 81, _, 83, _, 81, 78, _, 76, _, 74, _, _, _],
    [79, _, 81, 83, _, 86, _, 83, 81, _, 79, _, 78, 76, _, _], [76, _, 78, 81, _, 83, _, 81, 78, _, 76, _, 74, _, _, _],
    [71, _, 74, 76, _, 78, _, 76, 74, _, 76, _, 78, 81, _, _], [81, _, 83, 86, _, 88, _, 90, 88, _, 86, _, 83, 81, _, _],
  ],
  bass: [38, 38, 35, 33, 31, 31, 33, 35, 38, 40, 35, 33, 31, 33, 35, 33], arp: true, drums: 2,
};

export function createAudio() {
  let ctx = null, master, comp, bgmBus, bgmFilter, sfxBus, engineBus, noiseBuffer;
  let phase = 'menu', muted = localStorage.getItem('k20_muted') === '1', unlocked = false;
  const buffers = {}, lastPlay = {}, loops = {};
  let song = null, songName = '', nextStep = 0, nextTime = 0, stepIndex = 0, bpm = 100, timer = null;
  let prevDrift = false, prevTier = -1, lastBoostSfx = 0, lastWall = 0, lastLap = false, resultPlayed = false;
  const BGM_LEVEL = 0.36;

  function ensure() {
    if (ctx) return true;
    const AC = window.AudioContext || window.webkitAudioContext; if (!AC) return false;
    ctx = new AC();
    comp = ctx.createDynamicsCompressor(); comp.threshold.value = -16; comp.knee.value = 18; comp.ratio.value = 4; comp.attack.value = 0.004; comp.release.value = 0.18;
    master = ctx.createGain(); master.gain.value = muted ? 0 : 0.92;
    bgmFilter = ctx.createBiquadFilter(); bgmFilter.type = 'lowpass'; bgmFilter.frequency.value = 15000; bgmFilter.Q.value = 0.5;
    bgmBus = ctx.createGain(); bgmBus.gain.value = 0;
    sfxBus = ctx.createGain(); sfxBus.gain.value = 0.9;
    engineBus = ctx.createGain(); engineBus.gain.value = 0;
    bgmBus.connect(bgmFilter); bgmFilter.connect(comp); sfxBus.connect(comp); engineBus.connect(comp); comp.connect(master); master.connect(ctx.destination);
    noiseBuffer = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
    const d = noiseBuffer.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    setupContinuous(); loadSamples(); timer = setInterval(schedule, 25);
    return true;
  }

  async function loadSamples() {
    await Promise.all(Object.entries(FILES).map(async ([role, files]) => {
      buffers[role] = [];
      for (const file of files) {
        try { const r = await fetch(`./${file}`); if (!r.ok) continue; buffers[role].push(await ctx.decodeAudioData(await r.arrayBuffer())); } catch (e) { /* 单个采样失败时保留合成兜底 */ }
      }
      if (role === 'drift_slide' && buffers[role][0] && loops.slideSrc) replaceSlideSource(buffers[role][0]);
    }));
  }

  function replaceSlideSource(buffer) {
    try { loops.slideSrc.stop(); } catch (e) { /* 旧源可能已停止 */ }
    loops.slideSrc.disconnect();
    const src = ctx.createBufferSource(); src.loop = true; src.buffer = buffer; src.playbackRate.value = 1; src.connect(loops.slideGain); src.start(); loops.slideSrc = src;
  }

  function setupContinuous() {
    const slide = ctx.createBufferSource(); slide.loop = true; slide.buffer = noiseBuffer; slide.playbackRate.value = 1;
    const slideGain = ctx.createGain(); slideGain.gain.value = 0; slide.connect(slideGain); slideGain.connect(sfxBus); slide.start(); loops.slideSrc = slide; loops.slideGain = slideGain;
    const noise = ctx.createBufferSource(); noise.loop = true; noise.buffer = noiseBuffer;
    const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 1400; bp.Q.value = 3.5;
    const noiseGain = ctx.createGain(); noiseGain.gain.value = 0; noise.connect(bp); bp.connect(noiseGain); noiseGain.connect(sfxBus); noise.start(); loops.noiseBp = bp; loops.noiseGain = noiseGain;
    const o1 = ctx.createOscillator(); o1.type = 'triangle'; const o2 = ctx.createOscillator(); o2.type = 'sawtooth';
    const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 700; lp.Q.value = 1.2;
    const eg = ctx.createGain(); eg.gain.value = 0.5; o1.connect(lp); o2.connect(lp); lp.connect(eg); eg.connect(engineBus); o1.start(); o2.start(); loops.engine = [o1, o2]; loops.engineLp = lp; loops.engineGain = eg;
    const hum = ctx.createOscillator(); hum.type = 'sine'; hum.frequency.value = 92; const humGain = ctx.createGain(); humGain.gain.value = 0; hum.connect(humGain); humGain.connect(engineBus); hum.start(); loops.hum = hum; loops.humGain = humGain;
  }

  function tone(note, dur, type = 'sine', vol = 0.12, when = 0, dest = sfxBus, attack = 0.005) {
    if (!ctx || !Number.isFinite(note) || !Number.isFinite(dur) || dur <= 0) return;
    const t = Math.max(ctx.currentTime, when || ctx.currentTime), o = ctx.createOscillator(), g = ctx.createGain();
    o.type = type; o.frequency.value = note; g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(Math.max(0.0002, vol), t + attack); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g); g.connect(dest); o.start(t); o.stop(t + dur + 0.03);
  }
  function noiseHit(t, dur, vol, freq, type = 'highpass', dest = bgmBus) {
    if (!ctx) return; const s = ctx.createBufferSource(), f = ctx.createBiquadFilter(), g = ctx.createGain(); s.buffer = noiseBuffer; f.type = type; f.frequency.value = freq;
    g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.0001, t + dur); s.connect(f); f.connect(g); g.connect(dest); s.start(t, Math.random()); s.stop(t + dur + 0.02);
  }
  function pluck(note, t, dur, vol, bright = 2600, dest = bgmBus) {
    if (!ctx || !Number.isFinite(note)) return; const o = ctx.createOscillator(), o2 = ctx.createOscillator(), f = ctx.createBiquadFilter(), g = ctx.createGain();
    o.type = 'triangle'; o2.type = 'square'; o.frequency.value = note; o2.frequency.value = note * 2.003; f.type = 'lowpass'; f.Q.value = 2.2;
    f.frequency.setValueAtTime(bright, t); f.frequency.exponentialRampToValueAtTime(520, t + dur); g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vol, t + 0.006); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    const g2 = ctx.createGain(); g2.gain.value = 0.16; o.connect(f); o2.connect(g2); g2.connect(f); f.connect(g); g.connect(dest); o.start(t); o2.start(t); o.stop(t + dur + 0.03); o2.stop(t + dur + 0.03);
  }
  function flute(note, t, dur, vol, dest = bgmBus) {
    if (!ctx || !Number.isFinite(note)) return; const o = ctx.createOscillator(), g = ctx.createGain(), vib = ctx.createOscillator(), vg = ctx.createGain();
    o.type = 'sine'; o.frequency.value = note; vib.frequency.value = 5.2; vg.gain.value = note * 0.006; vib.connect(vg); vg.connect(o.frequency);
    g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(vol, t + 0.035); g.gain.setValueAtTime(vol * 0.8, t + dur * 0.7); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g); g.connect(dest); o.start(t); vib.start(t); o.stop(t + dur + 0.04); vib.stop(t + dur + 0.04);
  }
  function drum(kind, t, level = 1) {
    if (!ctx) return;
    if (kind === 'kick') { const o = ctx.createOscillator(), g = ctx.createGain(); o.frequency.setValueAtTime(150, t); o.frequency.exponentialRampToValueAtTime(46, t + 0.13); g.gain.setValueAtTime(0.5 * level, t); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.2); o.connect(g); g.connect(bgmBus); o.start(t); o.stop(t + 0.22); }
    else if (kind === 'dagu') { const o = ctx.createOscillator(), g = ctx.createGain(); o.type = 'sine'; o.frequency.setValueAtTime(112, t); o.frequency.exponentialRampToValueAtTime(58, t + 0.2); g.gain.setValueAtTime(0.55 * level, t); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.3); o.connect(g); g.connect(bgmBus); o.start(t); o.stop(t + 0.32); }
    else if (kind === 'snare') { noiseHit(t, 0.13, 0.2 * level, 1700, 'bandpass'); tone(190, 0.08, 'triangle', 0.1 * level, t, bgmBus); }
    else if (kind === 'wood') { tone(820, 0.045, 'square', 0.05 * level, t, bgmBus); }
    else noiseHit(t, 0.035, 0.07 * level, 7200);
  }

  function setSong(name) {
    if (songName === name) return; songName = name; song = name === 'menu' ? MENU : name === 'race' ? RACE : null; stepIndex = 0; nextStep = 0;
    if (ctx) { nextTime = ctx.currentTime + 0.06; bgmBus.gain.cancelScheduledValues(ctx.currentTime); bgmBus.gain.setTargetAtTime(song ? BGM_LEVEL : 0, ctx.currentTime, song ? 0.18 : 0.09); }
  }
  function schedule() {
    if (!ctx || ctx.state !== 'running' || !song) return;
    const now = ctx.currentTime; if (nextTime < now - 0.25) nextTime = now + 0.03;
    while (nextTime < now + 0.14) { playStep(stepIndex, nextTime); nextTime += 60 / bpm / 4; stepIndex = (stepIndex + 1) % (song.bars * 16); }
  }
  function playStep(i, t) {
    const bar = Math.floor(i / 16) % song.bars, s = i % 16, chord = song.chords[bar], stepDur = 60 / bpm / 4;
    const n = song.melody[bar]?.[s]; if (n != null && Number.isFinite(n)) { if (song === MENU) flute(midi(n), t, stepDur * 1.7, 0.13); else pluck(midi(n), t, stepDur * 1.5, 0.15, 4200); }
    if (s === 0 || s === 8) chord.forEach((c, j) => pluck(midi(c), t + j * 0.012, stepDur * 5, 0.045, 1900));
    const root = song.bass[bar]; if (s % 4 === 0 || (song === RACE && s % 2 === 0)) pluck(midi(root + (s % 8 === 6 ? 7 : 0)), t, stepDur * 1.5, song === RACE ? 0.16 : 0.11, 900);
    if (song.arp && s % 2 === 0) pluck(midi(chord[(s / 2) % chord.length] + 24), t, stepDur * 1.2, 0.035, 5200);
    if (song === MENU) { if (s === 0 || s === 10) drum('dagu', t, 0.7); if (s === 4 || s === 12) drum('wood', t); if (s % 4 === 2) drum('hat', t, 0.6); }
    else { if (s % 4 === 0) drum('kick', t); if (s === 4 || s === 12) drum('snare', t); if (s % 2 === 0) drum('hat', t, s % 4 === 2 ? 1 : 0.55); if (s === 14 || s === 7) drum('wood', t, 0.8); if (bar % 4 === 3 && s >= 12) drum('dagu', t, 0.55); }
  }

  function sample(role, vol = 0.5, rate = 1, opts = {}) {
    if (!ctx) return false; const list = buffers[role]; if (!list?.length) return false; const now = ctx.currentTime, cd = opts.cooldown || 0;
    if (cd && now - (lastPlay[role] || -9) < cd) return false; lastPlay[role] = now;
    const src = ctx.createBufferSource(), g = ctx.createGain(); src.buffer = list[Math.floor(Math.random() * list.length)]; src.playbackRate.value = rate * rand(0.94, 1.06);
    let node = src; if (opts.lowpass) { const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = opts.lowpass; f.Q.value = 0.7; src.connect(f); node = f; }
    g.gain.value = vol; node.connect(g); g.connect(opts.dest || sfxBus); src.start(now + (opts.delay || 0)); return true;
  }
  function whoosh(vol = 0.16, dur = 0.5, from = 500, to = 3200) {
    if (!ctx) return; const s = ctx.createBufferSource(), f = ctx.createBiquadFilter(), g = ctx.createGain(), t = ctx.currentTime; s.buffer = noiseBuffer; f.type = 'bandpass'; f.Q.value = 0.8;
    f.frequency.setValueAtTime(from, t); f.frequency.exponentialRampToValueAtTime(to, t + dur); g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vol, t + 0.05); g.gain.exponentialRampToValueAtTime(0.0001, t + dur); s.connect(f); f.connect(g); g.connect(sfxBus); s.start(t); s.stop(t + dur + 0.05);
  }
  function chime(notes, gap = 0.07, vol = 0.16) { const t = ctx ? ctx.currentTime : 0; notes.forEach((n, i) => { tone(midi(n), 0.34, 'sine', vol, t + i * gap); tone(midi(n) * 2, 0.2, 'triangle', vol * 0.35, t + i * gap); }); }

  function setPhase(p, data = {}) {
    phase = p; if (!ctx) { songName = p === 'menu' ? 'menu' : ''; return; }
    const t = ctx.currentTime;
    if (p === 'menu') { setSong('menu'); bpm = MENU.bpm; bgmFilter.frequency.setTargetAtTime(15000, t, 0.12); }
    else if (p === 'countdown') { songName = ''; song = null; bgmBus.gain.setTargetAtTime(0, t, 0.08); }
    else if (p === 'playing') { setSong('race'); bpm = data.finalLap ? RACE.bpm + 12 : RACE.bpm; bgmFilter.frequency.setTargetAtTime(data.boost ? 19000 : 15000, t, 0.1); bgmBus.gain.setTargetAtTime(BGM_LEVEL, t, 0.1); }
    else if (p === 'pause') { bgmBus.gain.setTargetAtTime(BGM_LEVEL * 0.32, t, 0.08); bgmFilter.frequency.setTargetAtTime(800, t, 0.08); }
    else if (p === 'finished') { songName = ''; song = null; bgmBus.gain.setTargetAtTime(0, t, 0.25); }
  }

  function onEvent(type, d = {}) {
    if (!ctx) return;
    switch (type) {
      case 'count': tone(midi(69), 0.16, 'triangle', 0.2); tone(midi(81), 0.1, 'sine', 0.08); break;
      case 'go': tone(midi(81), 0.5, 'triangle', 0.2); tone(midi(85), 0.5, 'sine', 0.13); tone(midi(88), 0.5, 'sine', 0.1); if (d.perfect) sample('perfect_start', 0.5); break;
      case 'boost': { const now = ctx.currentTime; if (now - lastBoostSfx < 0.22) break; lastBoostSfx = now; if (d.label?.includes('氮气')) { sample('nitro_burst', 0.62); whoosh(0.2, 0.55, 380, 3600); } else if (d.label?.includes('特技')) { sample('ramp_land', 0.5); chime([81, 85, 88], 0.05, 0.1); } else if (d.label?.includes('完美')) sample('perfect_start', 0.45); else { sample('nitro_burst', 0.34, 1.42, { cooldown: 0.2 }); } break; }
      case 'air': sample('ramp_jump', 0.5); break;
      case 'land': sample('ramp_land', 0.5); break;
      case 'item': sample('item_pickup', 0.5); break;
      case 'itemUse': sample('item_zap', 0.42); break;
      case 'shieldOn': sample('shield_reflect', 0.36, 1.12); break;
      case 'shieldBlock': case 'reflect': sample('shield_reflect', 0.6, 0.92); chime([78, 83], 0.06, 0.1); break;
      case 'incoming': sample('warning_alert', 0.55); break;
      case 'hit': sample('item_hit', 0.52); break;
      case 'wall': case 'bump': { const now = ctx.currentTime; if (now - lastWall < 0.28) break; lastWall = now; sample('wall_bump', rand(0.18, 0.24), rand(0.64, 0.76), { lowpass: 520, cooldown: 0.28 }); break; }
      case 'lap': sample('checkpoint_lap', 0.5); break;
      case 'mult': chime([74 + d.mult * 2, 81 + d.mult * 2], 0.06, 0.12); break;
      case 'apex': chime([81, 88], 0.05, 0.1); break;
      case 'comboBreak': tone(midi(62), 0.3, 'sawtooth', 0.08); tone(midi(57), 0.36, 'sawtooth', 0.07, ctx.currentTime + 0.08); break;
      case 'trickStart': chime([78, 81], 0.05, 0.08); break;
      case 'trickFail': tone(midi(55), 0.3, 'triangle', 0.1); break;
      case 'finish': if (!resultPlayed) { resultPlayed = true; sample(d.champion?.isPlayer ? 'bgm_victory' : 'bgm_defeat', 0.72, 1, { delay: 0.25 }); } break;
      default: break;
    }
  }

  function update(dt, s = {}) {
    if (!ctx) return; const t = ctx.currentTime, p = s.player, active = s.phase === 'playing' && p;
    const speed = finite(p?.speed), drift = !!(active && p.drift?.active && p.grounded && speed > 6), tier = finite(p?.drift?.tier, -1);
    if (drift && tier > prevTier && tier >= 0) chime(tier === 0 ? [86] : tier === 1 ? [88, 90] : [90, 93, 98], 0.055, 0.17);
    if (prevDrift && !drift && prevTier >= 0) sample('nitro_burst', 0.3, 1.5, { cooldown: 0.1 });
    prevDrift = drift; prevTier = drift ? tier : -1;
    const slip = clamp(finite(p?.vL) / Math.max(6, speed), 0, 1), tierN = Math.max(0, tier + 1);
    loops.slideGain.gain.setTargetAtTime(drift ? 0.5 : 0, t, drift ? 0.03 : 0.022);
    loops.noiseGain.gain.setTargetAtTime(drift ? 0.2 + tierN * 0.035 : 0, t, drift ? 0.03 : 0.022);
    loops.slideSrc.playbackRate.setTargetAtTime(clamp(0.95 + speed / 120 + tierN * 0.045, 0.95, 1.35), t, 0.06);
    loops.noiseBp.frequency.setTargetAtTime(clamp(1100 + slip * 900 + tierN * 200, 1100, 2400), t, 0.05);
    const engineOn = active && !p.finished; const boost = engineOn && p.boostT > 0;
    engineBus.gain.setTargetAtTime(engineOn ? 0.19 : 0, t, engineOn ? 0.08 : 0.03);
    const f = 62 + speed * 4.1 + (boost ? 34 : 0); loops.engine[0].frequency.setTargetAtTime(f, t, 0.06); loops.engine[1].frequency.setTargetAtTime(f * 0.502, t, 0.06); loops.engineLp.frequency.setTargetAtTime(520 + speed * 22, t, 0.08);
    const bridge = engineOn && p.route === 'fork'; loops.humGain.gain.setTargetAtTime(bridge ? 0.09 : 0, t, 0.12); loops.hum.frequency.setTargetAtTime(84 + speed * 0.8, t, 0.1);
    if (s.phase === 'playing') { bpm = s.finalLap ? RACE.bpm + 12 : RACE.bpm; bgmFilter.frequency.setTargetAtTime(boost ? 19000 : 15000, t, 0.12); if (s.finalLap && !lastLap) sample('warning_alert', 0.42); lastLap = !!s.finalLap; }
    if (s.phase !== 'playing') lastLap = false;
  }

  function ui(kind = 'click') { if (kind === 'hover') sample('ui_hover', 0.22, 1, { cooldown: 0.05 }); else if (kind === 'confirm') sample('ui_confirm', 0.5); else if (kind === 'back') sample('ui_back', 0.45); else sample('ui_click', 0.42); }
  function setMuted(v) { muted = !!v; localStorage.setItem('k20_muted', muted ? '1' : '0'); if (ctx) master.gain.setTargetAtTime(muted ? 0 : 0.92, ctx.currentTime, 0.03); return muted; }
  function unlock() {
    if (!ensure()) return; unlocked = true;
    const resume = ctx.state === 'suspended' ? ctx.resume() : Promise.resolve();
    Promise.resolve(resume).catch(() => {}).then(() => { const p = phase; phase = ''; songName = ''; setPhase(p); });
  }
  ['pointerdown', 'keydown', 'touchstart'].forEach((ev) => window.addEventListener(ev, unlock, { passive: true, once: true }));
  function resetRace() { prevDrift = false; prevTier = -1; resultPlayed = false; lastLap = false; if (ctx) { loops.slideGain.gain.setTargetAtTime(0, ctx.currentTime, 0.02); loops.noiseGain.gain.setTargetAtTime(0, ctx.currentTime, 0.02); engineBus.gain.setTargetAtTime(0, ctx.currentTime, 0.02); } }
  return { unlock, setPhase, onEvent, update, ui, resetRace, beep: (f, d, type, vol) => tone(f, d, type, vol), get muted() { return muted; }, setMuted, toggleMute: () => setMuted(!muted), get unlocked() { return unlocked; } };
}
