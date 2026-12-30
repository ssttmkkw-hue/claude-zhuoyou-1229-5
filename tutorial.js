// 图片教程：前几页看图，后两页动手。每页一句话。
const TUTORIAL = (() => {
  const f = (id, x, y, s = .7) => `<g transform="translate(${x} ${y}) scale(${s})">${FACE.raw(id)}</g>`;
  const C = { r: ['#d63a22', '#fff'], b: ['#2461c9', '#fff'], n: ['#a39a80', '#fff'], d: ['#17120f', '#fff'], x: ['#fbf4e2', '#1d1a16'], lr: ['#ffd9cd', '#b3230e'], lb: ['#d3e4ff', '#1447a3'], ln: ['#e9dfc6', '#5d5542'] };
  const tile = (x, y, w, k = 'x', s = 1) => `<g transform="translate(${x} ${y}) scale(${s})"><rect y="5" width="68" height="46" rx="8" fill="#2aa58b"/><rect y="2" width="68" height="46" rx="8" fill="#d9c99f"/><rect width="68" height="44" rx="8" fill="${C[k][0]}"/><text x="34" y="29" text-anchor="middle" font-family="'Noto Serif SC',serif" font-weight="900" font-size="20" fill="${C[k][1]}">${w}</text></g>`;
  const say = (x, y, w, t, dir = 'l') => `<g transform="translate(${x} ${y})"><path d="M10 0h${w - 20}q10 0 10 10v20q0 10-10 10H10Q0 40 0 30V10Q0 0 10 0z" fill="#fff"/><path d="${dir === 'l' ? 'M4 24l-14 10 18 0z' : `M${w - 4} 24l14 10-18 0z`}" fill="#fff"/><text x="${w / 2}" y="26.500" text-anchor="middle" font-weight="700" font-size="17" fill="#1d1a16">${t}</text></g>`;
  const mark = (x, y, ok) => `<g transform="translate(${x} ${y})"><circle r="12" fill="${ok ? '#1c9a6c' : '#d63a22'}" stroke="#fff" stroke-width="2"/><path d="${ok ? 'M-5 0l4 4 7-8' : 'M-4 -4l8 8M4 -4l-8 8'}" stroke="#fff" stroke-width="3" fill="none" stroke-linecap="round" stroke-linejoin="round"/></g>`;
  const t = (x, y, s, c = '#fff', z = 16) => `<text x="${x}" y="${y}" text-anchor="middle" font-weight="700" font-size="${z}" fill="${c}">${s}</text>`;
  const pic = s => `<svg viewBox="0 0 320 250" role="img">${s}</svg>`;
  const arrow = (x, y, r = 0) => `<path transform="translate(${x} ${y}) rotate(${r})" d="M-12-4H2v-7L15 0 2 11V4h-14z" fill="#ffd166"/>`;
  const W = [['冰川', 'lr'], ['闹钟', 'lb'], ['船长', 'lr'], ['竹子', 'ln'], ['钥匙', 'd'], ['钢琴', 'lr'], ['火锅', 'lb'], ['西瓜', 'ln'], ['月亮', 'lb']];
  const mini = (x, y, open, s = .62) => W.map(([w, k], i) => tile(x + i % 3 * 46, y + Math.floor(i / 3) * 36, w, open ? k : 'x', s)).join('');
  return [
    { t: '一眼看懂', pic: pic(`<rect width="320" height="250" fill="#0b5752"/><rect y="172" width="320" height="78" fill="#083f3d"/>` + f('gui', 8, 26, .82) + say(98, 34, 122, '泰坦尼克 2') + f('ta', 232, 78, .78) + tile(98, 98, '冰川', 'r', .9) + tile(166, 98, '船长', 'r', .9) + mark(156, 100, 1) + mark(224, 100, 1) + `<rect x="0" y="172" width="160" height="78" fill="#d63a22"/><rect x="160" y="172" width="160" height="78" fill="#17120f"/>` + tile(16, 188, '全找齐', 'lr', .8) + t(112, 216, '赢', '#fff', 26) + tile(176, 188, '致命', 'd', .8) + `<rect x="176" y="188" width="54" height="35" rx="6" fill="none" stroke="#d63a22" stroke-width="2"/>` + t(272, 216, '输', '#fff', 26)) },
    { t: '只有线索方看得见颜色', pic: pic(`<rect width="160" height="250" fill="#b8301b"/><rect x="160" width="160" height="250" fill="#0b5752"/>` + f('gui', 44, 12, .72) + t(80, 104, '线索方') + mini(10, 122, 1) + f('ta', 176, 12, .72) + f('mao', 240, 12, .72) + t(240, 104, '猜词方') + mini(170, 122, 0)) },
    { t: '一句话，连几个词', pic: pic(`<rect width="320" height="250" fill="#0b5752"/>` + `<g stroke="#ffd166" stroke-width="3" stroke-dasharray="2 7" stroke-linecap="round" fill="none"><path d="M160 80Q70 100 56 160M160 80v78M160 80q90 20 104 80"/></g><rect x="82" y="28" width="156" height="54" rx="12" fill="#fbf4e2"/>` + t(142, 63, '泰坦尼克', '#1d1a16', 24) + `<circle cx="214" cy="55" r="16" fill="#d63a22"/>` + t(214, 62, '3', '#fff', 20) + tile(20, 160, '冰川', 'lr', 1.060) + tile(124, 160, '船长', 'lr', 1.060) + tile(228, 160, '钢琴', 'lr', 1.060) + t(56, 232, '撞上了', '#b9d6cf', 14) + t(160, 232, '陪到最后', '#b9d6cf', 14) + t(264, 232, '弹到沉', '#b9d6cf', 14)) },
    { t: '翻开之后', pic: pic(`<rect width="320" height="250" fill="#0b5752"/>` + [['r', '己方', '接着翻', 14], ['b', '对方', '换对面', 74], ['n', '中立', '换对面', 134], ['d', '致命', '当场输', 194]].map(([k, w, r, y]) => tile(34, y - 4, w, k, 1.050) + arrow(150, y + 19) + t(230, y + 26, r, k === 'd' ? '#ff9d8a' : '#fff', 20)).join('')) },
    { t: '试试看：猜满，再多翻一个', play: { clue: '堵车', n: 2, t: '翻开两个和它有关的词', next: '再找一个', full: '猜满了，还能多翻一个。上轮「蝙蝠侠」漏了谁？', done: '补上了，漂亮！', stop: '收手也对。其实还能补上轮的「面具」',
      tiles: [['蜗牛', 'r', '旁边那只都超过去了'], ['月饼', 'n'], ['面具', 'r', '不过它是上轮漏的'], ['玫瑰', 'b'], ['司机', 'r', '都在叹气'], ['钥匙', 'd']] } },
    { t: '试试看：没把握就收手', play: { clue: '海边', n: 2, stopAt: 1, t: '先翻一个最有把握的', next: '剩下的都不像？那就收手', full: '猜满了', done: '猜满了', stop: '稳。漏的那个，下轮可以补',
      tiles: [['闹钟', 'd'], ['沙滩', 'r', '一点没错'], ['律师', 'r', '真被你蒙中了'], ['火锅', 'b'], ['竹子', 'n'], ['键盘', 'b']] } },
    { t: '试试看：你来出线索', give: { own: ['雨伞', '袜子'], bad: '信用卡', opts: [['失物招领', 1, '两个都连上了，还不碰致命词'], ['购物', 0, '队友第一个想到信用卡，输了'], ['下雨', 2, '违规：棋盘上的「雨伞」已经有「雨」字']] } },
  ];
})();
