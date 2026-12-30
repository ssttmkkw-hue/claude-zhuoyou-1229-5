// AI 自对弈统计：node test/sim.js <red难度> <blue难度> [full|quick] [局数]
const assert = require('assert'), L = require('../words.js'), E = require('../engine.js'), AI = require('../ai.js');
const ai = { spy: 'ai', guess: 'ai' }, mk = size => AI.deal(E, { pool: L.words, size, seats: { red: ai, blue: ai } });
const ids = require('../cast.js').CAST.map(c => c.id), { Themes } = require('../themes.js'); let who;
const [red = 'normal', blue = 'normal', size = 'full', N = 400] = process.argv.slice(2);
function play(lv, size) { const g = mk(size); let k = 0; const o = [...ids].sort(() => Math.random() - .5); who = { red: o.slice(0, 3), blue: o.slice(3, 6) }; while (g.phase !== 'over' && k++ < 200) { const l = lv[g.turn]; if (g.phase === 'clue') E.giveClue(g, AI.localClue(E.spyView(g), l, w => E.checkClue(g, w), { who: who[g.turn][0] })); else { const me = g.turn, r = g.round; for (const p of AI.localGuess(E.guessView(g), l, who[g.turn].slice(1)).picks) { E.pick(g, g.cards.findIndex(c => c.w === p.w)); if (g.phase !== 'guess' || g.round !== r) break; } if (g.phase === 'guess' && g.round === r) E.endTurn(g); } } assert.equal(g.phase, 'over'); return g; }
let f = 0, d = 0, r = 0, h = 0, w = 0, big = 0, c = 0, th = 0;
for (let i = 0; i < N; i++) { const g = play({ red, blue }, size); w += g.winner === 'red'; f += g.winner === g.first; d += g.reason === 'death'; r += g.round; g.events.forEach(e => { if (e.t === 'clue') { c++; th += Themes.by.has(e.w); big += e.n > 1; } if (e.t === 'pick') h += e.o === e.team; }); }
const p = (x, n = N) => (100 * x / n).toFixed(0) + '%';
console.log(`${size} ${red}/${blue}: 红胜 ${p(w)} 先手胜 ${p(f)} 致命词 ${p(d)} 平均 ${(r / N).toFixed(1)} 轮 每轮猜中 ${(h / r).toFixed(2)} 数量≥2 ${p(big, c)} 有梗 ${p(th, c)}`);
