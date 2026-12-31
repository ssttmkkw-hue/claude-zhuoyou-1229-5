// node test/run.js
const assert = require('assert'), L = require('../words.js'), E = require('../engine.js'), AI = require('../ai.js'), { Themes } = require('../themes.js'), { CAST, CASTBY: C2 } = require('../cast.js');
const ai = { spy: 'ai', guess: 'ai' }, mk = (size = 'full') => E.newGame({ pool: L.words, size, seats: { red: ai, blue: ai } });
const idx = (g, o) => g.cards.findIndex(c => c.o === o && !c.open);
let n = 0; const t = (name, f) => { f(); n++; console.log('ok ', name); };
const W = '一个生造词'; // 不在棋盘词里
const clue = (g, k) => { g.cards.forEach((c, i) => c.w = '甲乙丙丁戊己庚辛壬癸子丑寅卯辰巳午未申酉戌亥天地玄'[i]); E.giveClue(g, { w: W + g.events.length, n: k }); };

t('发牌数量与先手多一', () => { for (const [s, c] of Object.entries(E.SIZES)) for (let i = 0; i < 300; i++) { const g = mk(s); assert.equal(E.left(g, g.first), c.first); assert.equal(E.left(g, E.other(g.first)), c.second); assert.equal(g.cards.filter(x => x.o === 'death').length, 1); assert.equal(g.cards.length, c.cols ** 2); const ch = g.cards.flatMap(x => [...new Set(x.w)]); assert.equal(new Set(ch).size, ch.length); } });
t('翻错换边，翻到致命词落败', () => { for (const o of ['neutral', 'other']) { const g = mk(), me = g.turn; clue(g, 2); E.pick(g, idx(g, o === 'other' ? E.other(me) : o)); assert.equal(g.turn, E.other(me)); assert.equal(g.phase, 'clue'); } const g = mk(), me = g.turn; clue(g, 1); E.pick(g, idx(g, 'death')); assert.equal(g.winner, E.other(me)); });
t('猜满数量后恰好一次额外机会', () => { const g = mk(), me = g.turn; clue(g, 2); E.pick(g, idx(g, me)); assert(!E.isBonus(g)); E.pick(g, idx(g, me)); assert(E.isBonus(g)); E.pick(g, idx(g, me)); assert.equal(g.turn, E.other(me)); });
t('至少翻一个才能结束', () => { const g = mk(); clue(g, 2); assert.throws(() => E.endTurn(g)); E.pick(g, idx(g, g.turn)); E.endTurn(g); assert.equal(g.phase, 'clue'); });
t('找齐获胜；替对方翻完最后一个则对方获胜', () => { let g = mk(), me = g.turn; clue(g, 9); while (g.phase !== 'over') E.pick(g, idx(g, me)); assert.equal(g.winner, me); g = mk(); me = g.turn; g.cards.filter(c => c.o === E.other(me)).slice(1).forEach(c => c.open = true); clue(g, 1); E.pick(g, idx(g, E.other(me))); assert.equal(g.winner, E.other(me)); });
t('线索校验', () => { const g = mk(); g.cards.forEach((c, i) => c.w = '甲乙丙丁戊己庚辛壬癸子丑寅卯辰巳午未申酉戌亥天地玄'[i]); g.cards[0].w = '月亮'; g.cards[1].w = '公鸡'; g.cards[1].open = true; const py = s => ({ 月亮: ['yue', 'liang'], 悦亮: ['yue', 'liang'], 阅两: ['yue', 'liang'] }[s] || [...s]);
  for (const bad of ['', '月亮', '月色', '两 个', '好，坏', '九个字的线索词太长']) assert(E.checkClue(g, bad, py), bad); assert(/同音/.test(E.checkClue(g, '阅两', py))); assert(!E.checkClue(g, '鸡毛', py)); assert.throws(() => E.giveClue(g, { w: '嘿嘿', n: 0 })); assert.throws(() => E.giveClue(g, { w: '嘿嘿', n: 10 })); });
