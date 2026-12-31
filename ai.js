// 两种大脑：内置（离线、即时，用精选线索库）与 Claude（能听懂任意线索）。二者都只接收角色视图，拿不到不该看的信息。
const AI = (() => {
  const node = typeof module !== 'undefined';
  const L = node ? require('./words.js') : Lex, T = node ? require('./themes.js').Themes : Themes, H = node ? require('./more.js').Heard : Heard, F = node ? require('./facts.js') : { TIES, WHYS }, R = node ? require('./rates.js').RATES : RATES, V = node ? require('./voice.js').VOICE : VOICE, { CASTBY: C, line: say } = node ? require('./cast.js') : { CASTBY, line };
  // 难度差在会不会想，不差在故意猜错：
  // 简单只用常识、只翻有把握的；标准会用有趣的梗、会补旧线索；困难会排除对方的词、按局势冒险、出题前推演更多遍
  // max 一条最多连几个；weak 允许连的最弱关联；sims 出题前替队友试猜几遍；noise 猜词时每个人联想的差异；
  // enemy/neutral/death 试猜时翻错的代价；stop 低于它就收手；bonus 高于它才多翻；foe 多看重对方线索；push 落后时多敢冒险
  const LEVEL = {
    easy:   { max: 3, weak: .7,  sims: 16, spyNoise: .8, noise: 1.5, enemy: 1.4, neutral: 1, death: 10, stop: .55, bonus: 9,  foe: 0,   push: 0,   prompt: '你是新手水平，只用生活常识，只选最有把握的。' },
    normal: { max: 3, weak: .7,  sims: 30, spyNoise: .5, noise: 1.45,  enemy: 1.7, neutral: 1.2, death: 14, stop: .34, bonus: .75, foe: .15, push: .4,  prompt: '你是熟练玩家。' },
    hard:   { max: 5, weak: .7,  sims: 50, spyNoise: .2, noise: .95, enemy: 2, neutral: 1.5, death: 18, stop: .34, bonus: .6, foe: .45, push: 1, prompt: '你是顶尖高手，会先推演再下手，会用对方的线索做排除，落后时敢冒险。' },
  };
  const style = id => C[id] || { taste: '', bold: 0, nerve: 0 };

  // ---------- 联想 ----------
  const memo = new Map();
  function assoc(clue) { // 线索 -> 每个词的关联度；完全不认识时返回 null
    if (!memo.has(clue)) { if (memo.size > 3000) memo.clear(); memo.set(clue, compute(clue)); }
    return memo.get(clue);
  }
  const ties = new Map(), whys = new Map(); // 说法 -> { 词: 关联度 }；概念 -> { 词: 理由 }
  for (const l of F.TIES.trim().split('\n')) { const i = l.indexOf(':'), w = l.slice(0, i); l.slice(i + 1).trim().split(',').forEach((t, k) => { if (!ties.has(t)) ties.set(t, new Map()); ties.get(t).set(w, k < 12 ? .95 : .7); }); }
  for (const l of F.WHYS.trim().split('\n')) {
    const i = l.indexOf(':'), c = L.byName.get(l.slice(0, i)), m = new Map(); if (!c) continue;
    for (const p of l.slice(i + 1).split(' ; ')) { const k = p.indexOf('='), w = p.slice(0, k).trim(), far = w[0] === '?', x = far ? w.slice(1) : w; m.set(x, p.slice(k + 1).trim()); if (far && c.w.has(x)) c.w.set(x, .35); }
    whys.set(c, m);
  }
  // 盲评分覆盖原来凭感觉写的强弱：3 马上想到，2 想一下能对上，1 牵强，0 对不上（后两档 AI 不会主动连）
  const rated = new Map(), fame = new Map(), GRADE = [1, .75, .4, .15];
  for (const l of R.trim().split('\n')) {
    const [head, ...g] = l.split('|'), [c, k] = head.split(' '), m = new Map(); g.forEach((ws, i) => ws && ws.split(' ').forEach(w => m.set(w, GRADE[i])));
    for (const src of [T.by.get(c), L.byName.get(c)]) if (src) for (const w of src.w.keys()) if (m.has(w)) src.w.set(w, m.get(w));
    for (const n of L.byName.get(c)?.names || [c]) { rated.set(n, m); fame.set(n, +k); } rated.set(c, m); fame.set(c, +k);
  }
  const voice = new Map(); // 队友猜的时候自己的说法：每对强关联一句，说清词和线索的关系，措辞和出题人的不一样
  for (const l of V.trim().split('\n')) { // 线索可以写成“甲/乙/丙|词=理由”，几种说法共用；先写的优先
    const i = l.indexOf('|'), m = l.slice(i + 1).split(' ; ').filter(Boolean).map(p => p.split('='));
    for (const c of l.slice(0, i).split('/')) for (const n of new Set([c, ...L.byName.get(c)?.names || []])) { const old = voice.get(n) || new Map(); for (const [w, y] of m) if (!old.has(w)) old.set(w, y); voice.set(n, old); }
  }
  const COMMON = '的一不了是大小人子儿头老上下中有在第个们之好多什么怎气机手天地出来会着';
  const chars = t => [...new Set(t)].filter(x => !COMMON.includes(x));
  const inside = (a, b) => a.length > 1 && b.length > 1 && (a.includes(b) || b.includes(a));
  let lines = null; // 所有说到某个词的句子：联想和理由
  const said = () => lines ||= [...[...ties].flatMap(([t, m]) => [...m.keys()].map(w => [t, w])), ...[...whys.values()].flatMap(m => [...m].map(([w, t]) => [t, w])), ...T.list.flatMap(t => [...t.why].map(([w, y]) => [t.clue + y, w]))];
  // 口语的说法收拢到词典里的说法：甜甜的→甜，好贵啊→贵，冷冰冰→冷，大热天→热
  function cores(clue) {
    const t = clue.replace(/^(?:好|很|太|真|超|最|特别|非常|有点|会|能|爱|要|正在|一个|一只)(?=.)/, '').replace(/(?:的东西|的人|的时候|的地方|的|了|啊|呀|哦|吧|着|东西)$/, ''), out = [clue.replace(/(?:的东西|的人|的时候|的地方|的|了|啊|呀)$/, ''), t];
    let m; for (const x of [...out]) { if (m = x.match(/^(.)\1$/)) out.push(m[1]); if (m = x.match(/^(.)\1(.)\2$/)) out.push(m[1] + m[2]); if (m = x.match(/^(.)(.)\2$/)) out.push(m[1] + m[2], m[2] + m[2], m[1], m[2]); if (m = x.match(/^(.)一\1$/)) out.push(m[1]); if (m = x.match(/^大(.)天$/)) out.push(m[1]); }
    return [...new Set(out)].filter(x => x && x !== clue);
  }
  function compute(clue) {
    const out = new Map(), add = (w, s) => { if (w !== clue) out.set(w, Math.max(out.get(w) || 0, s)); };
    const sources = [[H, 1], [new Map(T.list.map(t => [t.clue, t.w])), 1], [new Map([...L.byName].map(([n, c]) => [n, c.w])), 1], [ties, 1]];
    for (const [src, k] of sources) src.get(clue)?.forEach((v, w) => add(w, v * k));
    // 线索本身就是词库里的词：看它和谁常被一起提到
    if (L.links.has(clue)) {
      const sum = new Map(); for (const c of L.links.get(clue)) c.w.forEach((v, w) => sum.set(w, (sum.get(w) || 0) + v * c.w.get(clue))); sum.forEach((v, w) => add(w, Math.min(.9, v * .45)));
    }
    rated.get(clue)?.forEach((v, w) => { if (w !== clue) out.set(w, v); }); // 评过分的以评分为准
    const exact = out.size;
    for (const [src] of sources) for (const [name, m] of src) if (inside(name, clue)) { const q = .55 + .35 * Math.min(name.length, clue.length) / Math.max(name.length, clue.length); m.forEach((v, w) => { if (!rated.get(clue)?.has(w)) add(w, v * q); }); }
    for (const w of L.words) if (w !== clue && inside(w, clue)) assoc(w)?.forEach((v, x) => { if (!rated.get(clue)?.has(x)) add(x, v * .7); });
    if (exact || Math.max(0, ...out.values()) >= .6) return out;
    if (!exact) for (const c of cores(clue)) { const m = assoc(c); if (m && !m.vague) { m.forEach((v, w) => add(w, v * .97)); return out; } }
    // 整个词没听过：拆成字去联想，字对上越多越像；只算模糊印象，容易猜偏
    const cs = chars(clue), sum = new Map();
    for (const [src] of sources) for (const [name, m] of src) { const n = cs.filter(x => name.includes(x)).length; if (n) m.forEach((v, w) => { const s = v * n / cs.length * (.5 + .5 * n / Math.max(n, chars(name).length)); sum.set(w, (sum.get(w) || 0) + s * s); }); }
    const two = [...Array(clue.length - 1).keys()].map(i => clue.slice(i, i + 2)); // 两个字连着对上，比单字可靠得多
    for (const g of two) { const hit = new Map(); for (const [t, w] of said()) if (t.includes(g)) hit.set(w, 1); if (hit.size < 40) hit.forEach((_, w) => sum.set(w, (sum.get(w) || 0) + .8 / Math.sqrt(hit.size))); }
    sum.forEach((v, w) => add(w, Math.min(.72, Math.sqrt(v) * .62)));
    out.vague = true; return out.size ? out : null;
  }
  // 0 完全没听过，1 只有模糊印象，2 听得懂
  // 玩家的线索，桌上有没有一个词是队友对得上的
  const lands = (clue, words) => { const m = assoc(clue); return !!m && words.some(w => m.get(w) >= (m.vague ? .6 : .45)); };
  const knows = clue => { const m = assoc(clue); return !m ? 0 : m.vague ? 1 : 2; };
  const reason = (clue, w) => T.by.get(clue)?.why.get(w) || whys.get(L.byName.get(clue))?.get(w) || '';

  // ---------- 内置：出线索 ----------
  // likes 线索偏好：'' 综合，'活' 日常，'影' 影视，'典' 历史文化。不是人人都懂的，默认少出；选了那一类才放开
  const kindOf = t => t === '怪' || t === '直' ? '活' : t;
  const broad = name => [...rated.get(name)?.values() || []].filter(x => x === 1).length > 4; // “水果”“天气”这种分类词：干巴，还容易把别人的词也带上
  const liking = (name, taste, likes) => (likes ? kindOf(taste) === likes ? .7 : -.6 : 0) - (fame.get(name) < 3 && kindOf(taste) !== likes ? .9 : 0);
  // 往后看一步：这轮连走几个之后，剩下的词里还有多少个能和同伴连上。免得好连的拆光，后半局一轮只剩一个可说
  let mates = null;
  function paired(ws) {
    if (!mates) { mates = new Map(L.words.map(w => [w, new Set()])); for (const m of new Set(rated.values())) { const g = [...m].filter(x => x[1] >= .75).map(x => x[0]); for (const a of g) for (const b of g) if (a !== b) mates.get(a)?.add(b); } }
    return ws.filter(a => ws.some(b => mates.get(a)?.has(b))).length;
  }
  // must：玩家想连的词（灵感功能用），给了就只围着这些词想；返回按分数排好的若干条
  function rankClues(v, level, check, { who, recent = [], must, likes = '', hurry = 0, rnd = Math.random } = {}) {
    const P = LEVEL[level], S = style(who), seen = new Set(recent), out = [];
    const behind = Math.max(-2, Math.min(3, v.mine.length - v.theirs.length)) * .12 * P.push; // 落后就多连一个，领先就求稳
    const cands = T.list.filter(t => !v.board?.includes(t.clue)).map(t => [t.clue, t.taste]).concat(L.concepts.map(c => [c.names.find(x => !check(x)), '直']));
    // 玩家点亮了几个词求灵感：听得懂的说法也翻一遍，能多连一个是一个
    if (must?.length > 1) for (const [name, m] of H) if (!rated.has(name) && must.filter(w => m.get(w) >= 1).length > 1) cands.push([name, '直']);
    for (const [name, taste] of cands) {
      if (!name || check(name)) continue;
      const m = assoc(name), s = w => m.get(w) || 0, top = list => Math.max(0, ...list.map(s));
      const held = w => !!must?.includes(w), mine = v.mine.map(w => [w, s(w)]).filter(x => x[1] >= (must ? must.length > 1 && held(x[0]) ? .5 : .7 : hurry > 1 ? .4 : P.weak) && (must || reason(name, x[0]))).sort((a, b) => held(b[0]) - held(a[0]) || b[1] - a[1]).slice(0, P.max);
      if (!mine.length || must?.length && !held(mine[0][0])) continue;
      if (!must && mine[0][1] < .95) continue; // 至少有一个一听就懂的落脚点
      const te = top(v.theirs), tn = top(v.neutral), td = top(v.death), theme = taste !== '直';
      const flavour = (theme ? (level === 'easy' ? .5 : .8) + (taste === S.taste ? .5 : 0) : broad(name) ? -.5 : 0) + liking(name, taste, likes) - (seen.has(name) ? 1.5 : 0) + (rnd() - .5) * P.spyNoise;
      for (let n = 1; n <= mine.length; n++) {
        if (level === 'easy' && n > 1 && mine[n - 1][1] < (n > 2 ? .95 : .7)) break;
        const low = Math.min(...mine.slice(0, n).map(x => x[1])), risk = (t, k) => t >= low ? k * (.6 + t) : t * k * .4;
        const score = mine.slice(0, n).reduce((a, x) => a + x[1], 0) + (S.bold + behind + .2 + hurry) * (n - 1) - (n > 2 && low < .95 ? .35 : 0) + flavour - risk(te, P.enemy) - risk(tn, P.neutral) - td * P.death; // 致命词沾一点边也怕
        out.push({ score, flavour: flavour - (n > 2 && mine[n - 1][1] < .95 ? .35 : 0), w: name, // 宁可漂亮的二连，不硬凑三连
          n, targets: mine.slice(0, n).map(x => x[0]) });
      }
    }
    return out.sort((a, b) => b.score - a.score);
  }
  // 出题前先当一回普通队友：只看词面，把这条线索猜几遍。先被想到的要是别人的词，这条就得降分
  function rehearse(c, v, level, rnd) {
    const P = LEVEL[level], all = [...v.mine, ...v.theirs, ...v.neutral, ...v.death]; let sum = 0;
    for (let k = 0; k < P.sims; k++) for (const x of sense(c.w, all, .8, rnd, null, true).slice(0, c.n)) {
      if (v.mine.includes(x.w)) sum++; else { sum -= v.death.includes(x.w) ? P.death : v.theirs.includes(x.w) ? P.enemy : P.neutral; break; }
    }
    return sum / P.sims;
  }
  // 对方快赢了而自己还差得多：一轮一个是等死，得搏大的
  const rush = v => v.theirs.length <= 1 && v.mine.length > 1 ? 1.1 : v.theirs.length <= 2 && v.mine.length > 3 ? .5 : 0;
  // 以前点过、队友还没翻的词（v.hinted）少再点一遍：队友可能会自己补上，翻来覆去说同一组也没意思
  function localClue(v, level, check, opt = {}) {
    const P = LEVEL[level], S = style(opt.who), rnd = opt.rnd || Math.random, hurry = rush(v), all = rankClues(v, level, check, { ...opt, hurry }), names = [...new Set(all.map(c => c.w))].slice(0, 16);
    const best = all.filter(c => names.includes(c.w)).map(c => ({ ...c, real: rehearse(c, v, level, rnd) - (level === 'easy' ? 0 : c.targets.filter(w => v.hinted?.includes(w)).length * .3) })).map(c => ({ ...c, sc: c.real + c.flavour + (S.bold + .3 + Math.max(0, v.mine.length - v.theirs.length) * .1 * P.push + hurry) * (c.n - 1) - (v.mine.length > c.n + 1 ? (v.mine.length - c.n - paired(v.mine.filter(w => !c.targets.includes(w)))) * .12 : 0) })).sort((a, b) => b.sc - a.sc)[0];
    const give = c => ({ w: c.w, n: c.n, targets: c.targets, whys: Object.fromEntries(c.targets.map(t => [t, reason(c.w, t)]).filter(x => x[1])) });
    if (best && (best.real >= .6 || hurry > 1 && best.n > 1 && best.real > -.5)) return give(best);
    // 没有把握大的线索（比如只剩一个词，说“职业”会把别人的词也带上）：老老实实只连一个，在更多说法里挑最不容易误会的
    const one = [...rated].flatMap(([name, m]) => check(name) ? [] : v.mine.filter(w => m.get(w) >= .7 && reason(name, w)).map(w => ({ w: name, n: 1, targets: [w], top: m.get(w) >= .95 })));
    const plain = [...ties].filter(([name, m]) => !rated.has(name) && m.size < 4 && !check(name)).flatMap(([name, m]) => v.mine.filter(w => m.get(w) >= .95).map(w => ({ w: name, n: 1, targets: [w], top: true }))).sort(() => rnd() - .5).slice(0, 60);
    const safe = [...(best ? [{ ...best, top: true }] : []), ...[...one, ...plain].map(c => ({ ...c, real: rehearse(c, v, level, rnd) }))].sort((a, b) => b.top - a.top || b.real - a.real)[0]; // 一听就懂的优先，实在没有才用要想一下的
    if (safe) return give(safe);
    const any = L.concepts.map(c => c.names.find(x => !check(x))).find(Boolean) || ['随缘', '玄学', '冥冥', '嘿嘿', '哎呀'].find(x => !check(x));
    return { w: any, n: 1, targets: [], whys: {} };
  }
  // 发牌：多发几副，挑两队都有不少“一句连多个”的机会、又差不多公平的那副
  function rich(words, bad) {
    let best = []; const own = new Set(words);
    for (const t of T.list) { const hit = [...t.w].filter(([w, s]) => own.has(w) && s >= .6).map(x => x[0]); if (hit.length > 1 && !bad.some(w => t.w.has(w))) best.push(hit); }
    best.sort((a, b) => b.length - a.length); const used = new Set(); let sc = 0;
    for (const h of best) { const f = h.filter(w => !used.has(w)); if (f.length > 1) { sc += f.length; f.forEach(w => used.add(w)); } }
    return sc;
  }
  // 两队各埋几串三连，先手多半再多一串二连（要找的词多一个）；其中几串再混进一个“也沾边”的别人的词，才有取舍
  function plant(g, opt, rnd) {
    const banned = new Set(opt.avoid || []), used = new Set(), big = g.cards.length > 16, foe = g.first === 'red' ? 'blue' : 'red';
    const likes = opt.likes || '', pool = [...T.list.filter(t => fame.get(t.clue) > 2 || kindOf(t.taste) === likes).flatMap(t => Array(likes ? kindOf(t.taste) === likes ? 8 : 1 : 5).fill(t.w)), ...L.concepts.map(c => c.w)], bait = [...(rnd() < .35 ? ['death'] : []), ...(big ? [foe, g.first] : []), 'neutral', 'neutral'];
    const put = (w, o) => { const to = g.cards.find(c => c.o === o && !used.has(c.w)), at = g.cards.find(c => c.w === w); if (!to) return; if (at !== to) { if (at) at.w = to.w; to.w = w; } used.add(w); };
    const jobs = big ? [[3, g.first], [3, foe], [3, g.first], [3, foe], [2, foe], [2, g.first]] : [[3, g.first], [3, foe], ...(rnd() < .7 ? /* 自对弈各 2500 局调出来的：先手胜率约一半 */ [[2, g.first]] : [])];
    for (const [n, o] of jobs) for (let k = 0; k < 30; k++) {
      const m = [...pool[Math.floor(rnd() * pool.length)]].filter(([w]) => !used.has(w) && !banned.has(w)).sort(() => rnd() - .5), ws = m.filter(x => x[1] >= .7).slice(0, n).map(x => x[0]);
      if (ws.length < n || !ws.some(w => m.find(x => x[0] === w)[1] === 1) || g.cards.filter(c => c.o === o && !used.has(c.w)).length < n) continue;
      ws.forEach(w => put(w, o));
      const i = bait.findIndex(x => x !== o), x = m.find(([w, s]) => !ws.includes(w) && s >= .4 && s < (bait[i] === 'death' ? .7 : .95)); if (i >= 0 && x) put(x[0], bait.splice(i, 1)[0]);
      break;
    }
    const cs = [...new Set(g.cards.map(c => c.w).join(''))].length; g.clash = g.cards.map(c => c.w).join('').length - cs; // 撞字的牌面不要
    return g;
  }
  function deal(E, opt, tries = 12) {
    let best = null; const rnd = opt.rnd || Math.random;
    for (let i = 0; i < tries || best.clash && i < 80; i++) {
      const g = plant(E.newGame(opt), opt, rnd), of = o => g.cards.filter(c => c.o === o).map(c => c.w), r = of('red'), b = of('blue'), d = of('death');
      const x = rich(r, [...b, ...d]), y = rich(b, [...r, ...d]), s = Math.min(x, y, 5) - Math.abs(x - y) * .3 - g.clash * 9 + rnd(), clash = g.clash; delete g.clash;
      if (!best || s > best.s) best = { s, g, clash };
    }
    return best.g;
  }
  // 灵感：给三条不同的。点亮了词就围着它们想，也会顺手带上能一起连的别的词
  function ideas(v, check, must, recent, likes) {
    const out = [], got = c => must?.length ? c.targets.filter(t => must.includes(t)).length : 0;
    const all = rankClues(v, 'normal', check, { must: must || [], recent, likes, hurry: rush(v) }).filter(c => c.score > -.6).sort((a, b) => got(b) - got(a) || (rush(v) ? b.n - a.n : 0) || b.score + b.n - a.score - a.n);
    for (const c of all.slice(0, 60)) {
      if (rehearse(c, v, 'normal', Math.random) < (must?.length || rush(v) > 1 ? -.6 : .3)) continue; // 队友多半会先翻到别人的词，就不推荐
      if (out.some(x => x.w.includes(c.w) || c.w.includes(x.w) || x.m === assoc(c.w))) continue;
      out.push({ ...c, m: assoc(c.w), whys: Object.fromEntries(c.targets.map(t => [t, reason(c.w, t) || voice.get(c.w)?.get(t) || ''])) }); if (out.length === 3) break;
    }
    return out.map(({ m, ...c }) => ({ ...c, lost: (must || []).filter(w => !c.targets.includes(w)) }));
  }

  // ---------- 内置：猜词与讨论 ----------
  // 两个词有多“一路”：看它们被一起提到的说法、概念、梗有多少，越冷门的共同点越算数
  const vec = new Map();
  function build() {
    const df = new Map(), put = (w, k, v) => { if (!vec.has(w)) vec.set(w, new Map()); if (!vec.get(w).has(k)) df.set(k, (df.get(k) || 0) + 1); vec.get(w).set(k, Math.max(v, vec.get(w).get(k) || 0)); };
    for (const [t, m] of ties) m.forEach((v, w) => { put(w, t, v); for (let i = 0; t.length > 2 && i + 2 <= t.length; i++) put(w, t.slice(i, i + 2), v * .5); });
    L.concepts.forEach((c, i) => c.w.forEach((v, w) => put(w, '#' + i, v * 1.3))); T.list.forEach((t, i) => t.w.forEach((v, w) => put(w, '@' + i, v)));
    [...new Set(H.values())].forEach((m, i) => m.forEach((v, w) => put(w, '$' + i, v)));
    for (const m of vec.values()) { let n = 0; for (const [k, v] of m) { const x = df.get(k) < 2 ? 0 : v * Math.log(250 / df.get(k)); if (x) { m.set(k, x); n += x * x; } else m.delete(k); } n = Math.sqrt(n) || 1; for (const [k, v] of m) m.set(k, v / n); }
  }
  const alike = new Map();
  function sim(a, b) { // 0 到 1，常见的一路货在 .3 上下
    if (!vec.size) build(); const key = a < b ? a + b : b + a; if (alike.has(key)) return alike.get(key);
    let x = 0; const p = vec.get(a), q = vec.get(b); if (p && q) for (const [k, v] of p) x += v * (q.get(k) || 0); alike.set(key, x); return x;
  }
  // 沾亲带故：和线索最该连的那些词是一路的，容易顺着想到。返回 { 词: [分, 从哪个词想到的] }
  const kins = new Map();
  function kin(clue) {
    if (kins.has(clue)) return kins.get(clue); if (kins.size > 1500) kins.clear();
    const m = assoc(clue), out = new Map(); kins.set(clue, out); if (!m) return out;
    const top = Math.max(...m.values()), heads = [...m].filter(x => x[1] >= Math.min(.75, top * .8)).slice(0, 14);
    for (const w of L.words) { const r = heads.filter(h => h[0] !== w).map(([h, v]) => [sim(h, w) * v, h]).sort((a, b) => b[0] - a[0]); if (r.length) { const v = Math.min(.6, (r[0][0] * 1.2 + (r[1]?.[0] || 0) * .8 + (r[2]?.[0] || 0) * .5)); if (v > .15) out.set(w, [v, r[0][1]]); } }
    return out;
  }
  // 猜词方眼里的把握：真关联为主，想歪为辅；完全不沾边的词几乎不会被选中
  // 分歧主要出在模棱两可的词上；一听就想到的，人人差不多
  // 没那么有名的线索，猜的人心里更没底；正好是自己喜欢的那一类就好些
  function sense(clue, words, noise, rnd, who, wide) { // wide：线索方试猜用，把队友想得更飘一点，别低估误会
    const m = assoc(clue) || new Map(), k = kin(clue), taste = T.by.get(clue)?.taste; if (fame.get(clue) < 3) noise *= 1.25; if (taste && who?.length && who.some(id => style(id).taste === taste)) noise *= .85;
    // 一眼就懂的总排在前头，再犹豫也不会绕开它
    return words.map(w => { const raw = m.get(w) || 0, near = k.get(w), base = Math.max(raw, near?.[0] || 0);
      return { w, raw, via: raw < .4 && near ? near[1] : '', s: wide ? base + (rnd() - .5) * noise * (base > .9 ? .5 : .25 + Math.min(.75, base * 1.7)) : base > .9 ? base + (rnd() - .5) * noise * .2 : Math.min(.9 + rnd() * .08, base + (rnd() - .5) * noise * (base < .3 ? .2 : raw < .3 ? .45 : .25 + Math.min(.75, base * 1.7))) }; }).sort((x, y) => y.s - x.s);
  }
  // 玩家出的线索没有现成理由：从这个词的所有理由里，挑一条话题最接近线索的来说
  // 队友商量时也用它：说的是自己的联想，不会一字不差念出出题人的理由
  function gloss(clue, w) {
    for (const c of [clue, ...cores(clue)]) { const own = voice.get(c)?.get(w); if (own) return own; }
    // 评分低的词，现成理由多半在说反话，不拿来用
    const y = reason(clue, w), m = assoc(clue); if (!m || rated.has(clue) && (m.get(w) || 0) < .7) return ''; let best = null;
    const near = members => { let s = 0; for (const [x, v] of members) if (x !== w) s += v * (m.get(x) || 0); return s / Math.sqrt(members.size); };
    for (const [c, ys] of whys) if (ys.has(w) && ys.get(w) !== y) { const s = near(c.w) + (c.names.some(n => inside(n, clue)) ? 1 : 0); if (!best || s > best.s) best = { s, y: ys.get(w) }; }
    for (const t of T.list) if (t.why.has(w) && t.why.get(w) !== y) { const s = near(t.w) - .4 + (inside(t.clue, clue) ? 1.4 : 0); // 梗的理由离了原话题常常不通，要更像才用
      if (!best || s > best.s) best = { s, y: t.why.get(w) }; }
    return best && best.s > .8 && /* 不够贴题就不说，免得理由和线索对不上 */ (m.get(w) || 0) >= .3 ? best.y : '';
  }
  // 第二个人也有自己的判断：不服最后那个词就当场提一个，说服了就换。争对争错都可能
  const YIELD = { easy: .45, normal: .6, hard: .8 };
  function localGuess(v, level, who = [], rnd = Math.random, focus = 1) { // focus < 1：更专心，真人出线索时用
    const P = LEVEL[level], noise = P.noise * focus, [a, b = a] = who, nerve = (style(a).nerve + style(b).nerve) / 2, picks = [];
    // 对方线索还没找齐的词，多半是对方的；落后或对方只差一个时放开胆子，领先就求稳
    const foes = P.foe ? theirsLeft(v) : [], guard = w => P.foe * Math.max(0, ...foes.map(r => (assoc(r.w)?.get(w) || 0) - .5));
    const sc = sense(v.clue.w, v.words, noise, rnd, who).map(x => ({ ...x, s: x.s - guard(x.w) })).sort((x, y) => y.s - x.s);
    const last = v.theirLeft <= 2 && v.left - Math.max(0, v.clue.n - v.hits) === 1 || v.theirLeft <= 1 && v.left > 1, dare = last ? .3 : P.push * (v.theirLeft <= 1 ? .2 : Math.max(-.06, Math.min(.12, (v.left - v.theirLeft) * .03)));
    const zero = v.clue.n === 0, all = v.clue.n === 99, need = zero ? 0 : all ? Math.max(v.picks ? 0 : 1, Math.min(5, sc.filter(x => x.s >= .7).length)) : Math.max(0, v.clue.n - v.hits), floor = (focus < 1 ? Math.min(.24, P.stop) : P.stop) - nerve * .4 - dare, must = v.theirLeft <= 1 && !zero && !all && v.left <= need + 1, lost = x => !must && x.s < floor; // must：对方下一轮就赢，这轮还够得着，停手等于认输
    const told = new Set(), why = x => { const y = gloss(v.clue.w, x.w); if (y || !x.via || told.has(x.via)) return y; told.add(x.via); return [`想到「${x.via}」就拐到它了`, `和「${x.via}」是一路的`, `从「${x.via}」顺过来的`][Math.floor(rnd() * 3)]; };
    let fight = null;
    for (const x of sc.slice(0, need)) { if (lost(x) && (picks.length || v.picks)) break; picks.push({ w: x.w, why: why(x), wild: x.s < .3 && x.raw < .45 || x.raw < .2 && !x.via, bet: must && picks.length + v.picks > 0 && x.s < floor }); }
    if (a !== b && !zero && !all && picks.length && !picks.some(p => p.wild)) {
      const mind = new Map(sense(v.clue.w, v.words, noise, rnd, [b]).map(x => [x.w, x.s - guard(x.w)])), out = picks.at(-1), x = sc.filter(y => y.raw >= .35 && !picks.some(p => p.w === y.w)).sort((y, z) => mind.get(z.w) - mind.get(y.w))[0];
      if (x && mind.get(x.w) > mind.get(out.w) + .12) { fight = { from: out.w, to: x.w, won: rnd() < YIELD[level] - style(a).nerve * .5 }; if (fight.won) picks[picks.length - 1] = { w: x.w, why: why(x), wild: false }; }
    }
    if (zero || all) { // 数量是 0：跟它沾边的都别碰，去补旧线索；不限：先猜这条，再把旧线索一起补上
      const no = w => zero && (assoc(v.clue.w)?.get(w) || 0) >= .4;
      for (const r of owed(v)) for (const x of sense(r.w, v.words, noise, rnd, who).filter(x => x.raw >= .6 && !no(x.w) && x.s - guard(x.w) >= .6 && !picks.some(p => p.w === x.w)).slice(0, r.left)) picks.push({ w: x.w, why: `之前「${r.w}」漏的` });
      if (!picks.length && !v.picks) { const x = [...sc].sort((a, b) => a.raw + guard(a.w) - b.raw - guard(b.w))[0]; picks.push({ w: x.w, why: zero ? `跟「${v.clue.w}」最不沾边` : '', wild: true }); }
    } else if (picks.length === need && !picks.some(p => p.wild)) { // 线索用完：回头补以前没找齐的
      let best = null; const bar = last ? .36 : P.bonus - nerve - dare;
      if (last) for (const x of sc) if (x.raw >= .4 && !picks.some(p => p.w === x.w) && (!best || x.s > best.s)) best = { w: x.w, s: x.s, why: why(x) || (v.theirLeft < 2 ? '对方只差一个，搏一把' : '翻中就赢，搏一把') };
      for (const r of owed(v)) for (const x of sense(r.w, v.words.filter(w => !picks.some(p => p.w === w) && w !== fight?.to), noise, rnd, who).slice(0, 1)) if (x.raw && x.s - guard(x.w) >= bar && (!best || x.s > best.s)) best = { w: x.w, s: x.s, why: `之前「${r.w}」漏的` };
      if (best) picks.push({ w: best.w, why: best.why });
    }
    // 一点头绪都没有：与其乱翻，不如先补自己人旧线索里漏掉的；另一个人也得搭句话
    if (picks[0]?.wild && !zero) { let best = null; for (const r of owed(v)) for (const x of sense(r.w, v.words, noise, rnd, who).slice(0, 2)) if (x.raw >= .6 && (!best || x.s > best.s)) best = { w: x.w, s: x.s, why: `这条没听懂，先补之前「${r.w}」漏的` }; picks.length = 0; const x = best || sc.find(y => !foes.some(r => (assoc(r.w)?.get(y.w) || 0) >= .6)) || sc[0]; picks.push({ w: x.w, why: best?.why || '', wild: !best }); if (must) for (const y of sc) if (picks.length < need && !picks.some(p => p.w === y.w)) picks.push({ w: y.w, why: why(y), bet: true }); }
    // 商量：甲先说，乙补充或提出另一个想法，甲再拍板
    const talk = [], put = (id, kind, x) => { const t = say(id, kind, { w: x.w }, rnd); if (t) talk.push({ who: id, text: t + (x.why ? x.why + '。' : '') }); };
    const alt = !fight && !picks[0]?.wild && sc.find(x => !picks.some(p => p.w === x.w) && (x.raw >= .35 || x.via && x.s > .25));
    if (fight?.won) { // 原来想翻的先说出来，再被劝住
      const k = need && picks.findIndex(p => p.w === fight.to), was = { w: fight.from, why: gloss(v.clue.w, fight.from) }, now = picks[k];
      if (k === 0) put(a, 'first', was); else { put(a, 'first', picks[0]); if (k === 2) put(b, 'more', picks[1]); put(a, 'more', was); }
      put(b, 'swap', now); put(a, 'yield', { w: now.w });
    }
    else if (picks[0]) put(a, picks[0].wild ? 'wild' : 'first', picks[0]);
    if (picks[0]?.wild && a !== b && !zero) put(b, 'lost', picks[0]);
    const rest = fight?.won ? picks.slice(picks.findIndex(p => p.w === fight.to) + 1) : picks.slice(1); // 补漏的那个也要说
    rest.forEach((p, i) => put(fight || i % 2 ? a : b, p.bet ? 'gamble' : 'more', p));
    if (fight && !fight.won) { put(b, 'swap', { w: fight.to, why: gloss(v.clue.w, fight.to) }); put(a, 'hold', { w: fight.from }); }
    if (alt && picks.length < 3 && !zero) { // 差不多像的，说出为什么像、再决定要不要；明显弱一截的一句带过
      const near = picks.length && alt.s > (sc.find(x => x.w === picks.at(-1).w)?.s || 0) - .2; put(b, near || alt.raw >= .7 ? 'maybe' : 'doubt', { w: alt.w, why: near ? why(alt) : '' }); if (a !== b) put(a, 'nod', { w: alt.w }); }
    else if (!fight && picks.length === 1 && !picks[0].wild && a !== b && rnd() < .6) put(b, 'yes', { w: picks[0].w });
    const quit = picks.length < need; // 没猜满就收手，说一句为什么
    return { talk, picks: picks.map(({ w, why }, i) => ({ w, why, by: fight?.won && w === fight.to ? b : fight ? a : i % 2 ? b : a })), quit: quit ? say(b, 'stop', {}, rnd) : '' };
  }
  // 以前没找齐的线索，还差几个。只用公开信息推：后来翻出的己方词，跟哪条旧线索最搭就算补上了哪条；
  // 拿不准时 sure 为 false，界面就不报具体个数
  // 严格规则下罚对方时盖哪张：挑自己最难用线索连上的那个
  const coverPick = v => { const n = w => [...rated.values()].filter(m => m.get(w) >= .75).length; return [...v.mine].sort((a, b) => n(a) - n(b))[0]; };
  const owed = v => ledger(v, true), theirsLeft = v => ledger(v, false);
  function ledger(v, mine) {
    const rs = [], fit = (r, w) => assoc(r.w)?.get(w) || 0;
    const fill = (w, bonus) => {
      const open = rs.filter(r => r.left > 0); if (!open.length) return;
      const best = open.map(r => [fit(r, w), r]).reverse().sort((a, b) => b[0] - a[0])[0]; // 一样搭就算最近那条
      if (bonus || best[0] >= .6) { best[1].left--; if (best[0] < .6) open.forEach(r => { r.sure = false; }); } else if (best[0] >= .3) best[1].sure = false;
    };
    for (const r of [...v.past, { picks: v.now || [] }]) { for (const p of r.picks) if (mine ? p.own : p.foe) fill(p.w, p.bonus && r.mine === mine); if (!!r.mine === mine && r.w && r.n > 0 && r.n < 99) rs.push({ w: r.w, n: r.n, left: r.n - r.hits, sure: true }); }
    return rs.filter(r => r.left > 0);
  }
  function localAsk(v, level, who, word, rnd = Math.random) { // 玩家问队友：整体想法，或某个词行不行
    if (v.clue.n === 0 && !owed(v).length) return `「${v.clue.w}」这一路的都别碰，挑个最不沾边的。`;
    if (v.hits >= v.clue.n) { // 只剩多翻的一次：只谈以前漏的，没漏就劝收手
      const got = owed(v).map(r => ({ r, x: sense(r.w, v.words, .2, rnd).find(x => (!word || x.w === word) && x.raw >= .4) })).filter(y => y.x).sort((a, b) => b.x.s - a.x.s)[0];
      if (!got && v.theirLeft <= 1) { // 对方下一轮就赢：收手等于认输，劝玩家赌，自己也挑一个
        const x = sense(v.clue.w, v.words, 1.2, rnd).find(y => !word || y.w === word); return say(who, 'gamble', { w: x.w }, rnd);
      }
      if (!got) { const end = say(who, v.past.some(r => r.mine && r.n > r.hits) ? 'done' : 'stop', {}, rnd); return word ? say(who, 'no', { w: word }, rnd) + end : end; }
      return `${say(who, word ? 'yes' : 'first', { w: got.x.w }, rnd)}之前「${got.r.w}」漏的${reason(got.r.w, got.x.w) ? '，' + reason(got.r.w, got.x.w) : ''}。`;
    }
    const sc = sense(v.clue.w, v.words, 1.7, rnd), full = (kind, x) => { const y = gloss(v.clue.w, x.w) || (x.via ? `我是从「${x.via}」想过去的` : ''); return say(who, kind, { w: x.w }, rnd) + (y ? y + '。' : ''); };
    // 够格的词比要找的多：老实说拿不准，把几个都摆出来，不替玩家拍板
    const need = v.clue.n - v.hits, fits = v.words.filter(w => (assoc(v.clue.w)?.get(w) || 0) >= .7), rival = fits.length > need;
    if (word) { const x = sc.find(y => y.w === word); if (x.raw >= .7 && rival) return full('maybe', x) + `可${fits.filter(w => w !== word).slice(0, 2).map(w => `「${w}」`).join('')}也像。`; return x.s >= .75 ? full('yes', x) : x.s >= .3 ? full('maybe', x) : say(who, 'no', { w: word }, rnd); }
    if (rival && need < 3) return say(who, 'torn', { w: fits.sort(() => rnd() - .5).slice(0, 3).map(w => `「${w}」`).join('') }, rnd);
    // 只敢说一个；第二个想法点到为止，对不对让玩家自己判断
    const [a, b] = sc; if (a.s < .3) return full('wild', a);
    return full(a.raw >= .7 ? 'first' : 'maybe', a) + (need > 1 && b && b.s > .2 && rnd() < .6 ? say(who, b.raw >= .7 ? 'maybe' : 'doubt', { w: b.w }, rnd) : '');
  }

  // ---------- Claude ----------
  const RULES = '桌游：两队各有目标词。线索方给「一个词 + 数量」，猜词方据此翻词；翻到对方词或中立词本轮结束，翻到致命词直接输。';
  const list = a => a.length ? a.join('、') : '（无）', persona = id => C[id] ? `${C[id].n}（${C[id].tag}：${C[id].v}）` : '普通玩家';
  const SPY = { easy: '每条只连 1 到 2 个词，选直白的关联。', normal: '每条连 2 到 3 个词，避开致命词和对方的词。', hard: '尽量连 3 个以上；逐个排查致命词、对方词、中立词，队友有可能先选中它们的线索一律不要。' };
  const LIKES = { 活: '日常生活', 影: '影视动漫', 典: '历史文化' };
  function cluePrompt(v, level, who, rejected = [], likes = '') {
    return `${RULES}
你是线索方，角色是${persona(who)}。${LEVEL[level].prompt}${SPY[level]}
己方词：${list(v.mine)}
对方词（避开）：${list(v.theirs)}
中立词（避开）：${list(v.neutral)}
致命词（绝对避开）：${list(v.death)}
已用过的线索（不能重复）：${list(v.used)}
想 4 条互不相同的线索。好线索的标准：队友一听会心一笑，又能马上对上词。多用大家都熟的影视、典故、生活场景、吐槽，例如用「泰坦尼克」连冰川、船长、钢琴；少用“自然”“物品”这种分类词。冷门知识不要，硬拗的不要；每个目标词都要听到线索就能想到，漂亮地连两个好过硬凑三个。先想想普通人第一个会想到场上的哪个词，如果是别人的词就换一条。${LIKES[likes] ? `\n玩家喜欢「${LIKES[likes]}」类的线索，尽量往这上面靠。` : ''}
硬性规则：线索是 1 到 8 个字的一个词，不带标点；不能含有上面任何一个词里的任何一个汉字；不能用谐音、字形、拆字。${rejected.length ? '\n这些已被判违规，别再用：' + rejected.join('；') : ''}
只输出 JSON：{"options":[{"clue":"线索","targets":["己方词"],"whys":{"己方词":"12 字以内，俏皮地说明为什么"},"fun":1到5}]}`;
  }
  const trialPrompt = (words, clues) => `${RULES}
你是普通中国玩家，扮演猜词方，只看得到词面，不知道归属。
场上的词：${words.join('、')}
下面几条线索互不相干，分别凭直觉选词，按把握从高到低排，数量照线索给的来：
${clues.map((c, i) => `${i + 1}. ${c.w}，${c.n} 个`).join('\n')}
只输出 JSON：{"answers":[["词","词"],["词"]]}，顺序和线索一致。`;
  function guessPrompt(v, level, who) {
    const past = v.past.map(r => `${r.mine ? '己方' : '对方'}「${r.w}」${r.n}：${r.picks.filter(p => !p.cover).map(p => p.w + (p.hit ? '（中）' : '（错）')).join('、') || '没有翻词'}`).join('\n') || '（无）';
    return `${RULES}
两位猜词方正在商量：甲是${persona(who[0])}，乙是${persona(who[1] || who[0])}。他们只看得到词面，不知道归属。${LEVEL[level].prompt}
未翻开的词：${v.words.join('、')}
以往各轮：
${past}
这轮线索：「${v.clue.w}」，数量 ${v.clue.n === 99 ? '不限' : v.clue.n}${v.clue.n === 0 ? '（意思是己方词都和它无关，可以翻任意多个别的词）' : ''}，本轮已猜中 ${v.hits} 个。己方还剩 ${v.left} 个，对方还剩 ${v.theirLeft} 个。
先写 2 到 4 句商量，甲乙轮流，每句 25 字以内，像朋友打牌时说话，带上各自性格；可以接梗、抬杠、怀疑，但要说到具体的词。提到场上的词就用「」括起来。
再给出最终要翻的词，按把握从高到低，最多 ${Math.min(8, v.clue.n === 0 ? 5 : Math.max(0, v.clue.n - v.hits) + 1)} 个；最后那个是额外机会，只用来补以前线索遗留的词，没有就别给。${v.picks ? '没把握可以给空数组。' : '至少给 1 个。'}
只输出 JSON：{"talk":[{"who":"甲","say":"……"}],"picks":[{"word":"未翻开的词","why":"12 字以内"}]}`;
  }
  const askPrompt = (v, level, who, word) => `${RULES}
你是猜词方队友，角色是${persona(who)}。${LEVEL[level].prompt}你只看得到词面，不知道归属。
未翻开的词：${v.words.join('、')}
线索：「${v.clue.w}」，数量 ${v.clue.n}，已猜中 ${v.hits} 个。${v.hits >= v.clue.n ? `\n这条已经猜满，只剩一次额外机会，只该用来补以前漏的：${owed(v).map(r => `「${r.w}」还差 ${r.left} 个`).join('，') || '没有漏的，应该劝队友收手'}。` : ''}
${word ? `队友问你：「${word}」行不行？给出态度和理由。` : '队友问你怎么看。说出你最有把握的一个词和理由。'}
一到两句，40 字以内，带上性格，像朋友打牌时说话。只输出这句话。`;
  const text = (x, n) => typeof x === 'string' ? x.replace(/\s+/g, ' ').trim().slice(0, n) : '', arr = x => Array.isArray(x) ? x : [];

  // 有自家后端时只交局面，由后端拼提示词；在 Claude 里打开时直接交提示词
  const PROMPT = { clue: cluePrompt, trial: trialPrompt, guess: guessPrompt, ask: askPrompt };
  const send = (ask, kind, ...args) => ask.remote?.() ? ask.post(kind, args) : ask[kind === 'ask' ? 'text' : 'json'](PROMPT[kind](...args));

  async function claudeClue(ask, v, level, check, { who, recent = [], likes = '' } = {}) {
    const rejected = [];
    for (let k = 0; k < 2; k++) {
      const r = await send(ask, 'clue', { ...v, used: v.used.concat(recent) }, level, who, rejected, likes), opts = [];
      for (const o of arr(r?.options)) {
        const w = text(o?.clue, 20), bad = check(w), targets = [...new Set(arr(o?.targets))].filter(t => v.mine.includes(t));
        if (bad) { if (w) rejected.push(bad); continue; }
        if (targets.length && !opts.some(x => x.w === w)) opts.push({ w, n: targets.length, targets, fun: Math.min(5, Math.max(1, +o.fun || 3)), whys: Object.fromEntries(targets.map(t => [t, text(o.whys?.[t], 30)])) });
      }
      if (!opts.length) continue;
      if (level === 'easy' || opts.length === 1) return opts[0];
      // 找一位只看得到词面的“模拟队友”先猜一遍，挑真的能被猜中的那条，有趣程度用来分高下
      let ans = []; try { ans = arr((await send(ask, 'trial', [...v.mine, ...v.theirs, ...v.neutral, ...v.death].sort(), opts))?.answers); } catch (e) { if (e?.code) throw e; }
      opts.forEach((o, i) => { let hit = 0, bad = 0; for (const w of arr(ans[i]).slice(0, o.n)) { if (v.mine.includes(w)) hit++; else { bad = v.death.includes(w) ? 4 : v.theirs.includes(w) ? 1 : .5; break; } } o.score = hit - bad + o.fun * .18; });
      return opts.sort((a, b) => b.score - a.score)[0];
    }
    return null; // 两次都没有合法线索，交给调用方改用内置
  }
  async function claudeGuess(ask, v, level, who) {
    const r = await send(ask, 'guess', v, level, who), seen = new Set(), picks = [];
    for (const p of arr(r?.picks)) { const w = text(p?.word, 20); if (v.words.includes(w) && !seen.has(w)) { seen.add(w); picks.push({ w, why: text(p.why, 30) }); } }
    if (!picks.length && !v.picks) throw { code: 'bad_answer' };
    const talk = arr(r?.talk).slice(0, 4).map((t, i) => ({ who: who[/乙/.test(String(t?.who)) ? 1 : /甲/.test(String(t?.who)) ? 0 : i % 2] || who[0], text: text(t?.say, 60) })).filter(t => t.text);
    for (const p of picks) p.by = talk.find(t => t.text.includes(p.w))?.who; // 谁先提的，翻错了算谁的
    return { talk, picks: picks.slice(0, v.clue.n === 0 ? 5 : Math.max(0, v.clue.n - v.hits) + 1) };
  }
  const claudeAsk = async (ask, v, level, who, word) => text(await send(ask, 'ask', v, level, who, word), 90) || '……我也说不好。';

  return { LEVEL, deal, assoc, knows, lands, reason, rankClues, localClue, ideas, localGuess, localAsk, claudeClue, claudeGuess, claudeAsk, cluePrompt, guessPrompt, trialPrompt, askPrompt, owed, coverPick };
})();
if (typeof module !== 'undefined') module.exports = AI;
