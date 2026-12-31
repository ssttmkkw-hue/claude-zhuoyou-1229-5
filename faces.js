// 角色头像：art/ 里的透明底小图，本地模型画的（来源见 art/README.txt）。raw 给 SVG 里用，face 是圆头像
const FACE = (() => {
  const ids = ['mao', 'gui', 'ying', 'ta', 'xiao', 'huan', 'tu', 'xiong', 'you', 'fox', 'whale'], src = id => `art/${ids.includes(id) ? id : 'you'}.webp`;
  const keep = typeof Image === 'undefined' ? [] : ids.map(id => Object.assign(new Image(), { src: src(id) })); // 先取好，出场时不闪
  const raw = id => `<image href="${src(id)}" width="100" height="100"/>`;
  const face = (id, team = '', cls = '') => `<span class="av ${team} ${cls}"><svg viewBox="0 0 100 100" aria-hidden="true">${raw(id)}</svg></span>`;
  return { raw, face, keep };
})();