t('判无效与收回', () => { let g = mk(), me = g.turn; clue(g, 1); E.voidClue(g); assert.equal(g.turn, E.other(me)); g = mk(); me = g.turn; clue(g, 1); E.retractClue(g); assert.equal(g.turn, me); assert.equal(g.events.length, 0); });
t('猜词方视图不泄露归属和线索方意图', () => { const g = mk(); E.giveClue(g, { w: '嘿嘿', n: 2, targets: ['SECRET'], whys: { x: 'SECRET' } }); const s = JSON.stringify(E.guessView(g)) + AI.guessPrompt(E.guessView(g), 'hard', ['mao', 'gui']) + AI.askPrompt(E.guessView(g), 'hard', 'mao', ''); assert(!/SECRET|death|neutral|"o"/.test(s)); });
t('每个词至少 3 条联想', () => { const thin = [...L.links].filter(([, c]) => c.length < 3).map(([w, c]) => w + c.length); console.log('    词数', L.words.length, '概念', L.concepts.length, '联想不足:', thin.join(' ')); assert.equal(thin.length, 0); });

t('线索库：词都在词库里、不与自己的词撞字、不重名', () => { const seen = new Set(); for (const x of Themes.list) { assert(!seen.has(x.clue), '重复 ' + x.clue); seen.add(x.clue); assert(x.w.size >= 3, '太少 ' + x.clue); for (const [w] of x.w) { assert(L.links.has(w), x.clue + ' 未收录 ' + w); assert(![...x.clue].some(c => w.includes(c)), x.clue + ' 撞字 ' + w); assert(x.why.get(w), '缺理由 ' + x.clue + w); } } console.log('    有梗线索', Themes.list.length, '条，理由', Themes.list.reduce((a, x) => a + x.w.size, 0), '句'); });
t('角色台词齐全', () => { for (const c of CAST) for (const k of ['give', 'first', 'more', 'doubt', 'hit', 'miss', 'taunt', 'win', 'lose', 'wild', 'nod', 'yes', 'maybe', 'no', 'stop', 'solo', 'gamble', 'tight', 'win', 'lose', 'swap', 'yield', 'hold', 'lost', 'torn', 'last', 'done']) assert(c.say[k]?.length, c.n + k); });
t('每个角色都能点名损其他人，也会顶嘴', () => { for (const c of CAST) { assert(c.say.back.length > 1); for (const o of [...CAST.map(x => x.id), 'you']) if (o !== c.id) assert(c.say['jab:' + o]?.length > 1, c.id + ' ' + o); } });
t('台词反复说也不会断', () => { const { line } = require('../cast.js'); for (const c of CAST) for (const k in c.say) for (let i = 0; i < 12; i++) assert(line(c.id, k, { w: '词' })); });
t('发牌：牌数对、不重复、不撞字', () => { for (const [size, c] of Object.entries(E.SIZES)) for (let i = 0; i < 150; i++) { const g = AI.deal(E, { pool: L.words, size, seats: { red: ai, blue: ai } }), ws = g.cards.map(c => c.w), s = ws.join(''); assert.equal(new Set(ws).size, ws.length); assert.equal(E.left(g, g.first), c.first); assert(s.length - new Set(s).size <= 1, s); } });
t('联想资料：每个词都有说法，每条普通线索都有理由', () => { const { TIES, WHYS } = require('../facts.js'), ks = new Set(TIES.trim().split('\n').map(l => l.slice(0, l.indexOf(':')))); for (const w of L.words) assert(ks.has(w), w); assert.equal(WHYS.trim().split('\n').length, L.concepts.length); for (const c of L.concepts) for (const w of c.w.keys()) assert(AI.reason(c.names[0], w), c.names[0] + w); });
t('听得懂常见说法', () => { for (const w of '水 花 火车 快递 三国 北京 漫威 喜事 狼人 冬天 妈妈 分手 跑步 失眠夜'.split(' ')) assert(AI.knows(w), w); });
t('AI 出的每条线索都说得出理由；灵感优先连上点亮的词', () => { for (let i = 0; i < 40; i++) { const g = AI.deal(E, { pool: L.words, size: 'full', seats: { red: ai, blue: ai } }), v = E.spyView(g), ck = w => E.checkClue(g, w), c = AI.localClue(v, 'normal', ck, { who: 'gui' }); for (const x of c.targets) assert(c.whys[x], c.w + x); for (const x of AI.ideas(v, ck, [v.mine[0]], [])) { assert(x.targets.includes(v.mine[0])); assert.equal(ck(x.w), null); } } });
t('对方只剩一个、这轮够得着时，队友不会停手认输', () => { const g = mk(), base = E.guessView({ ...g, phase: 'guess', clue: { w: '通宵', n: 3 }, hits: 0, picks: 0, events: [{ t: 'clue', team: g.turn, w: '通宵', n: 3 }] });
  for (let i = 0; i < 40; i++) { const v = { ...base, words: ['考试', '啤酒', '噩梦', '沙发', '自行车', '眼泪'], left: 3, theirLeft: 1 }; assert(AI.localGuess(v, 'normal', ['tu', 'xiong']).picks.length >= 3); } });
