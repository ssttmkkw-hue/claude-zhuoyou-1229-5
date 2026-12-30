// 两种大脑：内置（离线、即时，用精选线索库）与 Claude（能听懂任意线索）。二者都只接收角色视图，拿不到不该看的信息。
const AI = (() => {
  const node = typeof module !== 'undefined';
  const L = node ? require('./words.js') : Lex, T = node ? require('./themes.js').Themes : Themes, { CASTBY: C, line: say } = node ? require('./cast.js') : { CASTBY, line };
  // max 一条线索最多连几个；noise 猜词时的走神程度；enemy/neutral/death 出线索时对各类词的警惕
  const LEVEL = {
    easy:   { max: 2, spyNoise: .9, noise: 1.22, enemy: .5, neutral: .15, death: 1.2, stop: .35, bonus: 9,  prompt: '你是新手水平，凭第一直觉。' },
    normal: { max: 3, spyNoise: .5, noise: .95,  enemy: .8, neutral: .4,  death: 2,   stop: .42, bonus: .9, prompt: '你是熟练玩家。' },
    hard:   { max: 5, spyNoise: .2, noise: .5, enemy: .9, neutral: .6,  death: 3,   stop: .42, bonus: .6, prompt: '你是顶尖高手，会先推演再下手。' },
  };
  const style = id => C[id] || { taste: '', bold: 0, nerve: 0 };

  // ---------- 联想 ----------
  const memo = new Map();
  function assoc(clue) { // 线索 -> 每个词的关联度；完全不认识时返回 null
    if (!memo.has(clue)) { if (memo.size > 3000) memo.clear(); memo.set(clue, compute(clue)); }
    return memo.get(clue);
  }
  function compute(clue) {
    const out = new Map(), add = (w, s) => out.set(w, Math.max(out.get(w) || 0, s));
    T.by.get(clue)?.w.forEach((v, w) => add(w, v));
    L.byName.get(clue)?.w.forEach((v, w) => add(w, v));
    if (out.size) return out;
    if (L.links.has(clue)) {
      const sum = new Map();
      for (const c of L.links.get(clue)) c.w.forEach((v, w) => sum.set(w, (sum.get(w) || 0) + v * c.w.get(clue)));
      for (const t of T.list) if (t.w.has(clue)) t.w.forEach((v, w) => sum.set(w, (sum.get(w) || 0) + v * .3));
      sum.delete(clue); sum.forEach((v, w) => add(w, Math.min(.95, v * .5)));
      return out;
    }
    if (clue.length > 1) {
      for (const [name, c] of L.byName) if (name.length > 1 && (clue.includes(name) || name.includes(clue))) c.w.forEach((v, w) => add(w, v * .85));
      for (const t of T.list) if (clue.includes(t.clue) || t.clue.includes(clue)) t.w.forEach((v, w) => add(w, v * .85));
      for (const w of L.words) if (clue.includes(w)) assoc(w)?.forEach((v, x) => add(x, v * .8));
    }
    return out.size ? out : null;
  }
  const knows = clue => !!assoc(clue);
  const reason = (clue, w) => T.by.get(clue)?.why.get(w) || '';

  // ---------- 内置：出线索 ----------
  // must：玩家想连的词（灵感功能用），给了就只围着这些词想；返回按分数排好的若干条
  function rankClues(v, level, check, { who, recent = [], must, rnd = Math.random } = {}) {
    const P = LEVEL[level], S = style(who), seen = new Set(recent), out = [];
    const cands = T.list.map(t => [t.clue, t.taste]).concat(L.concepts.map(c => [c.names.find(x => !check(x)), '直']));
    if (level !== 'easy') cands.push(...L.words.map(w => [w, '词']));
    for (const [name, taste] of cands) {
      if (!name || check(name)) continue;
      const m = assoc(name), s = w => m.get(w) || 0, top = list => Math.max(0, ...list.map(s));
      const mine = (must?.length ? must : v.mine).map(w => [w, s(w)]).filter(x => x[1] >= .45).sort((a, b) => b[1] - a[1]).slice(0, must?.length || P.max);
      if (!mine.length) continue;
      const te = top(v.theirs), tn = top(v.neutral), td = top(v.death), theme = taste !== '直' && taste !== '词';
      const flavour = (theme ? .35 + (taste === S.taste ? .3 : 0) : taste === '词' ? -.25 : 0) - (seen.has(name) ? 1.5 : 0) + (rnd() - .5) * P.spyNoise;
      for (let n = 1; n <= mine.length; n++) {
        const low = mine[n - 1][1], risk = (t, k) => t ? k * (t >= low ? t : t * .35) : 0;
        const score = mine.slice(0, n).reduce((a, x) => a + .4 + .6 * x[1], 0) + (S.bold + .35) * (n - 1) + flavour - risk(te, P.enemy) - risk(tn, P.neutral) - risk(td, P.death);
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
  function deal(E, opt, tries = 40) {
    let best = null;
    for (let i = 0; i < tries; i++) {
      const g = E.newGame(opt), of = o => g.cards.filter(c => c.o === o).map(c => c.w), r = of('red'), b = of('blue'), d = of('death');
      const x = rich(r, [...b, ...d]), y = rich(b, [...r, ...d]), s = Math.min(x, y) - Math.abs(x - y) * .5;
      if (!best || s > best.s) best = { s, g };
    }
    return best.g;
  }
  function ideas(v, check, must, recent) { // 给玩家的灵感：不同的三条，尽量多连
    const seen = new Set(), out = [];
    for (const c of rankClues(v, 'hard', check, { must, recent }).sort((a, b) => b.n - a.n || b.score - a.score)) { if (c.score > -.6 && !seen.has(c.w)) { seen.add(c.w); out.push(c); } if (out.length === 3) break; }
    return out;
  }

  // ---------- 内置：猜词与讨论 ----------
  function localGuess(v, level, who = [], rnd = Math.random) {
    const P = LEVEL[level], [a, b = a] = who, nerve = (style(a).nerve + style(b).nerve) / 2, m = assoc(v.clue.w) || new Map(), picks = [];
    const scored = v.words.map(w => ({ w, raw: m.get(w) || 0, s: (m.get(w) || 0) + (rnd() - .5) * P.noise })).sort((x, y) => y.s - x.s);
    const need = Math.max(0, v.clue.n - v.hits), why = x => reason(v.clue.w, x.w) || (x.raw >= .9 ? '第一个想到的' : x.raw ? '有点沾边' : '实在没头绪，蒙一个');
    for (const x of scored.slice(0, need)) { if (x.s < P.stop - nerve && (picks.length || v.picks)) break; picks.push({ w: x.w, why: why(x) }); }
    if (picks.length === need) { // 线索用完：回头补以前没找齐的
      let best = null;
      for (const r of v.past) if (r.mine && r.hits < r.n) { const q = assoc(r.w); if (q) for (const w of v.words) if (!picks.some(p => p.w === w)) { const s = (q.get(w) || 0) + (rnd() - .5) * P.noise; if (s >= P.bonus - nerve && (!best || s > best.s)) best = { w, s, why: `补上之前的「${r.w}」` }; } }
      if (best) picks.push({ w: best.w, why: best.why });
    }
    const talk = [], tail = p => p.why && !/第一个想到的|沾边/.test(p.why) ? p.why + '。' : '', maybe = scored.find(x => !picks.some(p => p.w === x.w) && x.raw >= .45);
    if (picks[0]) talk.push({ who: a, text: say(a, 'first', { w: picks[0].w }, rnd) + tail(picks[0]) });
    if (picks[1]) talk.push({ who: b, text: say(b, 'more', { w: picks[1].w }, rnd) + tail(picks[1]) });
    else if (maybe) talk.push({ who: b, text: say(b, 'doubt', { w: maybe.w }, rnd) });
    if (picks[2]) talk.push({ who: a, text: say(a, 'more', { w: picks[2].w }, rnd) + tail(picks[2]) });
    return { talk, picks };
  }
  function localAsk(v, level, who, word, rnd = Math.random) { // 玩家问队友：整体想法，或某个词行不行
    const m = assoc(v.clue.w) || new Map(), P = LEVEL[level], s = w => (m.get(w) || 0) + (rnd() - .5) * P.noise * .8;
    if (word) { const x = s(word), y = reason(v.clue.w, word); return x >= .75 ? `「${word}」我觉得行。${y ? y + '。' : ''}` : x >= .4 ? `「${word}」有点像，不敢打包票。` : say(who, 'doubt', { w: word }, rnd); }
    const best = v.words.map(w => [w, s(w)]).sort((x, y) => y[1] - x[1])[0], y = reason(v.clue.w, best[0]);
    return say(who, 'first', { w: best[0] }, rnd) + (y ? y + '。' : '');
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
线索：「${v.clue.w}」，数量 ${v.clue.n}，已猜中 ${v.hits} 个。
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
    return { talk, picks: picks.slice(0, Math.max(0, v.clue.n - v.hits) + 1) };
  }
  const claudeAsk = async (ask, v, level, who, word) => text(await ask.text(askPrompt(v, level, who, word)), 90) || '……我也说不好。';

  return { LEVEL, deal, assoc, knows, reason, rankClues, localClue, ideas, localGuess, localAsk, claudeClue, claudeGuess, claudeAsk, cluePrompt, guessPrompt, trialPrompt, askPrompt };
})();
if (typeof module !== 'undefined') module.exports = AI;
