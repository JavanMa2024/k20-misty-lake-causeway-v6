import { DIFF } from './gameplay.js';

const $ = (s) => document.querySelector(s);
const fmtTime = (t) => { const m = Math.floor(t / 60), s = t - m * 60; return `${m}:${s.toFixed(1).padStart(4, '0')}`; };
const DIFF_LABEL = { rookie: '新手', normal: '标准', master: '大师' };
const DIFF_DESC = { rookie: '对手更慢，适合熟悉湖堤与漂移', normal: '攻防均衡，连击竞争激烈', master: '对手全速漂移，考验贴弯与续连' };
const PRIORITY = { incoming: 100, reflect: 96, hit: 92, comboBreak: 90, finish: 99, trickStart: 62, trickFail: 64, boost: 72, apex: 58, mult: 52, item: 45, itemUse: 44, shieldOn: 48, shieldBlock: 80, lap: 55, go: 85, count: 84, wall: 10, bump: 8 };
const ICON = {
  mute: '<svg viewBox="0 0 24 24"><path d="M4 9v6h4l5 4V5L8 9H4zm12 1c1.3 1 1.3 3 0 4m2-7c3 2.4 3 7.6 0 10"/></svg>',
  weather: '<svg viewBox="0 0 24 24"><circle cx="9" cy="9" r="4"/><path d="M9 2v2m0 10v2M2 9h2m10 0h2M4 4l1.5 1.5M12.5 12.5 14 14M7 17h10a4 4 0 0 0 0-8 5 5 0 0 0-9.6 1.5A3.3 3.3 0 0 0 7 17z"/></svg>',
  cruise: '<svg viewBox="0 0 24 24"><path d="M3 12a9 9 0 0 1 15-6.7M21 12a9 9 0 0 1-15 6.7"/><path d="M18 2v4h-4M6 22v-4h4"/></svg>',
  camera: '<svg viewBox="0 0 24 24"><path d="M4 8h3l2-3h6l2 3h3v11H4z"/><circle cx="12" cy="13" r="3.5"/></svg>',
  guide: '<svg viewBox="0 0 24 24"><path d="M4 5c3-1 5-.5 8 1v14c-3-1.5-5-2-8-1zm16 0c-3-1-5-.5-8 1v14c3-1.5 5-2 8-1z"/></svg>',
};