t('灵感：点亮三个词，听得懂的说法里有能全连上的就给', () => { const v = { mine: ['火锅', '麻将', '诸葛亮'], theirs: ['沙发', '自行车'], neutral: ['眼泪'], death: ['游乐场'], board: ['火锅', '麻将', '诸葛亮', '沙发', '自行车', '眼泪', '游乐场'], past: [] }; assert.equal(AI.ideas(v, () => '', v.mine, [], '')[0].n, 3); });
t('多翻一次时：没有漏的词就劝收手', () => { const g = mk(), v = E.guessView({ ...g, phase: 'guess', clue: { w: '海洋', n: 1 }, hits: 1, picks: 1, events: [{ t: 'clue', team: g.turn, w: '海洋', n: 1 }] }), has = (k, x) => CAST.find(c => c.id === 'ta').say[k].some(l => l.split('{w}').every(p => x.includes(p))); assert(has('stop', AI.localAsk(v, 'normal', 'ta', null)));
  assert(has('gamble', AI.localAsk({ ...v, theirLeft: 1 }, 'normal', 'ta', null)), '对方只差一个，要劝人赌'); });
t('补猜提示：旧线索补上之后不再提醒，拿不准就不报个数', () => {
  // 规则 3 漏了裁判；下一轮出足球赛时多翻一次补上了裁判
  const past = (picks2, now = []) => ({ past: [{ mine: true, w: '规则', n: 3, hits: 2, picks: [{ w: '法院', hit: true, own: true }, { w: '哨子', hit: true, own: true }, { w: '台风', hit: false, own: false }] }, { mine: false, w: '夜晚', n: 1, hits: 1, picks: [{ w: '月亮', hit: true, own: false }] }, { mine: true, w: '三体', n: 2, hits: 2, picks: picks2 }], now });
  const two = [{ w: '宇航员', hit: true, own: true }, { w: '太阳', hit: true, own: true }];
  assert.deepEqual(AI.owed(past(two)).map(r => [r.w, r.left, r.sure]), [['规则', 1, true]]);
  assert.deepEqual(AI.owed(past([...two, { w: '裁判', hit: true, bonus: true, own: true }])), []);
  assert.deepEqual(AI.owed(past(two, [{ w: '裁判', hit: true, own: true }])), []); // 本轮正常翻到也算
  const g = mk(); clue(g, 1); E.pick(g, idx(g, g.turn)); E.pick(g, idx(g, g.turn)); const v = E.guessView(g); // 换边后再看
  clue(g, 1); E.pick(g, idx(g, 'neutral')); const r = E.guessView(g).past[0]; assert.equal(r.hits, 1); assert(r.picks[1].bonus && r.picks[1].own);
});
t('出线索：至少一个一听就懂，牵强的不连；会按偏好选题', () => {
  const lines = require('../rates.js').RATES.trim().split('\n'); assert(lines.length > 500); for (const l of lines) assert.equal(l.split('|').length, 5, l);
  const { Themes: T } = require('../themes.js'); let film = 0, plain = 0;
  for (let i = 0; i < 60; i++) { const likes = i % 2 ? '影' : '', g = AI.deal(E, { pool: L.words, size: 'full', likes, seats: { red: ai, blue: ai } }), c = AI.localClue(E.spyView(g), 'normal', w => E.checkClue(g, w), { who: 'gui', likes }), s = c.targets.map(w => AI.assoc(c.w).get(w)); assert(Math.min(...s) >= .7 && Math.max(...s) >= .95, c.w + c.targets); if (T.by.get(c.w)?.taste === '影') likes ? film++ : plain++; }
  assert(film > plain, film + ' ' + plain);
});
t('休闲规则：同字放行，直接用棋盘词仍不行；AI 照样不用同字', () => { const g = mk(); g.rules = 'casual'; g.cards[0].w = '雨伞'; g.cards[0].open = false; const w = '雨' ; assert.equal(E.clueIssue(g, w).kind, 'char'); assert(E.checkClue(g, w)); assert.throws(() => E.giveClue(g, { w: '雨伞架', n: 1 })); E.giveClue(g, { w, n: 1 }); assert.equal(g.phase, 'guess'); const h = mk(); h.cards[0].w = '雨伞'; assert.throws(() => E.giveClue(h, { w, n: 1 })); });
t('严格规则：违规作废，对方多盖一张自己的词，再正常出线索', () => {
  const g = E.newGame({ pool: L.words, size: 'full', rules: 'strict', seats: { red: ai, blue: ai } }), a = g.turn, b = E.other(a), n = E.left(g, b); E.foul(g, '雨'); assert.equal(g.phase, 'cover'); assert.equal(g.turn, b); assert.throws(() => E.cover(g, idx(g, a)));
  const w = AI.coverPick(E.spyView(g)); E.cover(g, g.cards.findIndex(c => c.w === w)); assert.equal(E.left(g, b), n - 1); assert.equal(g.phase, 'clue'); assert.equal(g.turn, b); clue(g, 1); E.voidClue(g); assert.equal(g.phase, 'cover'); assert.equal(g.turn, a);
  g.cards.forEach(c => { if (c.o === a && c !== g.cards[idx(g, a)]) c.open = true; }); E.cover(g, idx(g, a)); assert.equal(g.winner, a);
});
t('高级规则：0 和不限可以一直翻，默认关着；AI 队友看得懂', () => {
  const g = mk(); assert.throws(() => clue(g, 0)); g.free = true; clue(g, 0); for (let i = 0; i < 4; i++) { E.pick(g, idx(g, g.turn)); assert.equal(g.phase, 'guess'); assert(!E.isBonus(g)); } E.endTurn(g); clue(g, E.INF); E.pick(g, idx(g, 'neutral')); assert.equal(g.phase, 'clue');
  const v = { words: ['裁判', '月亮', '猫头鹰', '菜刀'], clue: { w: '夜晚', n: 0 }, hits: 0, picks: 0, left: 3, theirLeft: 3, now: [], past: [{ mine: true, w: '规则', n: 2, hits: 1, picks: [{ w: '法院', hit: true, own: true }] }] };
  for (let i = 0; i < 20; i++) { const p = AI.localGuess(v, 'normal', ['ta', 'mao']).picks.map(x => x.w); assert(p.length && !p.includes('月亮') && !p.includes('猫头鹰'), p.join()); } assert.equal(AI.localGuess({ ...v, clue: { w: '夜晚', n: 99 } }, 'hard', ['ta', 'mao'], () => .5).picks.length, 3);
});
t('只剩一个词时，不出会把别人的词也带上的线索', () => { let bad = 0; for (let i = 0; i < 40; i++) { const v = { mine: ['理发师'], theirs: ['冰箱'], neutral: ['程序员', '月亮', '竹子'], death: ['模特'], used: [], board: ['理发师', '冰箱', '程序员', '月亮', '竹子', '模特'], hinted: [] }, c = AI.localClue(v, 'normal', w => [...w].some(x => v.board.join('').includes(x)) ? 'x' : null, { who: 'gui' }), m = AI.assoc(c.w); if ((m.get('模特') || 0) >= .7 || (m.get('程序员') || 0) >= .7) bad++; } assert.equal(bad, 0); });
t('问队友：几个词都像时说拿不准，不替玩家拍板', () => { const v = { words: ['理发师', '程序员', '模特', '竹子'], clue: { w: '职业', n: 1 }, hits: 0, picks: 0, past: [], now: [], left: 1, theirLeft: 1 }; for (const c of CAST) { const x = AI.localAsk(v, 'normal', c.id, null); assert(['理发师', '程序员', '模特'].every(w => x.includes(w)), x); assert(AI.localAsk(v, 'normal', c.id, '模特').includes('也像')); } });
t('队友的理由贴着线索说，且不照念出题人的', () => { const ls = require('../voice.js').VOICE.trim().split('\n'); let n = 0; for (const l of ls) { const [c, ws] = l.split('|'); for (const p of ws.split(' ; ')) { const [w, y] = p.split('='); n++; assert(L.words.includes(w) && y, c + w); assert.notEqual(y, AI.reason(c, w), c + w); } } assert(n > 1400); });
t('词尾的“子”不算同字；严格规则下对方只剩一个就不再多盖', () => { const g = mk(); g.cards[0].w = '猴子'; g.cards[0].open = false; const others = g.cards.slice(1); others.forEach(c => { if (/[肚大]/.test(c.w)) c.open = true; }); assert.notEqual(E.clueIssue(g, '肚子大')?.msg.includes('猴子'), true); g.rules = 'strict'; const b = E.other(g.turn); let k = 0; g.cards.forEach(c => { if (c.o === b) c.open = k++ > 0; }); E.foul(g, 'x'); assert.equal(g.phase, 'clue'); assert.equal(g.turn, b); });
t('没听懂线索：先补旧线索，不碰对方线索里的词，两个人都说话', () => { const v = { words: ['裁判', '月亮', '猫头鹰', '法院'], clue: { w: '乌鲁鲁', n: 2 }, hits: 0, picks: 0, left: 3, theirLeft: 3, now: [], past: [{ mine: true, w: '规则', n: 2, hits: 1, picks: [{ w: '考试', hit: true, own: true }] }] }; assert(!AI.lands('乌鲁鲁', v.words) && AI.lands('规则', v.words)); for (let i = 0; i < 20; i++) { const r = AI.localGuess(v, 'normal', ['ta', 'mao']); assert(['裁判', '法院'].includes(r.picks[0].w), r.picks[0].w); assert(r.picks[0].why.includes('规则')); assert(r.talk.length <= 2); } });
t('商量会争：先报词再争，争赢才换，报的词和翻的词对得上', () => { const all = CAST.map(c => c.id); let won = 0, held = 0;
  for (let i = 0; i < 400; i++) { const g = AI.deal(E, { pool: L.words, size: 'full', seats: { red: ai, blue: ai } }), c = AI.localClue(E.spyView(g), 'normal', w => E.checkClue(g, w), { who: 'gui' }); E.giveClue(g, c); const who = [all[i % 8], all[(i + 3) % 8]], r = AI.localGuess(E.guessView(g), 'normal', who), T = r.talk.map(x => x.text); for (const p of r.picks) assert(T.some(x => x.includes(`「${p.w}」`)), p.w + T);
    const k = T.findIndex((x, j) => C2[r.talk[j].who].say.swap.some(y => x.startsWith(y.split('{w}')[0]) && x.includes(y.split('{w}')[1]))); if (k < 0) continue; assert(k > 0, T.join()); const w = T[k].match(/「(.+?)」/)[1]; r.picks.some(p => p.w === w) ? won++ : held++; }
  assert(won > 5 && held > 5, won + ' ' + held); });
(async () => {
  const g = mk(), v = E.spyView(g), check = w => E.checkClue(g, w), [a, b] = v.mine; let calls = 0;
  const ask = { json: async p => { calls++; return /模拟|互不相干/.test(p) ? { answers: [[v.death[0]], [a, b]] } : { options: [{ clue: '嘿嘿', targets: [a, b], fun: 5 }, { clue: '哎呀', targets: [a, b], fun: 1 }, { clue: a, targets: [a] }] }; } };
  const r = await AI.claudeClue(ask, v, 'normal', check, { who: 'mao' }); assert.equal(r.w, '哎呀'); assert.equal(calls, 2); n++; console.log('ok  Claude 出题：模拟队友会踩雷的那条被淘汰');
  await assert.rejects(AI.claudeClue({ json: async () => { throw { code: 'rate_limited' }; } }, v, 'normal', check, {})); n++;
  console.log(n + ' 组通过');
})();
