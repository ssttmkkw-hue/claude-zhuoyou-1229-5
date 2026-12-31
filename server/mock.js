'use strict';
// 假 Claude：用内置大脑的结果按真接口的格式回话。不联网、不花钱，开发和测试用
const AI = require('../ai.js'), E = require('../engine.js');
const WAIT = +(process.env.MOCK_MS || 300);
module.exports = { async ask({ kind, args }) {
  await new Promise(r => setTimeout(r, WAIT));
  if (process.env.MOCK_FAIL) throw Object.assign(new Error('mock'), { code: process.env.MOCK_FAIL });
  const [v, level, who, word] = args; let o;
  if (kind === 'clue') { const g = { cards: [...v.mine, ...v.theirs, ...v.neutral, ...v.death].map(w => ({ w })), events: [], rules: 'std' }, c = AI.localClue({ ...v, board: g.cards.map(c => c.w), hinted: [] }, level, w => E.checkClue(g, w), { who }); o = { options: [{ clue: c.w, targets: c.targets, whys: c.whys, fun: 3 }] }; }
  else if (kind === 'trial') o = { answers: level.map(c => args[0].slice(0, c.n)) };
  else if (kind === 'guess') { const r = AI.localGuess(v, level, who); o = { talk: r.talk.map(t => ({ who: t.who === who[0] ? '甲' : '乙', say: t.text })), picks: r.picks.map(p => ({ word: p.w, why: p.why })) }; }
  const text = kind === 'ask' ? AI.localAsk(v, level, who, word) : '好的，这是结果：\n```json\n' + JSON.stringify(o) + '\n```'; // 故意多说两句，考一考解析
  return { text, in: 0, out: 0 };
} };