export function createUI({ gdd, world, getRace, onStart, onSelect, onDifficulty, onResume, onRestart, onMenu, onNextDifficulty, onWeather, onCruise, onCameraReset, onMute, onSound = () => {} }) {
  const drivers = gdd.assets?.drivers || gdd.drivers, karts = gdd.assets?.karts || gdd.karts;
  let selected = 0, difficulty = localStorage.getItem('k20_difficulty') || 'normal', bannerT = 0, bannerPri = 0, toastT = 0, ftueStep = 0, coachT = 0, coachKey = '', lastHover = null;
  const roster = $('#roster-cards');
  const stats = [[1.0, 0.86, 0.84], [0.95, 0.95, 1.0], [1.08, 0.82, 0.72]];
  drivers.forEach((d, i) => {
    const b = document.createElement('button');
    b.className = 'combo-card'; b.dataset.driver = d.id; b.dataset.kart = karts[i].id; b.style.backgroundImage = `url('./art/ui_thumb_pair_${i + 1}.png')`;
    b.innerHTML = `<img src="./art/ui_thumb_pair_${i + 1}.png" alt="${d.name}与${karts[i].name}"><span class="card-info"><h3>${d.name} · ${karts[i].name}</h3><p>${karts[i].handling} · ${d.trait}</p><span class="bars"><span>极速<i><b style="width:${stats[i][0] * 88}%"></b></i></span><span>加速<i><b style="width:${stats[i][1] * 88}%"></b></i></span><span>操控<i><b style="width:${stats[i][2] * 88}%"></b></i></span></span></span>`;
    b.addEventListener('click', () => { onSound('click'); selected = i; [...roster.children].forEach((c, j) => c.classList.toggle('selected', j === i)); onSelect(i); });
    roster.appendChild(b);
  });
  roster.children[0].classList.add('selected');

  const tracks = [...gdd.tracks, { id: 'track_2', name: '荷风九曲', locked: true }, { id: 'track_3', name: '云栈茶岭', locked: true }, { id: 'track_4', name: '镜湖画舫', locked: true }];
  const trackCards = $('#track-cards');
  tracks.forEach((t, i) => {
    const b = document.createElement('button'); b.className = `track-card ${i === 0 ? 'selected' : ''} ${t.locked ? 'locked' : ''}`; b.dataset.track = t.id;
    b.innerHTML = `<img src="./art/ui_thumb_track_${i + 1}.png" alt="${t.name}"><span class="track-name">${t.name}</span>`;
    b.addEventListener('click', () => { onSound(t.locked ? 'back' : 'click'); if (t.locked) { toast(`${t.name} 画卷尚未开放`); return; } [...trackCards.children].forEach((c) => c.classList.remove('selected')); b.classList.add('selected'); });
    trackCards.appendChild(b);
  });

  const diffBox = $('#difficulty');
  Object.keys(DIFF).forEach((id) => {
    const b = document.createElement('button'); b.className = 'ui-pill'; b.dataset.difficulty = id; b.innerHTML = `<span>${DIFF_LABEL[id]}</span>`;
    b.addEventListener('click', () => { onSound('click'); chooseDifficulty(id); }); diffBox.appendChild(b);
  });
  function chooseDifficulty(id, notify = false) { difficulty = id; localStorage.setItem('k20_difficulty', id); setDiff(); onDifficulty(id); if (notify) toast(`难度：${DIFF_LABEL[id]} · ${DIFF_DESC[id]}`); }
  const setDiff = () => { document.querySelectorAll('[data-difficulty]').forEach((c) => c.classList.toggle('selected', c.dataset.difficulty === difficulty)); };
  setDiff();

  function toast(text) { const t = $('#toast'); t.textContent = text; t.classList.add('show'); toastT = 2.2; }
  function banner(text, pri = 50, kind = '') { if (bannerT > 0 && pri < bannerPri) return; const b = $('#banner'); b.textContent = text; b.className = `banner show ${kind}`; bannerPri = pri; bannerT = pri >= 90 ? 2.0 : 1.25; }
  function coach(key, text, seconds = 4) { if (coachKey === key) return; coachKey = key; const el = $('#coach'); el.textContent = text; el.classList.add('show'); coachT = seconds; }
  const eventText = { incoming: ['警告：干扰弹接近 · 按 Q 护盾反弹！', 'danger'], reflect: ['护盾反弹命中！', 'gold'], hit: ['被墨鲤击中 · 打滑！', 'danger'], comboBreak: ['断连！', 'danger'], apex: ['贴弯! +150', 'gold'], shieldOn: ['荷盖护盾开启', ''], shieldBlock: ['护盾抵挡！', 'gold'], itemUse: ['道具释放', ''], lap: ['进入下一圈', ''], trickFail: ['特技失败', ''] };

  function renderFtue() {
    const dots = document.querySelectorAll('.ftue-dots i'); dots.forEach((d, i) => d.classList.toggle('on', i === ftueStep));
    $('#ftue-next-label').textContent = ftueStep === 2 ? '进入车库' : '下一卷';
    if (ftueStep === 0) {
      $('#ftue-step').innerHTML = `<img class="ftue-hero" src="./art/master.png" alt="烟雨画舫湖堤"><h2>烟雨画舫湖堤</h2><p>${gdd.world_bible} 青石长桥、九曲红栏与亭阁拱桥串成一条临水长卷，三位游侠以漂移连击争夺踏浪魁首。</p><p class="quote">“${drivers[0].name}：敢不敢在九曲桥上，把倍率叠到 x5？”</p>`;
    } else if (ftueStep === 1) {
      $('#ftue-step').innerHTML = `<h2>操作与连击</h2><div class="key-grid"><div><kbd>W</kbd><kbd>A</kbd><kbd>S</kbd><kbd>D</kbd><br>油门、刹车与转向；倒计时最后 1 秒按住 W 可完美起步。</div><div><kbd>Shift</kbd><br>配合转向漂移，松开触发出弯小喷并刷新连击。</div><div><kbd>Space</kbd><br>消耗一格氮气极速爆发。</div><div><kbd>F</kbd><br>腾空时施展空中特技，落地加速。</div><div><kbd>E</kbd><br>释放拾取到的道具。</div><div><kbd>Q</kbd><br>荷盖护盾，可反弹干扰弹。</div><div><kbd>X</kbd><br>发动游侠专属技能。</div><div><kbd>Esc</kbd><br>暂停比赛。</div></div><p>漂移越久、横滑角越大，得分越快；3.2 秒内衔接漂移、小喷或加速带可续连，最高 x5。贴弯 +150，重撞或超时将断连。</p>`;
    } else {
      $('#ftue-step').innerHTML = `<h2>选择难度</h2><p>综合总分 = 漂移总分 + 名次奖励分。前 2 名可晋级下一难度。</p><div class="ftue-diff">${Object.keys(DIFF).map((id) => `<button class="ui-pill ${id === difficulty ? 'selected' : ''}" data-ftue-difficulty="${id}"><span>${DIFF_LABEL[id]}</span></button>`).join('')}</div><p id="ftue-diff-desc">${DIFF_LABEL[difficulty]}：${DIFF_DESC[difficulty]}</p><p>九曲亲水弯贴内线可贪分叠倍率；宽拱桥外线更长，却更容易稳保连击。</p>`;
    }
  }
  function openFtue(step = 0) { ftueStep = step; renderFtue(); $('#ftue-modal').classList.remove('hidden'); }
  function closeFtue() { $('#ftue-modal').classList.add('hidden'); localStorage.setItem('k20_ftue', '1'); }

  function onEvent(type, data) {
    if (eventText[type]) banner(eventText[type][0], PRIORITY[type], eventText[type][1]);
    if (type === 'boost') banner(data.label, PRIORITY.boost, data.label.includes('特技') || data.label.includes('完美') ? 'gold' : '');
    if (type === 'mult') banner(`踏浪倍率 x${data.mult}`, PRIORITY.mult, 'gold');
    if (type === 'item') toast(`获得：${data.item.name}`);
    if (type === 'routePrompt') { $('#route-prompt').classList.add('show'); setTimeout(() => $('#route-prompt').classList.remove('show'), 4200); }
    if (type === 'count') { const c = $('#countdown'); c.textContent = data.n; coach('launch', '提示：倒计时最后 1 秒按住 W，可触发完美起步', 3.5); }
    if (type === 'go') { const c = $('#countdown'); c.textContent = data.perfect ? '完美起步' : 'GO'; setTimeout(() => { c.textContent = ''; }, 900); }
    if (type === 'air' || type === 'trickStart') $('#air-prompt').classList.add('show');
    if (type === 'finish') showResult(data);
  }

  function showResult(data) {
    const rows = data.results.map((r) => `<div class="result-row ${r.isPlayer ? 'me' : ''}"><span>${r.place}</span><span>${r.name}</span><span>漂移 ${r.drift}</span><span>名次 +${r.bonus}</span><span>总分 ${r.total}</span></div>`).join('');
    $('#result-table').innerHTML = `<div class="result-row head"><span>名次</span><span>车手</span><span>漂移分</span><span>奖励</span><span>综合总分</span></div>${rows}`;
    const routeRows = ['inner', 'outer'].map((id) => { const r = data.routeProof[id]; return `<div class="proof-row"><b>${r.name}</b><span>触发：${r.trigger}</span><br><span>代价：均时 ${r.avgTime}s · 均程 ${r.avgDistance}m · 擦墙 ${r.wallHits} 次</span><br><span>收益：均分 +${r.avgScoreGain} · 最高 x${r.maxMult}</span><br><span>实跑 ${r.completedRuns} 次 · ${r.passed ? '已验证' : '本局未完成'}</span></div>`; }).join('');
    $('#route-proof').innerHTML = routeRows;
    const me = data.results.find((r) => r.isPlayer), championName = data.champion?.kartDef?.name || data.champion?.kart?.name || data.champion?.name || '未知车手', champ = championName === me.name;
    $('#result-title').textContent = champ ? '踏浪夺冠' : '比赛结束';
    $('#result-note').textContent = champ ? `你以 ${me.total} 分夺得综合总分第一！` : `综合总分第一：${championName}。漂移连击与名次同样重要。`;
    $('#next-diff').style.display = me.place <= 2 && difficulty !== 'master' ? '' : 'none';
    $('#result').classList.remove('hidden');
  }

  function drawMap(race) {
    const c = $('#minimap'), x = c.getContext('2d'), w = c.width, h = c.height; x.clearRect(0, 0, w, h);
    const pts = world.segs.filter((_, i) => i % 3 === 0), all = world.fork ? pts.concat(world.fork.segs.filter((_, i) => i % 3 === 0)) : pts;
    const xs = all.map((p) => p.x), zs = all.map((p) => p.z), minX = Math.min(...xs), maxX = Math.max(...xs), minZ = Math.min(...zs), maxZ = Math.max(...zs), sc = Math.min((w - 34) / (maxX - minX), (h - 34) / (maxZ - minZ));
    const map = (p) => [(p.x - minX) * sc + (w - (maxX - minX) * sc) / 2, (p.z - minZ) * sc + (h - (maxZ - minZ) * sc) / 2];
    x.beginPath(); pts.forEach((p, i) => { const [a, b] = map(p); if (i) x.lineTo(a, b); else x.moveTo(a, b); }); x.closePath(); x.strokeStyle = '#efe9d5'; x.lineWidth = 3; x.stroke();
    if (world.fork) { const fpts = world.fork.segs.filter((_, i) => i % 2 === 0); x.beginPath(); fpts.forEach((p, i) => { const [a, b] = map(p); if (i) x.lineTo(a, b); else x.moveTo(a, b); }); x.strokeStyle = '#e2b04a'; x.lineWidth = 3; x.stroke(); }
    race.karts.forEach((k) => { const [a, b] = map(k.pos); x.beginPath(); x.arc(a, b, k.isPlayer ? 7 : 4.5, 0, 6.28); x.fillStyle = k.isPlayer ? '#e2b04a' : '#c44536'; x.fill(); x.strokeStyle = '#17342f'; x.lineWidth = 1.5; x.stroke(); });
  }

  function updateRankings(race) {
    const sorted = [...race.karts].sort((a, b) => a.rank - b.rank);
    $('#hud-rankings').innerHTML = sorted.map((k) => `<div class="rank-row ${k.isPlayer ? 'me' : ''}"><span class="badge">${k.rank}</span><span>${k.def.name}</span>${k.isPlayer ? '<em>你</em>' : ''}</div>`).join('');
  }

  function update(dt) {
    if (bannerT > 0) { bannerT -= dt; if (bannerT <= 0) { $('#banner').classList.remove('show'); bannerPri = 0; } }
    if (toastT > 0) { toastT -= dt; if (toastT <= 0) $('#toast').classList.remove('show'); }
    if (coachT > 0) { coachT -= dt; if (coachT <= 0) $('#coach').classList.remove('show'); }
    const race = getRace(); if (!race) return; const k = race.player, c = k.combo;
    $('#hud-score').textContent = Math.round(k.driftScore + c.score).toLocaleString(); $('#hud-rank').textContent = k.rank; $('#hud-lap').textContent = `${Math.min(race.LAPS, k.lap + 1)} / ${race.LAPS}`; $('#hud-time').textContent = fmtTime(race.state.time);
    $('#hud-speed').textContent = Math.round(k.speed * 3.6); $('#speed-arc').style.strokeDashoffset = 415 * (1 - Math.min(1, k.speed / 34));
    $('#hud-item-icon').textContent = k.item ? k.item.icon : '空'; $('#hud-item-name').textContent = k.item ? k.item.name : '道具';
    $('#hud-shield').textContent = k.shieldT > 0 ? `护盾 ${k.shieldT.toFixed(1)}s` : k.shieldCd > 0 ? `冷却 ${k.shieldCd.toFixed(0)}s` : '荷盖护盾'; $('#hud-skill-bar').style.width = `${(1 - k.skillCd / 18) * 100}%`;
    document.querySelectorAll('.nitro-cells i').forEach((el, i) => el.style.setProperty('--fill', `${Math.max(0, Math.min(1, k.nitro - i)) * 100}%`)); document.querySelector('.nitro').classList.toggle('ready', k.nitro >= 1);
    $('#hud-drift-bar').style.width = `${Math.min(100, k.drift.t / 2.2 * 100)}%`; $('#combo-mult').textContent = `x${c.mult}`; $('#combo-score').textContent = Math.round(c.score).toLocaleString(); $('#combo-timer').style.width = `${Math.max(0, c.timer / 3.2) * 100}%`;
    $('#combo').classList.toggle('on', k.drift.active || c.timer > 0); $('#wrong-way').classList.toggle('show', k.wrongWay); $('#air-prompt').classList.toggle('show', !k.grounded);
    if ((difficulty === 'rookie' || !localStorage.getItem('k20_raced')) && race.state.phase === 'playing' && k.lap === 0) {
      if (k.speed > 8 && !k.drift.active && c.timer <= 0) coach('drift', '提示：入弯按住 Shift + A/D 漂移，松手触发出弯小喷', 4);
      if (k.nitro >= 1) coach('nitro', '提示：氮气已满一格，按 Space 极速爆发', 4);
    }
    const run = k.routeRun;
    document.querySelectorAll('.route-lab [data-route]').forEach((el) => el.classList.toggle('active', !!run && run.id === el.dataset.route));
    $('#route-inner').textContent = run?.id === 'inner' ? `连击 +${run.scoreGain} · x${run.maxMult}` : '等待驶入';
    $('#route-outer').textContent = run?.id === 'outer' ? `连击 +${run.scoreGain} · x${run.maxMult}` : '等待驶入';
    updateRankings(race); drawMap(race);
  }

  document.addEventListener('pointerover', (e) => { const b = e.target.closest('button'); if (b && b !== lastHover) { lastHover = b; onSound('hover'); } else if (!b) lastHover = null; });
  document.addEventListener('click', (e) => {
    const fd = e.target.closest('[data-ftue-difficulty]'); if (fd) { onSound('click'); chooseDifficulty(fd.dataset.ftueDifficulty, true); renderFtue(); return; }
    const a = e.target.closest('[data-action]'); if (!a) return; const act = a.dataset.action;
    onSound(act === 'start' || act === 'resume' || act === 'next-diff' ? 'confirm' : act === 'menu' || act === 'ftue-close' ? 'back' : 'click');
    if (act === 'start') { localStorage.setItem('k20_raced', '1'); coachKey = ''; onStart(selected, difficulty); }
    else if (act === 'resume') onResume(); else if (act === 'restart') onRestart(); else if (act === 'menu') onMenu(); else if (act === 'next-diff') onNextDifficulty();
    else if (act === 'ftue-open') openFtue(0); else if (act === 'ftue-close') closeFtue();
    else if (act === 'ftue-next') { if (ftueStep < 2) { ftueStep++; renderFtue(); } else closeFtue(); }
    else if (act === 'weather') onWeather(); else if (act === 'cruise') { const on = onCruise(); a.classList.toggle('active', on); toast(on ? '巡游赏车：镜头自动环绕' : '巡游赏车：已停止'); }
    else if (act === 'camera-reset') { onCameraReset(); toast('镜头已重置'); } else if (act === 'mute') { const on = onMute(); a.classList.toggle('active', on); a.title = on ? '取消静音' : '静音'; a.setAttribute('aria-label', a.title); toast(on ? '已静音' : '声音已开启'); }
  });
  if (!localStorage.getItem('k20_ftue')) openFtue(0);
  return {
    update, onEvent, toast, openFtue,
    get difficulty() { return difficulty; }, setDifficulty(d) { difficulty = d; localStorage.setItem('k20_difficulty', d); setDiff(); },
    showPause(race) { const k = race.player; $('#pause-stats').innerHTML = `<span>第 ${k.rank} 名</span><span>第 ${Math.min(race.LAPS, k.lap + 1)} / ${race.LAPS} 圈</span><span>${fmtTime(race.state.time)}</span>`; },
    setToolIcon(action, name) { const b = document.querySelector(`[data-action="${action}"]`); if (b) { b.innerHTML = ICON[name]; } },
  };
}
