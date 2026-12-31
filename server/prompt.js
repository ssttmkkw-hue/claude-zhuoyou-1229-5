'use strict';
// 网页只交局面，提示词在这里拼：词必须是词库里的，线索必须是短词，别的一概不收。这样拿到网址的人也没法把它当免费聊天接口用
const AI = require('../ai.js'), { links } = require('../words.js'), { CASTBY } = require('../cast.js');
const bad = () => { throw Object.assign(new Error('bad_request'), { code: 'bad_request' }); }, must = x => x || bad();
const arr = (x, n) => must(Array.isArray(x) && x.length <= n) && x, int = (x, a, b) => must(Number.isInteger(x) && x >= a && x <= b) && x;
const word = w => must(typeof w === 'string' && links.has(w)) && w, words = x => arr(x, 25).map(word);
const clue = w => must(typeof w === 'string' && /^[\p{L}\p{N}]{1,8}$/u.test(w)) && w, num = n => n === 99 ? 99 : int(n, 0, 9);
const level = l => must(typeof l === 'string' && Object.hasOwn(AI.LEVEL, l)) && l, who = w => must(w === 'you' || typeof w === 'string' && Object.hasOwn(CASTBY, w)) && w;
const obj = v => must(v && typeof v === 'object') && v;
const flips = x => arr(x, 12).map(p => ({ w: word(obj(p).w), hit: !!p.hit, cover: !!p.cover, bonus: !!p.bonus, own: !!p.own, foe: !!p.foe }));
const table = v => (obj(v), { words: words(v.words), clue: { w: clue(obj(v.clue).w), n: num(v.clue.n) }, hits: int(v.hits, 0, 9), left: int(v.left, 0, 9), theirLeft: int(v.theirLeft, 0, 9), picks: v.picks ? int(+v.picks, 0, 25) : 0,
  past: arr(v.past, 60).map(r => ({ mine: !!r.mine, w: clue(r.w), n: num(r.n), hits: int(r.hits ?? 0, 0, 9), picks: flips(r.picks) })), now: flips(v.now || []) });
const READ = {
  clue: ([v, l, w, no, likes]) => [(obj(v), { mine: words(v.mine), theirs: words(v.theirs), neutral: words(v.neutral), death: words(v.death), used: arr(v.used, 160).map(clue), left: v.mine.length, theirLeft: v.theirs.length }), level(l), who(w), arr(no || [], 8).map(x => String(x).slice(0, 40)), ['活', '影', '典'].includes(likes) ? likes : ''],
  trial: ([ws, cs]) => [words(ws), arr(cs, 6).map(c => ({ w: clue(obj(c).w), n: num(c.n) }))],
  guess: ([v, l, w]) => [table(v), level(l), arr(w, 2).map(who)],
  ask: ([v, l, w, x]) => [table(v), level(l), who(w), x ? word(x) : ''],
};
function build(q) {
  must(q && typeof q.kind === 'string' && Object.hasOwn(READ, q.kind) && Array.isArray(q.args));
  let args; try { args = READ[q.kind](q.args); } catch { bad(); }
  return { kind: q.kind, args, json: q.kind !== 'ask', prompt: AI[q.kind + 'Prompt'](...args), effort: q.kind !== 'ask' && args[1] === 'hard' ? 'medium' : 'low' };
}
// 回话里可能夹着说明文字，取最外层的那个大括号
function parse(t) { const a = t.indexOf('{'), b = t.lastIndexOf('}'); try { return JSON.parse(t.slice(a, b + 1)); } catch { throw Object.assign(new Error('bad_answer'), { code: 'bad_answer' }); } }
module.exports = { build, parse };
