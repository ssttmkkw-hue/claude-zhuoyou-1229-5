// 规则引擎：纯逻辑，不碰界面。状态是可序列化的 JSON。
const Engine = (() => {
  const SIZES = { full: { cols: 5, first: 9, second: 8, neutral: 7 }, quick: { cols: 4, first: 6, second: 5, neutral: 4 } };
  const other = t => t === 'red' ? 'blue' : 'red';
  const shuffle = (a, rnd = Math.random) => { a = [...a]; for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };

  // 冲突词去重：同一棋盘上任意两个词不共用汉字
  function drawWords(pool, n, avoid = [], rnd = Math.random) {
    const seen = new Set(avoid), tryDraw = list => {
      const out = [], chars = new Set();
      for (const w of list) { if ([...w].some(c => chars.has(c))) continue; out.push(w); [...w].forEach(c => chars.add(c)); if (out.length === n) return out; }
      return null;
    };
    const s = shuffle(pool, rnd);
    return tryDraw([...s.filter(w => !seen.has(w)), ...s.filter(w => seen.has(w))]);
  }

  // rules：casual 同字只提醒，std 同字不能用，strict 违规直接作废并受罚；free：允许线索数量为 0 和不限
  const INF = 99, unlimited = n => n === 0 || n === INF;
  function newGame({ pool, size = 'full', seats, avoid, first, rules = 'std', free = false, rnd = Math.random }) {
    const c = SIZES[size], n = c.first + c.second + c.neutral + 1; first ||= rnd() < .5 ? 'red' : 'blue';
    const own = shuffle([...Array(c.first).fill(first), ...Array(c.second).fill(other(first)), ...Array(c.neutral).fill('neutral'), 'death'], rnd);
    return { v: 1, rules, free, size, cols: c.cols, seats, first, turn: first, phase: 'clue', round: 1, clue: null, hits: 0, picks: 0,
      cards: drawWords(pool, n, avoid, rnd).map((w, i) => ({ w, o: own[i], open: false })), events: [], winner: null, reason: null };
  }

  const left = (g, team) => g.cards.filter(c => c.o === team && !c.open).length;

  // 线索有什么问题。返回 null 或 { kind, msg }。py: 汉字串 -> 无声调音节数组（可缺省）
  function clueIssue(g, word, py, team = g.turn) {
    const w = (word || '').trim(), no = (kind, msg) => ({ kind, msg });
    if (!w) return no('format', '先写一个线索词。');
    if (!/^[\u4e00-\u9fffA-Za-z0-9]{1,8}$/.test(w)) return no('format', '线索只能是一个词，最多 8 个字，不带空格和标点。');
    if (g.events.some(e => e.t === 'clue' && e.team === team && e.w === w)) return no('repeat', `「${w}」你们队已经用过了。`);
    let char = null;
    for (const c of g.cards) {
      if (c.open) continue;
      if (w.includes(c.w)) return no('board', `「${c.w}」就在棋盘上，不能直接用。`);
      const same = [...w].find(x => c.w.includes(x) && !(x === '子' && c.w.length > 1 && c.w.endsWith(x))); // 词尾的“子”没有意思，不算同字
      if (same) { char ||= no('char', `「${same}」字出现在棋盘上的「${c.w}」里，不能用字形提示。`); continue; }
      if (py) {
        const a = py(w), b = py(c.w), k = Math.min(a.length, b.length);
        if (a.length === b.length && a.join() === b.join()) return no('sound', `「${w}」和棋盘上的「${c.w}」同音，不能用谐音提示。`);
        for (let i = 0; k >= 2 && i + 2 <= a.length; i++) for (let j = 0; j + 2 <= b.length; j++)
          if (a[i] === b[j] && a[i + 1] === b[j + 1]) return no('sound', `「${w}」和棋盘上的「${c.w}」有连续两个字同音，不能用谐音提示。`);
      }
    }
    return char;
  }
  // 返回 null 表示没问题，否则是给玩家看的原因。同字在这里一律算问题：AI 不论什么规则都不用同字
  const checkClue = (g, word, py, team) => clueIssue(g, word, py, team)?.msg || null;

  function giveClue(g, { w, n, targets = [], whys = {} }, py) {
    if (g.phase !== 'clue') throw Error('现在不是出线索的时候');
    const bad = clueIssue(g, w, py); if (bad && !(g.rules === 'casual' && bad.kind === 'char')) throw Error(bad.msg);
    if (!(g.free && unlimited(n)) && (!Number.isInteger(n) || n < 1 || n > left(g, g.turn))) throw Error(`数量要在 1 到 ${left(g, g.turn)} 之间。`);
    g.clue = { w: w.trim(), n }; g.hits = g.picks = 0; g.phase = 'guess';
    g.events.push({ t: 'clue', team: g.turn, round: g.round, w: w.trim(), n, targets, whys, by: g.seats[g.turn].spy });
  }

  function pass(g) { g.turn = other(g.turn); g.phase = 'clue'; g.clue = null; g.hits = g.picks = 0; g.round++; }
  function win(g, team, reason) { g.winner = team; g.reason = reason; g.phase = 'over'; }
  const isBonus = g => g.phase === 'guess' && !unlimited(g.clue.n) && g.hits >= g.clue.n; // 0 和不限没有“额外一次”，想翻几次翻几次

  function pick(g, i, why = '') {
    const c = g.cards[i];
    if (g.phase !== 'guess') throw Error('现在不能翻词');
    if (!c || c.open) throw Error('这个词已经翻开了');
    const team = g.turn, bonus = isBonus(g);
    c.open = true; g.picks++;
    g.events.push({ t: 'pick', team, round: g.round, i, w: c.w, o: c.o, bonus, why });
    if (c.o === 'death') return win(g, other(team), 'death');
    for (const t of [team, other(team)]) if (!left(g, t)) return win(g, t, 'all');
    if (c.o !== team || bonus) return pass(g);
    g.hits++;
  }

  // 每轮至少翻一个词，之后才能主动结束
  const canEnd = g => g.phase === 'guess' && g.picks > 0;
  function endTurn(g) { if (!canEnd(g)) throw Error('至少先翻一个词'); g.events.push({ t: 'end', team: g.turn, round: g.round }); pass(g); }
  // 非法线索（拆字等机器判不出的情况）：翻词前可判无效，本轮作废
  const canVoid = g => g.phase === 'guess' && g.picks === 0;
  function voidClue(g) { if (!canVoid(g)) throw Error('已经开始翻词，不能再判无效'); g.events.push({ t: 'void', team: g.turn, round: g.round }); pass(g); if (g.rules === 'strict') punish(g); }
  const punish = g => { if (left(g, g.turn) > 1) g.phase = 'cover'; }; // 只剩最后一个就不盖了：胜负要自己翻出来
  // 严格规则：违规线索不给机会改，本轮作废，对方线索方多盖一张自己的词，再正常出线索
  function foul(g, w) { if (g.phase !== 'clue') throw Error('现在不是出线索的时候'); g.events.push({ t: 'foul', team: g.turn, round: g.round, w }); pass(g); punish(g); }
  function cover(g, i) {
    const c = g.cards[i]; if (g.phase !== 'cover' || !c || c.open || c.o !== g.turn) throw Error('只能盖自己队没翻开的词');
    c.open = true; g.events.push({ t: 'cover', team: g.turn, round: g.round, i, w: c.w, o: c.o }); g.phase = 'clue'; if (!left(g, g.turn)) win(g, g.turn, 'all');
  }
  // 收回刚出的线索，重新出（AI 听不懂时用）
  function retractClue(g) { if (!canVoid(g)) return; g.events.pop(); g.phase = 'clue'; g.clue = null; }

  // 信息隔离：AI 只能拿到自己角色该看到的内容
  function spyView(g, me = g.turn) {
    const of = o => g.cards.filter(c => !c.open && c.o === o).map(c => c.w);
    return { mine: of(me), theirs: of(other(me)), neutral: of('neutral'), death: of('death'), used: g.events.filter(e => e.t === 'clue' && e.team === me).map(e => e.w), board: g.cards.map(c => c.w),
      hinted: g.events.filter(e => e.t === 'clue' && e.team === me).slice(-2).flatMap(e => e.targets || []) };
  }
  function guessView(g) {
    const rounds = [];
    for (const e of g.events) {
      if (e.t === 'clue') rounds.push({ mine: e.team === g.turn, w: e.w, n: e.n, hits: 0, picks: [] });
      if (e.t === 'pick') { const r = rounds.at(-1), hit = e.o === e.team; r.picks.push({ w: e.w, hit, bonus: !!e.bonus, own: e.o === g.turn, foe: e.o === other(g.turn) }); if (hit && !e.bonus) r.hits++; } // own：翻出来的是我们队的词（可能是对方帮忙翻的）
      if (e.t === 'void') rounds.pop();
      if (e.t === 'cover') rounds.at(-1)?.picks.push({ w: e.w, hit: false, cover: true, own: e.o === g.turn, foe: e.o === other(g.turn) });
    }
    return { words: g.cards.filter(c => !c.open).map(c => c.w), clue: g.clue && { ...g.clue }, hits: g.hits, picks: g.picks, left: left(g, g.turn), theirLeft: left(g, other(g.turn)), past: rounds.slice(0, -1), now: rounds.at(-1)?.picks || [] };
  }
  return { SIZES, INF, unlimited, clueIssue, foul, cover, other, drawWords, newGame, left, checkClue, giveClue, pick, isBonus, canEnd, endTurn, canVoid, voidClue, retractClue, spyView, guessView };
})();
if (typeof module !== 'undefined') module.exports = Engine;
