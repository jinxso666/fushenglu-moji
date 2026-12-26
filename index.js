import * as E from './engine.js';
import {
  clone,
  eq,
  uid,
  by,
  textOf,
  order,
  entry,
  sorted,
  builtin,
  groupIndex,
  validate,
  changes,
  splice,
} from './engine.js';
import { openStore } from './store.js';
const url = (f) => new URL(f, import.meta.url).href,
  face = url('huahua.png');
const ctx = () => globalThis.SillyTavern?.getContext?.();
const manager = () => ctx()?.getPresetManager?.('openai');
const liveName = () => ctx()?.chatCompletionSettings?.preset_settings_openai;
const val = (p, k) => p?.[k] ?? '';
const json = (x) => JSON.stringify(x, null, 2);
const esc = (s) =>
  String(s ?? '').replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c],
  );
const button = (a, t, c = '', k = '', tip = '') =>
  `<button type="button" data-act="${a}" data-k="${esc(k)}" class="${c}" title="${esc(tip || t)}">${esc(t)}</button>`;
const opt = (a, v) =>
  a
    .map((i) => {
      let [k, n] = Array.isArray(i) ? i : [i, i];
      return `<option value="${esc(k)}" ${String(k) === String(v) ? 'selected' : ''}>${esc(n)}</option>`;
    })
    .join('');
const sel = (id, a, v) => `<select id="${id}" aria-label="${id}">${opt(a, v)}</select>`;
const box = (k, n, v) =>
  `<label class="cb"><input id="${k}" type="checkbox" ${v ? 'checked' : ''}>${esc(n)}</label>`;
const field = (id, n, v, type = 'text') =>
  `<label class="field">${esc(n)}<input id="${id}" type="${type}" value="${esc(v)}"></label>`;
const area = (id, v, rows = 7) => `<textarea spellcheck="false" id="${id}" rows="${rows}">
${esc(v)}</textarea>`;
const note = (s) => `<div class="note">${esc(s)}</div>`;
const stamp = (t) => new Date(t).toLocaleString('zh-CN', { hour12: false });
const icon = '<img alt="" src="' + face + '">';
const svg = (paths) =>
  '<svg width="19" height="19" viewBox="0 0 24 24" stroke="currentColor" stroke-width="1.7" fill="none" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="' +
  paths +
  '"/></svg>';
const bamboo =
  '<svg aria-hidden="true" class="bamboo" viewBox="0 0 85 94" fill="currentColor"><path d="M0 11Q32 24 56 57M18 22q25 0 39 8M32 33Q34 51 29 66" fill="none" stroke="currentColor" stroke-width="1.3"/><path d="M20 21Q30 6 58 12Q39 14 20 21M41 24Q67 22 78 39Q58 27 41 24M54 29Q69 37 70 55Q58 42 54 29M38 38Q54 46 56 72Q46 56 38 38M32 45Q19 51 15 79Q27 63 32 45M32 49Q40 69 29 90Q31 69 32 49M18 22Q20 42 2 57Q15 31 18 22"/></svg>';
const glyph = [
  'M4 20l1-5L16 4l4 4L9 19zM6 14l4 4m2-10 4 4',
  'M3 20V5h7v15zm11 0V5h7v15zM3 10h7m4 4h7',
  'M3 6l2 2 3-4m3 2h9M3 13l2 2 3-4m3 2h6M4 20h9M15 21q1-6 8-7-1 7-8 7',
  'M3 5v5h5M3 10a9 9 0 1 1 1.5 7M12 7v6l3 2',
  'M4 4v16m5-16v16M3 4h7M3 20h7M3 10h2m3 4h2m3-9 4-1 4 15-4 1zm2 7 4-1',
];
const modes = ['编辑', '对比', '本次修改', '历史', '资料库'];
const root = document.createElement('div');
root.id = 'jiaomo-root';
root.hidden = true;
const shadow = root.attachShadow({ mode: 'open' }),
  $ = (s) => shadow.querySelector(s),
  all = (s) => Array.from(shadow.querySelectorAll(s)),
  V = (id) => $('#' + id)?.value || '',
  C = (id) => !!$('#' + id)?.checked;
shadow.innerHTML =
  '<link rel="stylesheet" href="' +
  url('style.css') +
  '"><div id="app"><header></header><div id="work"><aside></aside><main></main></div><footer></footer><div id="layer" hidden></div><div id="msg" hidden role="status"></div></div>';
let compareOverview = true,
  rightOnlyId = '',
  entryProps = false,
  parameterPage = false,
  groupMenu = false,
  multiMode = false,
  compareFilter = 'changed',
  pairCache = null;
let db,
  S,
  w,
  tab = 0,
  account = '',
  opening = false,
  locked = false,
  queue = Promise.resolve(),
  tasks = [],
  drops = [],
  saveTimer,
  toastTimer,
  waitDraw,
  stage,
  stageDiff,
  writeFailed = false;
let selected = new Set(),
  lastPick,
  filter = '',
  onlyDiff = false,
  onlySelected = false,
  showSide = true,
  showProps = false,
  refOpen = false,
  refKey,
  refId,
  refSearch = '',
  refPins = [],
  listId,
  activeHist,
  historyRows = [],
  histFilter = '',
  inFocus = false,
  dragged,
  readSide = '',
  view = {},
  lastRange = {},
  scrollMap = {},
  actionModal = null,
  modalId = 0,
  tokenId = 0,
  showHelp = false;
let nextCandidate = null;
const pNow = () => by(w.data, w.id),
  doc = (id) => S.docs.find((v) => v.key === id);
