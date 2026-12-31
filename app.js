// 界面与流程。规则在 engine.js，AI 在 ai.js，角色在 cast.js。
{
const $ = s => document.querySelector(s), app = $('#app'), dlg = $('#sheet');
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const E = Engine, { face } = FACE, clone = x => JSON.parse(JSON.stringify(x));
const TEAM = { red: { name: '火狐队', ico: 'fox' }, blue: { name: '蓝鲸队', ico: 'whale' } }, OWNER = { red: '火狐', blue: '蓝鲸', neutral: '中立', death: '致命' };
const ico = id => `<svg class="ic" aria-hidden="true"><use href="#${id}"/></svg>`;
const store = { get: k => { try { return JSON.parse(localStorage.getItem('cilian.' + k)); } catch { return null; } }, set: (k, v) => { try { localStorage.setItem('cilian.' + k, JSON.stringify(v)); } catch {} } };
const PACE = { slow: 1.6, normal: 1, fast: .45 };
const DEF = { red: ['gui', 'you', 'ta'], blue: ['huan', 'ying', 'mao'] };
const set = { cast: DEF, size: 'full', level: 'normal', likes: '', full: true, rules: 'std', free: false, engine: 'claude', pace: 'normal', first: 'red', sound: true, ...store.get('set') };
if (!okCast(set.cast)) set.cast = clone(DEF);
function okCast(c) { const a = c && c.red && c.blue && [...c.red, ...c.blue]; return !!a && a.length === 6 && new Set(a).size === 6 && a.every(x => x === 'you' || CASTBY[x]); }
let rec = { win: 0, lose: 0, streak: 0, ...store.get('rec') }, recent = store.get('recent') || [];

// ---------- 全屏 ----------
// 只能在点击里申请；成功以后再锁竖屏，锁不了就算了。iPhone 不支持网页全屏，按钮就不出现
const root = document.documentElement, touch = matchMedia('(pointer:coarse)').matches, fsOk = () => document.fullscreenEnabled || document.webkitFullscreenEnabled, fsNow = () => document.fullscreenElement || document.webkitFullscreenElement;
function goFull() { if (!fsOk() || fsNow()) return; try { Promise.resolve((root.requestFullscreen || root.webkitRequestFullscreen).call(root, { navigationUI: 'hide' })).then(() => screen.orientation?.lock?.('portrait')).catch(() => {}); } catch {} }
const outFull = () => { try { Promise.resolve((document.exitFullscreen || document.webkitExitFullscreen).call(document)).catch(() => {}); } catch {} };
const AUTO = new Set(['openTutorial', 'quick', 'toLineup', 'start', 'again', 'resume', 'watch']); // 点这些就顺手进全屏；自己退出来的，下一局开始才再进
for (const n of ['fullscreenchange', 'webkitfullscreenchange']) document.addEventListener(n, () => { if (view === 'game') render(); if (dlg.open && (sheet === 'menu' || sheet === 'settings')) openSheet(sheet); });

let G = null, view = 'home', sheet = null, sel = null, marks = [], draft = { w: '', n: 1 }, ideas = null, err = '', hint = '', tip = '', sure = '', aiErr = null;
let paused = false, showKey = true, acked = false, busy = false, rush = false, step = null, flip = -1, run = 0, pre = null, asking = false, seatAt = null, tutPage = 0, tut = {};

// ---------- Claude ----------
// 三种来路：在 Claude 里打开用打开者的额度；自己的服务器（Render）有密钥就走服务器；都没有就用内置大脑
let sample, sampleReady = false, server = null, resting = false; const claude = self.claude;
const settled = () => { sampleReady = true; if (sheet === 'settings') openSheet('settings'); };
if (claude?.use) claude.use('sample').then(s => { sample = s; }, () => { sample = null; }).finally(settled);
else if (/^https?:$/.test(location.protocol) && !/\.github\.io$/.test(location.hostname)) fetch('api/info', { signal: AbortSignal.timeout?.(8000) }).then(r => r.ok ? r.json() : null).then(async o => {
  sample = o?.ai ? server = { code: String(store.get('code') || '') } : null;
  if (o?.lock && !(server.code && await unlock())) { sample = null; server.locked = true; if (view === 'home' && !sheet) openSheet('code'); }
}).catch(() => { sample = null; }).finally(settled);
else { sample = null; sampleReady = true; }
const useClaude = () => set.engine === 'claude' && sample !== null && !resting; // resting：这一局先歇着，下一局再连
const nap = ms => new Promise(r => setTimeout(r, ms));
async function call(f) {
  for (let i = 0; !sampleReady && i < 80; i++) await nap(100);
  if (!sample) throw { code: 'unavailable' };
  return Promise.race([f(sample), nap(75000).then(() => { throw { code: 'timeout' }; })]);
}
async function post(kind, args) {
  let r, o; try { r = await fetch('api/ask', { method: 'POST', headers: { 'content-type': 'application/json', 'x-access': encodeURIComponent(server.code) }, body: JSON.stringify({ kind, args }), signal: AbortSignal.timeout?.(74000) }); o = await r.json(); } catch (e) { throw { code: e?.name === 'TimeoutError' ? 'timeout' : 'unavailable' }; }
  if (!r.ok) throw { code: o?.error || 'unavailable' }; return o.data ?? o.text ?? o;
}
const unlock = async () => { try { await post('hello', []); return true; } catch (e) { return e.code !== 'locked'; } };
const ask = { remote: () => !!server, post: (k, a) => call(() => post(k, a)), json: p => call(s => s.json(p, { cache: false })), text: p => call(async s => (await s(p, { cache: false })).text) };
const AIERR = { unavailable: '这里连不上 Claude。', not_granted: '没有获得使用 Claude 的许可。', rate_limited: 'Claude 的额度暂时到上限了。', bad_answer: 'Claude 这次没给出有效的词。', timeout: 'Claude 想得太久了。', daily: '今天问 Claude 的次数用完了。', auth: 'Claude 的密钥不对。', billing: 'Claude 账户余额不够了。', model: '服务器上填的模型用不了。', locked: '访问码不对。' };
const py = w => self.pinyinPro.pinyin(w, { toneType: 'none', type: 'array' }), pyf = () => self.pinyinPro && py;
const check = (w, team) => E.checkClue(G, w, pyf(), team);

// ---------- 声音 ----------
let ac = null;
function tone(list) {
  if (!set.sound) return;
  try { ac ||= new (self.AudioContext || self.webkitAudioContext)(); if (ac.state === 'suspended') ac.resume(); let t = ac.currentTime;
    for (const [f, d, type = 'triangle', v = .12] of list) { const o = ac.createOscillator(), g = ac.createGain(); o.type = type; o.frequency.setValueAtTime(f, t); g.gain.setValueAtTime(v, t); g.gain.exponentialRampToValueAtTime(.001, t + d); o.connect(g).connect(ac.destination); o.start(t); o.stop(t + d); t += d * .7; } } catch {}
}
const SND = { tap: [[520, .05, 'sine', .05]], clue: [[392, .1], [587, .16]], hit: [[523, .1], [659, .1], [784, .18]], miss: [[262, .14], [196, .26]], death: [[160, .2, 'sawtooth', .1], [110, .3, 'sawtooth', .1], [70, .6, 'sawtooth', .1]], win: [[523, .13], [659, .13], [784, .13], [1047, .4]], lose: [[392, .18], [330, .18], [262, .4]] };

// ---------- 座位 ----------
const cast = t => G.cast[t], spyOf = t => cast(t)[0], guessers = t => cast(t).slice(1).filter(Boolean), mates = t => guessers(t).filter(x => x !== 'you');
const name = id => CASTBY[id]?.n || (G?.hot ? '玩家' : '你');
const human = (t, r) => G.seats[t][r] === 'human', anyHuman = r => human('red', r) || human('blue', r), watching = () => !anyHuman('spy') && !anyHuman('guess');
const myTeam = () => G.hot ? null : ['red', 'blue'].find(t => cast(t).includes('you')) || null;
const seatsOf = c => ({ red: { spy: c.red[0] === 'you' ? 'human' : 'ai', guess: c.red.slice(1).includes('you') ? 'human' : 'ai' }, blue: { spy: c.blue[0] === 'you' ? 'human' : 'ai', guess: c.blue.slice(1).includes('you') ? 'human' : 'ai' } });
const WATCH = () => { const c = clone(set.cast), used = [...c.red, ...c.blue]; for (const t of ['red', 'blue']) c[t] = c[t].map(x => x === 'you' ? CAST.find(k => !used.includes(k.id)).id : x); return c; };
const HOT = { red: ['you', 'you', null], blue: ['you', 'you', null] };

function start(c, hot) {
  const first = set.first === 'random' ? undefined : set.first;
  resting = false; G = AI.deal(E, { pool: Lex.words, size: set.size, seats: seatsOf(c), first, likes: set.likes, rules: set.rules, free: !!set.free, avoid: store.get('last') || [] });
  Object.assign(G, { cast: clone(c), hot: !!hot, feed: [], plan: null, asked: 0 });
  store.set('last', G.cards.map(x => x.w)); store.set('seen', 1);
  view = 'game'; reset(); const m = myTeam(); say('sys', m ? `你在${TEAM[m].name}，要找齐 ${E.left(G, m)} 个词，对方 ${E.left(G, E.other(m))} 个。${m === G.first ? '你们先来。' : '对方先来。'}` : `${TEAM[G.first].name}先手，要找 ${E.left(G, G.first)} 个词，对方 ${E.left(G, E.other(G.first))} 个。`); go();
}
function reset() { run++; hint = tip = sure = ''; sel = null; marks = []; draft = { w: '', n: 1 }; ideas = null; err = ''; aiErr = null; acked = false; busy = false; rush = false; step = null; flip = -1; paused = false; pre = null; asking = false; closeSheet(); }
const save = () => { store.set('game', G); store.set('set', set); };
const say = (k, text, x = {}) => { if (text) { G.feed.push({ k, text, round: G.round, ...x }); } };
const clueLine = () => say('clue', G.clue.w, { team: G.turn, n: G.clue.n });
const speak = (who, kind, team) => { if (CASTBY[who]) say('say', line(who, kind), { who, team, idle: 1 }); }; // idle：场面话，画得淡一点，别抢了商量和结果
// 短暂浮出的一句话：翻牌结果、按钮为什么点不了
const toast = $('#toast'); let toastT = 0, bump = '';
function flash(text, cls = '') {
  const p = $('.pane'), r = (p?.offsetHeight ? p : $('.hud') || app).getBoundingClientRect(); toast.className = ''; toast.textContent = text; void toast.offsetWidth;
  toast.className = 'on ' + cls; toast.style.left = r.left + r.width / 2 + 'px'; toast.style.top = r.top + 'px'; // 盖在聊天最上沿，不挡线索和棋盘
  clearTimeout(toastT); toastT = setTimeout(() => { toast.className = ''; }, 1900);
}
function flipText(e) {
  const t = e.team, foe = E.other(t), n = x => E.left(G, x);
  if (e.o === 'death') return `致命词，${TEAM[t].name}输了`;
  if (e.o === 'neutral') return `中立词，换${TEAM[foe].name}`;
  if (!n(e.o)) return `${TEAM[e.o].name}全部找齐`;
  return e.o === t ? `${e.bonus ? '补上了' : '猜中了'}，还剩 ${n(t)} 个` : `帮${TEAM[foe].name}找到一个，他们还剩 ${n(foe)} 个`;
}

// 谁能看到归属：没有真人在猜词时可以一直看；否则只给确认接过设备的线索方
function keyVisible() {
  if (G.phase === 'over') return true;
  if (!anyHuman('guess')) return anyHuman('spy') || showKey;
  return spying() && human(G.turn, 'spy') && acked;
}
const spying = () => G.phase === 'clue' || G.phase === 'cover'; // cover：对方违规，线索方先多盖一张自己的词
const num = n => n === E.INF ? '∞' : n;
const needHandoff = () => spying() && human(G.turn, 'spy') && anyHuman('guess') && !acked;

// ---------- 流程 ----------
const beat = async (ms, live) => { const end = ms * PACE[set.pace]; for (let t = 0; t < end && !rush && live(); t += 60) await nap(60); if (rush) await nap(90); return live(); };
const fits = c => c && !check(c.w) && c.targets.every(t => G.cards.some(x => x.w === t && !x.open)) && c.n <= E.left(G, G.turn);
// 轮到对方之前，先在后台替对方线索方想好，省掉等待；局面变了就作废重想
function prepare() {
  const t = E.other(G.turn);
  if (!useClaude() || G.phase !== 'guess' || human(t, 'spy') || pre?.round === G.round + 1) return;
  pre = { round: G.round + 1, p: AI.claudeClue(ask, E.spyView(G, t), set.level, w => check(w, t), { who: spyOf(t), recent, likes: set.likes }).catch(() => null) };
}
async function go() {
  const me = ++run, live = () => me === run; save();
  if (G?.phase === 'over' && view === 'game' && partyOf === G && $('.game.over')) return;
  if (!G || view !== 'game' || G.phase === 'over' || paused || aiErr) return render();
  const t = G.turn, role = spying() ? 'spy' : 'guess';
  prepare();
  if (human(t, role)) { rush = false; return render(); }
  render();
  try {
    if (G.phase === 'cover') { if (!await beat(1200, live)) return; doCover(G.cards.findIndex(c => c.w === AI.coverPick(E.spyView(G)))); render(); if (!await beat(1500, live)) return; return go(); }
    if (role === 'spy') {
      const wait = beat(1500, live), opt = { who: spyOf(t), recent, likes: set.likes }; let c = null;
      if (useClaude()) {
        if (pre?.round === G.round) { c = await pre.p; if (!fits(c)) c = null; }
        c ||= await AI.claudeClue(ask, E.spyView(G), set.level, check, opt);
        if (live() && !c) say('sys', 'Claude 没想出合规的线索，这轮由内置 AI 代出。');
      }
      c ||= AI.localClue(E.spyView(G), set.level, check, opt);
      await wait; if (!live()) return;
      E.giveClue(G, c, pyf()); remember(c.w); G.plan = null; tone(SND.clue); clueLine();
      speak(spyOf(t), E.left(G, t) === 1 ? 'last' : c.n > 1 ? 'give' : E.left(G, E.other(t)) === 1 ? 'tight' : 'solo', t); if (human(t, 'guess') && E.left(G, E.other(t)) === 1) say('sys', `${TEAM[E.other(t)].name}只剩 1 个，翻到它就送他们赢了。`); if (!human(t, 'guess')) rush = false;
      return go();
    }
    // 讨论与翻词。进度存在 G.plan 里，暂停、刷新后接着演，不会重播
    if (G.plan?.round !== G.round) {
      const v = E.guessView(G), who = mates(t), r = useClaude() ? await AI.claudeGuess(ask, v, set.level, who) : AI.localGuess(v, set.level, who, Math.random, human(t, 'spy') ? .72 : 1);
      if (!live()) return; G.plan = { round: G.round, talk: r.talk, picks: r.picks, quit: r.quit || '' }; save();
      if (!await beat(700, live)) return;
    }
    const P = G.plan;
    const at = P.talk.findIndex(x => P.picks.slice(1).some(p => x.text.includes(`「${p.w}」`))); // 说到下一个词之前，先把手上这个翻了
    for (let n = !P.picks.length ? P.talk.length : at < 0 ? P.talk.length : at; n > 0; n--) { const x = P.talk.shift(); say('say', x.text, { who: x.who, team: t }); save(); render(); if (!await beat(750 + x.text.length * 62, live)) return; }
    const p = P.picks.shift();
    if (p) {
      sel = G.cards.findIndex(c => c.w === p.w); render(); if (!await beat(950, live)) return;
      const r = G.round; reveal(sel, p.why, p.by || mates(t)[0]); render();
      if (!await beat(G.round === r ? 900 : 1700, live)) return;
    } else { if (P.quit && !E.isBonus(G)) say('say', P.quit, { who: mates(t).at(-1), team: t }); E.endTurn(G); say('sys', `${TEAM[t].name}收手`); explain(); G.plan = null; render(); if (!await beat(900, live)) return; }
    if (G.round > P.round) rush = false;
    go();
  } catch (e) {
    if (!live()) return; G.plan = null; pre = null; sel = null; aiErr = AIERR[e?.code] || 'AI 这一步没有成功。'; if (!e?.code) console.error(e); render();
  }
}
function remember(w) { recent = [...recent.filter(x => x !== w), w].slice(-60); store.set('recent', recent); }
const pickOne = a => a[Math.floor(Math.random() * a.length)];
// 一轮打完才揭晓出题人怎么想的，而且只说已经翻中的词；轮中说会漏题
function explain() {
  if (G.rules === 'strict') return; // 严格规则：理由留到整局复盘
  const r = rounds().at(-1), why = w => r.e.whys?.[w] || AI.reason(r.e.w, w), hit = r?.picks.filter(p => p.o === r.e.team && !p.bonus && why(p.w)) || [];
  if (hit.length) say('why', hit.map(p => `${p.w}，${why(p.w)}`).join('；'), { team: r.e.team });
}
function reveal(i, why, who) {
  const t = G.turn, need = G.clue.n, r = G.round; E.pick(G, i, why); flip = i; sel = null;
  const e = G.events.at(-1); if (who) e.by = who; const good = e.o === t, foe = E.other(t), buddy = who || mates(t)[0];
  say('flip', e.w, { o: e.o, team: t, bonus: e.bonus }); bump = e.o; oops = e.o !== t; later = () => G.phase !== 'over' && flash(flipText(e), e.o === t ? (myTeam() && myTeam() !== t ? 'foe' : 'good') : e.o === 'neutral' ? '' : myTeam() === e.o ? 'good' : 'bad');
  if (G.phase === 'over') return finish();
  tone(good ? SND.hit : SND.miss);
  if (!good) { speak(buddy, 'miss', t); if (Math.random() < .7) { const y = pickOne([spyOf(foe), ...mates(foe)].filter(z => CASTBY[z])), z = who || 'you', jab = Math.random() < .65; speak(y, jab ? 'jab:' + z : 'taunt', foe); if (jab && Math.random() < .5) speak(z, 'back', t); } } // 点名笑话失手的人，对方多半会顶嘴
  else if (G.hits === need && G.round === r || e.bonus) speak(buddy, 'hit', t);
  if (good && human(t, 'guess') && G.round === r && E.isBonus(G)) { const old = AI.owed(E.guessView(G)).at(-1); say('sys', !old ? '猜满了，还能多翻一个，也可以结束回合。' : old.sure ? `猜满了，还能多翻一个。之前「${old.w}」还差 ${old.left} 个。` : `猜满了，还能多翻一个。也可以回想之前的「${old.w}」。`); }
  if (G.round !== r) { explain(); G.plan = null; acked = false; marks = []; }
}
function doCover(i) {
  const t = G.turn; E.cover(G, i); flip = i; bump = t; sel = null; const e = G.events.at(-1); say('sys', `${TEAM[t].name}多盖一张「${e.w}」`); tone(SND.hit);
  later = () => flash(G.phase === 'over' ? `${TEAM[t].name}全部找齐` : `${TEAM[t].name}多盖一张，还剩 ${E.left(G, t)} 个`); if (G.phase === 'over') finish();
}
function finish() {
  const w = G.winner, l = E.other(w), m = myTeam(); G.plan = null; rush = false; toast.className = '';
  speak(pickOne([spyOf(w), ...mates(w)]), 'win', w); speak(pickOne([spyOf(l), ...mates(l)]), 'lose', l);
  if (m) { if (m === w) { rec.win++; rec.streak++; } else { rec.lose++; rec.streak = 0; } store.set('rec', rec); }
  tone(G.reason === 'death' ? SND.death : m && m !== w ? SND.miss : SND.hit); finale();
}
async function humanFlip(i) { try { await flipNow(i); } catch (e) { console.error(e); busy = false; sel = null; save(); render(); } } // 万一出错也不锁死画面
async function flipNow(i) { // 翻牌前停半拍
  if (busy) return; busy = true; const me = run; sel = i; render(); await nap(380); busy = false; if (me !== run) return render();
  const r = G.round, tip = G.hint?.round === r && G.hint.w === G.cards[i].w && G.hint.who; reveal(i, ''); if (tip) G.events.at(-1).tip = tip; save(); render(); if (G.phase !== 'over' && G.round !== r) { const k = run; await nap(1500 * PACE[set.pace]); if (k !== run) return; } go();
}

// ---------- 画面 ----------
const seg = (key, opts, label) => `<div class="seg" role="group" aria-label="${label}">${opts.map(([v, t]) => `<button data-set="${key}" data-v="${v}" id="${key}-${v}" aria-pressed="${(key === 'engine' && sample === null ? 'local' : set[key]) === v}">${t}</button>`).join('')}</div>`;
const LEVELS = [['easy', '简单'], ['normal', '标准'], ['hard', '困难']];
const DRIFT = [['月亮', 5, 9, -12], ['火锅', 70, 6, 9], ['猫头鹰', 36, 15, 5], ['间谍', 86, 24, 16], ['台风', 16, 33, 8], ['糖葫芦', 58, 27, -8], ['灯塔', -4, 52, 14], ['麻将', 82, 47, -10]];
function home() {
  const resume = G && G.phase !== 'over', n = rec.win + rec.lose, fresh = !store.get('seen') && !resume;
  return `<div class="home"><div class="drift" aria-hidden="true">${DRIFT.map(([w, x, y, r]) => `<i style="left:${x}%;top:${y}%;rotate:${r}deg">${w}</i>`).join('')}</div><div class="poster"><div class="crowd" aria-hidden="true">${['huan', 'gui', 'tu', 'mao', 'xiong', 'ying', 'xiao', 'ta'].map(id => `<svg viewBox="0 0 100 100">${FACE.raw(id)}</svg>`).join('')}</div>
    <h1 aria-label="词联对抗"><span>词</span><span>联</span><span>对</span><span>抗</span></h1></div>
    <div class="menu"><p>一个词，连起一串词</p>
      ${fresh ? '<button class="main big" id="openTutorial">一分钟学会</button><button class="big2" id="quick">直接开玩</button>' : '<button class="main big" id="toLineup">开一局</button>'}
      ${resume ? '<button class="big2" id="resume">继续上一局</button>' : ''}
      <div class="trio">${fresh ? '<button id="toLineup">选座位</button>' : '<button id="openTutorial">教程</button>'}<button id="watch">看 AI 对战</button><button id="openSettings">设置</button></div>
      <p class="rec">${n ? `战绩 ${rec.win} 胜 ${rec.lose} 负${rec.streak > 1 ? `，${rec.streak} 连胜` : ''}` : ''}</p></div></div>`;
}
function lineup() {
  const col = t => `<div class="camp ${t}"><h2>${ico(TEAM[t].ico)}${TEAM[t].name}</h2>${set.cast[t].map((id, i) => { const c = CASTBY[id]; return `<button class="card${id === 'you' ? ' me' : ''}" data-seat="${t}.${i}" id="seat-${t}-${i}">${face(id, t)}<b>${c ? c.n : '你'}</b><span>${i ? '猜词' : '出线索'}${c ? `<i class="tag">${c.tag}</i>` : ''}</span><small>${c ? c.d : i ? '听线索，翻词' : '看得见颜色'}</small></button>`; }).join('')}</div>`;
  return `<div class="lineup"><header class="head"><button id="toHome" class="ghost">返回</button><h1>选座位</h1><button id="openSettings" class="ghost">设置</button></header>
    <p class="tip">点任何一个座位，自己坐或者换人</p><div class="cols">${col('red')}${col('blue')}</div>
    <div class="opts"><label>先手</label>${seg('first', [['red', '火狐'], ['blue', '蓝鲸'], ['random', '随机']], '先手')}<label>棋盘</label>${seg('size', [['full', '25 词'], ['quick', '16 词']], '棋盘')}<label>难度</label>${seg('level', LEVELS, '难度')}</div>
    <button class="main big" id="start">发牌</button></div>`;
}
function shown() { // 复盘时按步骤还原棋盘
  if (G.phase !== 'over' || step === null) return { open: G.cards.map(c => c.open), upto: G.events.length };
  const s = new Set(G.events.slice(0, step).filter(e => e.t === 'pick').map(e => e.i)); return { open: G.cards.map((_, i) => s.has(i)), upto: step };
}
function board() {
  const key = keyVisible(), { open } = shown(), mine = !busy && !aiErr, guessing = mine && G.phase === 'guess' && human(G.turn, 'guess'), marking = mine && spying() && human(G.turn, 'spy') && key;
  return `<div class="board" style="--n:${G.cols}" aria-label="词牌棋盘">${G.cards.map((c, i) => {
    const known = open[i] || key, can = !open[i] && (guessing || marking && c.o === G.turn), mk = marks.includes(c.w);
    const cls = ['tile', 'l' + Math.min(4, c.w.length), known && 'k-' + c.o, open[i] && 'open', (i === sel || mk) && 'sel',  busy && i === sel && 'hold', i === flip && 'flip'].filter(Boolean).join(' ');
    const badge = !known || open[i] ? '' : // 角标只插在还没翻的牌上
       TEAM[c.o] ? ico(TEAM[c.o].ico) : c.o === 'death' ? ico('skull') : '';
    return `<button class="${cls}" data-i="${i}" id="tile-${i}" ${can ? '' : 'disabled'} aria-label="${c.w}${known ? '，' + OWNER[c.o] : ''}${open[i] ? '，已翻开' : ''}"${i === sel || mk ? ' aria-pressed="true"' : ''}><span class="word">${c.w}</span>${badge}</button>`;
  }).join('')}</div>`;
}
Object.entries({ spy: ['给线索系蝴蝶结', '和自己打辩论', '翻脑子里的旧报纸', '假装胸有成竹', '把答案藏进茶杯', '删掉第八个冷笑话', '跟灵感讨价还价'], guess: ['交头接耳', '翻译队友的脑回路', '用眼神投票', '怀疑队友是卧底', '倒着念第三遍', '掰着手指头数'] }).forEach(([k, l]) => THINK[k].push(...l));
function band() {
  const t = G.turn;
  if (G.phase === 'over') { const w = G.winner, m = myTeam(); return `<div class="band ${w}"><span class="pair">${[...new Set(cast(w).filter(Boolean))].map(x => face(x, w)).join('')}</span><div class="bt"><b>${TEAM[w].name}赢了</b><small>${m ? m === w ? '你们赢了，' : '你们输了，' : ''}${G.reason === 'death' ? `${m ? m === w ? '对方' : '' : TEAM[E.other(w)].name}踩到「${G.events.at(-1).w}」` : `第 ${G.round} 轮找齐`}</small></div></div>`; }
  const spy = spyOf(t), idle = THINK[G.phase === 'clue' ? 'spy' : 'guess'], th = idle[(G.round * 7 + G.cards[0].w.charCodeAt(0)) % idle.length];
  if (G.phase === 'cover') return `<div class="band ${t}">${face(spy, t)}<div class="bt"><b>${TEAM[E.other(t)].name}线索违规</b><small>${human(t, 'spy') ? '选一张自己的词盖住' : `${name(spy)}正在挑一张盖住`}</small></div></div>`;
  if (G.phase === 'clue') return `<div class="band ${t}">${face(spy, t)}<div class="bt"><b>${human(t, 'spy') ? '你来出线索' : name(spy) + '在想线索'}</b><small>${human(t, 'spy') ? '先点亮想连的词' : paused ? '已暂停' : th}</small></div></div>`;
  const n = G.clue.n, me = human(t, 'guess');
  return `<div class="band ${t}${G.clue.w.length > 3 ? ' long' : ''}">${face(spy, t)}<div class="cl"><b class="z${G.clue.w.length > 5 ? 's' : G.clue.w.length > 3 ? 'm' : ''}">${esc(G.clue.w)}</b><strong class="cn" aria-label="数量 ${num(n)}">${num(n)}</strong></div><small class="st"><b aria-label="已中 ${G.hits}">${G.hits}${n ? '/' + num(n) : ''}</b>${me ? E.unlimited(n) ? '不限' : E.isBonus(G) ? '额外' : `剩 ${n - G.hits + 1} 次` : paused ? '已暂停' : '已中'}</small></div>`;
}
function lines() { // 每条一段 HTML；连着翻的几张并成一行
  const out = [], tail = m => m.o === m.team ? (m.bonus ? '补上了' : '中了') : m.o === 'death' ? '致命词' : m.o === 'neutral' ? '谁的都不是' : `是${TEAM[m.o].name}的词`;
  G.feed.forEach((m, i) => {
    if (m.k === 'say') out.push(`<div class="msg ${m.team}${m.idle ? ' idle' : ''}">${face(m.who, m.team)}<p><b>${name(m.who)}</b>${esc(m.text)}</p></div>`);
    else if (m.k === 'flip') { const chip = `<span class="chip ${m.o}">${m.text}</span>${tail(m)}`; if (G.feed[i - 1]?.k === 'flip') out.push(out.pop().replace(/<\/p>$/, chip + '</p>')); else out.push(`<p class="fl">${chip}</p>`); }
    else if (m.k === 'clue') out.push(`<p class="fl div"><span class="cc ${m.team}">${TEAM[m.team].name}<b>${esc(m.text)}</b><i>${num(m.n)}</i></span></p>`);
    else if (m.k === 'why' && G.feed[i - 1]?.k === 'sys') out.push(out.pop().replace(/<\/p>$/, `<span class="why2">${esc(m.text)}</span></p>`).replace('"fl"', '"fl run"'));
    else out.push(`<p class="fl${m.k === 'why' ? ' why2' : ''}">${esc(m.text)}</p>`);
  });
  if (asking) out.push('<p class="fl">队友在想</p>');
  return out;
}
// 我方最近几条线索各找到几个，一直看得见，不用去翻历史
function memo() {
  const t = myTeam() || (G.hot ? G.turn : null); if (!t) return '';
  const cur = G.turn === t && G.clue ? 1 : 0, open = AI.owed({ ...E.guessView({ ...G, turn: t }) , ...(cur ? {} : { past: pastOf(t), now: [] }) });
  const rs = rounds().filter(r => r.e.team === t && r.end !== '线索作废'), l = (cur ? rs.slice(0, -1) : rs).slice(-3); if (!l.length) return '';
  const owe = l.map(({ e, hits }) => { const o = open.find(x => x.w === e.w), aim = human(t, 'spy') && e.targets?.length ? e.targets : null, got = aim ? aim.filter(w => G.cards.find(c => c.w === w).open).length : o ? Math.max(hits, e.n - o.left) : e.n; return E.unlimited(e.n) ? `<span>${esc(e.w)} <b>${num(e.n)}</b></span>` : got < e.n ? `<span>${esc(e.w)} <b>${got}/${e.n}</b></span>` : ''; }).join(''); // 找齐了的不用再惦记
  return owe && `<p class="mem"><span>还没找齐</span>${owe}</p>`;
}
const pastOf = t => { const v = E.guessView({ ...G, turn: t, events: [...G.events, { t: 'clue', team: E.other(t), w: '', n: 0 }] }); return v.past; };
function awards() {
  const rs = rounds(), out = [], m = myTeam(), got = r => { const w = r.picks.filter(p => p.o === r.e.team && !p.bonus && (!r.e.targets?.length || r.e.targets.includes(p.w))).map(p => p.w), late = (r.e.targets || []).filter(x => !w.includes(x) && rs.some(y => y !== r && y.e.team === r.e.team && y.e.round > r.e.round && !y.e.targets?.includes(x) && y.picks.some(p => p.w === x && p.bonus))); return w.concat(late); }, top = t => rs.filter(r => got(r).length > 1 && (!t || r.e.team === t)).sort((a, b) => got(b).length - got(a).length || Themes.by.has(b.e.w) - Themes.by.has(a.e.w) || a.e.round - b.e.round)[0], ours = top(m), first = top(), best = first && (!ours || got(first).length > got(ours).length) ? first : ours, who = id => id === 'you' ? '你' : name(id);
  if (best) out.push([spyOf(best.e.team), best.e.team, m && best.e.team !== m ? '对手的妙线索' : '最妙线索', `「${best.e.w}」连起${got(best).join('、')}`]);
  const fin = G.events.at(-1), foe = E.other(G.winner); // 对方只差一两个时翻中最后一张
  if (fin.t === 'pick' && fin.o === G.winner && fin.team === G.winner && E.left(G, foe) <= 2) { const by = fin.by || rs.at(-1).by; out.push([by, G.winner, '一锤定音', `${who(by)}翻中「${fin.w}」，对方只差 ${E.left(G, foe)} 个`]); }
  const turn = m && G.winner !== m ? rs.filter(r => r.e.team === m).at(-1) : null; // 输了就讲最后那一步，不翻旧账
  const bad = rs.flatMap(r => r.picks.filter(p => p.o !== r.e.team).map(p => ({ r, p }))).sort((a, b) => (b.r === turn) - (a.r === turn) || (b.p.o === 'death') - (a.p.o === 'death') || (b.p.o !== 'neutral') - (a.p.o !== 'neutral'))[0];
  if (bad && out.length < 3) out.push([bad.p.by || bad.r.by, bad.r.e.team, '最大误会', bad.p.tip ? `${name(bad.p.tip)}一句话，你翻了「${bad.p.w}」` : bad.p.bonus ? `想多翻一个，${who(bad.p.by || bad.r.by)}翻了「${bad.p.w}」` : `听到「${bad.r.e.w}」，${who(bad.p.by || bad.r.by)}翻了「${bad.p.w}」`]);
  if (out.length < 3) { const x = G.feed.filter(y => y.k === 'say' && y.idle).at(-1); if (x?.who && x.round === G.round) out.push([x.who, x.team, name(x.who), x.text]); }
  return out.map(([id, t, h, x]) => `<div class="award ${t}">${face(id, t)}<p><b>${h}</b>${esc(x).replace(/「[^」]*」|[^：、]+(?=、|$)/g, w => `<span class="nb">${w}</span>`)}</p></div>`).join('');
}
function result() {
  const n = G.events.length, k = step ?? n, e = G.events[k - 1];
  return `<div class="pane"><div class="feed over">${awards()}
    <div class="replay"><button id="prev" aria-label="上一步">‹</button><input type="range" id="step" min="0" max="${n}" value="${k}" aria-label="复盘进度"><button id="next" aria-label="下一步">›</button><span class="at">${!e ? '开局' : e.t === 'clue' ? `线索「${esc(e.w)}」${num(e.n)}` : e.t === 'foul' ? `「${esc(e.w)}」违规` : e.t === 'cover' ? `多盖一张「${e.w}」` : e.t === 'pick' ? `翻开「${e.w}」` : e.t === 'end' ? '收手' : '线索作废'}</span></div></div></div>`;
}
function bar() {
  const t = G.turn, b = [];
  if (G.phase === 'over') return `<div class="bar"><button id="toLineup">换座位</button><button id="openLog">逐轮复盘</button><button class="main" id="again">再来一局</button></div>`;
  if (aiErr) return `<div class="bar col"><p class="err" role="alert">${aiErr}</p><div class="row"><button id="retry">重试</button><button class="main" id="toLocal">改用内置 AI</button></div></div>`;
  if (G.phase === 'cover' && human(t, 'spy')) return `<div class="bar"><button class="main" id="confirm"${sel === null ? ' aria-disabled="true" data-why="先点一个自己的词"' : ''}>盖住这张</button></div>`;
  if (G.phase === 'clue' && human(t, 'spy')) {
    const m = E.left(G, t); if (!(G.free && draft.n === E.INF)) draft.n = Math.max(G.free ? 0 : 1, Math.min(draft.n, m));
    return `<div class="bar col">${err ? `<p class="err" role="alert">${esc(err)}</p>` : hint ? `<p class="err warn" role="alert">${esc(hint)}</p>` : tip ? `<p class="why">${esc(tip)}</p>` : ideas ? `<div class="ideas">${ideas.length ? ideas.map((x, i) => `<button data-idea="${i}"><b>${x.w}<i>${x.n}</i></b><small>${x.targets.map(w => `<span class="nb">${w}</span>`).join(' ')}</small></button>`).join('') : '<span>这几个词我也连不起来，换一两个试试</span>'}</div>`  : E.unlimited(draft.n) ? `<p class="why">${draft.n ? '∞：不说个数，队友还会顺手补以前漏的。' : '0：我们的词都和它无关，让队友避开。'}</p>` : ''}
      <form id="clueForm"><button type="button" id="idea">灵感</button><input id="clueWord" maxlength="8" autocomplete="off" enterkeyhint="send" placeholder="写一个词" aria-label="线索词" value="${esc(draft.w)}"><span class="num"><button type="button" id="less" aria-label="减一">−</button><b aria-label="数量">${num(draft.n)}</b><button type="button" id="more" aria-label="加一">+</button></span><button class="main" aria-label="给出线索">${hint ? '就出' : '给出'}</button></form></div>`;
  }
  if (G.phase === 'guess' && human(t, 'guess')) {
    // 三个位置固定不变；点不了的置灰，点它会说为什么
    const mate = mates(t)[0], bt = (id, text, why, cls = '') => `<button id="${id}" class="${cls}"${busy ? ' disabled' : why ? ` aria-disabled="true" data-why="${why}"` : ''}>${text}</button>`;
    if (mate) b.push(bt('askMate', `${face(mate, t)}问队友`, asking ? '队友在想' : G.asked === G.round ? '每轮只能问一次' : ''));
    b.push(bt('end', '结束回合', E.canEnd(G) ? '' : '至少先翻一个词', E.isBonus(G) && sel === null && !AI.owed(E.guessView(G)).length ? 'main' : ''), bt('confirm', '确认翻牌', sel === null ? '先点一个词' : '', E.isBonus(G) && sel === null && !AI.owed(E.guessView(G)).length ? '' : 'main'));
  } else if (!watching()) return ''; else { b.push(`<button id="pause">${paused ? '继续' : '暂停'}</button><button id="key">${showKey ? '藏起颜色' : '显示颜色'}</button>`); b.push(`<button id="rush" ${rush || paused ? 'disabled' : ''}>${rush ? '快进中' : '快进'}</button>`); }
  return `<div class="bar">${b.join('')}</div>`;
}
function hud() {
  const { open } = shown(), side = t => { const n = G.cards.filter((c, i) => c.o === t && !open[i]).length, all = G.cards.filter(c => c.o === t).length; return `<button class="side ${t}${G.phase !== 'over' && G.turn === t ? ' on' : ''}" data-log="${t}" id="hud-${t}" aria-label="${TEAM[t].name}，还剩 ${n} 个词，点开看线索历史">${ico(TEAM[t].ico)}<b${bump === t ? ' class="bump"' : ''}>${n}</b><span class="left">${Array.from({ length: all }, (_, i) => `<i class="${i < all - n ? 'on' : ''}"></i>`).join('')}</span></button>`; };
  // 第一行两边是比分和进度格子，正中留给刘海；第二行线索条和菜单
  return `<div class="hud"><div class="score">${side('red')}${side('blue')}</div><div class="row2">${band()}<button class="ghost round" id="openMenu" aria-label="菜单">${ico('menu')}</button></div></div>`;
}
// 快进、恢复全屏浮在聊天右上角，不另占一行
function pill(solo) {
  return solo ? `<button id="rush" class="pill" ${rush || paused ? 'disabled' : ''}><span>${rush ? '快进中' : `快进${ico('fast')}`}</span></button>` : touch && fsOk() && !fsNow() ? `<button data-do="full" class="pill"><span>${ico('full')}全屏</span></button>` : '';
}
// ---------- 终局动画 ----------
// 单独一层，不跟着画面重画。先让最后一张牌翻完，再报谁赢了；踩雷先炸。点一下就跳过
function finale() {
  const g = G; setTimeout(() => {
    if (G !== g || view !== 'game' || G.phase !== 'over') return;
    const w = G.winner, l = E.other(w), m = myTeam(), win = !m || m === w, boom = G.reason === 'death', s = boom ? 1150 : 0, crew = [...new Set(cast(win ? w : m).filter(Boolean))];
    const el = document.createElement('div'); el.id = 'finale'; el.className = `${w} ${win ? 'win' : 'lose'}`; el.style.setProperty('--s', s + 'ms'); el.setAttribute('role', 'status');
    const bits = Array.from({ length: win ? 46 : 34 }, (_, i) => win
      ? `<i class="bit" style="left:${(i * 37) % 100}%;--c:${[`var(--${w}2)`, `var(--${w})`, '#ffd166', '#fbf4e2'][i % 4]};--t:${1.7 + (i * 13 % 10) / 8}s;--d:${(i * 7 % 20) / 13}s;--x:${(i * 29 % 120) - 60}px;--r:${(i * 53 % 900) - 450}deg"></i>`
      : `<i class="rain" style="left:${(i * 31) % 104}%;--t:${.55 + (i * 7 % 5) / 12}s;--d:${(i * 11 % 17) / 20}s"></i>`).join('');
    el.innerHTML = `<div class="rays" aria-hidden="true"></div>${boom ? `<div class="mine" aria-hidden="true"><span>${ico('skull')}<b>${esc(G.events.at(-1).w)}</b></span></div>` : ''}<div class="show"><div class="champ" aria-hidden="true"><svg class="ic" viewBox="0 0 100 100">${FACE.raw(TEAM[w].ico)}</svg></div><h2 aria-label="${TEAM[w].name}赢了">${[...TEAM[w].name + '赢了'].map((x, i) => `<span style="--i:${i}">${x}</span>`).join('')}</h2><p>${m ? win ? '你们赢了' : '你们输了' : ''}<small>${why(l, m)}</small></p><div class="heads" aria-hidden="true">${crew.map((x, i) => `<span style="--i:${i}"><svg viewBox="0 0 100 100">${FACE.raw(x)}</svg></span>`).join('')}</div></div>${bits}`;
    document.body.append(el); setTimeout(() => el.isConnected && tone(win ? SND.win : SND.lose), s + 120);
    let gone = false; const end = () => { if (gone) return; gone = true; el.classList.add('out'); setTimeout(() => el.remove(), 260); if (G === g) wave(w); };
    el.addEventListener('click', ev => { ev.stopPropagation(); end(); }); setTimeout(end, s + 3300);
  }, 620);
  const why = (l, m) => G.reason === 'death' ? `${m ? m === l ? '踩到' : '对方踩到' : TEAM[l].name + '踩到'}致命词「${G.events.at(-1).w}」` : `第 ${G.round} 轮找齐全部词`;
}
// 收场后，赢家的词在棋盘上依次跳一下
function wave(w) {
  if (matchMedia('(prefers-reduced-motion:reduce)').matches) return;
  G.cards.forEach((c, i) => { if (c.o === w) $(`#tile-${i}`)?.animate?.([{ transform: 'translateY(2px)' }, { transform: 'translateY(-9px)', filter: 'brightness(1.7)', offset: .4 }, { transform: 'translateY(2px)' }], { duration: 480, delay: (i % G.cols + Math.floor(i / G.cols)) * 70, easing: 'cubic-bezier(.3,1.3,.5,1)' }); });
}
// 对局画面分块更新：哪块变了换哪块。聊天只在末尾追加，往回翻看时不会被打断
function paint() {
  if (needHandoff()) { app.innerHTML = `<div class="handoff ${G.turn}">${ico(TEAM[G.turn].ico)}<h2>把设备交给<br>${TEAM[G.turn].name}线索方</h2><p>下一屏会显示颜色，其他人先别看</p><button class="main big" id="ack">我是线索方</button></div>`; return; }
  const over = G.phase === 'over', n4 = G.cols === 4 ? ' n4' : '', bump4 = oops ? ' oops' : ''; oops = false;
  if (over) {
    const old = $('.feed.over'), top = old?.scrollTop || 0, still = old && partyOf === G;
    app.innerHTML = `<div class="game over${n4}${still ? ' still' : ''}${bump4}">${hud()}${board()}${result()}${bar()}</div>`; partyOf = G; $('.feed').scrollTop = top; return;
  }
  const b = bar(), solo = !watching() && !aiErr && !b, P = { hud: hud(), board: board(), mem: memo(), pill: pill(solo), bar: b }, items = lines();
  let g = $('.game.live'); const box = k => `<div class="r" data-r="${k}"></div>`;
  if (!g) { app.innerHTML = `<div class="game live">${box('hud')}${box('board')}<div class="pane">${box('mem')}${box('pill')}<div class="feed" aria-live="polite"></div><button id="newest" hidden>有新消息</button></div>${box('bar')}</div>`; g = $('.game.live'); g.seen = {}; g.items = []; const f = $('.feed'), nb = $('#newest'); f.addEventListener('scroll', () => { if (atEnd(f)) nb.hidden = true; }, { passive: true }); }
  const fd = $('.feed'), end = atEnd(fd) || !g.items.length;
  g.className = 'game live' + n4 + bump4 + (spying() && human(G.turn, 'spy') ? ' spy' : solo ? ' solo' : '');
  for (const k in P) if (g.seen[k] !== P[k]) { g.seen[k] = P[k]; g.querySelector(`[data-r="${k}"]`).innerHTML = P[k]; }
  let i = 0; while (i < items.length && g.items[i] === items[i]) i++;
  const fresh = !i || !g.items.length; while (fd.children.length > i) fd.lastElementChild.remove();
  if (i < items.length) { fd.insertAdjacentHTML('beforeend', items.slice(i).join('')); if (!fresh) [...fd.children].slice(i).forEach(x => x.classList.add('new')); }
  if (end || fresh) { fd.scrollTop = fd.scrollHeight; $('#newest').hidden = true; } else if (items.length > g.items.length) $('#newest').hidden = false;
  g.items = items;
}
const atEnd = f => f.scrollHeight - f.scrollTop - f.clientHeight < 60;
let later = null, oops = false, partyOf = null; // later：画面更新之后再浮出结果
function render() {
  if (view !== 'game' || G?.phase !== 'over') document.getElementById('finale')?.remove();
  const f = document.activeElement, id = app.contains(f) && f.id, pos = f?.selectionStart;
  app.className = 'v-' + view; if (view === 'game') paint(); else app.innerHTML = view === 'home' ? home() : lineup(); flip = -1; bump = ''; if (later) { later(); later = null; }
  if (id) { const n = document.getElementById(id); if (n && !n.disabled) { n.focus({ preventScroll: true }); if (pos != null && n.setSelectionRange) try { n.setSelectionRange(pos, pos); } catch {} } }
}

// ---------- 弹层 ----------
function rounds() {
  const rs = [];
  for (const e of G.events) { if (e.t === 'clue') rs.push({ e, picks: [], hits: 0, end: '', by: mates(e.team)[0] && !human(e.team, 'guess') ? mates(e.team)[0] : 'you' }); else if (e.t === 'pick') { const r = rs.at(-1); r.picks.push(e); if (e.o === e.team && !e.bonus) r.hits++; } else if (e.t === 'void' || e.t === 'end') rs.at(-1).end = e.t === 'void' ? '线索作废' : r0(rs.at(-1)); }
  return rs;
}
const r0 = r => `${human(r.e.team, 'guess') ? '你' : mates(r.e.team).map(name).join('、')}${r.hits >= r.e.n && !E.unlimited(r.e.n) ? '猜满后停手' : '拿不准，停手'}`;
// 逐轮对照：原本想连谁，实际翻到谁。中了、漏了、误翻、后来补上，各有各的样子
function review(r, k, rs) {
  const { e, picks, end } = r, own = p => p.o === e.team, later = w => rs.slice(k + 1).some(x => x.e.team === e.team && x.picks.some(p => p.w === w)), got = picks.filter(own);
  const want = e.targets?.length ? e.targets.map(w => { const p = got.find(x => x.w === w); return p ? ['hit', w, '中'] : later(w) ? ['late', w, '后来找到'] : rs.slice(k + 1).some(x => x.e.team !== e.team && x.picks.some(p => p.w === w)) ? ['late', w, '对方翻了'] : ['lost', w, '漏了']; }) : [];
  const extra = picks.filter(p => !want.some(x => x[1] === p.w)).map(p => own(p) ? ['bonus', p.w, p.bonus ? (AI.assoc(e.w)?.get(p.w) >= .4 || rs.slice(0, k).some(x => x.e.team === e.team && (x.e.targets?.includes(p.w) || AI.assoc(x.e.w)?.get(p.w) >= .4)) ? '补猜' : '赌中') : !e.targets?.length ? '中' : '碰巧'] : ['bad ' + p.o, p.w, '误翻' + (p.o === 'death' ? '致命词' : p.o === 'neutral' ? '中立词' : '对方的词')]);
  const cell = ([c, w, n]) => `<span class="rv ${c}"><b>${esc(w)}</b>${n}</span>`;
  return `<div class="cmp"><small>想连</small><p>${want.map(cell).join('') || '出题时没点词'}</p>${extra.length ? `<small>还翻了</small><p>${extra.map(cell).join('')}</p>` : ''}</div>${end ? `<small class="note">${end}</small>` : ''}`;
}
function logBody(only) {
  const over = G.phase === 'over', open = over || !anyHuman('guess') && !anyHuman('spy') && showKey, all = rounds(), rs = all.filter(r => !only || r.e.team === only); if (!over) rs.reverse();
  return `<h2>${only ? TEAM[only].name + '的线索' : over ? '逐轮复盘' : '每条线索'}</h2>${rs.length ? rs.map(r => { const { e, picks, end } = r, talk = G.feed.filter(m => m.k === 'say' && !m.idle && m.round === e.round && m.who !== spyOf(e.team) && m.team === e.team), ys = open ? (e.targets || []).filter(t => e.whys?.[t]) : [];
    return `<section class="rec2 ${e.team}"><div class="h">${face(spyOf(e.team), e.team)}<b>${esc(e.w)}</b><i>${num(e.n)}</i><small>第 ${e.round} 轮</small></div>${over ? review(r, all.indexOf(r), all) : `<div class="chips">${picks.map(p => `<span class="chip ${p.o}">${p.w}</span>`).join('')}${end ? `<small>${end}</small>` : ''}</div>`}
      ${ys.length ? `<ul>${ys.map(t => `<li><b>${esc(t)}</b>${esc(e.whys[t])}</li>`).join('')}</ul>` : ''}${talk.length ? `<details><summary>当时怎么商量的</summary>${talk.map(m => `<p><b>${name(m.who)}</b>${esc(m.text)}</p>`).join('')}</details>` : ''}</section>`; }).join('') : '<p class="note">还没有线索。</p>'}`;
}
function seatBody() {
  const [t, i] = seatAt, cur = set.cast[t][i], used = [...set.cast.red, ...set.cast.blue];
  return `<h2>${TEAM[t].name} · ${i ? '猜词' : '出线索'}</h2>${cur === 'you' ? '' : `<button class="main wide" data-take="you">我坐这里</button>`}<div class="grid">${CAST.map(c => `<button data-take="${c.id}" aria-pressed="${c.id === cur}">${face(c.id, t)}<b>${c.n}</b><span>${c.tag}</span><small>${c.id === cur ? '就是它' : used.includes(c.id) ? '已上场' : c.d}</small></button>`).join('')}</div>`;
}
function settingsBody() {
  return `<h2>设置</h2><div class="opts s">${server?.locked ? '<label>AI 大脑</label><button data-do="code">输入访问码，用 Claude</button>' : sample === null ? '' : `<label>AI 大脑</label>${seg('engine', [['claude', 'Claude'], ['local', '内置']], 'AI 大脑')}`}<label>难度</label>${seg('level', LEVELS, '难度')}<label>线索</label>${seg('likes', [['', '综合'], ['活', '生活'], ['影', '影视'], ['典', '历史']], '线索偏好')}<label>规则</label>${seg('rules', [['casual', '休闲'], ['std', '标准'], ['strict', '严格']], '规则')}<label>0 和 ∞</label><div class="seg"><button data-set="free" data-v="" aria-pressed="${!set.free}">不用</button><button data-set="free" data-v="1" aria-pressed="${!!set.free}">可以出</button></div><label>节奏</label>${seg('pace', [['slow', '慢'], ['normal', '适中'], ['fast', '快']], '节奏')}<label>声音</label><div class="seg"><button data-set="sound" data-v="1" aria-pressed="${!!set.sound}">开</button><button data-set="sound" data-v="" aria-pressed="${!set.sound}">关</button></div>${fsOk() ? `<label>全屏</label><div class="seg"><button data-set="full" data-v="1" aria-pressed="${!!set.full}">自动</button><button data-set="full" data-v="" aria-pressed="${!set.full}">不用</button></div>` : ''}</div>
    <p class="note">${{ easy: '难度简单：AI 常犯糊涂，线索直白。', normal: '难度标准：AI 偶尔想歪，会补漏。', hard: '难度困难：AI 很少失手，会用你们的线索做排除。' }[set.level]}</p>
    <p class="note">${{ casual: '规则休闲：线索和棋盘同字只提醒。', std: '规则标准：同字、谐音都会被拦下。', strict: '规则严格：违规直接作废，对方多盖一张自己的词；出题理由留到复盘。' }[set.rules]}下一局生效。</p>
    ${set.free ? '<p class="note">出线索时，数量减到头是 0，加到头是 ∞。</p>' : ''}
    <p class="note">${set.engine === 'local' || sample === null ? '内置 AI 反应快，不用额度。你出线索时，它只认识词典里的词。' : server ? 'Claude 听得懂任何线索，每一步要想几秒。' : 'Claude 听得懂任何线索，用的是打开页面的人自己的额度。'}</p>
    <div class="row"><button data-do="rules">规则说明</button><button data-do="hot">一台设备多人玩</button></div>`;
}
const codeBody = () => `<h2>输入访问码</h2><form id="codeForm"><input id="code" autocomplete="off" autocapitalize="off" enterkeyhint="go" aria-label="访问码" placeholder="访问码"><button class="main">确定</button></form><p class="note" id="codeMsg" role="alert">填对了，AI 就换成 Claude。不填也能玩，用内置 AI。</p>`;
const menuBody = () => `<h2>菜单<small>第 ${G.round} 轮</small></h2><div class="list two">${E.canVoid(G) && human(G.turn, 'spy') && human(G.turn, 'guess') ? '<button data-do="void">判这条线索违规</button>' : ''}<button data-do="log">线索历史</button><button data-do="tutorial">教程</button><button data-do="rules">规则说明</button><button data-do="settings">设置</button>${fsOk() ? `<button data-do="full">${fsNow() ? '退出全屏' : '全屏'}</button>` : ''}<button data-do="home">回首页</button></div>`;
// 教程里的小局，规矩和正式对局一样：翻错立刻结束，猜满还能多翻一个，翻过一个才能收手
const KIND = { r: 'red', b: 'blue', n: 'neutral', d: 'death' };
function tryState(q) {
  let hits = 0; const o = tut.open || [];
  for (const i of o) { const k = q.tiles[i][1]; if (k !== 'r') return { hits, end: { b: '翻到对方的词，本轮结束，还帮他们找到一个', n: '中立词，本轮结束', d: '致命词，当场就输' }[k] }; if (++hits > q.n) return { hits, ok: true, end: q.done }; }
  return tut.stop ? { hits, ok: hits >= (q.stopAt || q.n), end: hits >= (q.stopAt || q.n) ? q.stop : '结束得早了点，还有一个很明显' } : { hits };
}
function tutBody() {
  const T = TUTORIAL, p = T[tutPage]; let body = `<div class="pic">${p.pic || ''}</div>`;
  if (p.play) { const q = p.play, o = tut.open || [], x = tryState(q), full = x.hits >= q.n;
    body = `<div class="pic try">${q.owe ? `<p class="mem"><span>我方线索</span><span>${q.owe} <b>1/2</b></span></p>` : ''}<div class="band red">${face('gui', 'red')}<div class="cl"><b>${q.clue}</b><strong class="cn">${q.n}</strong></div><small class="st">已中 ${Math.min(x.hits, q.n)} / ${q.n}</small></div><div class="board" style="--n:3">${q.tiles.map(([w, k], i) => `<button class="tile l${w.length}${o.includes(i) ? ` open k-${KIND[k]}` : ''}${tut.sel === i ? ' sel' : ''}" data-try="${i}" ${o.includes(i) || x.end ? 'disabled' : ''}><span class="word">${w}</span></button>`).join('')}</div><p class="say ${x.end ? x.ok ? 'good' : 'bad' : ''}" role="status">${x.end || (o.length ? full ? q.full : `对，${q.tiles[o.at(-1)][2]}。${q.next}` : q.t)}</p><div class="row">${x.end ? `<button data-again="1">${x.ok ? '再玩一次' : '重新挑战'}</button>` : `<button data-stop="1" ${o.length ? '' : 'disabled'}>结束回合</button><button class="main" data-flip="1" ${tut.sel === undefined ? 'disabled' : ''}>确认翻牌</button>`}</div></div>`; }
  if (p.give) { const q = p.give, c = tut.give, r = c === undefined ? null : q.opts[c];
    body = `<div class="pic try"><div class="board" style="--n:3">${q.own.map(w => `<span class="tile k-red l2 ${r && (r[1] === 1 || r[1] === 2 && w === q.own[0]) ? 'sel' : ''}"><span class="word">${w}</span>${ico('fox')}</span>`).join('')}<span class="tile k-death l3 ${r && !r[1] ? 'sel' : ''}"><span class="word">${q.bad}</span>${ico('skull')}</span></div><div class="ideas">${q.opts.map((x, i) => `<button data-give="${i}" aria-pressed="${c === i}">${x[0]}</button>`).join('')}</div><p class="say ${r ? r[1] === 1 ? 'good' : 'bad' : ''}" role="status">${r ? r[2] : '用哪个词连起两个红词？'}</p></div>`; }
  return `<h2>${p.t}</h2>${body}<div class="tnav"><button data-tut="-1" ${tutPage ? '' : 'disabled'}>上一页</button><span class="pips2">${T.map((_, i) => `<i class="${i === tutPage ? 'on' : ''}"></i>`).join('')}</span><button class="${(p.play && !tryState(p.play).end || p.give && tut.give === undefined) ? '' : 'main'}" data-tut="1">${tutPage === T.length - 1 ? view === 'game' ? '回到对局' : '开一局'   : (p.play && !tryState(p.play).end || p.give && tut.give === undefined) ? '跳过' : '下一页'}</button></div>`;
}
const RULES = [
  ['怎么赢', '先翻完己方全部词就赢。翻到致命词当场输。翻到对方最后一个词，等于送他们赢。'],
  ['出线索', '线索方说一个词加一个数字：这个词和几张己方的牌有关。'],
  ['猜几次', '每轮至少翻一次。翻中可以接着翻，也可以随时结束回合。数字是他这次想连几个，沾边的词可能更多。数字是 3，最多翻 4 次；额外那次常用来补以前漏的。'],
  ['翻错了', '中立词，换对面。对方的词，帮他们找到一个，也换对面。'],
];
const HOUSE = ['线索最多 8 个字，不能和没翻开的词共用汉字，也不能谐音、拆字。', '同一队不能重复用一条线索。', '16 词快速局：先手 6 个，后手 5 个，中立 4 个，致命 1 个。', '词尾的「子」不算同字。', '内置 AI 只认识词典里的说法，对不上时会先提醒。', '设置里可以改成休闲（同字只提醒）或严格（违规就罚，对方只剩一个时只作废），也可以打开 0 和 ∞：0 表示己方词都和它无关，∞ 表示不说个数；两种都不限次数，也没有额外一次。AI 自己不会出 0 和 ∞。'];
const rulesBody = () => `<h2>规则说明</h2>${RULES.map(([h, x]) => `<section class="rule"><b>${h}</b><p>${x}</p></section>`).join('')}<section class="rule house"><b>中文版额外约定</b>${HOUSE.map(x => `<p>${x}</p>`).join('')}</section>`;
const SHEETS = { rules: rulesBody, log: () => logBody(), red: () => logBody('red'), blue: () => logBody('blue'), seat: seatBody, settings: settingsBody, menu: menuBody, tutorial: tutBody, code: codeBody };
function openSheet(k) { const same = sheet === k; sheet = k; $('#sheetBody').innerHTML = `<button class="x" data-do="close" aria-label="关闭">×</button>` + SHEETS[k](); dlg.className = k; if (!dlg.open) dlg.showModal(); if (!same) dlg.scrollTop = 0; }
function closeSheet() { sheet = null; if (dlg.open) dlg.close(); }
dlg.addEventListener('close', () => { sheet = null; });
dlg.addEventListener('submit', async ev => {
  if (ev.target.id !== 'codeForm') return; ev.preventDefault();
  server.code = $('#code').value.trim(); if (!server.code) return;
  if (await unlock()) { store.set('code', server.code); server.locked = false; sample = server; resting = false; closeSheet(); if (view === 'game' && aiErr) { aiErr = null; go(); } }
  else if ($('#codeMsg')) { $('#codeMsg').textContent = '不对，再看看。'; $('#codeMsg').className = 'note bad'; }
});

// ---------- 操作 ----------
const goHome = () => { run++; pre = null; sel = null; rush = false; view = 'home'; closeSheet(); render(); };
const toTutorial = () => { tutPage = 0; tut = {}; openSheet('tutorial'); };
const DO = { close: closeSheet, log: () => openSheet('log'), settings: () => openSheet('settings'), code: () => openSheet('code'), tutorial: toTutorial, rules: () => openSheet('rules'), home: goHome, void() { closeSheet(); E.voidClue(G); say('sys', '线索违规，这轮作废。'); sel = null; acked = false; go(); }, hot: () => start(HOT, true),
  full() { closeSheet(); fsNow() ? outFull() : goFull(); } };
const CLICK = {
  newest() { const f = $('.feed'); f.scrollTo({ top: f.scrollHeight, behavior: 'smooth' }); },
  toLineup() { view = 'lineup'; render(); }, start() { start(set.cast); }, quick() { set.level = 'easy'; set.size = 'quick'; set.cast = clone(DEF); start(set.cast); }, // 直接开玩：队友出线索，你来猜，16 词简单局
  again() { G.hot ? start(HOT, true) : start(watching() ? WATCH() : set.cast); }, watch() { showKey = true; start(WATCH()); },
  resume() { view = 'game'; aiErr = null; paused = false; rush = false; go(); }, toHome: goHome, openTutorial: toTutorial, openSettings: DO.settings, openMenu() { openSheet('menu'); }, openLog: DO.log,
  ack() { acked = true; render(); }, confirm() { if (sel === null) return; if (G.phase === 'cover') { doCover(sel); render(); setTimeout(go, 900); } else humanFlip(sel); }, end() { say('sys', `${TEAM[G.turn].name}收手`); E.endTurn(G); explain(); sel = null; acked = false; go(); },
  retry() { aiErr = null; go(); }, pause() { paused = !paused; sel = null; go(); }, key() { showKey = !showKey; render(); }, rush() { rush = true; render(); },
  toLocal() { aiErr = null; resting = true; if (G.phase === 'guess' && human(G.turn, 'spy') && !AI.knows(G.clue.w)) { if (E.canVoid(G)) { draft = { ...G.clue }; err = `内置 AI 不认识「${G.clue.w}」，换一个吧。`; E.retractClue(G); } else { E.endTurn(G); } } go(); },
  less() { draft.n = draft.n === E.INF ? E.left(G, G.turn) : draft.n - 1; err = hint = ''; render(); }, more() { draft.n = G.free && draft.n >= E.left(G, G.turn) ? E.INF : draft.n + 1; err = hint = ''; render(); },
  idea() { err = hint = tip = ''; ideas = AI.ideas(E.spyView(G), check, marks.length ? marks : null, recent, set.likes); render(); },
  async askMate() {
    const t = G.turn, who = mates(t)[0], w = sel === null ? '' : G.cards[sel].w, v = E.guessView(G), r = G.round, me = run; asking = true; G.asked = r; if (w) say('sys', `你问：「${w}」行吗？`); render(); let x;
    try { x = useClaude() ? await AI.claudeAsk(ask, v, set.level, who, w) : (await nap(600), AI.localAsk(v, set.level, who, w)); } catch { x = AI.localAsk(v, set.level, who, w); }
    asking = false; if (G.round === r && G.phase === 'guess' && me === run) { say('say', x, { who, team: t }); const at = v.words.filter(y => x.includes(y)).sort((a, b) => x.indexOf(a) - x.indexOf(b))[0]; if (at) G.hint = { round: r, w: at, who }; save(); } if (view === 'game') render();
  },
  prev() { setStep((step ?? G.events.length) - 1); }, next() { setStep((step ?? G.events.length) + 1); },
};
function setStep(k) { step = Math.max(0, Math.min(G.events.length, k)); render(); }
function setOpt(k, v) { if (k === 'engine') resting = false; set[k] = k === 'sound' || k === 'free' || k === 'full' ? !!v : v; if (k === 'full') v ? goFull() : fsNow() && outFull(); pre = null; store.set('set', set); if (dlg.open) openSheet(sheet); if (view === 'lineup') render(); }
function take(id) {
  const [t, i] = seatAt, cur = set.cast[t][i], c = set.cast, at = ['red', 'blue'].flatMap(x => [0, 1, 2].map(j => [x, j])).find(([x, j]) => c[x][j] === id);
  if (at) c[at[0]][at[1]] = cur; else if (cur === 'you') { closeSheet(); return; } c[t][i] = id; store.set('set', set); closeSheet(); render();
}
document.addEventListener('click', ev => {
  if (ev.target === dlg) return closeSheet();
  const b = ev.target.closest('button'); if (!b || b.disabled) return; const d = b.dataset;
  if (touch && set.full && AUTO.has(b.id)) goFull();
  if (d.why) return flash(d.why);
  if (d.set) return setOpt(d.set, d.v);
  if (d.do) return DO[d.do]();
  if (d.take) return take(d.take);
  if (d.seat) { const [t, i] = d.seat.split('.'); seatAt = [t, +i]; return openSheet('seat'); }
  if (d.log) return openSheet(d.log);
  if (d.tut) { const n = tutPage + +d.tut; if (n >= TUTORIAL.length) { const first = !store.get('seen'); store.set('seen', 1); closeSheet(); if (view !== 'game') { if (first) CLICK.quick(); else { view = 'lineup'; render(); } } return; } tutPage = n; tut = {}; return openSheet('tutorial'); }
  if (d.try) { tut.sel = +d.try; tone(SND.tap); return openSheet('tutorial'); }
  if (d.flip) { const i = tut.sel, q = TUTORIAL[tutPage].play.tiles[i]; tut.sel = undefined; (tut.open ||= []).push(i); tone(q[1] === 'r' ? SND.hit : q[1] === 'd' ? SND.death : SND.miss); return openSheet('tutorial'); }
  if (d.stop) { tut.stop = 1; tut.sel = undefined; return openSheet('tutorial'); }
  if (d.again) { tut = {}; return openSheet('tutorial'); }
  if (d.give) { tut.give = +d.give; tone([SND.death, SND.hit, SND.miss][TUTORIAL[tutPage].give.opts[d.give][1]]); return openSheet('tutorial'); }
  if (d.idea) { const x = ideas[d.idea], y = x.targets.filter(t => x.whys[t]).map(t => `${t}，${x.whys[t]}`); draft = { w: x.w, n: x.n }; marks = [...x.targets]; hint = ''; tip = y.join('；') + (x.lost.length ? `。「${x.lost.join('、')}」没连上，留到下一轮` : ''); return render(); }
  if (d.i) { const i = +d.i, w = G.cards[i].w; tone(SND.tap);
    if (G.phase === 'cover') { sel = i; return render(); }
    if (G.phase === 'clue') { marks = marks.includes(w) ? marks.filter(x => x !== w) : [...marks, w]; draft.n = Math.max(1, marks.length); ideas = null; err = hint = tip = ''; return render(); }
    if (sel === i) return humanFlip(i); sel = i; return render(); }
  if (Object.hasOwn(CLICK, b.id)) CLICK[b.id]();
});
app.addEventListener('input', ev => { if (ev.target.id === 'clueWord') { draft.w = ev.target.value; if (hint || err) { hint = err = ''; $('.bar .err')?.remove(); $('#clueForm .main').textContent = '给出线索'; } /* 不重绘，免得打断输入法 */ } if (ev.target.id === 'step') setStep(+ev.target.value); });
app.addEventListener('submit', ev => {
  ev.preventDefault(); const w = draft.w.trim(), t = G.turn; ideas = null;
  const k = human(t, 'guess') || useClaude() ? 2 : AI.knows(w), bad = E.clueIssue(G, w, pyf());
  if (bad && G.rules === 'strict' && !/format|repeat/.test(bad.kind)) { E.foul(G, w); say('sys', `「${w}」违规，这轮作废。${bad.msg}`); tone(SND.miss); const pay = G.phase === 'cover'; later = () => flash(pay ? '线索违规，对方多盖一张' : '线索违规，这轮作废', 'bad'); draft = { w: '', n: 1 }; marks = []; hint = tip = sure = err = ''; acked = false; return go(); }
  if (bad?.kind === 'char' && G.rules === 'casual') { if (sure !== w) { sure = w; err = ''; hint = bad.msg.replace('不能用字形提示。', '休闲规则可以出。'); return render(); } err = ''; } else err = bad?.msg || '';
  err ||= k || draft.n === 0 ? '' : `队友没听过「${w}」，换个常见的说法，或者点灵感。`;
  if (!err && !human(t, 'guess') && !useClaude() && draft.n > 0 && sure !== w && !AI.lands(w, E.guessView(G).words)) { sure = w; hint = AI.knows(w) < 2 ? `队友没听过「${w}」，多半会乱翻。换个常见的说法，或点灵感；硬要出就再点一次。` : `队友看着桌面，想不出「${w}」指谁。换个说法，或点灵感；硬要出就再点一次。`; return render(); }
  if (err) return render();
  E.giveClue(G, { w, n: draft.n, targets: [...marks] }, pyf()); remember(w); tone(SND.clue); clueLine(); draft = { w: '', n: 1 }; marks = []; hint = tip = sure = ''; acked = false; G.plan = null; go();
});
document.addEventListener('keydown', ev => { if (sheet === 'tutorial' && /^Arrow(Left|Right)$/.test(ev.key)) $(`[data-tut="${ev.key === 'ArrowRight' ? 1 : -1}"]:not(:disabled)`)?.click(); });

// ---------- 启动与续局 ----------
function load(g) { // 首版存的对局没有角色，补上默认阵容接着玩
  if (!g || g.v !== 1 || !Array.isArray(g.cards) || !g.seats) return null;
  if (!g.cast) { const ids = CAST.map(c => c.id), s = g.seats; g.hot = s.red.spy === 'human' && s.red.guess === 'human' || s.blue.spy === 'human' && s.blue.guess === 'human' || JSON.stringify(s).split('human').length > 2; if (g.hot && JSON.stringify(s).includes('ai')) return null; g.cast = g.hot ? clone(HOT) : { red: [], blue: [] }; if (!g.hot) for (const t of ['red', 'blue']) g.cast[t] = [s[t].spy === 'human' ? 'you' : ids.shift(), s[t].guess === 'human' ? 'you' : ids.shift(), ids.shift()]; g.feed = []; g.plan = null; g.asked = 0; }
  for (const e of g.events) if (e.t === 'clue') { e.whys ||= {}; e.targets ||= []; }
  return g;
}
function boot(d) {
  const g = load(d?.G) || load(store.get('game')); if (g) G = g;
  if (d?.view === 'game' && load(d.G)) { view = 'game'; draft = d.draft || draft; marks = d.marks || []; acked = !!d.acked; go(); } else { if (d?.view === 'lineup') view = 'lineup'; render(); }
}
const hot = claude?.hot; hot?.snapshot?.(() => ({ G, view, draft, marks, acked }));
if (hot?.ready) hot.ready(boot); else boot(hot?.data);
}
