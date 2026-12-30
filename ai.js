// 两种大脑：内置（离线、即时，用精选线索库）与 Claude（能听懂任意线索）。二者都只接收角色视图，拿不到不该看的信息。
const AI = (() => {
  const node = typeof module !== 'undefined';
  const L = node ? require('./words.js') : Lex, T = node ? require('./themes.js').Themes : Themes, H = node ? require('./more.js').Heard : Heard, F = node ? require('./facts.js') : { TIES, WHYS }, { CASTBY: C, line: say } = node ? require('./cast.js') : { CASTBY, line };
  // max 一条线索最多连几个；noise 猜词时的走神程度；enemy/neutral/death 出线索时对各类词的警惕
  const LEVEL = {
    easy:   { max: 2, spyNoise: .9, noise: 1.22, enemy: .5, neutral: .15, death: 3, stop: .35, bonus: 9,  prompt: '你是新手水平，凭第一直觉。' },
    normal: { max: 3, spyNoise: .5, noise: .95,  enemy: .8, neutral: .4,  death: 5,   stop: .42, bonus: .9, prompt: '你是熟练玩家。' },
    hard:   { max: 5, spyNoise: .2, noise: .66, enemy: .9, neutral: .6,  death: 7,   stop: .42, bonus: .6, prompt: '你是顶尖高手，会先推演再下手。' },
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
  const COMMON = '的一不了是大小人子儿头老上下中有在第个们之好多什么怎气机手天地出来会着';
  const chars = t => [...new Set(t)].filter(x => !COMMON.includes(x));
  const inside = (a, b) => a.length > 1 && b.length > 1 && (a.includes(b) || b.includes(a));
  let lines = null; // 所有说到某个词的句子：联想和理由
  const said = () => lines ||= [...[...ties].flatMap(([t, m]) => [...m.keys()].map(w => [t, w])), ...[...whys.values()].flatMap(m => [...m].map(([w, t]) => [t, w])), ...T.list.flatMap(t => [...t.why].map(([w, y]) => [t.clue + y, w]))];
  function compute(clue) {
    const out = new Map(), add = (w, s) => { if (w !== clue) out.set(w, Math.max(out.get(w) || 0, s)); };
    const sources = [[H, 1], [new Map(T.list.map(t => [t.clue, t.w])), 1], [new Map([...L.byName].map(([n, c]) => [n, c.w])), 1], [ties, 1]];
    for (const [src, k] of sources) src.get(clue)?.forEach((v, w) => add(w, v * k));
    // 线索本身就是词库里的词：看它和谁常被一起提到
    if (L.links.has(clue)) {
      const sum = new Map(); for (const c of L.links.get(clue)) c.w.forEach((v, w) => sum.set(w, (sum.get(w) || 0) + v * c.w.get(clue))); sum.forEach((v, w) => add(w, Math.min(.9, v * .45)));
    }
    const exact = out.size;
    for (const [src] of sources) for (const [name, m] of src) if (inside(name, clue)) { const q = .55 + .35 * Math.min(name.length, clue.length) / Math.max(name.length, clue.length); m.forEach((v, w) => add(w, v * q)); }
    for (const w of L.words) if (w !== clue && inside(w, clue)) assoc(w)?.forEach((v, x) => add(x, v * .7));
    if (exact || Math.max(0, ...out.values()) >= .6) return out;
    // 整个词没听过：拆成字去联想，字对上越多越像；只算模糊印象，容易猜偏
    const cs = chars(clue), sum = new Map();
    for (const [src] of sources) for (const [name, m] of src) { const n = cs.filter(x => name.includes(x)).length; if (n) m.forEach((v, w) => { const s = v * n / cs.length * (.5 + .5 * n / Math.max(n, chars(name).length)); sum.set(w, (sum.get(w) || 0) + s * s); }); }
    const two = [...Array(clue.length - 1).keys()].map(i => clue.slice(i, i + 2)); // 两个字连着对上，比单字可靠得多
    for (const g of two) { const hit = new Map(); for (const [t, w] of said()) if (t.includes(g)) hit.set(w, 1); if (hit.size < 40) hit.forEach((_, w) => sum.set(w, (sum.get(w) || 0) + .8 / Math.sqrt(hit.size))); }
    sum.forEach((v, w) => add(w, Math.min(.72, Math.sqrt(v) * .62)));
    out.vague = true; return out.size ? out : null;
  }
  // 0 完全没听过，1 只有模糊印象，2 听得懂
  const knows = clue => { const m = assoc(clue); return !m ? 0 : m.vague ? 1 : 2; };
  const reason = (clue, w) => T.by.get(clue)?.why.get(w) || whys.get(L.byName.get(clue))?.get(w) || '';

  // ---------- 内置：出线索 ----------
  // must：玩家想连的词（灵感功能用），给了就只围着这些词想；返回按分数排好的若干条
  function rankClues(v, level, check, { who, recent = [], must, rnd = Math.random } = {}) {
    const P = LEVEL[level], S = style(who), seen = new Set(recent), out = [];
    const cands = T.list.filter(t => !v.board?.includes(t.clue)).map(t => [t.clue, t.taste]).concat(L.concepts.map(c => [c.names.find(x => !check(x)), '直']));
    for (const [name, taste] of cands) {
      if (!name || check(name)) continue;
      const m = assoc(name), s = w => m.get(w) || 0, top = list => Math.max(0, ...list.map(s));
      const held = w => !!must?.includes(w), mine = v.mine.map(w => [w, s(w)]).filter(x => x[1] >= .45 && reason(name, x[0])).sort((a, b) => held(b[0]) - held(a[0]) || b[1] - a[1]).slice(0, P.max);
      if (!mine.length || must?.length && !held(mine[0][0])) continue;
      const te = top(v.theirs), tn = top(v.neutral), td = top(v.death), theme = taste !== '直';
      const flavour = (theme ? .35 + (taste === S.taste ? .3 : 0) : 0) - (seen.has(name) ? 1.5 : 0) + (rnd() - .5) * P.spyNoise;
      for (let n = 1; n <= mine.length; n++) {
        const low = mine[n - 1][1], risk = (t, k) => t ? k * (t >= low ? t : t * .35) : 0;
        const score = mine.slice(0, n).reduce((a, x) => a + .4 + .6 * x[1], 0) + (S.bold + .35) * (n - 1) + flavour - risk(te, P.enemy) - risk(tn, P.neutral) - td * P.death; // 致命词沾一点边也怕
        out.push({ score, w: name, n, targets: mine.slice(0, n).map(x => x[0]) });
      }
    }
    return out.sort((a, b) => b.score - a.score);
  }
  function localClue(v, level, check, opt = {}) {
    const best = rankClues(v, level, check, opt)[0];
    if (best) return { w: best.w, n: best.n, targets: best.targets, whys: Object.fromEntries(best.targets.map(t => [t, reason(best.w, t)])) };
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
  // 每队一串三个、一串两个，先手多一串（要找的词多一个）；其中几串再混进一个“也沾边”的别人的词，才有取舍
  function plant(g, opt, rnd) {
    const banned = new Set(opt.avoid || []), used = new Set(), big = g.cards.length > 16, foe = g.first === 'red' ? 'blue' : 'red';
    const pool = T.list.map(t => t.w).concat(L.concepts.map(c => c.w)), bait = [...(rnd() < .35 ? ['death'] : []), ...(big ? [foe, g.first] : []), 'neutral', 'neutral'];
    const put = (w, o) => { const to = g.cards.find(c => c.o === o && !used.has(c.w)), at = g.cards.find(c => c.w === w); if (!to) return; if (at !== to) { if (at) at.w = to.w; to.w = w; } used.add(w); };
    const jobs = big ? [[3, g.first], [3, foe], [2, g.first], [2, foe], [2, g.first]] : [[2, g.first], [2, foe], [2, g.first]];
    for (const [n, o] of jobs) for (let k = 0; k < 30; k++) {
      const m = [...pool[Math.floor(rnd() * pool.length)]].filter(([w]) => !used.has(w) && !banned.has(w)).sort(() => rnd() - .5), ws = m.filter(x => x[1] >= .75).slice(0, n).map(x => x[0]);
      if (ws.length < n || g.cards.filter(c => c.o === o && !used.has(c.w)).length < n) continue;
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
  function ideas(v, check, must, recent) {
    const out = [], got = c => must?.length ? c.targets.filter(t => must.includes(t)).length : 0;
    const all = rankClues(v, 'normal', check, { must: must || [], recent }).filter(c => c.score > -.6).sort((a, b) => got(b) - got(a) || b.score + b.n - a.score - a.n);
    for (const c of all) {
      if (out.some(x => x.w.includes(c.w) || c.w.includes(x.w) || x.m === assoc(c.w))) continue;
      out.push({ ...c, m: assoc(c.w), whys: Object.fromEntries(c.targets.map(t => [t, reason(c.w, t)])) }); if (out.length === 3) break;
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
  function kin(clue) {
    const m = assoc(clue), out = new Map(); if (!m) return out;
    const top = Math.max(...m.values()), heads = [...m].filter(x => x[1] >= Math.min(.75, top * .8)).slice(0, 14);
    for (const w of L.words) { const r = heads.filter(h => h[0] !== w).map(([h, v]) => [sim(h, w) * v, h]).sort((a, b) => b[0] - a[0]); if (r.length) { const v = Math.min(.6, (r[0][0] * 1.2 + (r[1]?.[0] || 0) * .8 + (r[2]?.[0] || 0) * .5)); if (v > .15) out.set(w, [v, r[0][1]]); } }
    return out;
  }
  // 猜词方眼里的把握：真关联为主，想歪为辅；完全不沾边的词几乎不会被选中
  function sense(clue, words, noise, rnd) {
    const m = assoc(clue) || new Map(), k = kin(clue);
    return words.map(w => { const raw = m.get(w) || 0, near = k.get(w), base = Math.max(raw, near?.[0] || 0);
      return { w, raw, via: raw < .4 && near ? near[1] : '', s: base + (rnd() - .5) * noise * (.25 + Math.min(.75, base * 1.5)) }; }).sort((x, y) => y.s - x.s);
  }
  // 玩家出的线索没有现成理由：从这个词的所有理由里，挑一条话题最接近线索的来说
  // 队友商量时也用它：说的是自己的联想，不会一字不差念出出题人的理由
  function gloss(clue, w) {
    const y = reason(clue, w), m = assoc(clue); if (!m) return ''; let best = null;
    const near = members => { let s = 0; for (const [x, v] of members) if (x !== w) s += v * (m.get(x) || 0); return s / Math.sqrt(members.size); };
    for (const [c, ys] of whys) if (ys.has(w) && ys.get(w) !== y) { const s = near(c.w) + (c.names.some(n => inside(n, clue)) ? 1 : 0); if (!best || s > best.s) best = { s, y: ys.get(w) }; }
    for (const t of T.list) if (t.why.has(w) && t.why.get(w) !== y) { const s = near(t.w) - .4 + (inside(t.clue, clue) ? 1.4 : 0); // 梗的理由离了原话题常常不通，要更像才用
      if (!best || s > best.s) best = { s, y: t.why.get(w) }; }
    return best && best.s > .3 && (m.get(w) || 0) >= .3 ? best.y : '';
  }
  function localGuess(v, level, who = [], rnd = Math.random, focus = 1) { // focus < 1：更专心，真人出线索时用
    const P = { ...LEVEL[level], noise: LEVEL[level].noise * focus }, [a, b = a] = who, nerve = (style(a).nerve + style(b).nerve) / 2, picks = [], sc = sense(v.clue.w, v.words, P.noise, rnd);
    const need = Math.max(0, v.clue.n - v.hits), lost = x => x.s < (focus < 1 ? .2 : Math.min(P.stop, .3)) - nerve * .4;
    const why = x => gloss(v.clue.w, x.w);
    for (const x of sc.slice(0, need)) { if (lost(x) && (picks.length || v.picks)) break; picks.push({ w: x.w, why: why(x), wild: lost(x) }); }
    if (picks.length === need && !picks.some(p => p.wild)) { // 线索用完：回头补以前没找齐的
      let best = null;
      for (const r of owed(v)) for (const x of sense(r.w, v.words.filter(w => !picks.some(p => p.w === w)), P.noise, rnd).slice(0, 1)) if (x.raw && x.s >= P.bonus - nerve && (!best || x.s > best.s)) best = { w: x.w, s: x.s, why: `之前「${r.w}」漏的` };
      if (best) picks.push({ w: best.w, why: best.why });
    }
    // 商量：甲先说，乙补充或提出另一个想法，甲再拍板
    const talk = [], put = (id, kind, x) => { const t = say(id, kind, { w: x.w }, rnd); if (t) talk.push({ who: id, text: t + (x.why ? x.why + '。' : '') }); };
    const alt = sc.find(x => !picks.some(p => p.w === x.w) && (x.raw >= .35 || x.via && x.s > .25));
    if (picks[0]) put(a, picks[0].wild ? 'wild' : 'first', picks[0]);
    if (picks[1]) put(b, 'more', picks[1]);
    if (picks[2]) put(a, 'more', picks[2]);
    if (alt && picks.length < 3) { put(b, 'doubt', { w: alt.w }); if (a !== b) put(a, 'nod', alt); }
    else if (picks.length === 1 && !picks[0].wild && a !== b && rnd() < .6) put(b, 'yes', { w: picks[0].w });
    const quit = picks.length < need; // 没猜满就收手，说一句为什么
    return { talk, picks: picks.map(({ w, why }, i) => ({ w, why, by: i % 2 ? b : a })), quit: quit ? say(b, 'stop', {}, rnd) : '' };
  }
  // 以前没找齐的线索，还差几个。只用公开信息推：后来翻出的己方词，跟哪条旧线索最搭就算补上了哪条；
  // 拿不准时 sure 为 false，界面就不报具体个数
  function owed(v) {
    const rs = [], fit = (r, w) => assoc(r.w)?.get(w) || 0;
    const fill = (w, bonus) => {
      const open = rs.filter(r => r.left > 0); if (!open.length) return;
      const best = open.map(r => [fit(r, w), r]).reverse().sort((a, b) => b[0] - a[0])[0]; // 一样搭就算最近那条
      if (bonus || best[0] >= .6) { best[1].left--; if (best[0] < .6) open.forEach(r => { r.sure = false; }); } else if (best[0] >= .3) best[1].sure = false;
    };
    for (const r of [...v.past, { picks: v.now || [] }]) { for (const p of r.picks) if (p.own) fill(p.w, p.bonus); if (r.mine) rs.push({ w: r.w, n: r.n, left: r.n - r.hits, sure: true }); }
    return rs.filter(r => r.left > 0);
  }
  function localAsk(v, level, who, word, rnd = Math.random) { // 玩家问队友：整体想法，或某个词行不行
    if (v.hits >= v.clue.n) { // 只剩多翻的一次：只谈以前漏的，没漏就劝收手
      const got = owed(v).map(r => ({ r, x: sense(r.w, v.words, .2, rnd).find(x => (!word || x.w === word) && x.raw >= .4) })).filter(y => y.x).sort((a, b) => b.x.s - a.x.s)[0];
      if (!got) return word ? say(who, 'no', { w: word }, rnd) + say(who, 'done', {}, rnd) : say(who, 'done', {}, rnd);
      return `${say(who, word ? 'yes' : 'first', { w: got.x.w }, rnd)}之前「${got.r.w}」漏的${reason(got.r.w, got.x.w) ? '，' + reason(got.r.w, got.x.w) : ''}。`;
    }
    const sc = sense(v.clue.w, v.words, 2.4, rnd), full = (kind, x) => { const y = gloss(v.clue.w, x.w); return say(who, kind, { w: x.w }, rnd) + (y ? y + '。' : ''); };
    if (word) { const x = sc.find(y => y.w === word); return x.s >= .75 ? full('yes', x) : x.s >= .3 ? full('maybe', x) : say(who, 'no', { w: word }, rnd); }
    // 只敢说一个；第二个想法点到为止，对不对让玩家自己判断
    const [a, b] = sc, sure = a.s >= .8; if (a.s < .3) return full('wild', a);
    return full(sure ? 'first' : 'maybe', a) + (v.clue.n - v.hits > 1 && b && b.s > .2 && rnd() < .6 ? say(who, 'doubt', { w: b.w }, rnd) : '');
  }

  // ---------- Claude ----------
  const RULES = '桌游：两队各有目标词。线索方给「一个词 + 数量」，猜词方据此翻词；翻到对方词或中立词本轮结束，翻到致命词直接输。';
  const list = a => a.length ? a.join('、') : '（无）', persona = id => C[id] ? `${C[id].n}（${C[id].tag}：${C[id].v}）` : '普通玩家';
  const SPY = { easy: '每条只连 1 到 2 个词，选直白的关联。', normal: '每条连 2 到 3 个词，避开致命词和对方的词。', hard: '尽量连 3 个以上；逐个排查致命词、对方词、中立词，队友有可能先选中它们的线索一律不要。' };
  function cluePrompt(v, level, who, rejected = []) {
    return `${RULES}
你是线索方，角色是${persona(who)}。${LEVEL[level].prompt}${SPY[level]}
己方词：${list(v.mine)}
对方词（避开）：${list(v.theirs)}
中立词（避开）：${list(v.neutral)}
致命词（绝对避开）：${list(v.death)}
已用过的线索（不能重复）：${list(v.used)}
想 4 条互不相同的线索。好线索的标准：队友一听会心一笑，又能马上对上词。多用大家都熟的影视、典故、生活场景、吐槽，例如用「泰坦尼克」连冰川、船长、钢琴；少用“自然”“物品”这种分类词。冷门知识不要，硬拗的不要。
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
    const past = v.past.map(r => `${r.mine ? '己方' : '对方'}「${r.w}」${r.n}：${r.picks.map(p => p.w + (p.hit ? '（中）' : '（错）')).join('、') || '没有翻词'}`).join('\n') || '（无）';
    return `${RULES}
两位猜词方正在商量：甲是${persona(who[0])}，乙是${persona(who[1] || who[0])}。他们只看得到词面，不知道归属。${LEVEL[level].prompt}
未翻开的词：${v.words.join('、')}
以往各轮：
${past}
这轮线索：「${v.clue.w}」，数量 ${v.clue.n}，本轮已猜中 ${v.hits} 个。己方还剩 ${v.left} 个，对方还剩 ${v.theirLeft} 个。
先写 2 到 4 句商量，甲乙轮流，每句 25 字以内，像朋友打牌时说话，带上各自性格；可以接梗、抬杠、怀疑，但要说到具体的词。提到场上的词就用「」括起来。
再给出最终要翻的词，按把握从高到低，最多 ${Math.max(0, v.clue.n - v.hits) + 1} 个；最后那个是额外机会，只用来补以前线索遗留的词，没有就别给。${v.picks ? '没把握可以给空数组。' : '至少给 1 个。'}
只输出 JSON：{"talk":[{"who":"甲","say":"……"}],"picks":[{"word":"未翻开的词","why":"12 字以内"}]}`;
  }
  const askPrompt = (v, level, who, word) => `${RULES}
你是猜词方队友，角色是${persona(who)}。${LEVEL[level].prompt}你只看得到词面，不知道归属。
未翻开的词：${v.words.join('、')}
线索：「${v.clue.w}」，数量 ${v.clue.n}，已猜中 ${v.hits} 个。${v.hits >= v.clue.n ? `\n这条已经猜满，只剩一次额外机会，只该用来补以前漏的：${owed(v).map(r => `「${r.w}」还差 ${r.left} 个`).join('，') || '没有漏的，应该劝队友收手'}。` : ''}
${word ? `队友问你：「${word}」行不行？给出态度和理由。` : '队友问你怎么看。说出你最有把握的一个词和理由。'}
一到两句，40 字以内，带上性格，像朋友打牌时说话。只输出这句话。`;
  const text = (x, n) => typeof x === 'string' ? x.replace(/\s+/g, ' ').trim().slice(0, n) : '', arr = x => Array.isArray(x) ? x : [];

  async function claudeClue(ask, v, level, check, { who, recent = [] } = {}) {
    const rejected = [];
    for (let k = 0; k < 2; k++) {
      const r = await ask.json(cluePrompt({ ...v, used: v.used.concat(recent) }, level, who, rejected)), opts = [];
      for (const o of arr(r?.options)) {
        const w = text(o?.clue, 20), bad = check(w), targets = [...new Set(arr(o?.targets))].filter(t => v.mine.includes(t));
        if (bad) { if (w) rejected.push(bad); continue; }
        if (targets.length && !opts.some(x => x.w === w)) opts.push({ w, n: targets.length, targets, fun: Math.min(5, Math.max(1, +o.fun || 3)), whys: Object.fromEntries(targets.map(t => [t, text(o.whys?.[t], 30)])) });
      }
      if (!opts.length) continue;
      if (level === 'easy' || opts.length === 1) return opts[0];
      // 找一位只看得到词面的“模拟队友”先猜一遍，挑真的能被猜中的那条，有趣程度用来分高下
      let ans = []; try { ans = arr((await ask.json(trialPrompt([...v.mine, ...v.theirs, ...v.neutral, ...v.death].sort(), opts)))?.answers); } catch (e) { if (e?.code) throw e; }
      opts.forEach((o, i) => { let hit = 0, bad = 0; for (const w of arr(ans[i]).slice(0, o.n)) { if (v.mine.includes(w)) hit++; else { bad = v.death.includes(w) ? 4 : v.theirs.includes(w) ? 1 : .5; break; } } o.score = hit - bad + o.fun * .18; });
      return opts.sort((a, b) => b.score - a.score)[0];
    }
    return null; // 两次都没有合法线索，交给调用方改用内置
  }
  async function claudeGuess(ask, v, level, who) {
    const r = await ask.json(guessPrompt(v, level, who)), seen = new Set(), picks = [];
    for (const p of arr(r?.picks)) { const w = text(p?.word, 20); if (v.words.includes(w) && !seen.has(w)) { seen.add(w); picks.push({ w, why: text(p.why, 30) }); } }
    if (!picks.length && !v.picks) throw { code: 'bad_answer' };
    const talk = arr(r?.talk).slice(0, 4).map((t, i) => ({ who: who[/乙/.test(String(t?.who)) ? 1 : /甲/.test(String(t?.who)) ? 0 : i % 2] || who[0], text: text(t?.say, 60) })).filter(t => t.text);
    for (const p of picks) p.by = talk.find(t => t.text.includes(p.w))?.who; // 谁先提的，翻错了算谁的
    return { talk, picks: picks.slice(0, Math.max(0, v.clue.n - v.hits) + 1) };
  }
  const claudeAsk = async (ask, v, level, who, word) => text(await ask.text(askPrompt(v, level, who, word)), 90) || '……我也说不好。';

  return { LEVEL, deal, assoc, knows, reason, rankClues, localClue, ideas, localGuess, localAsk, claudeClue, claudeGuess, claudeAsk, cluePrompt, guessPrompt, trialPrompt, askPrompt, owed };
})();
if (typeof module !== 'undefined') module.exports = AI;