function toast(s, delay = 3600) {
  let m = $('#msg');
  m.textContent = s;
  m.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => (m.hidden = true), delay);
}
function warn(e) {
  console.warn('[校墨]', e?.message || e);
  toast(e?.message || String(e), 6500);
}
function status(s) {
  if ($('#saveStatus')) $('#saveStatus').textContent = writeFailed ? '未保存！' : s;
}
function theme() {
  $('#app').dataset.theme = S.theme;
  $('#app').classList.toggle('noBear', !!S.hideBear);
  $('#app').style.setProperty('--fs', S.fs + 'px');
  $('#app').style.setProperty('--lh', S.lh);
  $('#app').style.setProperty('--font', S.font || 'inherit');
  $('#app').style.setProperty('--panew', S.width + 'px');
}
function schedule(delay = 300) {
  status('正在保存…');
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => flush().catch(warn), delay);
}
function flush() {
  clearTimeout(saveTimer);
  if (!S || !db) return Promise.resolve();
  const snapshot = clone(S),
    adds = tasks.splice(0),
    del = drops.splice(0);
  const run = queue.then(async () => {
    if (writeFailed) {
      tasks.unshift(...adds);
      drops.unshift(...del);
      throw Error('本地写入受阻。请导出完整备份后重新打开。');
    }
    try {
      await db.write(snapshot, adds, del);
      status('草稿已保存');
    } catch (e) {
      tasks.unshift(...adds);
      drops.unshift(...del);
      writeFailed = true;
      status('未保存！');
      throw e;
    }
  });
  queue = run.catch(() => {});
  return run;
}
function pop(title, body, submit = null, ok = '确定', wide = false) {
  const layer = $('#layer');
  modalId++;
  actionModal = submit;
  layer.innerHTML = `<section class="modal ${wide ? 'wide' : ''}" role="dialog" aria-modal="true" aria-label="${esc(title)}"><div class="bar"><h2>${esc(title)}</h2><i></i>${button('dismiss', '×', 'plain')}</div><div class="mb">${body}</div><div class="bar end">${button('dismiss', submit ? '取消' : '关闭')}${submit ? button('submit', ok, 'primary') : ''}</div></section>`;
  layer.hidden = false;
  $('.modal textarea, .modal input:not([type=checkbox])')?.focus();
}
function dismiss() {
  modalId++;
  $('#layer').hidden = true;
  $('#layer').innerHTML = '';
  actionModal = null;
}
async function submit() {
  const id = modalId;
  let fn = actionModal;
  if (!fn) return;
  const el = $('[data-act=submit]');
  if (el?.disabled) return;
  el.disabled = true;
  try {
    if ((await fn()) !== false && modalId === id) dismiss();
  } finally {
    el.disabled = false;
  }
}
function ask(t, s, fn, yes = '确认') {
  pop(t, note(s), fn, yes);
}
function download(name, data) {
  let a = document.createElement('a');
  a.href = URL.createObjectURL(
    new Blob([typeof data === 'string' ? data : json(data)], { type: 'application/json;charset=utf-8' }),
  );
  a.download = name.replace(/[\\/:*?"<>|]/g, '_');
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 60000);
}
function chooseFile(fn, multiple = false) {
  const el = document.createElement('input');
  el.type = 'file';
  el.accept = '.json,.txt,.md';
  el.multiple = multiple;
  el.onchange = async () => {
    try {
      for (const file of el.files) {
        await fn(await file.text(), file.name.replace(/\.[^.]+$/, ''));
      }
    } catch (e) {
      warn(e);
    }
  };
  el.click();
}
function copy(s) {
  if (!s) return toast('没有可复制的内容');
  navigator.clipboard
    ?.writeText(s)
    .then(() => toast('已复制'))
    .catch(() => pop('复制文字', area('copytext', s))) || pop('复制文字', area('copytext', s));
}
function presets() {
  const t = manager()?.getPresetList?.();
  if (!t) return [];
  return Object.entries(t.preset_names || {})
    .map(([k, v]) => ({ name: k, data: t.presets[v] }))
    .filter((x) => x.data);
}
const options = () => S.docs.map((d) => [d.key, d.name]);
function ids(d, markers = true) {
  return sorted(d.data, d.g)
    .filter((p) => markers || !p.marker)
    .map((p) => [p.identifier, p.name || p.identifier]);
}
function defaults() {
  return {
    schema: 1,
    theme: 'follow',
    fs: 18,
    lh: 1.86,
    font: '',
    width: 248,
    docs: [],
    items: [],
    active: '',
    tab: 0,
    days: 30,
    long: 180,
    filter: { mode: 'char' },
    sync: true,
    scope: 'paragraph',
    expiry: {},
    templates: [],
    macros: [],
    bookmarks: [],
  };
}
function create(data, name, saved = false, activate = true) {
  validate(data);
  const g = groupIndex(data);
  const p = sorted(data, g).find((p) => !p.marker);
  const d = {
    key: uid(),
    name,
    data: clone(data),
    base: clone(data),
    disk: saved ? clone(data) : null,
    source: saved ? name : '',
    id: p?.identifier || data.prompts[0]?.identifier,
    g,
    start: Date.now(),
    session: uid(),
    right: {},
    reviews: {},
    pin: [],
    notes: {},
    locks: [],
    position: {},
    groups: {},
    fixed: {},
  };
  S.docs.push(d);
  if (activate) switchDoc(d.key);
  else schedule();
  return d;
}
function switchDoc(key) {
  finish();
  w = doc(key);
  S.active = key;
  tab = 0;
  parameterPage = false;
  entryProps = false;
  rightOnlyId = '';
  compareOverview = true;
  reset();
  render();
  schedule();
}
function reset() {
  selected.clear();
  filter = '';
  multiMode = false;
  groupMenu = false;
  onlySelected = false;
  onlyDiff = false;
  lastPick = null;
  refOpen = false;
  inFocus = false;
  readSide = '';
  activeHist = null;
  lastRange = {};
  scrollMap = {};
  showSide = innerWidth > 780;
}
function record(d, label, type = 'auto', data = d.data, note = '', extra = {}) {
  let r = {
    key: d.key,
    session: d.session,
    name: d.name,
    label,
    type,
    id: uid(),
    time: Date.now(),
    data: clone(data),
    note,
    ...extra,
  };
  tasks.push(r);
  return r;
}
function remember(d, prev, label) {
  if (eq(prev, d.data)) return;
  d.undo ??= [];
  d.redo = [];
  let r = record(d, label, 'op', prev, '', { after: clone(d.data), focus: d.id });
  d.undo.push(r.id);
  d.undo = d.undo.slice(-80);
  d.changed = true;
}
function finish() {
  clearTimeout(stageDiff);
  if (stage) {
    remember(stage.d, stage.prev, stage.label);
    stage = null;
    schedule(10);
  }
}
function begin(d, label) {
  if (stage && stage.d !== d) finish();
  if (!stage) stage = { d, label, prev: clone(d.data) };
  clearTimeout(stageDiff);
  stageDiff = setTimeout(finish, 1950);
}
function transact(label, fn, d = w, large = false) {
  finish();
  let before = clone(d.data),
    meta = [d.g, d.id];
  try {
    fn(d.data);
    validate(d.data);
  } catch (e) {
    d.data = before;
    [d.g, d.id] = meta;
    throw e;
  }
  if (eq(before, d.data)) return;
  if (large) record(d, label + ' · 之前', 'auto', before);
  remember(d, before, label);
  if (large) record(d, label + ' · 之后');
  repair(d);
  schedule(10);
}
function repair(d) {
  if (!d.data.prompt_order[d.g]) d.g = groupIndex(d.data);
  if (!by(d.data, d.id)) d.id = sorted(d.data, d.g)[0]?.identifier;
  for (let id of selected) if (!by(w?.data, id)) selected.delete(id);
}
async function undo(redo = false, d = w) {
  finish();
  await flush();
  let from = redo ? d.redo : d.undo,
    to = redo ? d.undo : d.redo;
  if (!from?.length) return toast(redo ? '没有可重做的操作' : '没有可撤销的操作');
  let r = await db.one(from.at(-1));
  if (!r) return toast('历史记录已清理');
  const before = d.data;
  d.data = clone(redo ? r.after : r.data);
  to.push(from.pop());
  record(d, (redo ? '重做' : '撤销') + ' · ' + r.label, 'op', before, '', { after: clone(d.data) });
  repair(d);
  d.changed = true;
  resetReview();
  render();
  schedule();
}
function leaveEntry() {
  finish();
  if (w?.changed) {
    record(w, '切换条目 · ' + (pNow()?.name || '编辑'), 'auto');
    w.changed = false;
  }
}
function selectEntry(id) {
  leaveEntry();
  w.id = id;
  parameterPage = false;
  rightOnlyId = '';
  compareOverview = false;
  lastRange = {};
  readSide = '';
  inFocus = false;
  activeHist = null;
  onlySelected = false;
  if (tab > 1) tab = 0;
  if (tab === 1) autoMatch();
  if (innerWidth < 780) showSide = false;
  render();
  schedule();
}
function expires(r) {
  if (r.star || r.type === 'manual') return 0;
  const days = r.type === 'op' ? S.days : S.long;
  let start = r.type === 'op' ? S.expiry[r.session] : r.time;
  return start && days ? start + days * 86400000 : 0;
}
async function init() {
  if (opening || !root.hidden) return;
  opening = true;
  try {
    if (!S) {
      let mod;
      try {
        mod = await import('/scripts/user.js');
      } catch {}
      account = mod?.getCurrentUserHandle?.() || ctx()?.accountStorage?.getItem('jiaomo-account');
      if (!account) {
        let st = ctx()?.accountStorage;
        account = st ? uid() : 'local';
        st?.setItem('jiaomo-account', account);
      }
      db = await openStore(account);
      const stored = await db.get();
      S = { ...defaults(), ...stored };
      if (S.busy) delete S.busy;
      w = doc(S.active) || S.docs[0];
      if (!w) {
        const t = presets().find((x) => x.name === liveName()) || presets()[0];
        if (t?.data?.prompts) create(t.data, t.name, true);
      }
      const rows = await db.titles();
      for (const r of rows) {
        let until = expires(r);
        if (until && until < Date.now()) drops.push(r.id);
      }
      if (drops.length) schedule(20);
      tab = w ? S.tab : 0;
      reset();
      showSide = innerWidth > 780;
    }
    root.hidden = false;
    theme();
    render();
    if (!w) openDialog();
  } catch (e) {
    warn(e);
    root.hidden = false;
    $('#app').dataset.theme = 'day';
    $('main').textContent = '无法打开校墨：' + e.message;
    header();
  } finally {
    opening = false;
  }
}
function close() {
  finish();
  rememberScroll();
  flush().catch(warn);
  dismiss();
  root.hidden = true;
}
function header() {
  $('header').innerHTML =
    `<button data-act="side" class="brand" title="显示或收起条目目录">${icon}<strong>浮生录·校墨</strong></button><nav>${modes.map((m, i) => button('tab', m, tab === i ? 'on' : '', i).replace('>' + m, '>' + svg(glyph[i]) + m)).join('')}</nav><i></i><small id="saveStatus">${writeFailed ? '未保存！' : '本地草稿'}</small>${button('open', '打开')}${button('save', '保存到酒馆', 'primary')}${button('help', '说明', 'plain')}${button('settings', '设置', 'plain')}${button('close', '×', 'plain big', '', '关闭校墨')}</button>`.replace(
      '</button></button>',
      '</button>',
    );
}
function footer() {
  $('footer').innerHTML =
    button('side', '☰', 'plain', '', '条目目录') +
    button('undo', '↶ 撤销', 'plain') +
    button('redo', '↷ 重做', 'plain') +
    '<small id="stat"></small><i></i>' +
    button('snapshot', '保存版本', 'plain') +
    button('export', '导出预设', 'plain') +
    button('more', '更多 ⋯', 'plain');
  stat();
}
function stat() {
  let p = w && pNow();
  if (!$('#stat')) return;
  let s = textOf(p);
  $('#stat').textContent = (w?.name || '') + '  ·  ' + s.length + ' 字符　' + s.split('\n').length + ' 行';
  let n = ++tokenId;
  if (s && ctx()?.getTokenCountAsync && S.count)
    setTimeout(async () => {
      if (n !== tokenId) return;
      try {
        let z = await ctx().getTokenCountAsync(s);
        if (n === tokenId) $('#stat').textContent += '　≈ ' + z + ' tokens';
      } catch {}
    }, 450);
}
function render() {
  if (!S) return;
  S.tab = tab;
  theme();
  header();
  footer();
  if (writeFailed) status('未保存！');
  $('#work').className = showSide && !inFocus && !readSide && tab !== 4 ? '' : 'no-side';
  if (!w) {
    $('footer').innerHTML = '';
    $('aside').innerHTML = '';
    $('main').innerHTML =
      '<div class="empty">' +
      icon +
      '<h2>浮生录·校墨</h2>' +
      button('open', '打开预设', 'primary') +
      button('import', '导入 JSON') +
      button('restoreBackup', '恢复完整备份') +
      '</div>';
    return;
  }
  sidebar();
  $('main').className = '';
  if (tab === 0) {
    if (parameterPage) parameterEditor();
    else edit();
  }
  if (tab === 1) {
    if (compareOverview) overview();
    else if (rightOnlyId) previewExclusive();
    else review();
  }
  if (tab === 2) summary();
  if (tab === 3) history().catch(warn);
  if (tab === 4) library();
}
function sidebar() {
  const top = $('#list')?.scrollTop || 0;
  if (tab === 1 && doc(w.right.key) && !compareOverview) {
    comparisonSidebar(top);
    return;
  }
  if (tab === 1 && compareOverview) {
    $('aside').innerHTML = '';
    $('#work').classList.add('no-side');
    return;
  }
  $('aside').innerHTML =
    `<div class="asideHead"><div class="bar">${sel('docs', options(), w.key)}${button('open', '＋', 'plain big')}${button('side', '×', 'plain mobile')}</div>
 <input id="find" value="${esc(filter)}" placeholder="搜标题、正文或 ID">
 <div class="bar">${button('multi', selected.size || multiMode ? '退出多选' : '多选', 'plain', '', 'Ctrl 或 ⌘ 加选，Shift 连选，拖动所选条目一起移动')}${button('onlyDiff', onlyDiff ? '本轮改动 ✓' : '本轮改动', 'plain', '', '相对于打开时的原稿')}${button('new', '新建', 'plain')}</div></div>
 <div class="listarea"><div id="list"></div><div class="mascot">${bamboo}${icon}</div></div><div id="batchbar"></div><div class="bar sfoot">${button('manage', '条目管理', 'plain')}${button('groups', '顺序组', 'plain', '', '聊天补全发送顺序；通常只需主顺序')}</div><div id="groupPanel" ${groupMenu ? '' : 'hidden'}>${groupControl()}</div>`;
  list();
  $('#list').scrollTop = top;
  batchStrip();
}
function showList() {
  let arr = sorted(w.data, w.g),
    d = doc(w.right.key);
  return arr
    .sort((p, q) => Number(w.pin.includes(q.identifier)) - Number(w.pin.includes(p.identifier)))
    .filter((p) => {
      const id = p.identifier;
      if (onlySelected && !selected.has(id)) return false;
      if (onlyDiff) {
        const q = tab === 1 && d ? E.counterpart(p, d.data) : by(w.base, id);
        const source = tab === 1 && d ? d.data : w.base;
        if (
          q &&
          eq(q, p) &&
          eq(entry(w.data, id, w.g), entry(source, q.identifier, tab === 1 && d ? d.g : w.g)) &&
          order(source, tab === 1 && d ? d.g : w.g).findIndex((e) => e.identifier === q.identifier) ===
            order(w.data, w.g).findIndex((e) => e.identifier === id)
        )
          return false;
      }
      return [id, p.name, p.content, w.groups[id]].some((v) =>
        String(v || '')
          .toLowerCase()
          .includes(filter.toLowerCase()),
      );
    });
}
function list() {
  let rows = showList(),
    o = order(w.data, w.g);
  $('#list').innerHTML =
    rows
      .map((p) => {
        let id = p.identifier,
          i = o.findIndex((e) => e.identifier === id);
        return `<div class="row ${id === w.id ? 'current' : ''} ${selected.has(id) ? 'chosen' : ''}" draggable="true" data-id="${esc(id)}"><button class="pick" data-act="pick" data-k="${esc(id)}" title="多选，Shift 连选">${selected.has(id) ? '✓' : i < 0 ? '—' : String(i + 1).padStart(2, '0')}</button>${button('select', (w.pin.includes(id) ? '★ ' : '') + (w.locks.includes(id) ? '锁 ' : '') + (w.groups[id] ? '[' + w.groups[id] + '] ' : '') + (p.name || id), 'entry ' + (o[i]?.enabled === false || i === -1 ? 'off' : ''), id, (p.name || id) + ' · ' + (p.marker ? '占位符' : i < 0 ? '未使用' : o[i].enabled ? '启用' : '禁用'))}${button('rowToggle', o[i]?.enabled ? '●' : '○', 'rowtoggle', id, o[i]?.enabled ? '点击禁用' : '点击启用')}${button('peek', '↗', 'peek', id, '临时查阅').replace('↗', svg('M6 18 18 6M7 6h11v11'))}</div>`;
      })
      .join('') || note('没有匹配的条目');
  $('aside').classList.toggle('hasrows', rows.length > 0);
}
function pick(id, shift) {
  const ids = showList().map((p) => p.identifier);
  if (shift && ids.includes(lastPick)) {
    let a = ids.indexOf(lastPick),
      b = ids.indexOf(id);
    for (const v of ids.slice(Math.min(a, b), Math.max(a, b) + 1)) selected.add(v);
  } else if (selected.has(id)) selected.delete(id);
  else selected.add(id);
  lastPick = id;
  sidebar();
}
function guard(id = w.id, d = w) {
  if (d.locks.includes(id) || by(d.data, id)?.marker) throw Error('条目为占位符或已锁定，无法改写正文。');
}
function edit() {
  const p = pNow(),
    en = entry(w.data, w.id, w.g),
    locked = p?.marker || w.locks.includes(w.id);
  $('main').innerHTML =
    `<div class="title"><h2>${esc(p?.name || '空预设')}</h2><small>${!p ? '' : p.marker ? '占位符' : p.system_prompt ? '内置' : esc(roleLabel(p.role))}</small><i></i>${button('toggle', !en ? '加入顺序' : en.enabled ? '已启用' : '已禁用', en?.enabled ? 'soft' : '')}${button('props', entryProps ? '收起条目设置' : '条目设置', entryProps ? 'soft' : '')}${button('params', '预设设置')}${button('paste', '粘贴对比', 'primary')}</div>
 <div class="tools">${[
   ['compare', '预设对比'],
   ['ref', '查阅'],
   ['format', '排版'],
   ['macro', '插入宏'],
   ['regex', '正则 / 美化'],
   ['replace', '查找替换'],
   ['check', '检查'],
   ['copy', '复制'],
   ['collect', '收藏'],
   ['lock', w.locks.includes(w.id) ? '解锁' : '锁定'],
   ['duplicate', '复制条目'],
   ['manage', '更多操作'],
 ]
   .map(([a, t]) => button(a, t, 'plain'))
   .join('')}</div>
 <div class="body"><div class="paper edit">${p ? (locked && p.marker ? note('由酒馆在发送时填入。可调整位置和启用状态。') : '') : note('点击左侧「新建」创建第一个条目。')}
 <textarea spellcheck="false" id="editor" ${!p || locked ? 'readonly' : ''}>${esc(textOf(p))}</textarea></div><div id="drawer" hidden></div></div>`;
  const ed = $('#editor');
  ed.value = textOf(p);
  ed.scrollTop = w.position[w.id] || 0;
  ed.onscroll = () => {
    w.position[w.id] = ed.scrollTop;
  };
  ed.oninput = () => {
    if (ed.readOnly) return;
    lastRange = {};
    begin(w, '编辑 · ' + p.name);
    p.content = lineEnd(ed.value, p.content);
    stat();
    schedule(2000);
  };
  if (refOpen) drawer();
  if (entryProps) props();
}
function lineEnd(s, old = '') {
  return String(old).includes('\r\n') ? s.replace(/\r?\n/g, '\r\n') : s;
}
const roleLabel = (x) => ({ system: '系统', user: '用户', assistant: '助手' })[x] || x || '系统';
const helpTip = (t) =>
  '<span class="hint" title="' + esc(t) + '" tabindex="0" aria-label="' + esc(t) + '">?</span>';
function groupControl() {
  return (
    '<label class="field">预设发送顺序 ' +
    helpTip('酒馆为不同用途保存顺序组。切换只更改当前编辑的顺序组，条目正文共享。') +
    sel(
      'groupId',
      w.data.prompt_order.map((g, i) => [
        i,
        (String(g.character_id) === '100001'
          ? '聊天补全主顺序'
          : String(g.character_id) === '100000'
            ? '其他顺序（100000）'
            : '其他顺序 · ' + (i + 1)) +
          '（' +
          g.order.length +
          '项）',
      ]),
      w.g,
    ) +
    '</label>'
  );
}
function batchStrip() {
  const bar = $('#batchbar');
  if (!bar) return;
  bar.hidden = !multiMode && !selected.size;
  bar.innerHTML =
    '<div class="bar wrap"><b>已选 ' +
    selected.size +
    ' 项</b>' +
    button('all', '全选', 'plain') +
    button('none', '清空', 'plain') +
    button('unused', '移出', 'plain', '', '仅移出当前顺序组，保留条目') +
    '</div><div class="bar wrap">' +
    button('enable', '启用') +
    button('disable', '禁用') +
    button('duplicate', '复制到…') +
    button('move', '移动到…') +
    button('delete', '删除', 'danger') +
    '</div>';
  if (!selected.size)
    bar.querySelectorAll('.bar:last-child button,[data-act=unused]').forEach((b) => (b.disabled = true));
}
function props() {
  const p = pNow();
  if (!p || !$('#drawer')) return;
  if (refOpen) {
    refOpen = false;
  }
  const old = $('#entrySettings');
  if (old) old.remove();
  const triggers = ['normal', 'continue', 'impersonate', 'swipe', 'regenerate', 'quiet'];
  const pane = document.createElement('section');
  pane.id = 'entrySettings';
  pane.className = 'entry-settings';
  const en = entry(w.data, p.identifier, w.g);
  const baseRoles = [
    ['system', '系统'],
    ['user', '用户'],
    ['assistant', '助手'],
  ];
  if (p.role && !baseRoles.some((r) => r[0] === p.role)) baseRoles.push([p.role, '原值 · ' + p.role]);
  const label = (name, tip, control) =>
    '<label class="field"><span>' + name + (tip ? ' ' + helpTip(tip) : '') + '</span>' + control + '</label>';
  pane.innerHTML =
    '<div class="bar"><b>条目设置</b><i></i>' +
    button('props', '×', 'plain') +
    '</div>' +
    '<div class="propScroll">' +
    field('pname', '条目名称', p.name) +
    (p.marker
      ? note('酒馆自动填充的占位符。可调整顺序和启用状态。')
      : label(
          '消息角色',
          '决定这条提示词以系统、用户或助手身份发送。',
          sel('role', baseRoles, p.role || 'system'),
        ) +
        label(
          '插入位置',
          '按目录顺序发送，或插入聊天历史中的指定深度。',
          sel(
            'where',
            [
              [0, '按条目顺序'],
              [1, '插入聊天记录'],
            ],
            p.injection_position ?? 0,
          ),
        ) +
        '<div id="depthFields" ' +
        (Number(p.injection_position) === 1 ? '' : 'hidden') +
        '>' +
        field('dep', '聊天深度（0 为末尾）', p.injection_depth ?? 4, 'number') +
        field('ord', '同深度顺序（数值较小先发送）', p.injection_order ?? 100, 'number') +
        '</div>' +
        box('forbid', '禁止角色卡覆盖', p.forbid_overrides) +
        '<details><summary>生成条件 ' +
        helpTip('只勾选需要发送这条提示词的操作；全部不勾选表示每种生成都发送。') +
        '</summary>' +
        triggers
          .map((t, i) =>
            box(
              't' + i,
              ['普通回复', '继续生成', '代写用户', '滑动换回复', '重新生成', '后台静默生成'][i],
              p.injection_trigger?.includes(t),
            ),
          )
          .join('') +
        '</details>') +
    '<details><summary>私人整理</summary>' +
    label(
      '目录分组',
      '只在校墨目录显示和搜索，不改变发送顺序。',
      '<input id="pgroup" list="existingGroups" value="' +
        esc(w.groups[p.identifier] || '') +
        '"><datalist id="existingGroups">' +
        [...new Set(Object.values(w.groups))]
          .filter(Boolean)
          .map((v) => '<option value="' + esc(v) + '"></option>')
          .join('') +
        '</datalist>',
    ) +
    label(
      '私人批注',
      '仅保存在校墨和完整备份中，不会向模型发送。',
      area('nt', w.notes[p.identifier] || '', 3),
    ) +
    '</details>' +
    '<details><summary>高级 · 原始字段</summary><p>条目标识（ID）用于酒馆关联顺序和校墨匹配版本，请勿随意更改。</p><code>' +
    esc(p.identifier) +
    '</code>' +
    button('rawEntry', '编辑原始字段') +
    '</details></div>';
  $('#drawer').before(pane);
  pane.addEventListener('change', (e) => {
    const k = e.target.id;
    if (!k) return;
    try {
      const id = p.identifier;
      if (k === 'pgroup' || k === 'nt') {
        if (k === 'pgroup') w.groups[id] = V(k);
        else w.notes[id] = V(k);
        sidebar();
        schedule();
        return;
      }
      transact('条目设置 · ' + p.name, () => {
        if (k === 'pname') p.name = V(k);
        if (k === 'role') p.role = V(k);
        if (k === 'where') p.injection_position = +V(k);
        if (k === 'dep' || k === 'ord') {
          const n = Number(V(k));
          if (V(k) === '' || !Number.isInteger(n) || (k === 'dep' && n < 0)) throw Error('请输入有效整数');
          p[k === 'dep' ? 'injection_depth' : 'injection_order'] = n;
        }
        if (k === 'forbid') p.forbid_overrides = C(k);
        if (/^t[0-5]$/.test(k))
          p.injection_trigger = [
            ...triggers.filter((t, i) => C('t' + i)),
            ...(p.injection_trigger || []).filter((x) => !triggers.includes(x)),
          ];
      });
      if (k === 'where') $('#depthFields').hidden = Number(p.injection_position) !== 1;
      if (k === 'pname') {
        $('main .title h2').textContent = p.name;
        sidebar();
      }
      if (k === 'role') $('main .title small').textContent = roleLabel(p.role);
    } catch (e) {
      warn(e);
      render();
    }
  });
}
function resetReview() {
  w.reviews = {};
  lastRange = {};
  inFocus = false;
}
function state() {
  const k = w.id || '_';
  return (w.reviews[k] ??= { idx: 0, marks: {}, manual: [] });
}
function autoMatch() {
  const d = doc(w.right.key);
  if (d) w.right.id = pairRows(d).find((row) => row.p?.identifier === w.id)?.q?.identifier || '';
  if (w.right.base) w.right.id = w.id;
}
function other() {
  const r = w.right,
    d = doc(r.key);
  if (r.forId && r.forId !== w.id) return { name: '请选择修改稿', s: '', missing: true };
  if (r.key && d) {
    const p = by(d.data, r.id);
    return { name: d.name + ' / ' + (p?.name || '未对应'), s: textOf(p), d, p, missing: !p };
  }
  if (r.base) {
    const p = by(w.base, r.id || w.id);
    return { name: '打开时 / ' + (p?.name || '未对应'), s: textOf(p), p, missing: !p };
  }
  return { name: r.name || '临时文字', s: r.text ?? '', missing: r.text == null };
}
function setRight(r) {
  selected.clear();
  multiMode = false;
  S.only = false;
  readSide = '';
  w.right = r;
  compareOverview = false;
  rightOnlyId = '';
  pairCache = null;
  resetReview();
  tab = 1;
  refOpen = false;
  onlyDiff = false;
  showSide = innerWidth > 1150;
  render();
  schedule();
}
function selectCompare() {
  selected.clear();
  multiMode = false;
  finish();
  if (!doc(w.right.key) && w.right.text == null && S.docs.some((d) => d !== w))
    return openComparison([...S.docs].reverse().find((d) => d !== w).key);
  tab = 1;
  compareOverview = true;
  rightOnlyId = '';
  lastRange = {};
  readSide = '';
  inFocus = false;
  refOpen = false;
  showSide = true;
  render();
  schedule();
}
function paste() {
  rememberRange();
  pop(
    '粘贴对比',
    note('粘贴正文、单一条目或完整预设 JSON。左侧已选中文字时，可只比较该选区。') +
      area('clip', '', 12) +
      box('clipPart', '只比较左边选区', !!currentRange('a')) +
      box('splitHeads', '多个 Markdown 标题分别作为条目', false),
    () => {
      let s = V('clip');
      if (!s.trim()) throw Error('请先粘贴正文');
      if ((s.trim().startsWith('{') && !s.trim().startsWith('{{')) || /^```json/.test(s.trim())) {
        let d;
        try {
          d = E.parse(s);
        } catch (e) {
          if (s.includes('"prompts"')) throw e;
        }
        if (d?.prompts) {
          addRight(d, '粘贴的预设');
          return;
        }
        if (typeof d?.content === 'string') s = d.content;
      }
      if (C('splitHeads')) {
        const arr = s
          .split(/(?=^#{1,6}\s+)/m)
          .filter((x) => x.trim())
          .map((t) => E.make(t.split('\n')[0].replace(/^#+\s*/, ''), t));
        addRight(
          {
            prompts: arr,
            prompt_order: [
              { character_id: 100001, order: arr.map((p) => ({ identifier: p.identifier, enabled: true })) },
            ],
          },
          '分段修改稿',
        );
        return;
      }
      let rg = C('clipPart') && currentRange('a');
      if (rg && tab === 1 && view.part) rg = rg.map((x) => x + view.part.start);
      if (C('clipPart') && !rg) throw Error('请先在左侧选中文字');
      setRight({
        text: s,
        forId: w.id,
        name: '粘贴的文字',
        part: rg ? { id: w.id, start: rg[0], end: rg[1], source: textOf(pNow()) } : null,
      });
    },
    '开始对比',
    true,
  );
}
function addRight(data, name) {
  const d = create(data, name, false, false);
  openComparison(d.key);
}
function rangeFrom(el) {
  if (!el) return;
  if (el.tagName === 'TEXTAREA') {
    const n = (t) => lineEnd(el.value.slice(0, t), textOf(pNow())).length;
    return [n(el.selectionStart), n(el.selectionEnd)];
  }
  const sel = shadow.getSelection?.() || window.getSelection();
  if (!sel?.rangeCount) return;
  let r = sel.getRangeAt(0);
  if (!el.contains(r.startContainer) || !el.contains(r.endContainer)) return;
  const pos = (node, i) => {
    let t = document.createRange();
    t.selectNodeContents(el);
    t.setEnd(node, i);
    return t.toString().length;
  };
  if (S.only && !inFocus && ['a', 'b'].includes(el.id)) {
    const get = (n) => (n.nodeType === 1 ? n : n.parentElement)?.closest('[data-from]');
    const start = get(r.startContainer),
      end = get(r.endContainer);
    if (!start || start !== end) return;
    const pos2 = (node, i) => {
      const t = document.createRange();
      t.selectNodeContents(start);
      t.setEnd(node, i);
      return t.toString().length;
    };
    return [
      +start.dataset.from + pos2(r.startContainer, r.startOffset),
      +start.dataset.from + pos2(r.endContainer, r.endOffset),
    ];
  }
  const offset = view.offsets?.[el.id] || 0;
  return [offset + pos(r.startContainer, r.startOffset), offset + pos(r.endContainer, r.endOffset)];
}
function rememberRange() {
  if (!w || !$('#layer').hidden || (tab === 1 && (compareOverview || rightOnlyId))) return;
  for (const [side, id] of [
    ['a', tab === 0 ? 'editor' : 'a'],
    ['b', 'b'],
    ['ref', 'refbody'],
  ]) {
    const el = $('#' + id);
    if (!el) continue;
    const rg = rangeFrom(el);
    if (rg && (rg[0] !== rg[1] || el.tagName === 'TEXTAREA' || shadow.activeElement === el))
      lastRange[side] = rg;
  }
}
function currentRange(side) {
  let r = lastRange[side];
  if (!r || r[0] === r[1]) return null;
  return [...r];
}
function fingerprint(h, a, b) {
  const s =
    h.type +
    '|' +
    (h.i ?? '') +
    '|' +
    (h.j ?? '') +
    '|' +
    a.slice(Math.max(0, h.a - 9), h.x + 9) +
    '|' +
    b.slice(Math.max(0, h.b - 9), h.y + 9);
  let x = 0;
  for (let i = 0; i < s.length; i++) x = Math.imul(x ^ s.charCodeAt(i), 16777619);
  return String(x >>> 0);
}
function compute() {
  const raw = textOf(pNow()),
    r = other(),
    st = state(),
    part = w.right.part?.id === w.id ? w.right.part : null;
  if (part && part.source !== undefined && part.source !== raw) {
    w.right.part = null;
    delete st.draft;
    toast('原文已发生变化，选区对比已暂停。请重新选取。');
    w.right.invalid = true;
    return compute();
  }
  if (w.right.invalid) {
    r.missing = true;
    r.s = '';
    r.name = '请重新选择修改稿';
  }
  let a = part ? raw.slice(part.start, part.end) : raw,
    b = r.s;
  const hs = r.missing ? [] : E.compare(a, b, S.filter, st.manual);
  hs.forEach((h, k) => {
    h.key = fingerprint(h, a, b);
    h.index = k;
  });
  if (st.anchor != null) {
    const i = hs.findIndex((h) => h.a >= st.anchor && !st.marks[h.key]);
    st.idx =
      i < 0
        ? Math.max(
            0,
            hs.findIndex((h) => !st.marks[h.key]),
          )
        : i;
    delete st.anchor;
  }
  st.idx = Math.min(st.idx, Math.max(0, hs.length - 1));
  const h = hs[st.idx],
    key = h?.key || 'all';
  if (st.draft && (st.draft.key !== key || st.draft.before !== a || st.draft.right !== b)) delete st.draft;
  view = { raw, a, b, r, st, part, hs, h, key, offsets: {} };
}
function marked(s, side, from = 0, to = s.length) {
  let out = '',
    pos = from,
    left = side === 'a';
  const ranges = view.hs
    .map((h) => ({ h, l: left ? h.a : h.b, r: left ? h.x : h.y }))
    .filter((v) => v.r >= from && v.l <= to)
    .sort((v, t) => v.l - t.l || (v.h.type === '移动' ? 1 : -1));
  const str = (l, r) => esc(s.slice(l, r)).replace(/\r/g, '&#13;');
  for (let { l, r, h } of ranges) {
    l = Math.max(from, l);
    r = Math.min(to, r);
    let act = h === view.h,
      move = h.type === '移动';
    if (move && h.also) {
      if (l >= pos) {
        out += str(pos, l);
        pos = l;
      }
      out +=
        '<span class="jump ' +
        (act ? 'active' : '') +
        '" data-idx="' +
        h.index +
        '" title="移动 ' +
        (h.i + 1) +
        ' → ' +
        (h.j + 1) +
        '"></span>';
      continue;
    }
    if (l < pos) continue;
    out += str(pos, l);
    out +=
      '<mark class="' +
      (left ? 'old ' : 'new ') +
      (act ? 'active ' : '') +
      (l === r ? 'zero ' : '') +
      (move ? 'moved ' : '') +
      (view.st.marks[h.key] ? 'done' : '') +
      '" data-idx="' +
      h.index +
      '" title="' +
      (move ? '移动 ' + (h.i + 1) + ' → ' + (h.j + 1) : h.type) +
      '">' +
      str(l, r) +
      '</mark>';
    pos = r;
  }
  return out + str(pos, to);
}
function chunk(side) {
  let { a, b, h } = view,
    s = side === 'a' ? a : b;
  if (S.only && !inFocus) {
    if (!view.hs.length)
      return (
        '<div class="diff-empty">' + (view.r.missing ? '未匹配到对应条目' : '当前正文没有差异') + '</div>'
      );
    const groups = [];
    for (const change of view.hs) {
      const l = side === 'a' ? change.a : change.b,
        r = side === 'a' ? change.x : change.y;
      const bounds = E.blockRange(s, l, r, '段落');
      const same = groups.find((g) => g[0] === bounds[0] && g[1] === bounds[1]);
      if (same) same[2].push(change.index);
      else groups.push([bounds[0], bounds[1], [change.index]]);
    }
    return groups
      .map(
        ([l, r, indices]) =>
          '<section class="diff-fragment"><button class="fragment-title" data-act="gotoDiff" data-k="' +
          indices[0] +
          '">差异 ' +
          indices.map((i) => i + 1).join('、') +
          '</button><div data-from="' +
          l +
          '">' +
          (marked(s, side, l, r) || '<span class="empty-fragment" title="此侧为空"></span>') +
          '</div></section>',
      )
      .join('');
  }
  if (!h || !inFocus) return marked(s, side);
  let partial = side === 'a' ? [h.a, h.x] : [h.b, h.y],
    r = E.blockRange(s, ...partial, inFocus ? '句子' : '段落');
  view.offsets[side] = r[0];
  return marked(s, side, ...r) || '';
}
function rememberScroll() {
  if (!w) return;
  for (const side of ['a', 'b']) {
    const n = $('#' + side);
    if (n && !inFocus && !S.only) state()[side + 'Scroll'] = n.scrollTop;
  }
}
function align() {
  if (tab !== 1 || !view.hs || S.only || inFocus || !S.align) return;
  const a = $('#a'),
    b = $('#b');
  if (!a || !b) return;
  for (const el of [a, b]) el.querySelectorAll('.alignpad').forEach((e) => e.remove());
  const done = new Set();
  for (let h of view.hs) {
    if (h.type === '移动' || h.i == null || h.j == null || done.has(h.i) || done.size > 90) continue;
    done.add(h.i);
    const m = a.querySelector('[data-idx="' + h.index + '"]'),
      n = b.querySelector('[data-idx="' + h.index + '"]');
    if (!m || !n) continue;
    const diff = m.offsetTop - n.offsetTop;
    if (Math.abs(diff) < 10) continue;
    const el = diff < 0 ? m : n;
    let node = el;
    while (node.previousSibling && !node.previousSibling.textContent.includes('\n'))
      node = node.previousSibling;
    const prev = node.previousSibling;
    if (prev?.nodeType === 3 && prev.textContent.includes('\n'))
      node = prev.splitText(prev.textContent.lastIndexOf('\n') + 1);
    let gap = document.createElement('span');
    gap.className = 'alignpad';
    gap.style.height = Math.abs(diff) + 'px';
    node.before(gap);
  }
}
function locate() {
  for (const side of ['a', 'b']) {
    const pane = $('#' + side),
      m = pane?.querySelector('.active');
    if (!m) continue;
    pane.scrollTop +=
      m.getBoundingClientRect().top - pane.getBoundingClientRect().top - pane.clientHeight * 0.38;
  }
}
function review() {
  if (!pNow()) {
    tab = 0;
    edit();
    return;
  }
  compute();
  let { a, b, raw, r, hs, h, st, part } = view;
  const d = doc(w.right.key);
  const pair = d ? pairRows(d).find((row) => row.p?.identifier === w.id) : null;
  const done = hs.filter((x) => st.marks[x.key]).length,
    later = hs.filter((x) => st.marks[x.key] === 'later').length;
  const line = h
    ? (h.type === '移动' ? '移动 ' + (h.i + 1) + ' → ' + (h.j + 1) + (h.also ? ' · 同时改字' : '') : h.type) +
      (h.maybe ? ' · 待核对' : '') +
      (h.coarse ? ' · 整段' : '')
    : '';
  const pane = (
    side,
    name,
    desc,
  ) => `<div class="pane"><div class="bar"><b>${name}</b><small title="${esc(desc)}">${esc(desc)}</small><i></i>${side === 'a' ? sel('leftEntry', ids(w), w.id) : d ? sel('rightEntry', [['', w.right.id ? '恢复自动匹配' : '未匹配，请选择'], ...ids(d)], w.right.id || '') : ''}${button('writeSide', '编辑', 'plain', side)}${button('expand', readSide ? '双栏' : '放大', 'plain', side)}</div>
 <div class="difftext" tabindex="0" id="${side}">${chunk(side)}</div></div>`;
  $('main').innerHTML =
    `<div class="title">${d ? button('pairs', '← 总览', 'soft') : button('compare', '选择预设')}<h2>${esc(pNow().name || '对比')}</h2><small>${esc(part ? '已限定选区' : pair?.how === '相似正文' ? '相似配对 · ' + Math.round(pair.score * 100) + '%（请核对）' : w.name)}</small><i></i>${button('ref', '查阅')}${d ? '' : button('paste', '粘贴对比')}${button('focus', inFocus ? '返回全文' : '专注审稿', 'soft')}</div>
 ${d ? cmpToolbar() : ''}<div class="tools">
 ${sel(
   'mode',
   [
     ['char', '逐字标记'],
     ['word', '逐词标记'],
     ['sentence', '逐句标记'],
     ['para', '逐段标记'],
   ],
   S.filter.mode,
 )}
 ${button('filters', '忽略选项', 'plain')}${button('align', S.align ? '对齐显示' : '原序显示', 'plain')}${button('sync', S.sync ? '同步滚动 ✓' : '独立滚动', 'plain')}
 ${button('fullMode', '全文', !S.only && !inFocus ? 'soft' : 'plain')}${button('only', '仅看正文差异', S.only ? 'soft' : 'plain')}${button('fontDown', 'A−', 'plain')}${button('fontUp', 'A＋', 'plain')}<i></i>
 ${button('prev', '上一处', 'plain')}${sel('diffJump', hs.length ? hs.map((z, i) => [i, i + 1 + ' / ' + hs.length + ' · ' + z.type]) : [['', '无正文差异']], st.idx)}${button('next', '下一处', 'plain')}</div>
 <div class="body"><div class="col review ${inFocus ? 'focus' : ''}"><div class="panes ${inFocus ? 'vertical' : ''}">
 ${readSide === 'b' ? '' : pane('a', '原文', w.name + ' · 当前草稿')}${readSide === 'a' ? '' : pane('b', '修改稿', r.name)}
 </div>${r.missing ? '<div class="bar center">' + note('请选择对比稿或粘贴一段修改文字。') + button('compare', '选择对比稿', 'primary') + button('paste', '粘贴对比') + '</div>' : ''}
 <div class="bar actions"><small>${esc(line)} ${h ? (st.marks[h.key] === 'edited' ? ' · 已改写' : st.marks[h.key] === 'keep' ? ' · 已保留' : st.marks[h.key] === 'later' ? ' · 稍后' : '') : ''}　待审 ${hs.length - done}　稍后 ${later}</small>
 <i></i>${button('advanced', '其他工具')}${h ? button('keep', '保留原文', 'plain') + button('later', '稍后', 'plain') : ''}
 <span class="scope-label">替换范围</span>${sel(
   'scope',
   [
     ['diff', '这一处'],
     ['sentence', '当前句'],
     ['paragraph', '当前段'],
     ['selection', '自选范围'],
     ['whole', '整个正文'],
   ],
   st.scope || 'diff',
 )}
 <span id="scopeInfo" class="scope-info"></span>${button('custom', '改后再用', 'soft')}${button('use', '采用此处', 'primary')}${h?.type === '移动' ? button('both', '移动并改字') : ''}</div>
 <div id="draft" ${st.draft ? '' : 'hidden'}></div></div><div id="drawer" hidden></div></div>`;
  updateScope();
  if (st.draft) draftUI();
  if (refOpen) drawer();
  requestAnimationFrame(() => {
    if (tab !== 1 || compareOverview || rightOnlyId || $('#inlineEdit')) return;
    align();
    let bypass = false;
    for (let side of ['a', 'b']) {
      const el = $('#' + side);
      if (!el) continue;
      if (!inFocus && !S.only) el.scrollTop = st[side + 'Scroll'] || 0;
      el.onscroll = () => {
        if (bypass) return;
        let other = $('#' + (side === 'a' ? 'b' : 'a'));
        if (!inFocus && !S.only) st[side + 'Scroll'] = el.scrollTop;
        if (!S.sync || !other || inFocus || S.only || view.h?.type === '移动') return;
        bypass = true;
        other.scrollTop = el.scrollTop;
        requestAnimationFrame(() => (bypass = false));
      };
    }
    if (st.goto || inFocus) {
      locate();
      delete st.goto;
    }
  });
}
function newIndex(i) {
  const st = state();
  rememberScroll();
  st.idx = i;
  st.goto = true;
  delete st.draft;
  lastRange = {};
  review();
  schedule();
}
function step(delta, unseen = false) {
  const { st, hs } = view;
  if (!hs.length) return;
  for (let i = 1; i <= hs.length; i++) {
    const j = (st.idx + delta * i + hs.length) % hs.length;
    if (!unseen || !st.marks[hs[j].key]) return newIndex(j);
  }
  toast('已审完。可从差异清单回到「稍后」。');
  review();
  schedule();
}
function ranges(scope = state().scope || 'diff') {
  const { h, a, b } = view;
  if (scope === 'whole')
    return [
      [0, a.length],
      [0, b.length],
    ];
  if (scope === 'selection') {
    let l = currentRange('a'),
      r = currentRange('b');
    if (!l && !r) throw Error('请先选中文字，可分别选中左右两边。');
    if (!l || !r) {
      if (!h) throw Error('请分别选中两边的文字');
      l ??= [h.a, h.x];
      r ??= [h.b, h.y];
    }
    return [l, r];
  }
  if (!h) throw Error('没有可替换的差异，请选中范围。');
  if (scope === 'diff' || h.type === '新增' || h.type === '删除' || h.type === '移动')
    return [
      [h.a, h.x],
      [h.b, h.y],
    ];
  return [
    E.blockRange(a, h.a, h.x, scope === 'sentence' ? '句子' : '段'),
    E.blockRange(b, h.b, h.y, scope === 'sentence' ? '句子' : '段'),
  ];
}
function updateScope() {
  const btn = $('[data-act=use]'),
    custom = $('[data-act=custom]'),
    hint = $('#scopeInfo');
  if (!btn || !hint) return;
  const scope = state().scope || 'diff',
    h = view.h;
  btn.textContent =
    scope === 'whole'
      ? view.part
        ? '采用整个选区'
        : '采用整条正文'
      : scope === 'sentence'
        ? '采用当前句'
        : scope === 'paragraph'
          ? '采用当前段'
          : scope === 'selection'
            ? '采用选区'
            : h?.type === '移动'
              ? '只调位置'
              : h?.type === '删除'
                ? '删除此处'
                : '替换此处';
  if (!['whole', 'selection'].includes(scope)) {
    if (h?.type === '新增') btn.textContent = '插入此处';
    if (h?.type === '删除') btn.textContent = '删除此处';
    if (h?.type === '移动') btn.textContent = '只调位置';
  }
  try {
    if (view.r.missing) throw Error('请先对应修改稿');
    const [l, r] = ranges(scope);
    const draft = state().draft;
    hint.textContent =
      '原文 ' +
      Array.from(view.a.slice(...l)).length +
      ' 字 → ' +
      (draft ? '定稿 ' : '修改稿 ') +
      Array.from(draft?.s ?? view.b.slice(...r)).length +
      ' 字';
    btn.disabled = custom.disabled = false;
  } catch (e) {
    hint.textContent = e.message;
    btn.disabled = custom.disabled = true;
  }
}
function openDraft() {
  if (view.r.missing) throw Error('请先选择修改稿');
  const [l, r] = ranges();
  state().draft = {
    l,
    r,
    before: view.a,
    right: view.b,
    key: view.key,
    s: view.b.slice(...r),
    scope: state().scope || 'diff',
  };
  draftUI();
  schedule();
  $('#draftText').focus();
}
function draftUI() {
  const d = state().draft;
  if (!d) return;
  const e = $('#draft');
  e.hidden = false;
  e.innerHTML =
    '<div class="bar"><b>替换后</b><small>可直接改字</small><i></i>' +
    button('fillOld', '填入原文', 'plain') +
    button('fillNew', '用修改稿', 'plain') +
    button('previewDraft', '展开定稿全文', 'plain') +
    button('hideDraft', '取消改写', 'plain') +
    '</div>' +
    area('draftText', d.s, 3);
  $('#draftText').oninput = (e) => {
    d.s = e.target.value;
    updateScope();
    schedule(500);
  };
}
function prepared(both = false) {
  let { raw, a, b, h, st, part } = view;
  const draft = st.draft,
    [l, r] = draft ? [draft.l, draft.r] : ranges();
  let value = lineEnd(draft?.s ?? b.slice(...r), raw),
    out;
  const scope = draft?.scope || st.scope || 'diff';
  if (
    h &&
    scope !== 'whole' &&
    scope !== 'selection' &&
    (scope === 'diff' || ['新增', '删除', '移动'].includes(h.type))
  )
    out = E.apply(a, b, h, value, both || !!draft);
  else out = splice(a, ...l, value);
  return { next: part ? splice(raw, part.start, part.end, out) : out, scope, value, l };
}
function writeLeft(next, label) {
  guard();
  const { part, raw, h, st } = view;
  if (raw !== textOf(pNow())) throw Error('原文已变，请重新对比');
  if (next === raw) return toast('正文没有变化');
  transact(label, () => (pNow().content = next));
  if (part && w.right.part === part) {
    part.end += next.length - raw.length;
    part.source = next;
  }
  if (st.draft && h && st.draft.s !== view.b.slice(...st.draft.r)) {
    const a = part ? next.slice(part.start, part.end) : next,
      b = view.b,
      [l, r] = st.draft.r;
    for (const item of E.compare(a, b, S.filter)) {
      if (item.type !== '移动' && item.b >= l && item.y <= r) st.marks[fingerprint(item, a, b)] = 'edited';
    }
  }
  delete st.draft;
  st.scope = 'diff';
  st.manual = [];
  st.anchor = h?.a || 0;
  st.goto = true;
  lastRange = {};
  render();
  schedule();
}
function use(both = false) {
  if (view.r.missing) throw Error('请先选择修改稿');
  const { next, scope } = prepared(both);
  const doit = () => writeLeft(next, '采用 · ' + view.r.name + ' → ' + pNow().name);
  if (scope === 'whole' || view.h?.maybe || view.h?.coarse || view.h?.type === '删除' || (!next && view.raw))
    return pop(
      '确认替换 · ' + pNow().name,
      note('请核对替换后的完整正文，其他属性不会更改。') + area('final', next, 14),
      () => writeLeft(lineEnd(V('final'), view.raw), '确认替换 · ' + view.r.name),
      '确认写入草稿',
      true,
    );
  doit();
}
function diffList() {
  const { hs, a, b, st } = view;
  pop(
    '差异清单',
    hs
      .map((h, i) =>
        button(
          'gotoDiff',
          i +
            1 +
            '　' +
            (st.marks[h.key] === 'edited'
              ? '已改写 · '
              : st.marks[h.key] === 'later'
                ? '稍后 · '
                : st.marks[h.key]
                  ? '已保留 · '
                  : '') +
            h.type +
            '　' +
            (h.type === '移动'
              ? h.i + 1 + ' → ' + (h.j + 1)
              : a.slice(h.a, h.x).slice(0, 36) + ' → ' + b.slice(h.b, h.y).slice(0, 36)),
          'block',
          i,
        ),
      )
      .join('') || note('当前没有可见差异。可关闭忽略选项复核。'),
  );
}
function advanced() {
  pop(
    '对比工具',
    note('默认仅更改左边草稿。选区可分别在左右栏拖选，右边也可以独立编辑。') +
      '<div class="grid">' +
      [
        ['reverse', '反向替换选区 / 当前差异'],
        ['swap', '交换两个条目'],
        ['manual', '手动配对段落'],
        ['unpair', '重置配对'],
        ['both', '同时采用移动与改字'],
        ['base', '查看打开时原文'],
        ['insertSelect', '插入或移动选中文字'],
        ['collect', '收藏所选文字'],
        ['copy', '复制原文或选择'],
        ['format', '一键排版'],
        ['nextTodo', '下一处待审'],
        ['pure', '纯净阅读全文'],
        ['merge', '三方合并'],
        ['undoRight', '撤销右侧编辑'],
      ]
        .map(([a, n]) => button(a, n))
        .join('') +
      '</div>',
  );
}
function rightWrite(s, label) {
  let { d, p } = view.r;
  if (d && p) {
    if (d === w && p.identifier === w.id) throw Error('左右指向同一条目');
    guard(p.identifier, d);
    transact(label, () => (p.content = lineEnd(s, p.content)), d);
  } else {
    w.tempUndo = w.right;
    w.right = { name: '临时修改稿', forId: w.id, text: s, part: view.part };
  }
  resetReview();
  render();
  schedule();
}
function manualPair() {
  let opts = (s) =>
    s
      .split(/\r?\n/)
      .filter((v) => v.trim())
      .map((l, i) => [i, i + 1 + '　' + l.slice(0, 55)]);
  pop(
    '指定对应段落',
    '<p>原文</p>' + sel('lp', opts(view.a), view.h?.i) + '<p>修改稿</p>' + sel('rp', opts(view.b), view.h?.j),
    () => {
      const st = state(),
        i = +V('lp'),
        j = +V('rp');
      st.manual = st.manual.filter(([a, b]) => a !== i && b !== j).concat([[i, j]]);
      st.idx = 0;
      delete st.draft;
      review();
      schedule();
    },
  );
}
function drawer() {
  const box = $('#drawer');
  if (!box) return;
  box.hidden = !refOpen;
  if (!refOpen) return;
  let d = doc(refKey) || w;
  refKey = d.key;
  let p = by(d.data, refId) || sorted(d.data, d.g)[0];
  refId = p?.identifier;
  box.innerHTML =
    '<div class="bar"><b>查阅</b><i></i>' +
    button('refPin', '固定', 'plain') +
    button('ref', '×', 'plain') +
    '</div>' +
    sel('refdoc', options(), refKey) +
    '<div class="bar wrap">' +
    refPins.map(([k, id], i) => button('refGo', by(doc(k)?.data, id)?.name || '已移除', 'soft', i)).join('') +
    '</div>' +
    '<input id="refSearch" placeholder="搜索所有已打开的预设" value="' +
    esc(refSearch) +
    '"><div id="refResults"></div>' +
    sel('refsel', ids(d), refId) +
    '<div id="refbody" class="difftext" tabindex="0">' +
    esc(textOf(p)) +
    '</div><div class="bar wrap">' +
    button('refCompare', '并排对比') +
    button('refEdit', '编辑') +
    button('pull', '取入选文') +
    button('push', '移到这里') +
    '</div>';
  refFind();
}
function refFind() {
  if (!$('#refResults')) return;
  const q = V('refSearch').trim();
  refSearch = q;
  const out = [];
  if (q)
    for (const d of S.docs)
      for (const p of d.data.prompts)
        if ((p.name + ' ' + textOf(p)).includes(q))
          out.push(
            button('refResult', d.name + ' / ' + p.name, 'block', JSON.stringify([d.key, p.identifier])),
          );
  $('#refResults').innerHTML = out.join('') || (q ? note('无结果') : '');
}
function peek(k = w.key, id = w.id) {
  delete lastRange.ref;
  refOpen = true;
  refId = id;
  refKey = k;
  if (!$('#drawer')) {
    tab = 0;
    render();
  } else drawer();
}
function insertSelect(fromRef = false, toRef = false) {
  const ref = doc(refKey),
    src = fromRef ? ref : w,
    p = fromRef ? by(ref.data, refId) : pNow();
  guard(p.identifier, src);
  let l = currentRange(fromRef ? 'ref' : 'a');
  if (!l && fromRef) l = [0, textOf(p).length];
  if (!l) throw Error('请先在正文中选择需要转移的文字');
  if (!fromRef && tab === 1 && view.part) l = l.map((x) => x + view.part.start);
  const t = textOf(p).slice(...l);
  const dest = toRef ? ref : w;
  pop(
    '复制或移动到其他条目',
    area('picked', t, 4) +
      sel('dest', options(), dest.key) +
      '<div id="destField"></div>' +
      field('pos', '插入至第几段（留空为末尾）', '', 'number') +
      sel('where2', ['之后', '之前', '替换该段'], '之后') +
      box('remove', '同时移除来源中的选文', toRef) +
      note('指定段落按非空行计。同一预设内移动可一次撤销，跨预设移动请在两边分别撤销。'),
    () => {
      let d = doc(V('dest')),
        id = V('destid'),
        q = by(d.data, id);
      if (!q) throw Error('请选择目标条目');
      if (q === p && C('remove')) throw Error('同条目内请使用剪切粘贴或段落对比');
      guard(id, d);
      let s = textOf(q),
        v = V('picked'),
        line = Array.from(s.matchAll(/[^\r\n]+/g)).filter((m) => m[0].trim())[+V('pos') - 1];
      if (V('pos') && !line) throw Error('目标段落不存在');
      let start = line?.index ?? s.length,
        end = start + (line?.[0].length || 0);
      let out =
        V('where2') === '替换该段' && line
          ? splice(s, start, end, v)
          : E.inject(s, V('where2') === '之前' ? start : end, v, t);
      const del = () => (p.content = splice(textOf(p), ...l, ''));
      const mv = C('remove');
      transact(
        (mv ? '移动' : '复制') + ' · ' + p.name + ' → ' + q.name,
        () => {
          q.content = out;
          if (mv && src === d) del();
        },
        d,
        true,
      );
      if (mv && src !== d) transact('移出至 ' + q.name, del, src, true);
      lastRange = {};
      resetReview();
      render();
    },
    '确认写入',
  );
  const fill = () => {
    $('#destField').innerHTML = sel('destid', ids(doc(V('dest')), false), toRef ? refId : w.id);
  };
  fill();
  $('#dest').onchange = fill;
}
function comparisonChoices() {
  const opened = options().filter(([k]) => k !== w.key);
  return [
    ['', '选择修改稿…'],
    ...opened,
    ...presets()
      .filter((p) => p.data?.prompts && p.name !== w.source && !S.docs.some((d) => d.source === p.name))
      .map((p) => ['saved:' + p.name, p.name + '（酒馆）']),
  ];
}
function pairRows(d) {
  const key = w.key + '|' + d.key + '|' + w.g + '|' + d.g;
  const fingerprint = JSON.stringify([
    w.data.prompts,
    d.data.prompts,
    w.data.prompt_order,
    d.data.prompt_order,
    w.right.overrides || {},
  ]);
  if (pairCache?.key === key && pairCache.fingerprint === fingerprint) return pairCache.rows;
  const a = sorted(w.data, w.g),
    b = sorted(d.data, d.g),
    { pairs, used } = E.pairEntries(a, b, w.right.overrides || {});
  const stable = E.steady(
    a.map((p, i) => [i, b.indexOf(pairs.get(p.identifier)?.q)]).filter((x) => x[1] >= 0),
  );
  const rows = a.map((p, i) => {
    const match = pairs.get(p.identifier),
      q = match?.q,
      types = [];
    if (!q) types.push('原文独有');
    else {
      if (textOf(p) !== textOf(q)) types.push('正文');
      if (p.name !== q.name) types.push('名称');
      if (!stable.has(i)) types.push('移动 ' + (i + 1) + '→' + (b.indexOf(q) + 1));
      if (
        !eq({ ...p, identifier: 0, name: 0, content: 0 }, { ...q, identifier: 0, name: 0, content: 0 }) ||
        entry(w.data, p.identifier, w.g)?.enabled !== entry(d.data, q.identifier, d.g)?.enabled
      )
        types.push('配置');
    }
    return { p, q, i, j: q ? b.indexOf(q) : -1, types, how: match?.how, score: match?.score };
  });
  b.forEach((q, j) => {
    if (!used.has(q.identifier)) rows.push({ p: null, q, i: -1, j, types: ['修改稿独有'] });
  });
  pairCache = { key, fingerprint, rows };
  return rows;
}
function filteredPairs(d, query = filter) {
  return pairRows(d).filter((r) => {
    if (compareFilter === 'changed' && !r.types.length) return false;
    if (compareFilter === 'left' && r.q) return false;
    if (compareFilter === 'right' && r.p) return false;
    if (compareFilter === 'same' && r.types.length) return false;
    if (
      ['正文', '移动', '配置', '名称'].includes(compareFilter) &&
      !r.types.some((x) => x.startsWith(compareFilter))
    )
      return false;
    return [r.p?.name, r.q?.name, r.p?.content, r.q?.content].some((v) =>
      String(v || '')
        .toLowerCase()
        .includes(query.toLowerCase()),
    );
  });
}
function openComparison(key) {
  leaveEntry();
  readSide = '';
  refOpen = false;
  inFocus = false;
  selected.clear();
  multiMode = false;
  entryProps = false;
  parameterPage = false;
  lastRange = {};
  S.only = false;

  if (key.startsWith('saved:')) {
    const name = key.slice(6);
    key = create(livePreset(name), name, true, false).key;
  }
  if (!key) {
    w.right = {};
    compareOverview = true;
    render();
    schedule();
    return;
  }
  const d = doc(key);
  if (!d || d === w) throw Error('请选择另一份预设');
  w.right = { key: d.key };
  resetReview();
  rightOnlyId = '';
  compareOverview = true;
  compareFilter = 'changed';
  filter = '';
  tab = 1;
  showSide = true;
  pairCache = null;
  autoMatch();
  render();
  schedule();
}
function cmpToolbar() {
  return (
    '<div class="comparison-head"><label>原预设 ' +
    sel('cmpLeft', [...options(), ...comparisonChoices().filter(([k]) => k.startsWith('saved:'))], w.key) +
    '</label><label>修改稿 ' +
    sel('cmpDoc', comparisonChoices(), doc(w.right.key)?.key || '') +
    '</label>' +
    button('rightFile', '导入 JSON') +
    button('paste', '粘贴文字') +
    '</div>'
  );
}
function cmpFilters(d) {
  const rows = pairRows(d);
  return sel(
    'pairFilter',
    [
      ['changed', '有差异 ' + rows.filter((r) => r.types.length).length],
      ['all', '全部 ' + rows.length],
      ...['正文', '移动', '配置', '名称'].map((t) => [
        t,
        t + '变化 ' + rows.filter((r) => r.types.some((x) => x.startsWith(t))).length,
      ]),
      ['left', '原文独有 ' + rows.filter((r) => !r.q).length],
      ['right', '修改稿独有 ' + rows.filter((r) => !r.p).length],
      ['same', '相同 ' + rows.filter((r) => !r.types.length).length],
    ],
    compareFilter,
  );
}
function pairKey(r) {
  return JSON.stringify([r.p?.identifier || null, r.q?.identifier || null]);
}
function overview() {
  const d = doc(w.right.key);
  $('main').innerHTML =
    '<div class="title"><h2>预设对比</h2><i></i>' +
    (w.right.text != null && w.right.forId && by(w.data, w.right.forId)
      ? button('resumeText', '返回粘贴稿', 'soft')
      : '') +
    button('base', '和打开时对比') +
    '</div>' +
    cmpToolbar() +
    (d
      ? '<div class="tools overview-tools">' +
        cmpFilters(d) +
        '<input id="pairSearch" placeholder="搜索两份预设的标题或正文" value="' +
        esc(filter) +
        '"><i></i>' +
        button('pairConfig', '参数差异') +
        button('pairOrder', '顺序差异') +
        button('bulkPair', '采用勾选正文') +
        '</div><div class="overview-body" id="overviewList"></div>'
      : '<div class="empty"><h2>选择一份修改稿</h2><p>先看两个预设的条目、顺序和正文有哪些不同。也可以直接粘贴文字。</p></div>');
  if (d) overviewList();
}
function overviewList() {
  const d = doc(w.right.key);
  if (!d || !$('#overviewList')) return;
  const rows = filteredPairs(d);
  $('#overviewList').innerHTML =
    '<div class="pair-table"><div class="pair-head"><span></span><b>原预设</b><span>差异</span><b>修改稿</b><span></span></div>' +
    rows
      .map(
        (r) =>
          '<div class="pair-line"><input type="checkbox" class="pairpick" value="' +
          esc(pairKey(r)) +
          '" ' +
          (!r.q || r.q.marker || r.p?.marker || (!r.p && builtin(r.q)) || (r.p && !r.types.includes('正文'))
            ? 'disabled'
            : '') +
          ' title="勾选后批量采用正文"><button class="pair-name" data-act="pairGo" data-k="' +
          esc(pairKey(r)) +
          '">' +
          esc(r.p ? r.i + 1 + '. ' + r.p.name : '—') +
          '</button><span class="pair-kind" title="' +
          esc(r.how === '相似正文' ? '文字相似配对，需核对' : r.how || '') +
          '">' +
          esc(r.types.join(' · ') || '相同') +
          (r.how === '相似正文' ? '<small>相似配对 ' + Math.round(r.score * 100) + '%</small>' : '') +
          '</span><button class="pair-name" data-act="pairGo" data-k="' +
          esc(pairKey(r)) +
          '">' +
          esc(r.q ? r.j + 1 + '. ' + r.q.name : '—') +
          '</button>' +
          button('pairGo', '查看', 'soft', pairKey(r)) +
          '</div>',
      )
      .join('') +
    '</div>' +
    (rows.length
      ? ''
      : note(
          filter
            ? '没有匹配结果，请修改搜索内容或切换筛选。'
            : compareFilter === 'changed'
              ? '没有条目差异，可切换到全部或查看参数差异。'
              : '没有符合条件的条目。',
        ));
}
function comparisonSidebar(top = 0) {
  const d = doc(w.right.key);
  $('aside').innerHTML =
    '<div class="asideHead">' +
    '<input id="pairSearch" placeholder="搜索两份预设" value="' +
    esc(filter) +
    '">' +
    cmpFilters(d) +
    '</div><div id="list"></div><div class="bar sfoot">' +
    button('pairStep', '↑ 上一条', 'plain', '-1') +
    button('pairStep', '下一条 ↓', 'plain', '1') +
    '</div>';
  pairSideList();
  $('#list').scrollTop = top;
}
function pairSideList() {
  const d = doc(w.right.key);
  if (!d || !$('#list')) return;
  $('#list').innerHTML =
    filteredPairs(d)
      .map(
        (r) =>
          '<button class="pair-side ' +
          ((r.p && r.p.identifier === w.id && !rightOnlyId) || (!r.p && r.q?.identifier === rightOnlyId)
            ? 'current'
            : '') +
          '" data-act="pairGo" data-k="' +
          esc(pairKey(r)) +
          '" title="' +
          esc((r.p?.name || '—') + ' / ' + (r.q?.name || '—')) +
          '"><span>' +
          esc(r.p?.name || r.q?.name || '') +
          '</span><small>' +
          esc(r.types.join(' · ') || '相同') +
          (r.how === '相似正文' ? ' · 相似' : '') +
          '</small></button>',
      )
      .join('') || note('没有符合条件的条目，可切换全部。');
}
function pairList() {
  return selectCompare();
}
function choosePair(id, j) {
  const d = doc(w.right.key);
  if (!d) return selectCompare();
  leaveEntry();
  compareOverview = false;
  rightOnlyId = id ? '' : j;
  tab = 1;
  readSide = '';
  inFocus = false;
  lastRange = {};
  refOpen = false;
  showSide = innerWidth > 850;
  if (id) {
    w.id = id;
    w.right.id = j || '';
    state().idx = 0;
  }
  render();
  schedule();
}
function previewExclusive() {
  const d = doc(w.right.key),
    p = by(d?.data, rightOnlyId);
  if (!p) {
    compareOverview = true;
    return overview();
  }
  $('main').innerHTML =
    '<div class="title">' +
    button('pairs', '← 总览') +
    '<h2>' +
    esc(p.name) +
    '</h2><small>修改稿独有</small><i></i>' +
    (builtin(p)
      ? note('酒馆内置条目不能重复添加')
      : button('addExclusive', '加入原预设（默认禁用）', 'primary')) +
    '</div>' +
    cmpToolbar() +
    '<div class="panes"><div class="pane"><div class="bar"><b>原文</b><i></i>' +
    sel('matchLeft', [['', '选择原条目对比…'], ...ids(w)], '') +
    '</div><div class="difftext">' +
    note('没有自动匹配的条目。可在上方选择想要融合的原条目。') +
    '</div></div><div class="pane"><div class="bar"><b>修改稿</b></div><div class="difftext">' +
    esc(textOf(p)) +
    '</div></div></div>';
}
function batchPairs(d, rows) {
  if (!rows.length) throw Error('请勾选需要采用的条目');
  for (let [id, j] of rows) {
    if (id) guard(id);
    else if (builtin(by(d.data, j))) throw Error('无法复制内置条目，请取消勾选');
  }
  ask(
    '采用 ' + rows.length + ' 项',
    '将修改左侧正文。新增项在顺序末尾，默认关闭。确认前会保留历史版本。',
    () => {
      transact(
        '批量采用 · ' + d.name,
        () => {
          for (let [id, j] of rows) {
            const p = by(d.data, j);
            if (id) by(w.data, id).content = textOf(p);
            else addPrompt(clone(p), w, '', false);
          }
        },
        w,
        true,
      );
      resetReview();
      rightOnlyId = '';
      compareOverview = true;
      pairCache = null;
      render();
    },
  );
}
function compareJSON(a, b, label) {
  const fmt = (v) => json(v) ?? '（无）';
  const left = fmt(a),
    right = fmt(b),
    hs = E.hunks(left, right, { mode: 'line' });
  const side = (s, old) => {
    let i = 0,
      out = '';
    for (let h of hs) {
      let l = old ? h.a : h.b,
        r = old ? h.x : h.y;
      out +=
        esc(s.slice(i, l)) + '<mark class="' + (old ? 'old' : 'new') + '">' + esc(s.slice(l, r)) + '</mark>';
      i = r;
    }
    return out + esc(s.slice(i));
  };
  return (
    '<h3>' +
    esc(label) +
    '</h3><div class="pair"><pre>' +
    side(left, true) +
    '</pre><pre>' +
    side(right, false) +
    '</pre></div>'
  );
}
function addPrompt(p, d = w, target = '', enabled = true) {
  if (builtin(p)) throw Error('内置条目不能重复插入');
  if (by(d.data, p.identifier) || !p.identifier) p.identifier = uid();
  d.data.prompts.push(p);
  insertRow(d, p.identifier, target, enabled);
}
function insertRow(d, id, target, enabled) {
  E.insert(order(d.data, d.g), [{ identifier: id, enabled }], target, true);
}
function newEntry() {
  pop(
    '新建条目',
    field('newName', '名称', '新条目') + area('newText', '', 7) + box('enable', '启用', true),
    () => {
      const p = E.make(V('newName'), V('newText'));
      transact('新建条目', () => addPrompt(p, w, w.id, C('enable')));
      selectEntry(p.identifier);
    },
    '插入当前条目后',
  );
}
function chosen() {
  return sorted(w.data, w.g).filter((p) =>
    selected.size || multiMode ? selected.has(p.identifier) : p.identifier === w.id,
  );
}
function manage() {
  const a = chosen();
  pop(
    '条目管理 · 已选 ' + a.length + ' 项',
    note(a.map((p) => p.name).join(' / ')) +
      '<div class="grid">' +
      [
        ['move', '移动到…'],
        ['duplicate', '复制到…'],
        ['batchProps', '批量改属性'],
        ['unused', '移出当前顺序'],
        ['split', '按选区拆分'],
        ['join', '合并条目'],
        ['collect', '收藏为组合'],
        ['groupName', '设置分组'],
        ['pin', '收藏 / 取消置顶'],
        ['lock', '锁定 / 解锁正文'],
        ['format', '批量排版'],
        ['delete', '删除条目'],
      ]
        .map(([a, b]) => button(a, b, a === 'delete' ? 'danger' : ''))
        .join('') +
      '</div>' +
      note('Ctrl 加选、Shift 连选；拖动任一所选项整组移动，Alt + ↑/↓ 调整位置。灰字为关闭，横线表示未使用。'),
  );
}
function move(ids, target, after) {
  transact('移动 ' + ids.length + ' 项', (d) => E.reorder(d, w.g, ids, target, after), w, true);
  selected.clear();
  render();
}
function batch(a) {
  const arr = chosen(),
    ids0 = arr.map((p) => p.identifier);
  if (!arr.length) throw Error('请先选择条目');
  if (a === 'enable' || a === 'disable') {
    transact(a === 'enable' ? '启用' : '禁用', (d) => {
      for (const id of ids0) {
        let e = entry(d, id, w.g);
        if (e) e.enabled = a === 'enable';
        else insertRow(w, id, '', a === 'enable');
      }
    });
  } else if (a === 'delete' || a === 'unused') {
    if (arr.some(builtin)) throw Error('内置条目只能关闭，请先排除内置条目。');
    if (ids0.some((id) => w.locks.includes(id))) throw Error('存在锁定条目');
    return ask(
      a === 'delete' ? '从所有顺序组删除' : '仅移出当前顺序',
      arr.map((p) => p.name).join('、'),
      () => {
        transact(
          '整理条目',
          (d) => {
            for (const g of a === 'delete' ? d.prompt_order : [d.prompt_order[w.g]])
              g.order = g.order.filter((e) => !ids0.includes(e.identifier));
            if (a === 'delete') d.prompts = d.prompts.filter((p) => !ids0.includes(p.identifier));
          },
          w,
          true,
        );
        selected.clear();
        multiMode = false;
        tab = 0;
        render();
        toast('已' + (a === 'delete' ? '删除' : '移出') + ids0.length + ' 项，可在底栏撤销');
      },
    );
  } else if (a === 'move' || a === 'duplicate') {
    const cp = a === 'duplicate';
    pop(
      cp ? '复制到' : '移动到',
      note('保留原相对顺序。复制会分配新标识。') +
        (cp ? sel('targetDoc', options(), w.key) : '') +
        '<div id="targetChoices"></div>' +
        sel('direction', ['之前', '之后'], '之后') +
        (cp ? box('convert', '将内置正文转成普通条目', false) : ''),
      () => {
        let target = V('targetEntry'),
          after = V('direction') === '之后';
        if (!cp) return move(ids0, target, after);
        let dest = doc(V('targetDoc'));
        const added = [];
        transact(
          '复制 ' + arr.length + ' 项',
          () => {
            for (let p of arr) {
              if (p.marker || (builtin(p) && !C('convert')))
                throw Error('占位符无法复制，内置正文请先勾选转换。');
              const q = builtin(p) ? E.make(p.name, textOf(p)) : clone(p);
              q.identifier = uid();
              if (dest === w || dest.data.prompts.some((e) => e.name === q.name)) q.name += ' · 副本';
              addPrompt(q, dest, '', entry(w.data, p.identifier, w.g)?.enabled ?? false);
              added.push(q.identifier);
            }
            E.reorder(dest.data, dest.g, added, target, after);
          },
          dest,
          true,
        );
        selected.clear();
        render();
        toast('已复制至 ' + dest.name);
      },
    );
    const fill = () => {
      const d = cp ? doc(V('targetDoc')) : w;
      $('#targetChoices').innerHTML = sel(
        'targetEntry',
        [
          ['', '末尾'],
          ...order(d.data, d.g)
            .filter((x) => cp || !ids0.includes(x.identifier))
            .map((x) => [x.identifier, by(d.data, x.identifier)?.name || x.identifier]),
        ],
        '',
      );
    };
    fill();
    if (cp) $('#targetDoc').onchange = fill;
    return;
  } else if (a === 'batchProps') {
    return pop(
      '批量改属性',
      sel(
        'bulkRole',
        ['保持角色', ...['system', 'user', 'assistant'].map((x) => [x, roleLabel(x)])],
        '保持角色',
      ) +
        sel(
          'bulkWhere',
          [
            ['', '保持位置'],
            ['0', '相对位置'],
            ['1', '聊天内'],
          ],
          '',
        ) +
        field('depth', '深度 · 空白不改', '', 'number') +
        field('ord', '同层顺序 · 空白不改', '', 'number'),
      () => {
        transact(
          '批量修改属性',
          () =>
            arr
              .filter((p) => !p.marker)
              .forEach((p) => {
                if (V('bulkRole') !== '保持角色') p.role = V('bulkRole');
                if (V('bulkWhere')) p.injection_position = +V('bulkWhere');
                if (V('depth')) p.injection_depth = +V('depth');
                if (V('ord')) p.injection_order = +V('ord');
              }),
          w,
          true,
        );
        render();
      },
    );
  } else if (a === 'join') {
    if (arr.length < 2 || arr.some(builtin)) throw Error('请勾选两个以上普通条目');
    ids0.forEach((id) => guard(id));
    return pop(
      '合并为首项正文',
      area('joined', arr.map(textOf).join('\n\n'), 12) + box('dis', '关闭当前组其余选中项', true),
      () => {
        transact(
          '合并正文',
          (d) => {
            arr[0].content = V('joined');
            if (C('dis'))
              for (const id of ids0.slice(1)) {
                let e = entry(d, id, w.g);
                if (e) e.enabled = false;
              }
          },
          w,
          true,
        );
        selected.clear();
        selectEntry(ids0[0]);
      },
    );
  } else if (a === 'split') {
    let rg = currentRange('a');
    if (!rg || tab !== 0) throw Error('请在编辑页先选择一段正文。');
    guard();
    const p = pNow(),
      q = E.make(p.name + ' · 拆分', p.content.slice(...rg));
    transact(
      '拆分',
      () => {
        p.content = splice(p.content, ...rg, '');
        addPrompt(q, w, p.identifier);
      },
      w,
      true,
    );
  } else if (a === 'lock' || a === 'pin') {
    const field = a === 'pin' ? 'pin' : 'locks';
    const on = !ids0.every((k) => w[field].includes(k));
    w[field] = w[field].filter((id) => !ids0.includes(id)).concat(on ? ids0 : []);
    schedule();
  } else if (a === 'groupName')
    return pop(
      '分组',
      '<label class="field">目录分组，可选已有分组或输入新名称，留空移除<input id="groupName" list="batchGroups"></label><datalist id="batchGroups">' +
        [...new Set(Object.values(w.groups))]
          .filter(Boolean)
          .map((v) => '<option value="' + esc(v) + '"></option>')
          .join('') +
        '</datalist>',
      () => {
        for (let id of ids0) w.groups[id] = V('groupName');
        render();
        schedule();
      },
    );
  dismiss();
  render();
}
function openDialog() {
  const ps = presets();
  pop(
    '打开预设',
    '<div class="bar wrap">' +
      button('import', '导入 JSON', 'primary') +
      button('newPreset', '新建预设') +
      button('clonePreset', '复制当前') +
      button('rename', '草稿改名') +
      button('restoreBackup', '恢复工作备份') +
      '</div><h3>本地草稿</h3>' +
      S.docs
        .map((d) =>
          button(
            'doc',
            d.name + (w === d ? '　· 当前' : '') + (eq(d.data, d.disk || d.base) ? '' : '　· 已修改'),
            'block',
            d.key,
          ),
        )
        .join('') +
      '<h3>酒馆 · 聊天补全预设</h3>' +
      note('选择预设的已保存版本。酒馆面板内尚未保存的调整请先在原生面板保存。') +
      ps
        .map((p, i) =>
          button('stOpen', p.name + (p.name === liveName() ? '　· 酒馆当前' : ''), 'block', p.name),
        )
        .join('') +
      (!ps.length ? note('未连接酒馆预设管理器，仍可使用本地文件。') : '') +
      (w ? button('dropDoc', '移除当前工作副本', 'danger') : ''),
  );
}
function openFile(right = false) {
  chooseFile((s, name) => {
    let d = E.parse(s);
    validate(d);
    dismiss();
    if (right) addRight(d, name);
    else create(d, name);
  }, !right);
}
function livePreset(name) {
  return presets().find((p) => p.name === name)?.data;
}
async function serverList() {
  const c = ctx();
  if (!c?.getRequestHeaders) throw Error('酒馆接口不可用，请导出 JSON');
  let res = await fetch('/api/settings/get', {
    method: 'POST',
    headers: c.getRequestHeaders(),
    cache: 'no-store',
    body: '{}',
  });
  if (!res.ok) throw Error('无法检查酒馆中的现有版本');
  const { openai_setting_names: n, openai_settings: d } = await res.json();
  if (!Array.isArray(n) || !Array.isArray(d)) throw Error('不支持的酒馆版本，已停止写入');
  return new Map(n.map((v, i) => [v, typeof d[i] === 'string' ? E.parse(d[i]) : d[i]]));
}
function saveDialog() {
  if (!w) return openDialog();
  finish();
  const orig = w.source,
    pm = manager();
  if (!pm?.savePreset)
    return pop(
      '导出到酒馆',
      note('当前酒馆缺少预设接口。导出 JSON 后，在聊天补全预设的导入入口选择该文件。') +
        button('export', '导出预设', 'primary'),
    );
  pop(
    '保存到酒馆',
    field('saveName', '预设名 · 默认保存为新副本', w.name + ' · 校墨') +
      (orig ? button('useOrig', '使用原名「' + orig + '」') : '') +
      note(
        '确认后保存并切换到该预设，会应用生成参数和绑定配置。请仅使用信任的预设，并先保存外部编辑。草稿、操作记录与批注不会写入酒馆。',
      ) +
      box('overwrite', '允许覆盖我打开的原预设', false) +
      note('如原版本已变化，将停止覆盖，可导出或另存。'),
    async () => {
      const name = V('saveName').trim(),
        allow = C('overwrite'),
        d = w;
      if (
        !name ||
        /[\\/:*?"<>|\x00-\x1f]|[. ]$/.test(name) ||
        name in Object.prototype ||
        /^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/i.test(name) ||
        new TextEncoder().encode(name).length > 220
      )
        throw Error('请换一个有效的预设名称');
      validate(d.data);
      if (!d.data.prompts.length) throw Error('预设为空，请先加入条目');
      const candidate = clone(d.data),
        curr = await serverList();
      const match = [...curr.keys()].find((n) => n.toLowerCase() === name.toLowerCase());
      if (match) {
        if (!allow || !orig || name !== orig || match !== name)
          throw Error('已存在同名预设，请另存或勾选覆盖原预设。');
        if (!eq(curr.get(name), d.disk) || !eq(livePreset(name), d.disk))
          throw Error('酒馆预设已在别处发生变化。已停止覆盖，请另存或重新打开。');
      } else if (name === orig || livePreset(name)) throw Error('原预设状态变化，请换新名称另存。');
      if (w !== d || !eq(candidate, d.data) || $('#layer').hidden) throw Error('草稿发生变化，已取消');
      if (match) record(d, '写入前 · ' + name, 'auto', curr.get(name));
      record(d, '准备写入 · ' + name, 'auto', candidate);
      await flush();
      if (w !== d || !eq(candidate, d.data) || $('#layer').hidden) throw Error('已取消保存');
      await pm.savePreset(name, clone(candidate));
      d.source = d.name = name;
      d.disk = clone(candidate);
      record(d, '已保存 · ' + name);
      await flush();
      render();
      toast('已写入酒馆 · ' + name);
    },
    '保存并切换',
  );
}
function parameterEditor() {
  parameterPage = true;
  tab = 0;
  const defs = {
    temperature: ['温度', '越高越随机，模型支持范围各异。'],
    top_p: ['Top P · 核采样', '控制候选词概率总和。'],
    top_k: ['Top K · 候选数量', '限制候选词数量。'],
    top_a: ['Top A', '部分后端支持的采样参数。'],
    min_p: ['Min P', '相对于最可能词的最低概率。'],
    frequency_penalty: ['频率惩罚', '减少高频重复词。'],
    presence_penalty: ['存在惩罚', '鼓励引入新内容。'],
    repetition_penalty: ['重复惩罚', '减少重复生成。'],
    openai_max_context: ['上下文上限', '发送给模型的上下文 Token 上限。'],
    openai_max_tokens: ['回复上限', '单次生成的 Token 上限。'],
    stream_openai: ['流式回复', '边生成边显示。'],
    seed: ['随机种子', '部分服务用于复现，-1 通常表示随机。'],
    reasoning_effort: ['推理强度', '不同模型支持不同档位；自动由服务决定。'],
    wi_format: ['世界书模板', '包装世界书内容，{0} 代表世界书正文。'],
    scenario_format: ['场景模板', '包装角色卡的场景描述。'],
    personality_format: ['性格模板', '包装角色卡的性格说明。'],
    new_chat_prompt: ['新聊天', '新对话开始时发送的提示。'],
    new_group_chat_prompt: ['新群聊', '群聊开场提示，group 宏填充参与者。'],
    new_example_chat_prompt: ['示例聊天', '标识角色卡示例对话的提示。'],
    continue_nudge_prompt: ['继续提示', '点击继续生成时发送。'],
    impersonation_prompt: ['代写提示', '请求模型代写用户消息时发送。'],
    send_if_empty: ['空消息替代', '用户发送空消息时使用。'],
  };
  const known = Object.keys(defs).filter(
    (k) => Object.hasOwn(w.data, k) && ['string', 'number', 'boolean'].includes(typeof w.data[k]),
  );
  const renderField = (k) => {
    const v = w.data[k],
      [name, desc] = defs[k];
    let control;
    if (k === 'reasoning_effort') {
      const choices = [
        ['auto', '自动'],
        ['min', '最低'],
        ['low', '低'],
        ['medium', '中'],
        ['high', '高'],
        ['max', '最高'],
      ];
      // Source values are read from the installed Tavern if it exposes additional choices.
      const names = { none: '关闭', minimal: '极低', xhigh: '极高', maximum: '最高', minimum: '最低' };
      for (const o of document.querySelectorAll('#openai_reasoning_effort option'))
        if (!choices.some((x) => x[0] === o.value)) choices.push([o.value, names[o.value] || o.textContent]);
      if (!choices.some((x) => x[0] === String(v))) choices.push([v, '原设置（' + v + '）']);
      control = sel(k, choices, v);
    } else if (typeof v === 'boolean') control = box(k, '启用', v);
    else if (typeof v === 'number')
      control = '<input id="' + esc(k) + '" type="number" step="any" value="' + esc(v) + '">';
    else control = area(k, v, 3);
    return (
      '<label class="field paramField"><b>' + esc(name) + ' ' + helpTip(desc) + '</b>' + control + '</label>'
    );
  };
  const basic = known.filter((k) => Object.keys(defs).indexOf(k) <= 12),
    templates = known.filter((k) => !basic.includes(k));
  $('main').innerHTML =
    '<div class="title">' +
    button('returnEdit', '← 返回正文', 'soft') +
    '<h2>预设设置</h2><i></i><small>修改自动保存到草稿</small>' +
    button('native', '酒馆原生设置') +
    '</div><div class="scrollpad params-page"><h3>生成参数</h3><div class="param-grid">' +
    basic.map(renderField).join('') +
    '</div><details open><summary>提示词模板（' +
    templates.length +
    '项）</summary><p class="muted">这些内容由酒馆在组装消息时使用。无需调整时保留原值。</p><div class="param-grid templates">' +
    templates.map(renderField).join('') +
    '</div></details><details><summary>高级设置</summary><p>所有原始字段都保留在预设里。</p>' +
    button('fullJson', '编辑完整 JSON') +
    '</details></div>';
  $('.params-page').addEventListener('change', (e) => {
    const k = e.target.id;
    if (!known.includes(k)) return;
    try {
      transact('预设参数 · ' + defs[k][0], (d) => {
        const v = d[k];
        if (typeof v === 'number') {
          if (V(k) === '' || !Number.isFinite(+V(k))) throw Error('请输入有效数值');
          d[k] = +V(k);
        } else if (typeof v === 'boolean') d[k] = C(k);
        else d[k] = k === 'reasoning_effort' ? V(k) : lineEnd(V(k), v);
      });
    } catch (e) {
      warn(e);
      parameterEditor();
    }
  });
}
function rawEditor(one = false) {
  if (one) guard();
  const v = one ? pNow() : w.data;
  pop(
    one ? '编辑条目字段' : '完整预设 JSON',
    note('含未识别字段。仅修改你了解的设置，分享前检查私有参数。') + area('jsonedit', json(v), 20),
    () => {
      let x = E.parse(V('jsonedit'));
      if (one) {
        if (x.identifier !== w.id) throw Error('条目标识受保护');
        transact('编辑原始字段', (d) => (d.prompts[d.prompts.indexOf(pNow())] = x), w, true);
      } else {
        validate(x);
        transact('完整 JSON 编辑', () => (w.data = x), w, true);
      }
      resetReview();
      render();
    },
    '应用到草稿',
    true,
  );
}
function summary() {
  const arr = changes(w.base, w.data, w.g);
  const text = arr.map((item) => '• ' + item.name + '　' + item.kind).join('\n');
  $('main').innerHTML =
    '<div class="title"><h2>本次修改</h2><small>' +
    esc(stamp(w.start)) +
    ' 至今</small><i></i>' +
    button('copySummary', '复制清单') +
    button('ops', '操作记录') +
    button('archive', '结束编辑') +
    '</div><div class="scrollpad"><p>共 ' +
    arr.length +
    ' 项变化　 ·　 多次改写只显示最终结果</p>' +
    arr
      .map(
        (row, i) =>
          '<div class="bar report"><b>' +
          esc(row.name) +
          '</b><span>' +
          esc(row.kind) +
          '</span><i></i>' +
          button('seeChange', '核对', '', i) +
          (row.id ? button('undoEntry', '恢复此项', '', i) : '') +
          '</div>',
      )
      .join('') +
    (!arr.length ? note('目前和打开时一致。之前的写法可从操作记录找回。') : '') +
    note('移动按同组相对顺序判断。跨条目剪切的来源和去向见操作记录。') +
    '</div>';
  listId = { arr, text };
}
function snapshot() {
  pop(
    '保存版本',
    field('version', '版本名', w.name + ' · ' + new Date().toLocaleDateString()) +
      area('remark', '', 4) +
      note('可在上方记录试跑表现。手动版本不按时间清理。'),
    () => {
      record(w, V('version') || w.name, 'manual', w.data, V('remark'));
      schedule(10);
      if (tab === 3) history();
      toast('已加入版本历史');
    },
    '保存版本',
  );
}
function archive(drop = false) {
  return ask(
    drop ? '移除当前草稿' : '结束这一轮编辑',
    drop
      ? '移除本地工作副本。会保留归档和版本，不删除酒馆文件。'
      : '保存起始原稿与最终稿，归档本次操作。当前正文将作为下一轮的起点。',
    async () => {
      finish();
      const d = w;
      record(d, '本次修改 · 起始版', 'archive', d.base);
      record(d, '本次修改 · 最终版', 'archive', d.data, '', { before: clone(d.base) });
      S.expiry[d.session] = Date.now();
      Object.assign(d, {
        session: uid(),
        start: Date.now(),
        base: clone(d.data),
        undo: [],
        redo: [],
        reviews: {},
        right: {},
        changed: false,
      });
      if (drop) {
        S.docs = S.docs.filter((x) => x !== d);
        w = S.docs[0];
        S.active = w?.key || '';
      }
      tab = 0;
      reset();
      render();
      await flush();
    },
  );
}
async function history() {
  finish();
  await flush();
  const rows = await db.titles();
  if (tab !== 3) return;
  historyRows = rows.sort((a, b) => b.time - a.time);
  $('main').innerHTML =
    '<div class="title"><h2>历史</h2>' +
    sel(
      'histType',
      [
        ['all', '当前预设全部'],
        ['op', '操作记录'],
        ['auto', '自动版本'],
        ['archive', '本次修改归档'],
        ['saved', '手动与加星'],
        ['every', '所有预设'],
      ],
      histFilter || 'all',
    ) +
    '<i></i>' +
    button('snapshot', '保存版本', 'primary') +
    button('backup', '完整备份') +
    '</div><div class="scrollpad"><input id="histQuery" placeholder="搜索旧句、版本名或备注"><div id="histRows"></div></div>';
  histList();
}
let searchRevision = 0;
function histList() {
  renderHistory(++searchRevision).catch(warn);
}
async function renderHistory(rev) {
  const el = $('#histRows');
  if (!el) return;
  let q = V('histQuery'),
    type = V('histType');
  let rows = historyRows.filter(
    (r) =>
      type === 'every' ||
      (r.key === w.key &&
        (type === 'all' || r.type === type || (type === 'saved' && (r.star || r.type === 'manual')))),
  );
  if (q) {
    el.textContent = '正在查找历史正文…';
    await new Promise((done) => setTimeout(done, 180));
    const matches = [];
    for (let i = 0; i < rows.length; i += 12) {
      if (rev !== searchRevision || !el.isConnected) return;
      const chunk = rows.slice(i, i + 12);
      const found = await Promise.all(
        chunk.map(async (r) => {
          if ([r.name, r.label, r.note].join(' ').includes(q)) return true;
          const rec = await db.one(r.id);
          if (!rec) return false;
          return [rec.data, rec.after, rec.before].some((d) =>
            d?.prompts.some((p) => textOf(p).includes(q) || String(p.name || '').includes(q)),
          );
        }),
      );
      matches.push(...chunk.filter((_, i) => found[i]));
    }
    rows = matches;
  }
  if (rev !== searchRevision || !el.isConnected) return;
  $('#histRows').innerHTML =
    rows
      .map((r) => {
        let t = expires(r);
        return `<div class="report"><div class="bar">${button('star', r.star ? '★' : '☆', 'plain big', r.id)}<b>${esc(r.label)}</b><i></i>${button('histOpen', '查看 / 取回', '', r.id)}${button('histRemove', '删除', 'plain', r.id)}</div><small>${esc(r.name)} · ${stamp(r.time)} · ${t ? '预计清理 ' + stamp(t) : r.type === 'op' && !S.expiry[r.session] ? '编辑中' : '不自动清理'}</small><div>${esc(r.note)}</div></div>`;
      })
      .join('') || note('暂无匹配记录。手动保存或编辑后可在这里找回旧稿。');
}
function histOpen(r) {
  activeHist = r;
  const options = [['data', r.type === 'op' ? '操作前' : '保存时']];
  if (r.after) options.push(['after', '操作后']);
  if (r.before) options.push(['before', '打开时']);
  pop(
    r.label,
    sel('histData', options, 'data') +
      '<div id="hChoices"></div><div class="bar wrap">' +
      button('histCompare', '对比当前条目', 'soft') +
      button('histAs', '作为新草稿') +
      button('histRestore', '恢复整份') +
      button('histExport', '导出此版') +
      '</div><pre id="hText"></pre><div id="hChanges"></div>',
    null,
    '',
    true,
  );
  function fill() {
    let d = r[V('histData')];
    $('#hChoices').innerHTML = sel(
      'hId',
      sorted(d).map((p) => [p.identifier, p.name || p.identifier]),
      by(d, r.focus) ? r.focus : w.id,
    );
    const preview = () => {
      $('#hText').textContent = textOf(by(d, V('hId')));
    };
    $('#hId').onchange = preview;
    preview();
    $('#hChanges').innerHTML = note(
      '与当前草稿的差异\n' +
        changes(d, w.data, w.g)
          .map((c) => c.name + ' · ' + c.kind)
          .join('\n'),
    );
  }
  $('#histData').onchange = fill;
  fill();
}
async function backup() {
  finish();
  await queue;
  const h = await db.all(),
    all = new Map(h.concat(tasks).map((t) => [t.id, t]));
  download('校墨_完整工作备份_' + Date.now() + '.json', {
    format: 'jiaomo-backup-1',
    workspace: S,
    history: [...all.values()],
  });
}
function restoreBackup() {
  chooseFile(async (s) => {
    const x = E.parse(s);
    if (x?.format !== 'jiaomo-backup-1' || !Array.isArray(x.workspace?.docs) || !Array.isArray(x.history))
      throw Error('请选择校墨完整工作备份。');
    for (const d of x.workspace.docs) {
      validate(d.data);
      validate(d.base);
    }
    for (const r of x.history) {
      validate(r.data);
      if (r.after) validate(r.after);
      if (r.before) validate(r.before);
    }
    ask(
      '合并完整备份',
      '将导入 ' +
        x.workspace.docs.length +
        ' 份草稿、' +
        x.history.length +
        ' 条历史和 ' +
        x.workspace.items.length +
        ' 项收藏。以独立副本加入，不覆盖当前稿。',
      async () => {
        const map = new Map(),
          id = (k) => (k ? (map.has(k) ? map.get(k) : (map.set(k, uid()), map.get(k))) : k);
        for (const d of x.workspace.docs) {
          d.key = id(d.key);
          d.session = id(d.session);
          d.name += ' · 恢复';
          d.source = '';
          d.disk = null;
          d.undo = [];
          d.redo = [];
          if (d.right.key) d.right.key = id(d.right.key);
          S.docs.push(d);
        }
        for (const r of x.history) {
          r.key = id(r.key);
          r.session = id(r.session);
          r.id = uid();
          tasks.push(r);
        }
        for (const [k, v] of Object.entries(x.workspace.expiry)) S.expiry[id(k)] = v;
        for (const item of x.workspace.items) {
          item.id = uid();
          S.items.push(item);
        }
        if (!w) {
          w = S.docs[0];
          S.active = w?.key || '';
        }
        await flush();
        render();
        toast('已合并，保留当前界面偏好');
      },
    );
  });
}
function collect() {
  let rg = currentRange('a'),
    a = chosen().map(clone);
  if (rg && !selected.size)
    a = [E.make(pNow().name + ' · 选段', (tab === 1 ? view.a : textOf(pNow())).slice(...rg))];
  if (!a.length) return toast('请先选择要收藏的条目');
  pop(
    '加入资料库',
    field('itemName', '名称', a.length > 1 ? w.name + ' · ' + a.length + ' 项' : a[0].name) +
      field('tag', '标签', '') +
      field('source', '来源', w.name) +
      area('memo', '', 3) +
      note('按当前顺序收藏选中的内容，私人备注不写进预设。'),
    () => {
      S.items.unshift({
        id: uid(),
        name: V('itemName'),
        tags: V('tag'),
        source: V('source'),
        note: V('memo'),
        entries: a,
      });
      schedule();
      toast('已收藏');
    },
  );
}
let basket = [];
function library() {
  $('main').innerHTML =
    '<div class="title"><h2>资料库</h2><i></i>' +
    button('libSave', '收藏整份预设') +
    button('libNew', '新建素材') +
    button('backup', '完整备份') +
    '</div><div class="body"><div class="scrollpad grow"><input id="libFind" placeholder="搜索名称、正文、标签或来源"><div id="items"></div></div><div class="bucket"><h3>临时拼接</h3><div id="basket"></div></div></div>';
  libItems();
  bucket();
}
function libItems() {
  $('#items').innerHTML =
    S.items
      .filter((t) => JSON.stringify(t).includes(V('libFind')))
      .sort((a, b) => Number(!!b.pin) - Number(!!a.pin))
      .map(
        (t) =>
          '<div class="report"><b>' +
          esc((t.pin ? '★ ' : '') + t.name) +
          '</b><p class="muted">' +
          esc([t.tags, t.source, t.note].filter(Boolean).join(' · ')) +
          '</p><div class="bar wrap">' +
          (t.data
            ? button('libOpen', '打开副本', 'soft', t.id)
            : button('libAdd', '加入拼接', 'soft', t.id)) +
          button('libInfo', '查看 / 编辑', '', t.id) +
          button('libPin', '置顶', 'plain', t.id) +
          button('libDownload', '导出', 'plain', t.id) +
          button('libDelete', '删除', 'plain', t.id) +
          '</div></div>',
      )
      .join('') || note('选择条目或一段文字，点「收藏」。资料只留在当前浏览器中。');
}
function bucket() {
  $('#basket').innerHTML =
    basket
      .map(
        (p, i) =>
          '<div class="bar">' +
          button('piece', p.name || '选段', 'entry', i) +
          button('up', '↑', 'plain', i) +
          button('down', '↓', 'plain', i) +
          button('minus', '×', 'plain', i) +
          '</div>',
      )
      .join('') +
    (basket.length
      ? button('assemble', '整理并插入', 'primary')
      : note('可从多个收藏反复加入内容，再调整顺序。'));
}
function assemble() {
  pop(
    '整理并插入',
    sel('dest', options(), w.key) +
      '<div id="assemTarget"></div>' +
      sel('putMode', ['逐项新建', '合为新条目', '追加到目标正文', '插到目标正文前'], '逐项新建') +
      area('assembly', basket.map(textOf).join('\n\n'), 10) +
      note('逐项新建按临时列表原内容写入，其他方式使用上方可编辑的拼接稿。新建条目默认关闭。'),
    () => {
      let d = doc(V('dest')),
        id = V('destid'),
        mode = V('putMode'),
        s = V('assembly');
      transact(
        '资料库拼接',
        () => {
          if (mode === '逐项新建') {
            let after = id;
            for (let p of basket) {
              let v = builtin(p) ? E.make(p.name, textOf(p)) : clone(p);
              v.identifier = uid();
              addPrompt(v, d, after, false);
              after = v.identifier;
            }
          } else if (mode === '合为新条目') addPrompt(E.make('拼接条目', s), d, id, false);
          else {
            guard(id, d);
            let p = by(d.data, id);
            p.content = mode === '追加到目标正文' ? [textOf(p), s].join('\n\n') : [s, textOf(p)].join('\n\n');
          }
        },
        d,
        true,
      );
      basket = [];
      switchDoc(d.key);
    },
    '插入草稿',
    true,
  );
  const fill = () => ($('#assemTarget').innerHTML = sel('destid', ids(doc(V('dest'))), doc(V('dest')).id));
  fill();
  $('#dest').onchange = fill;
}
function formatDialog() {
  const arr = chosen().filter((p) => !p.marker && !w.locks.includes(p.identifier));
  if (!arr.length) throw Error('没有可编辑的条目');
  const rg = tab === 0 && arr.length === 1 && arr[0] === pNow() ? currentRange('a') : null;
  pop(
    '一键排版',
    note('只处理普通正文。跳过代码块、宏所在行、标签、列表、缩进敏感内容和 <noformat> 保护区。先检查预览。') +
      '<div class="bar wrap">段间 ' +
      sel(
        'blank',
        [
          [-1, '保留'],
          [0, '不空行'],
          [1, '空一行'],
          [2, '空两行'],
          [3, '跟随当前正文'],
        ],
        S.fmt?.blank ?? 1,
      ) +
      ' 缩进 ' +
      sel(
        'indent',
        [
          [0, '不增加'],
          [1, '一格'],
          [2, '两格'],
        ],
        S.fmt?.indent ?? 0,
      ) +
      box('trim', '清理多余空白', S.fmt?.trim ?? true) +
      '</div>' +
      note(rg ? '仅排版选区' : '共 ' + arr.length + ' 项，将记住这次设置。') +
      '<div id="fmt"></div>',
    () => {
      S.fmt = params();
      const pairs = result();
      transact(
        '排版',
        () =>
          pairs.forEach(([p, s]) => {
            if (s !== textOf(p)) p.content = s;
          }),
        w,
        true,
      );
      render();
      schedule();
    },
    '应用排版',
    true,
  );
  function params() {
    return { blank: +V('blank'), indent: +V('indent'), trim: C('trim') };
  }
  function result() {
    let settings = params();
    if (settings.blank === 3) settings.blank = /\n\s*\n/.test(textOf(pNow())) ? 1 : 0;
    return arr.map((p) => {
      let s = textOf(p);
      if (rg && /[<>{}`]/.test(s)) throw Error('选区所在条目有特殊结构，取消选区后使用整条排版。');
      return [p, rg ? splice(s, ...rg, E.format(s.slice(...rg), settings)) : E.format(s, settings)];
    });
  }
  function prev() {
    $('#fmt').innerHTML = result()
      .map(([p, s]) => '<h3>' + esc(p.name) + '</h3><pre>' + esc(s) + '</pre>')
      .join('');
  }
  $('.mb').onchange = () => {
    try {
      prev();
    } catch (e) {
      warn(e);
    }
  };
  prev();
}
const macros = [
  ['用户名称', 'user', '钟意'],
  ['角色名称', 'char', '月祭司'],
  ['当前日期', 'date', new Date().toLocaleDateString()],
  ['当前时间', 'time', new Date().toLocaleTimeString()],
  ['换行', 'newline', '换行'],
  ['最后一条消息', 'lastMessage', '由当前聊天决定'],
  ['最后一条用户消息', 'lastUserMessage', '由当前聊天决定'],
  ['角色描述', 'description', '角色卡内容'],
  ['性格', 'personality', '角色性格'],
  ['情景', 'scenario', '角色场景'],
  ['随机选择', 'random::甲::乙', '甲 或 乙'],
  ['读取聊天变量', 'getvar::变量名', '由当前聊天决定'],
  ['写入聊天变量', 'setvar::变量名::值', '有写入作用，预览不执行'],
  ['注释', '// 注释内容', '发送前移除'],
  ['清除相邻换行', 'trim', '去除相邻换行'],
];
function macro() {
  guard();
  const ed = $('#editor');
  let [l, r] = lastRange.a || [textOf(pNow()).length, textOf(pNow()).length];
  pop(
    '插入宏',
    '<input id="mq" placeholder="中文用途或宏名"><div id="macros"></div>' +
      field('mac', '将插入以下内容，可调整参数', '{{user}}') +
      note('示例值只作说明，不读取聊天内容，不运行宏。完整列表可在酒馆输入 /? macros 查看。'),
    () => {
      const p = pNow();
      transact('插入宏', () => (p.content = splice(textOf(p), l, r, V('mac'))));
      edit();
      $('#editor').focus();
      $('#editor').setSelectionRange(l + V('mac').length, l + V('mac').length);
      schedule();
    },
    '插入',
  );
  const fill = () =>
    ($('#macros').innerHTML = macros
      .filter((v) => v.join('').toLowerCase().includes(V('mq').toLowerCase()))
      .map(([name, k, eg]) =>
        button('macroPick', name + '　{{' + k + '}}　→　' + eg, 'block', '{{' + k + '}}'),
      )
      .join(''));
  fill();
  $('#mq').oninput = fill;
}
function runRules(source, rules) {
  return new Promise((resolve, reject) => {
    const worker = new Worker(url('tester.js'));
    const timeout = setTimeout(() => {
      worker.terminate();
      reject(Error('正则测试超时，请简化表达式或样本'));
    }, 1300);
    const stop = () => {
      clearTimeout(timeout);
      worker.terminate();
    };
    worker.onmessage = ({ data }) => {
      stop();
      if (data.error) reject(Error(data.error));
      else resolve(data);
    };
    worker.onerror = () => {
      stop();
      reject(Error('浏览器禁止测试线程，请检查站点权限'));
    };
    worker.postMessage({ source, rules });
  });
}
function replaceDialog() {
  let result;
  pop(
    '查找替换',
    field('needle', '查找', '') +
      field('replacement', '替换为', '') +
      box('re', '正则表达式（如 /词/g）', false) +
      sel('whereRep', ['当前条目', '已选条目', '整份预设'], '当前条目') +
      button('retest', '预览结果') +
      '<div id="ret"></div>',
    () => {
      if (!result) throw Error('请先预览');
      transact('批量替换', () => result.forEach(([p, t]) => (p.content = t)), w, true);
      render();
    },
    '应用预览',
    true,
  );
  const signature = () => json([V('needle'), V('replacement'), C('re'), V('whereRep')]);
  $('.mb').oninput = () => {
    result = null;
    $('#ret').textContent = '请重新预览';
  };
  $('[data-act=retest]').onclick = async (e) => {
    e.stopPropagation();
    try {
      let key = signature(),
        a = V('needle'),
        b = V('replacement');
      if (!a) throw Error('请输入查找内容');
      let arr =
        V('whereRep') === '整份预设' ? w.data.prompts : V('whereRep') === '已选条目' ? chosen() : [pNow()];
      let pairs = [];
      for (let p of arr.filter((p) => !p.marker && !w.locks.includes(p.identifier))) {
        let s = textOf(p),
          next = C('re')
            ? (await runRules(s, [{ findRegex: a, replaceString: b }])).source
            : s.split(a).join(b);
        if (next !== s) pairs.push([p, next]);
      }
      if (signature() !== key) return;
      result = pairs;
      $('#ret').innerHTML =
        note('将修改 ' + pairs.length + ' 项。查找替换包括宏和标签，请核对。') +
        pairs.map(([p, t]) => compareJSON(textOf(p).split('\n'), t.split('\n'), p.name)).join('');
    } catch (e) {
      warn(e);
    }
  };
}
function regexDialog() {
  let saved = w.data.extensions?.regex_scripts || [];
  if (!Array.isArray(saved)) throw Error('未知正则存储结构，请查看完整字段');
  const demo = '<timebar>玄昭十五年七月十七日　01:15\n拜月教圣殿 · 九曲桥头　薄雾</timebar>';
  pop(
    '预设正则与美化',
    note(
      '只编辑本预设的规则。示例测试采用 JavaScript 正则，不执行 HTML、脚本和宏。实际显示还取决于酒馆主题和其他规则。',
    ) +
      '<div class="pair"><div>' +
      sel(
        'rule',
        [['', '新建 · 标签美化'], ...saved.map((r, i) => [i, r.scriptName || '规则 ' + (i + 1)])],
        '',
      ) +
      field('ruleName', '规则名', '时空栏') +
      '<div class="grid">' +
      field('tagName', '标签名', 'timebar') +
      sel('ruleKind', ['信息栏', '折叠内容', '保留标签内文字', '移除整段'], '信息栏') +
      '</div>' +
      '<div class="bar wrap">' +
      field('bg', '背景', '#e3eee5', 'color') +
      field('fg', '文字', '#224b39', 'color') +
      field('fontsize', '字号', 17, 'number') +
      button('buildRule', '生成规则') +
      '</div>' +
      field('pattern', '查找表达式', '') +
      '替换内容' +
      area('replaceRule', '', 4) +
      box('onlyShow', '仅美化显示', true) +
      box('disabled', '停用', true) +
      note('新规则用于 AI 回复，默认停用。启用前检查影响范围。') +
      '</div><div>示例输入' +
      area('sample', demo, 5) +
      '<div class="bar wrap">' +
      button('run', '测试当前规则', 'soft') +
      button('pipeline', '依次测试启用项') +
      button('mobile', '窄屏预览') +
      '</div><div id="look"></div><pre id="trace">点击测试查看命中和捕获</pre></div></div>',
    () => {
      let r = getRule();
      if (!r.scriptName || !r.findRegex) throw Error('请填写规则');
      new RegExp(r.findRegex.replace(/^\/(.*)\/[dgimsuvy]*$/s, '$1'));
      transact(
        '预设绑定正则',
        (d) => {
          d.extensions ??= {};
          d.extensions.regex_scripts ??= [];
          if (V('rule') === '') d.extensions.regex_scripts.push(r);
          else d.extensions.regex_scripts[+V('rule')] = r;
        },
        w,
        true,
      );
      toast('已写入草稿。规则是否运行还取决于酒馆的正则授权。');
    },
    '加入或更新草稿',
    true,
  );
  function getRule() {
    let r =
      V('rule') !== ''
        ? clone(saved[+V('rule')])
        : {
            id: uid(),
            trimStrings: [],
            placement: [2],
            runOnEdit: true,
            substituteRegex: 0,
            minDepth: null,
            maxDepth: null,
            promptOnly: false,
          };
    return {
      ...r,
      scriptName: V('ruleName'),
      findRegex: V('pattern'),
      replaceString: V('replaceRule'),
      disabled: C('disabled'),
      markdownOnly: C('onlyShow'),
    };
  }
  const build = () => {
    const tag = V('tagName');
    if (!/^[A-Za-z][\w-]*$/.test(tag)) throw Error('请使用英文标签名，不带尖括号');
    $('#pattern').value = '/<' + tag + '>([\\s\\S]*?)<\\/' + tag + '>/g';
    $('#replaceRule').value = [
      '<div style="white-space:pre-wrap;background:' +
        V('bg') +
        ';color:' +
        V('fg') +
        ';padding:12px;border-radius:9px;font-size:' +
        Math.max(10, Math.min(38, +V('fontsize'))) +
        'px">$1</div>',
      '<details><summary>' + esc(V('ruleName')) + '</summary>$1</details>',
      '$1',
      '',
    ][$('#ruleKind').selectedIndex];
  };
  const test = async (multi) => {
    let rules = multi ? saved.filter((r) => !r.disabled) : [getRule()];
    const res = await runRules(V('sample'), rules);
    if (!$('#look')) return;
    $('#trace').textContent =
      '处理结果\n' +
      res.source.slice(0, 4000) +
      '\n\n匹配详情（最多 100 处）\n' +
      json(res.trace).slice(0, 9000);
    const preview = $('#look');
    preview.replaceChildren();
    // Only create a restricted set of elements. Never import HTML, URLs, attributes or event handlers.
    let parent = preview;
    for (let token of res.source
      .slice(0, 8000)
      .split(/(<\/?(?:details|summary|div|p|b|br|span|strong)\b[^>]*>)/gi)) {
      let tag = token.match(/^<(\/?)(details|summary|div|p|b|br|span|strong)\b[^>]*>$/i);
      if (!tag) {
        parent.append(document.createTextNode(token));
        continue;
      }
      if (tag[1]) {
        if (parent !== preview) parent = parent.parentElement;
        continue;
      }
      let el = document.createElement(tag[2].toLowerCase());
      for (let [, k, v] of token.matchAll(
        /\b(background|color|padding|border-radius|font-size)\s*:\s*(#[a-fA-F0-9]{6}|\d\d?px)(?=[;"'])/g,
      ))
        el.style.setProperty(k, v);
      parent.append(el);
      if (el.tagName !== 'BR') parent = el;
    }
  };
  $('#rule').onchange = () => {
    if (V('rule') === '') {
      build();
      return;
    }
    let r = saved[+V('rule')];
    $('#pattern').value = r.findRegex;
    $('#replaceRule').value = r.replaceString;
    $('#ruleName').value = r.scriptName;
    $('#onlyShow').checked = r.markdownOnly;
    $('#disabled').checked = r.disabled;
  };
  for (let [act, fn] of Object.entries({
    buildRule: () => {
      build();
      return test(false);
    },
    run: () => test(false),
    pipeline: () => test(true),
    mobile: () => $('#look').classList.toggle('phone'),
  })) {
    $('[data-act=' + act + ']').onclick = (e) => {
      e.stopPropagation();
      Promise.resolve().then(fn).catch(warn);
    };
  }
  build();
  test(false).catch(warn);
}
function mergeDialog() {
  if (S.docs.length < 3)
    return pop(
      '三方合并',
      note('请先打开作者旧版、作者新版和个人版三份预设，再从个人版发起合并。') + button('open', '打开预设'),
    );
  const choices = options().filter(([k]) => k !== w.key);
  pop(
    '三方合并 · ' + w.name,
    '<p>作者旧版（共同起点）</p>' +
      sel('old', choices, choices[0][0]) +
      '<p>作者新版</p>' +
      sel('fresh', choices, choices[1][0]) +
      note('将以当前草稿为个人版，按相同 ID 和字段合并。没有共同版本时请用普通对比。'),
    () => {
      const old = doc(V('old')),
        fresh = doc(V('fresh'));
      if (old === fresh) throw Error('请选择不同文稿');
      const run = (o) => E.merge3(old.data, w.data, fresh.data, o);
      const r = run({});
      pop(
        '合并预览',
        note(
          '可直接合并 ' +
            r.accepted.length +
            ' 项。冲突 ' +
            r.conflicts.length +
            ' 项。冲突默认保留个人内容。将生成独立草稿。',
        ) +
          '<details><summary>查看自动合并项</summary><pre>' +
          esc(r.accepted.join('\n')) +
          '</pre></details>' +
          r.conflicts
            .map(
              (v, i) =>
                '<h3>' +
                esc(v.label) +
                '</h3>' +
                sel('pick' + i, ['用我的', '用新版', '手动填写 JSON 值'], '用我的') +
                '<details><summary>查看旧版</summary><pre>' +
                esc(json(v.old)) +
                '</pre></details>' +
                compareJSON(v.l, v.r, '我的 / 作者新版') +
                area('fix' + i, json(v.l), 2),
            )
            .join(''),
        () => {
          let o = {};
          for (let [i, v] of r.conflicts.entries()) {
            if (V('pick' + i) === '用新版') o[i] = v.r;
            if (V('pick' + i) === '手动填写 JSON 值') o[i] = E.parse(V('fix' + i));
          }
          const data = run(o).result;
          for (const g of data.prompt_order)
            if (g.order.some((e) => !by(data, e.identifier)))
              throw Error('合并后存在悬空顺序，请检查顺序组选项');
          create(data, w.name + ' · 合并稿');
        },
        '建立合并稿',
        true,
      );
    },
    '分析差异',
  );
}
function settingsDialog() {
  pop(
    '设置 · 浮生录·校墨 1.1.2',
    '<h3>外观与阅读</h3>' +
      sel(
        'theme',
        [
          ['follow', '跟随酒馆美化'],
          ['day', '日间'],
          ['night', '夜间'],
          ['hua', '和花花'],
        ],
        S.theme,
      ) +
      '<div class="grid">' +
      field('fs', '正文字号 14–34', S.fs, 'number') +
      field('lh', '行距 1.3–2.6', S.lh, 'number') +
      field('width', '条目目录宽度', S.width, 'number') +
      sel(
        'font',
        [
          ['', '跟随酒馆'],
          ['sans-serif', '黑体'],
          ['serif', '宋体'],
          ['monospace', '等宽'],
        ],
        S.font,
      ) +
      '</div>' +
      box('count', '用酒馆估算 Token', S.count) +
      box('hideBear', '隐藏侧栏头像', S.hideBear) +
      '<h3>历史与备份</h3><div class="grid">' +
      field('days', '结束编辑后保留操作明细（天）', S.days, 'number') +
      field('long', '自动版本及归档保留（天）', S.long, 'number') +
      '</div>' +
      note(
        '填 0 不自动清理。手动保存、加星、进行中的草稿与资料库不自动过期。按当前网站、浏览器与酒馆账号分开保存。清除站点数据有丢失风险。',
      ) +
      '<div id="usage"></div><div class="bar wrap">' +
      button('backup', '完整备份') +
      button('restoreBackup', '合并备份') +
      button('cleanup', '清理过期历史') +
      '</div>',
    async () => {
      const n = (id, min, max) => {
        let v = Number(V(id));
        if (!V(id) || v < min || v > max || !Number.isFinite(v)) throw Error('请核对数值范围');
        return v;
      };
      const data = {
        theme: V('theme'),
        fs: n('fs', 14, 34),
        lh: n('lh', 1.3, 2.6),
        font: V('font'),
        width: n('width', 200, 460),
        count: C('count'),
        hideBear: C('hideBear'),
        days: n('days', 0, 50000),
        long: n('long', 0, 50000),
      };
      const rows = await db.titles(),
        changed = rows.filter((r) => {
          let t = expires(r),
            prev = S;
          S = { ...prev, ...data };
          let next = expires(r);
          S = prev;
          return next && (!t || next < t);
        });
      if (
        changed.length &&
        !confirm('缩短期限将影响 ' + changed.length + ' 条历史，过期后下次打开时清除。是否继续？')
      )
        return false;
      Object.assign(S, data);
      render();
      schedule();
    },
    '应用设置',
  );
  navigator.storage?.estimate().then((o) => {
    if ($('#usage'))
      $('#usage').textContent = '当前站点合计使用约 ' + ((o.usage || 0) / 1048576).toFixed(1) + ' MB';
  });
}
function help() {
  const entries = [
    [
      '从哪里开始？',
      '点击「打开」选择酒馆已保存的聊天补全预设，或导入 JSON。新建以当前预设为模板，保留内置占位符与参数。外部面板未保存的变化请先保存。左上角可收起目录。全程使用独立草稿。',
    ],
    [
      '先看两份预设差在哪里',
      '在「对比」页选两份预设，默认列出有变化的条目。按名称、正文、移动、配置或单侧独有筛选。点一行查看，左右栏顶部可直接换条目。相似配对需核对，选错可在修改稿条目列表恢复自动匹配。编辑页的「本轮改动」只和本轮打开时相比。',
    ],
    [
      '条目设置和预设设置',
      '设置直接在页内修改，点问号看用途。条目标识用于关联顺序和跨版本匹配。生成条件决定在哪些操作时发送，留空表示所有类型。目录分组、私人批注只供自己整理。推理强度从中文列表选择，具体支持取决于模型。',
    ],
    [
      '顺序组和批量移除',
      '通常使用聊天补全主顺序。各组独立保存顺序和启用状态，同一条目的正文共享。Ctrl 或 ⌘ 加选，Shift 连选，拖动或 Alt 加上下方向键移动。移出只影响当前组，删除影响全部组。批量只确认一次，误操作可点底栏撤销。',
    ],
    [
      '粘贴修改稿，逐字检查',
      '选中原条目，点「粘贴对比」。单段可先在原文选中对应文字并勾选只比较选区。粘贴多个标题可拆分。对比默认全文，点高亮切换位置，点「专注审稿」可单看当前句。「仅看正文差异」列出所有改动段落。进入对比先选左右预设，差异总览可按正文、独有条目和相同条目筛选。点任意条目查看。',
    ],
    [
      '替换一句、一个字或左右任意选区',
      '作用范围默认「这一处」。选择范围后先看字数，再按采用按钮。整个正文需确认后才写入草稿。先后拖选两栏文字，选自选范围，在「改后再用」核对并编辑定稿。「其他工具」可以反向替换、手动配对或查看纯净全文。使用「本次修改」随时看打开时的原文。',
    ],
    [
      '移动、拆分与合并',
      '同一条目先找相同段落，再按文字相似程度匹配。位置变化会提示移动，文字改动独立标出。重复或拆并可能匹配不准，请选区核对或手动配对。「查阅」搜索其他条目，选中内容后使用「移到这里」。',
    ],
    [
      '多选与缝合',
      '点序号、Ctrl 加选或 Shift 连选。拖动一项移动整组，或在条目管理中指定位置。「复制到」可选择另一份草稿。先依照条目标识，再依唯一同名和文字相似度自动配对；相似配对需人工核对。内置条目不可删除，复制内置正文时会转换为普通条目。',
    ],
    [
      '排版、宏、正则与美化',
      '排版预览按行判断，含特殊标记的内容请先核对。「插入宏」可按用途查询。正则测试使用示例文本，显示命中、捕获组和结果，规则链测试仅按启用顺序。内置样式用标签名生成，再检查并加入草稿。不执行脚本、宏和外部资源，不模拟全部酒馆运行条件。',
    ],
    [
      '本次修改、历史与恢复',
      '关窗口、保存到酒馆不会结束编辑。连续输入停笔约 2 秒存档。结束后操作记录默认留 30 天，自动版本从建立、归档从结束起默认 180 天。手动版本和加星项不按时间清理。在历史页搜索旧句，选「查看 / 取回」再对比当前条目，局部取用即可。',
    ],
    [
      '在作者新版保留自己的修改',
      '打开共同旧版、新版和个人版。进入个人版，点「更多 → 三方合并」。按字段合并，重叠修改逐项选择；顺序数组冲突整体决定。先在新草稿核对，再另存。',
    ],
    [
      '备份、存储和分享',
      'IndexedDB 存在当前浏览器和站点，清除数据、更换浏览器或设备可能无法找回。完整备份含原始参数和私人记录，请妥善保管。分享只导出预设，先检查链接、密码、请求头、脚本和私人正文。导入不运行脚本。',
    ],
    [
      '快捷键与退出',
      'Alt + Shift + J 打开校墨，Esc 关闭当前弹窗或退出，Ctrl / Command + S 打开保存窗口。对比时用 Alt + 上下方向键切换差异。文本框中使用系统的撤销功能，底栏可撤销整个操作。',
    ],
  ];
  pop(
    '使用说明',
    '<div class="bar brand">' +
      icon +
      '<b>浮生录·校墨　1.1.2</b><small>作者　钟意</small></div>' +
      note('编辑、对比和合并酒馆聊天补全预设，收藏段落、恢复旧稿。只有点击「保存到酒馆」并确认才会写入。') +
      entries
        .map(
          ([t, s], i) =>
            '<details ' + (!i ? 'open' : '') + '><summary>' + t + '</summary><p>' + esc(s) + '</p></details>',
        )
        .join(''),
  );
}
function extra() {
  pop(
    '更多操作',
    '<div class="grid">' +
      [
        ['merge', '三方合并'],
        ['pairs', '整份对比'],
        ['group', '顺序组'],
        ['params', '预设设置'],
        ['fullJson', '完整 JSON'],
        ['native', '酒馆原生管理'],
        ['backup', '完整工作备份'],
        ['restoreBackup', '合并工作备份'],
        ['archive', '结束编辑'],
        ['dropDoc', '移除工作副本'],
      ]
        .map(([a, t]) => button(a, t))
        .join('') +
      '</div>' +
      note('酒馆原生管理可重命名或删除服务器预设。校墨移除工作副本只影响本地草稿。'),
  );
}
async function act(a, k, e) {
  if (
    !w &&
    ![
      'open',
      'help',
      'settings',
      'close',
      'submit',
      'dismiss',
      'import',
      'newPreset',
      'restoreBackup',
      'backup',
      'cleanup',
      'stOpen',
      'reloadDoc',
      'doc',
      'tab',
      'side',
      'native',
    ].includes(a)
  )
    return openDialog();
  if (!['pick', 'select', 'dismiss', 'submit'].includes(a)) finish();
  let st = w ? state() : null,
    h = view.h,
    r = () => historyRows.find((r) => r.id === k),
    item = () => S.items.find((t) => t.id === k);
  switch (a) {
    case 'submit':
      return submit();
    case 'dismiss':
      return dismiss();
    case 'close':
      return close();
    case 'side':
      showSide = !showSide;
      $('#work').classList.toggle('no-side', !showSide);
      return;
    case 'tab':
      if (!w) return openDialog();
      rememberScroll();
      leaveEntry();
      if (tab !== +k) {
        selected.clear();
        multiMode = false;
        lastPick = null;
      }
      tab = +k;
      if (tab === 1 && !doc(w.right.key) && w.right.text == null && S.docs.some((d) => d !== w))
        return openComparison([...S.docs].reverse().find((d) => d !== w).key);
      parameterPage = false;
      entryProps = false;
      rightOnlyId = '';
      compareOverview = tab === 1;
      readSide = '';
      inFocus = false;
      lastRange = {};
      onlyDiff = false;
      showSide = innerWidth > (tab === 1 ? 1180 : 780);
      render();
      schedule();
      return;
    case 'help':
      return help();
    case 'settings':
      return settingsDialog();
    case 'open':
      return openDialog();
    case 'newPreset':
    case 'clonePreset':
      return pop(
        a === 'newPreset' ? '新建预设' : '复制当前稿',
        field('pTitle', '名称', a === 'newPreset' ? '新预设' : (w?.name || '预设') + ' · 副本') +
          note('从当前模板继承全部参数。新建仅保留内置条目，移除自定义条目和预设绑定规则。'),
        () => {
          const data = clone(
            w?.data ||
              presets()[0]?.data || {
                prompts: [
                  {
                    identifier: 'main',
                    name: 'Main Prompt',
                    system_prompt: true,
                    role: 'system',
                    content: '',
                  },
                ],
                prompt_order: [{ character_id: 100001, order: [{ identifier: 'main', enabled: true }] }],
              },
          );
          if (a === 'newPreset') {
            data.prompts = data.prompts.filter(builtin);
            for (let g of data.prompt_order) g.order = g.order.filter((e) => !!by(data, e.identifier));
            if (data.extensions) delete data.extensions.regex_scripts;
          }
          create(data, V('pTitle') || '新预设');
        },
      );
    case 'rename':
      if (!w) return;
      return pop('修改草稿名', field('pTitle', '仅修改本地名称', w.name), () => {
        w.name = V('pTitle') || w.name;
        schedule();
        render();
      });
    case 'stOpen': {
      let known = S.docs.find((d) => d.source === k);
      if (known)
        return pop(
          '已打开过这份预设',
          button('doc', '继续上次草稿', 'primary', known.key) +
            button('reloadDoc', '另开当前已保存版本', '', k),
        );
    }
    case 'reloadDoc':
      dismiss();
      return create(livePreset(k), k, true);
    case 'doc':
      dismiss();
      return switchDoc(k);
    case 'import':
      return openFile();
    case 'rightFile':
      return openFile(true);
    case 'export':
      if (w) return download(w.name + '.json', w.data);
      return;
    case 'save':
      return saveDialog();
    case 'useOrig':
      $('#saveName').value = w.source;
      return;
    case 'params':
      dismiss();
      finish();
      parameterPage = true;
      tab = 0;
      entryProps = false;
      refOpen = false;
      return render();
    case 'returnEdit':
      parameterPage = false;
      return render();
    case 'native':
      close();
      document.querySelector('#ai-config-button .drawer-toggle:not(:has(.openIcon))')?.click();
      return;
    case 'fullJson':
      return rawEditor();
    case 'rawEntry':
      return rawEditor(true);
    case 'more':
      return extra();
    case 'backup':
      return backup();
    case 'restoreBackup':
      return restoreBackup();
    case 'cleanup': {
      await flush();
      const list = (await db.titles()).filter((r) => expires(r) && expires(r) <= Date.now());
      if (!list.length) return toast('没有过期记录');
      return ask('清理 ' + list.length + ' 项', list.map((t) => t.label).join('、'), async () => {
        drops.push(...list.map((r) => r.id));
        await flush();
        render();
      });
    }
    case 'pick':
      return pick(k, e.shiftKey);
    case 'select':
      if (multiMode || e.ctrlKey || e.metaKey || e.shiftKey) return pick(k, e.shiftKey);
      selected.clear();
      return selectEntry(k);
    case 'peek':
      return peek(w.key, k);
    case 'onlyDiff':
      onlyDiff = !onlyDiff;
      return sidebar();
    case 'multi':
      multiMode = !(multiMode || selected.size);
      if (!multiMode) selected.clear();
      return sidebar();
    case 'manage':
      return manage();
    case 'groups':
      groupMenu = !groupMenu;
      return sidebar();
    case 'rowToggle': {
      transact('切换启用状态', () => {
        const row = entry(w.data, k, w.g);
        if (row) row.enabled = !row.enabled;
        else insertRow(w, k, '', true);
      });
      return render();
    }
    case 'all':
    case 'none':
      selected = new Set(a === 'all' ? showList().map((p) => p.identifier) : []);
      sidebar();
      dismiss();
      return;
    case 'move':
    case 'duplicate':
    case 'enable':
    case 'disable':
    case 'delete':
    case 'unused':
    case 'batchProps':
    case 'join':
    case 'split':
    case 'pin':
    case 'lock':
    case 'groupName':
      return batch(a);
    case 'group':
      dismiss();
      tab = 0;
      groupMenu = true;
      showSide = true;
      parameterPage = false;
      return render();
    case 'new':
      return newEntry();
    case 'props':
      entryProps = !entryProps;
      if (entryProps) {
        refOpen = false;
        drawer();
      }
      return render();
    case 'toggle':
      if (!pNow()) return;
      transact('切换启用状态', (d) => {
        const row = entry(d, w.id, w.g);
        if (row) row.enabled = !row.enabled;
        else insertRow(w, w.id, '', true);
      });
      return render();
    case 'undo':
    case 'redo':
      return undo(a === 'redo');
    case 'copy': {
      const rg = currentRange('a'),
        s = tab === 1 ? view.a : textOf(pNow());
      return copy(rg ? s.slice(...rg) : s);
    }
    case 'compare':
      return selectCompare();
    case 'paste':
      return paste();
    case 'base':
      dismiss();
      return setRight({ base: true });
    case 'leftChoose':
      showSide = true;
      $('#work').classList.remove('no-side');
      return;
    case 'expand':
      readSide = readSide ? '' : k;
      return render();
    case 'focus':
      rememberScroll();
      S.only = false;
      inFocus = !inFocus;
      readSide = '';
      st.goto = true;
      return render();
    case 'fullMode':
    case 'only':
      inFocus = false;
      S.only = a === 'only';
      lastRange = {};
      st.goto = true;
      render();
      schedule();
      return;
    case 'sync':
    case 'align':
      rememberScroll();
      S[a] = !S[a];
      render();
      schedule();
      return;
    case 'fontDown':
    case 'fontUp':
      S.fs = Math.max(14, Math.min(34, S.fs + (a === 'fontDown' ? -1 : 1)));
      theme();
      schedule();
      return;
    case 'filters':
      return pop(
        '忽略差异',
        note('忽略只改变标记。插入和替换仍保留所选文字的原始形式。') +
          Object.entries({
            space: '空格与制表符',
            breaks: '空行与换行',
            punct: '标点',
            width: '全角和半角',
            lower: '英文字母大小写',
          })
            .map(([k, n]) => box(k, n, S.filter[k]))
            .join(''),
        () => {
          for (let k of ['space', 'breaks', 'punct', 'width', 'lower']) S.filter[k] = C(k);
          resetReview();
          render();
          schedule();
        },
      );
    case 'prev':
    case 'next':
      return step(a === 'prev' ? -1 : 1);
    case 'diffs':
      return diffList();
    case 'gotoDiff':
      dismiss();
      return newIndex(+k);
    case 'keep':
    case 'later':
      if (h) st.marks[h.key] = a;
      delete st.draft;
      return step(1, true);
    case 'custom':
      return openDraft();
    case 'use':
      return use();
    case 'both':
      dismiss();
      return use(true);
    case 'advanced':
      return advanced();
    case 'nextTodo':
      dismiss();
      return step(1, true);
    case 'manual':
      return manualPair();
    case 'unpair':
      st.manual = [];
      dismiss();
      review();
      schedule();
      return;
    case 'reverse': {
      if (view.r.missing) throw Error('请先选择修改稿');
      const [l, r] = ranges();
      return pop(
        '反向替换 · 写入右边草稿',
        area('reverse', splice(view.b, ...r, view.a.slice(...l)), 12),
        () => rightWrite(V('reverse'), '反向替换'),
        '确认替换',
      );
    }
    case 'swap': {
      const right = view.r;
      if (!right.d || !right.p || view.part) throw Error('仅可交换两份已打开的完整条目');
      const before = w;
      const oldId = w.id;
      dismiss();
      w = right.d;
      S.active = w.key;
      w.id = right.p.identifier;
      return setRight({ key: before.key, id: oldId });
    }
    case 'writeSide': {
      if (k === 'a') guard();
      if (k === 'b' && view.r.missing) throw Error('请选择对应修改稿');
      const original = k === 'a' ? view.a : view.b,
        el = $('#' + k);
      if (!el) return;
      if (k === 'b' && view.r.d) guard(view.r.p.identifier, view.r.d);
      el.innerHTML =
        area('inlineEdit', original, 10) +
        '<div class="bar"><small>编辑此栏草稿</small><i></i>' +
        button('cancelSide', '取消') +
        button('commitSide', '完成编辑', 'primary', k) +
        '</div>';
      $('#inlineEdit').focus();
      el.scrollTop = 0;
      all('select').forEach((n) => (n.disabled = true));
      return;
    }
    case 'cancelSide':
      return render();
    case 'commitSide': {
      const value = V('inlineEdit'),
        old = k === 'a' ? view.a : view.b;
      if (value === old || lineEnd(value, old) === old) return render();
      if (!value.trim() && old.trim() && !window.confirm('确定清空这一栏正在编辑的正文吗？')) return;
      if (k === 'a')
        writeLeft(
          view.part
            ? splice(view.raw, view.part.start, view.part.end, lineEnd(value, view.raw))
            : lineEnd(value, view.raw),
          '编辑左栏',
        );
      else rightWrite(value, '编辑右栏');
      return;
    }
    case 'undoRight':
      dismiss();
      if (view.r.d) return undo(false, view.r.d);
      if (w.tempUndo) {
        setRight(w.tempUndo);
        delete w.tempUndo;
      }
      return;
    case 'previewDraft':
    case 'pure':
      return pop(
        '完整正文 · ' + pNow().name,
        area('fullDraft', a === 'pure' ? view.raw : prepared().next, 16) +
          note('确认后将更新整个条目的正文。'),
        () => {
          w.right.part = null;
          writeLeft(lineEnd(V('fullDraft'), view.raw), '采用定稿全文');
        },
        '更新整条正文',
        true,
      );
    case 'fillNew':
    case 'fillOld':
      st.draft.s = a === 'fillNew' ? view.b.slice(...st.draft.r) : view.a.slice(...st.draft.l);
      draftUI();
      schedule();
      return;
    case 'hideDraft':
      delete st.draft;
      updateScope();
      $('#draft').hidden = true;
      schedule();
      return;
    case 'resumeText':
      return selectEntry(w.right.forId);
    case 'pairs':
      return pairList();
    case 'addExclusive':
      return batchPairs(doc(w.right.key), [[null, rightOnlyId]]);
    case 'bulkPair':
      return batchPairs(
        doc(V('cmpDoc')),
        all('.pairpick:checked').map((e) => JSON.parse(e.value)),
      );
    case 'pairStep': {
      const list = filteredPairs(doc(w.right.key));
      const i = list.findIndex((r) =>
        rightOnlyId ? r.q?.identifier === rightOnlyId : r.p?.identifier === w.id,
      );
      const pos = pairRows(doc(w.right.key));
      const current = pos.findIndex((r) =>
        rightOnlyId ? r.q?.identifier === rightOnlyId : r.p?.identifier === w.id,
      );
      const next =
        i >= 0
          ? list[i + +k]
          : +k > 0
            ? list.find((r) => pos.indexOf(r) > current)
            : [...list].reverse().find((r) => pos.indexOf(r) < current);
      if (!next) return toast(list.length ? '已到列表边界' : '可切换到全部条目');
      choosePair(next.p?.identifier, next.q?.identifier);
      $('.pair-side.current')?.scrollIntoView({ block: 'nearest' });
      return;
    }
    case 'pairGo': {
      const [id, j] = JSON.parse(k);
      return choosePair(id, j);
    }
    case 'pairConfig':
    case 'pairOrder': {
      const d = doc(V('cmpDoc')),
        o = a === 'pairOrder',
        pick = (x) => (o ? x.data.prompt_order : E.settings(x.data));
      return pop(
        o ? '顺序和启用状态' : '预设参数',
        compareJSON(pick(w), pick(d), w.name + ' / ' + d.name) +
          note('若要局部采用，修改下方左侧 JSON 后确认。') +
          area('copyJson', json(pick(w)), 8) +
          button('fillConfig', '填入右侧全部', '', d.key + (o ? '1' : '0')),
        () => {
          const v = E.parse(V('copyJson'));
          transact(
            '修改配置',
            (data) => {
              if (o) {
                if (v.some((g) => g.order.some((x) => !by(data, x.identifier))))
                  throw Error('含未导入的条目，请先加入正文');
                data.prompt_order = v;
              } else {
                if (Array.isArray(v) || !v || typeof v !== 'object') throw Error('配置应为对象');
                w.data = { ...v, prompts: data.prompts, prompt_order: data.prompt_order };
              }
            },
            w,
            true,
          );
          render();
        },
        '更新左侧配置',
        true,
      );
    }
    case 'fillConfig': {
      let d = doc(k.slice(0, -1));
      $('#copyJson').value = json(k.endsWith('1') ? d.data.prompt_order : E.settings(d.data));
      return;
    }
    case 'ref':
      if (entryProps) {
        entryProps = false;
        refOpen = true;
        return render();
      }
      refOpen = !refOpen;
      if (refOpen && !$('#drawer')) {
        tab = 0;
        render();
      } else drawer();
      return;
    case 'refPin':
      refPins.push([refKey, refId]);
      refPins = refPins.slice(-6);
      return drawer();
    case 'refGo':
      return peek(...refPins[+k]);
    case 'refResult':
      return peek(...JSON.parse(k));
    case 'refCompare':
      return setRight({ key: refKey, id: refId });
    case 'refEdit': {
      let d = doc(refKey),
        p = by(d.data, refId);
      guard(refId, d);
      return pop('编辑参考条目 · ' + p.name, area('refEdit', textOf(p), 12), () => {
        transact('修改参考条目', () => (p.content = lineEnd(V('refEdit'), p.content)), d);
        render();
      });
    }
    case 'insertSelect':
    case 'pull':
    case 'push':
      return insertSelect(a === 'pull', a === 'push');
    case 'format':
      return formatDialog();
    case 'replace':
      return replaceDialog();
    case 'macro':
      return macro();
    case 'macroPick':
      $('#mac').value = k;
      return;
    case 'regex':
      return regexDialog();
    case 'check': {
      pop(
        '检查当前顺序组',
        sel(
          'trig',
          [
            ['normal', '普通回复'],
            ['continue', '继续生成'],
            ['impersonate', '代写用户'],
            ['swipe', '滑动换回复'],
            ['regenerate', '重新生成'],
            ['quiet', '后台静默生成'],
          ],
          'normal',
        ) +
          note('按正文与当前启用顺序检查。动态占位、跨行宏、代码示例和第三方脚本可能影响实际发送结果。') +
          '<div id="checks"></div>',
      );
      const fill = () =>
        ($('#checks').innerHTML =
          E.check(w.data, w.g, V('trig')).map(note).join('') || note('没有发现明显异常'));
      fill();
      $('#trig').onchange = fill;
      return;
    }
    case 'copySummary':
      return copy(listId.text);
    case 'ops':
      tab = 3;
      histFilter = 'op';
      return render();
    case 'seeChange':
    case 'undoEntry': {
      const id = listId.arr[+k].id,
        original = by(w.base, id),
        p = by(w.data, id);
      if (a === 'seeChange') {
        if (p && original && textOf(p) !== textOf(original)) {
          w.id = id;
          return setRight({ base: true, id });
        }
        return pop(
          '打开时 / 当前',
          compareJSON(
            id
              ? [original, entry(w.base, id, w.g), order(w.base, w.g).findIndex((e) => e.identifier === id)]
              : w.base,
            id
              ? [p, entry(w.data, id, w.g), order(w.data, w.g).findIndex((e) => e.identifier === id)]
              : w.data,
            '前后对比',
          ),
          null,
          '',
          true,
        );
      }
      return ask('恢复此项', '恢复该条目原始正文、字段及所有组中的位置。新增条目将被移除。', () => {
        transact(
          '恢复单项',
          (d) => {
            if (p) d.prompts.splice(d.prompts.indexOf(p), 1);
            if (original) d.prompts.splice(w.base.prompts.indexOf(original), 0, clone(original));
            d.prompt_order.forEach((g, i) => {
              let old = order(w.base, i),
                j = old.findIndex((e) => e.identifier === id);
              g.order = g.order.filter((e) => e.identifier !== id);
              if (j >= 0) g.order.splice(j, 0, clone(old[j]));
            });
          },
          w,
          true,
        );
        render();
      });
    }
    case 'snapshot':
      return snapshot();
    case 'archive':
    case 'dropDoc':
      return archive(a === 'dropDoc');
    case 'star': {
      const row = r(),
        record = await db.one(k);
      if (!record) return;
      row.star = !row.star;
      record.star = row.star;
      tasks.push(record);
      schedule();
      histList();
      return;
    }
    case 'histRemove':
      return ask('删除这条历史记录', r().label + '　删除后无法从校墨恢复。', async () => {
        drops.push(k);
        await flush();
        history();
      });
    case 'histOpen': {
      let entry = await db.one(k);
      if (entry) histOpen(entry);
      return;
    }
    case 'histExport':
    case 'histCompare':
    case 'histAs':
    case 'histRestore': {
      const d = activeHist[V('histData')],
        p = by(d, V('hId')),
        label = activeHist.label;
      if (a === 'histExport') return download(label + '.json', d);
      if (a === 'histCompare') {
        if (!p) throw Error('请先选择历史条目');
        dismiss();
        return setRight({ forId: w.id, name: label + ' / ' + p?.name, text: textOf(p) });
      }
      if (a === 'histAs') {
        dismiss();
        return create(d, label);
      }
      return ask('整份恢复到草稿', '当前版会自动保留。酒馆预设需另行保存。', () => {
        transact('恢复 · ' + label, () => (w.data = clone(d)), w, true);
        resetReview();
        tab = 0;
        render();
      });
    }
    case 'merge':
      return mergeDialog();
    case 'collect':
      return collect();
    case 'libNew':
      return pop('新建素材', field('libName', '名称', '新素材') + area('libText', ''), () => {
        S.items.unshift({ id: uid(), name: V('libName'), entries: [E.make(V('libName'), V('libText'))] });
        libItems();
        schedule();
      });
    case 'libSave':
      S.items.unshift({ id: uid(), name: w.name, source: stamp(Date.now()), data: clone(w.data) });
      libItems();
      schedule();
      return;
    case 'assemble':
      return assemble();
    case 'libAdd':
      basket.push(...clone(item().entries));
      return bucket();
    case 'libOpen':
      return create(item().data, item().name + ' · 资料库');
    case 'libDownload':
      return download(item().name + '.json', item().data || item().entries);
    case 'libPin':
      item().pin = !item().pin;
      libItems();
      schedule();
      return;
    case 'libDelete':
      return ask('删除收藏', item().name, () => {
        S.items = S.items.filter((x) => x.id !== k);
        libItems();
        schedule();
      });
    case 'libInfo': {
      const t = item();
      return pop(
        '素材信息',
        field('iname', '名称', t.name) +
          field('itag', '标签', t.tags) +
          field('isrc', '来源', t.source) +
          area('inote', t.note, 2) +
          (t.entries
            ? t.entries.map((v, i) => area('ix' + i, textOf(v), 4)).join('')
            : note('完整预设，请打开副本编辑')),
        () => {
          t.name = V('iname');
          t.tags = V('itag');
          t.source = V('isrc');
          t.note = V('inote');
          t.entries?.forEach((p, i) => (p.content = V('ix' + i)));
          libItems();
          schedule();
        },
      );
    }
    case 'piece':
      return pop('编辑临时段落', area('bit', textOf(basket[k])), () => {
        basket[k].content = V('bit');
        bucket();
      });
    case 'up':
    case 'down':
    case 'minus': {
      const i = +k,
        j = a === 'up' ? i - 1 : i + 1;
      if (a === 'minus')
        return ask('移出拼接区', '仅移出这项临时素材，资料库和预设原文仍保留。', () => {
          basket.splice(i, 1);
          bucket();
        });
      else if (basket[j]) [basket[i], basket[j]] = [basket[j], basket[i]];
      bucket();
      return;
    }
  }
}
shadow.addEventListener('pointerup', () => {
  rememberRange();
  if (tab === 1 && !compareOverview && !rightOnlyId && $('#scope')) updateScope();
});
shadow.addEventListener('click', (e) => {
  const tip = e.target.closest('.hint');
  if (tip) {
    e.preventDefault();
    toast(tip.title, 5500);
    return;
  }
  if ($('#inlineEdit') && e.target.closest('[data-idx]')) return;
  const b = e.target.closest('[data-act]'),
    m = e.target.closest('[data-idx]');
  if (b) {
    const ed = $('#inlineEdit');
    if (ed && !['commitSide', 'cancelSide'].includes(b.dataset.act)) {
      toast('请先完成当前栏的编辑，或取消此次编辑。');
      return;
    }
    act(b.dataset.act, b.dataset.k, e).catch(warn);
    return;
  }
  if (m) {
    const rg = rangeFrom(m.closest('.difftext'));
    if (!rg || rg[0] === rg[1]) newIndex(+m.dataset.idx);
  }
});
shadow.addEventListener('input', (e) => {
  if (e.target.id === 'pairSearch') {
    filter = e.target.value;
    if (compareOverview) overviewList();
    else pairSideList();
  }
  if (e.target.id === 'find') {
    filter = V('find');
    list();
  }
  if (e.target.id === 'libFind') libItems();
  if (e.target.id === 'refSearch') refFind();
  if (e.target.id === 'histQuery') histList();
});
shadow.addEventListener('change', (e) => {
  const ed = $('#inlineEdit');
  if (ed && ed.value !== ed.defaultValue && e.target !== ed) {
    toast('请先完成当前栏的编辑。');
    return;
  }
  switch (e.target.id) {
    case 'cmpLeft': {
      const old = w.right.key,
        left = w.key;
      let key = e.target.value;
      if (key.startsWith('saved:')) {
        const n = key.slice(6);
        key = create(livePreset(n), n, true, false).key;
      }
      switchDoc(key);
      tab = 1;
      compareOverview = true;
      const other = old && old !== w.key ? old : left;
      if (w.right.key !== other) openComparison(other);
      else {
        autoMatch();
        render();
        schedule();
      }
      break;
    }
    case 'cmpDoc':
      openComparison(e.target.value);
      break;
    case 'pairFilter':
      compareFilter = e.target.value;
      if (compareOverview) overviewList();
      else pairSideList();
      break;
    case 'leftEntry':
      selectEntry(e.target.value);
      break;
    case 'matchLeft':
    case 'rightEntry': {
      const fromRight = e.target.id === 'matchLeft';
      const id = fromRight ? rightOnlyId : e.target.value;
      if (fromRight) {
        if (!e.target.value) return;
        w.id = e.target.value;
        rightOnlyId = '';
        inFocus = false;
        readSide = '';
      }
      w.right.overrides ??= {};
      for (const [key, v] of Object.entries(w.right.overrides))
        if (id && v === id) delete w.right.overrides[key];
      if (id) w.right.overrides[w.id] = id;
      else delete w.right.overrides[w.id];
      pairCache = null;
      autoMatch();
      delete w.reviews[w.id];
      pairCache = null;
      lastRange = {};
      render();
      schedule();
      break;
    }
    case 'diffJump':
      if (e.target.value !== '') newIndex(+e.target.value);
      break;
    case 'groupId': {
      finish();
      w.g = +e.target.value;
      selected.clear();
      groupMenu = false;
      pairCache = null;
      render();
      schedule();
      break;
    }
    case 'docs':
      switchDoc(e.target.value);
      break;
    case 'mode':
      S.filter.mode = e.target.value;
      resetReview();
      review();
      schedule();
      break;
    case 'scope':
      state().scope = e.target.value;
      delete state().draft;
      $('#draft').hidden = true;
      updateScope();
      schedule();
      break;
    case 'refsel':
      peek(refKey, e.target.value);
      break;
    case 'refdoc':
      peek(e.target.value, null);
      break;
    case 'histType':
      histFilter = e.target.value;
      histList();
      break;
  }
});
shadow.addEventListener('dragstart', (e) => {
  let row = e.target.closest('[data-id]');
  if (!row) return;
  let id = row.dataset.id;
  dragged = selected.has(id) ? chosen().map((p) => p.identifier) : [id];
  e.dataTransfer.setData('text/plain', '校墨内部条目');
  e.dataTransfer.effectAllowed = 'move';
});
shadow.addEventListener('dragover', (e) => {
  let row = e.target.closest('[data-id]');
  if (!dragged || !row) return;
  e.preventDefault();
  row.classList.add('target');
});
shadow.addEventListener('dragleave', (e) => e.target.closest('[data-id]')?.classList.remove('target'));
shadow.addEventListener('dragend', () => {
  dragged = null;
  all('.target').forEach((n) => n.classList.remove('target'));
});
shadow.addEventListener('drop', (e) => {
  let row = e.target.closest('[data-id]');
  if (!dragged || !row) return;
  e.preventDefault();
  try {
    move(dragged, row.dataset.id, e.clientY > row.getBoundingClientRect().top + row.offsetHeight / 2);
  } catch (err) {
    warn(err);
  }
  dragged = null;
});
document.addEventListener(
  'keydown',
  (e) => {
    if (e.shiftKey && e.altKey && e.code === 'KeyJ') {
      e.preventDefault();
      init();
      return;
    }
    if (root.hidden) return;
    if (
      $('#inlineEdit') &&
      (e.key === 'Escape' || e.altKey || ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's'))
    ) {
      e.preventDefault();
      e.stopImmediatePropagation();
      if (e.key === 'Escape' && $('#inlineEdit').value === $('#inlineEdit').defaultValue) return render();
      toast('请先完成当前栏的编辑，或取消此次编辑。');
      return;
    }
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopImmediatePropagation();
      if (!$('#layer').hidden) dismiss();
      else if (refOpen) {
        refOpen = false;
        drawer();
      } else if (inFocus) {
        inFocus = false;
        render();
      } else close();
    } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
      e.preventDefault();
      if ($('#layer').hidden) saveDialog();
    } else if (
      tab === 0 &&
      !parameterPage &&
      $('#layer').hidden &&
      e.altKey &&
      ['ArrowUp', 'ArrowDown'].includes(e.key) &&
      !['INPUT', 'TEXTAREA', 'SELECT'].includes(shadow.activeElement?.tagName)
    ) {
      e.preventDefault();
      const ids0 = chosen().map((p) => p.identifier),
        o = order(w.data, w.g).map((p) => p.identifier);
      const pos = o.map((id, i) => (ids0.includes(id) ? i : -1)).filter((i) => i >= 0);
      if (!pos.length) return;
      const down = e.key === 'ArrowDown',
        target = o[down ? Math.max(...pos) + 1 : Math.min(...pos) - 1];
      if (target)
        try {
          const saved = [...selected];
          move(ids0, target, down);
          selected = new Set(saved);
          sidebar();
        } catch (err) {
          warn(err);
        }
    } else if (
      tab === 1 &&
      !compareOverview &&
      !rightOnlyId &&
      e.altKey &&
      ['ArrowUp', 'ArrowDown'].includes(e.key) &&
      $('#layer').hidden
    ) {
      e.preventDefault();
      step(e.key === 'ArrowUp' ? -1 : 1);
    }
  },
  true,
);
shadow.addEventListener('keydown', (e) => e.stopPropagation());
window.addEventListener('pagehide', () => {
  if (!root.hidden) {
    finish();
    rememberScroll();
    flush().catch(warn);
  }
});
function mount() {
  if (!root.isConnected) document.body.append(root);
  for (const [selector, id] of [
    ['#extensions_settings', 'jiaomo-setting'],
    ['#extensionsMenu', 'jiaomo-button'],
    ['#openai_settings', 'jiaomo-preset'],
  ]) {
    let where = document.querySelector(selector);
    if (!where || document.getElementById(id)) continue;
    const b = document.createElement('div');
    b.id = id;
    b.setAttribute('role', 'button');
    b.tabIndex = 0;
    b.className =
      id === 'jiaomo-button' ? 'list-group-item flex-container flexGap5' : 'menu_button menu_button_icon';
    b.style.cssText =
      'cursor:pointer;align-items:center;gap:6px;max-width:100%;width:auto;display:flex;justify-content:flex-start';
    b.innerHTML =
      '<img src="' +
      face +
      '" width="26" style="height:22px;object-fit:contain" alt=""><span>浮生录·校墨</span>';
    b.title = '打开预设编辑与对比 · Alt + Shift + J';
    b.onclick = init;
    b.onkeydown = (e) => {
      if (e.key === 'Enter') init();
    };
    where.prepend(b);
  }
}
mount();
setTimeout(mount, 2500);
