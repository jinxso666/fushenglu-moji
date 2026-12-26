import { diffArrays } from './vendor/diff.js';
export const clone = (a) => (a === undefined ? undefined : JSON.parse(JSON.stringify(a)));
export const eq = (a, b) => JSON.stringify(a) === JSON.stringify(b);
export const uid = () =>
  globalThis.crypto?.randomUUID?.() ||
  'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) =>
    ((((Math.random() * 16) | 0) & (c === 'x' ? 15 : 3)) | (c === 'x' ? 0 : 8)).toString(16),
  );
export const by = (data, id) => data?.prompts?.find((p) => p.identifier === id);
export const textOf = (p) => p?.content ?? '';
export function parse(s) {
  return JSON.parse(
    s
      .replace(/^\uFEFF/, '')
      .trim()
      .replace(/^```(?:json)?\s*\n([\s\S]+?)\n```$/i, '$1'),
    (k, v) => {
      if (['__proto__', 'prototype', 'constructor'].includes(k) && v && typeof v === 'object')
        throw Error('存在无法安全合并的字段 ' + k);
      return v;
    },
  );
}
export function validate(d) {
  if (!d || !Array.isArray(d.prompts) || !Array.isArray(d.prompt_order) || !d.prompt_order.length)
    throw Error('请使用酒馆聊天补全预设，须含 prompts 和 prompt_order。');
  const ids = new Set();
  for (const p of d.prompts) {
    if (
      !p ||
      typeof p.identifier !== 'string' ||
      !p.identifier.trim() ||
      p.identifier in Object.prototype ||
      p.identifier === 'prototype' ||
      ids.has(p.identifier)
    )
      throw Error('条目标识重复或缺失：' + p?.identifier);
    if (p.content != null && typeof p.content !== 'string') throw Error('条目正文不是文本：' + p.identifier);
    ids.add(p.identifier);
  }
  for (const g of d.prompt_order) {
    if (!Array.isArray(g?.order)) throw Error('条目顺序格式不正确');
    let used = new Set();
    for (const e of g.order) {
      if (!e || typeof e.identifier !== 'string' || used.has(e.identifier))
        throw Error('顺序中有重复或空的标识：' + e?.identifier);
      used.add(e.identifier);
    }
  }
  return d;
}
export const groupIndex = (d) =>
  Math.max(
    0,
    d.prompt_order.findIndex((g) => String(g.character_id) === '100001'),
  );
export const order = (d, g = groupIndex(d)) => d.prompt_order[g]?.order || [];
export function sorted(d, g) {
  const ids = new Map(d.prompts.map((p) => [p.identifier, p])),
    arr = [];
  for (const e of order(d, g)) {
    let p = ids.get(e.identifier);
    if (p) {
      arr.push(p);
      ids.delete(e.identifier);
    }
  }
  return arr.concat([...ids.values()]);
}
export const entry = (d, id, g) => order(d, g).find((e) => e.identifier === id);
export const builtin = (p) => !!p?.system_prompt || !!p?.marker;
export const make = (name = '新条目', content = '') => ({
  identifier: uid(),
  name,
  role: 'system',
  content,
  system_prompt: false,
  marker: false,
  injection_position: 0,
  injection_depth: 4,
  injection_order: 100,
  injection_trigger: [],
  forbid_overrides: false,
});
export function insert(o, rows, target, after) {
  let pos = o.findIndex((e) => e.identifier === target);
  if (pos < 0) pos = o.length;
  else if (after) pos++;
  o.splice(pos, 0, ...rows);
}
export function reorder(d, g, ids, target, after = false) {
  if (ids.includes(target)) throw Error('目标位置在所选条目中');
  let o = order(d, g),
    map = new Map(o.map((e) => [e.identifier, e]));
  let moved = sorted(d, g)
    .filter((p) => ids.includes(p.identifier))
    .map((p) => map.get(p.identifier) || { identifier: p.identifier, enabled: false });
  let next = o.filter((e) => !ids.includes(e.identifier));
  insert(next, moved, target, after);
  d.prompt_order[g].order = next;
}
export function cleanName(p) {
  return String(p?.name || p?.identifier || '')
    .replace(/^[\s\p{S}#\uFE0F]+/gu, '')
    .trim()
    .toLowerCase();
}
export function counterpart(p, d) {
  if (!p || !d) return null;
  let exact = by(d, p.identifier);
  if (exact) return exact;
  let same = d.prompts.filter((q) => cleanName(q) === cleanName(p) && !!p.marker === !!q.marker);
  return same.length === 1 ? same[0] : null;
}
// Pair entries globally, reserving exact identifiers and unambiguous names before fuzzy matching.
export function pairEntries(left, right, overrides = {}) {
  const pairs = new Map(),
    used = new Set();
  const bind = (p, q, how, score = 1) => {
    if (!p || !q || pairs.has(p.identifier) || used.has(q.identifier)) return;
    pairs.set(p.identifier, { q, how, score });
    used.add(q.identifier);
  };
  for (const p of left)
    if (Object.hasOwn(overrides, p.identifier)) {
      const q = right.find((x) => x.identifier === overrides[p.identifier]);
      if (q) bind(p, q, '手动');
    }
  for (const p of left)
    bind(
      p,
      right.find((q) => q.identifier === p.identifier),
      '同一条目',
    );
  for (const p of left)
    if (!pairs.has(p.identifier)) {
      const n = cleanName(p),
        candidates = right.filter(
          (q) => !used.has(q.identifier) && cleanName(q) === n && !!q.marker === !!p.marker,
        );
      if (
        n &&
        candidates.length === 1 &&
        left.filter((x) => !pairs.has(x.identifier) && cleanName(x) === n).length === 1
      )
        bind(p, candidates[0], '同名');
    }
  const clean = (p) =>
    normalize(textOf(p), { space: true, breaks: true, punct: true, width: true }).slice(0, 4000);
  const grams = (s) => {
    const m = new Map();
    for (let i = 0; i < s.length - 1; i++) {
      let k = s.slice(i, i + 2);
      m.set(k, (m.get(k) || 0) + 1);
    }
    return m;
  };
  const A = left
    .filter((p) => !pairs.has(p.identifier) && !p.marker)
    .map((p) => {
      const t = clean(p);
      return { p, t, g: grams(t) };
    });
  const B = right
    .filter((q) => !used.has(q.identifier) && !q.marker)
    .map((p) => {
      const t = clean(p);
      return { p, t, g: grams(t) };
    });
  const candidates = [];
  for (const a of A)
    for (const b of B) {
      if (
        Math.min(a.t.length, b.t.length) < 16 ||
        Math.min(a.t.length, b.t.length) / Math.max(a.t.length, b.t.length) < 0.5
      )
        continue;
      let n = 0;
      for (const [k, v] of a.g) n += Math.min(v, b.g.get(k) || 0);
      const score = (2 * n) / (a.t.length + b.t.length - 2);
      if (score >= 0.66) candidates.push({ p: a.p, q: b.p, score });
    }
  candidates.sort((a, b) => b.score - a.score);
  for (const c of candidates) {
    const rival = candidates.find((x) => x !== c && (x.p === c.p || x.q === c.q));
    if (rival && rival.score > c.score - 0.045) continue;
    bind(c.p, c.q, '相似正文', c.score);
  }
  return { pairs, used };
}
export const splice = (s, i, j, t) => s.slice(0, i) + t + s.slice(j);
export function normalize(s, o = {}) {
  if (o.width) s = s.normalize('NFKC');
  if (o.space) s = s.replace(/[^\S\r\n]+/gu, '');
  if (o.breaks) s = s.replace(/[\r\n]+/g, '');
  if (o.punct) s = s.replace(/\p{P}/gu, '');
  if (o.lower) s = s.toLowerCase();
  return s;
}
const cut = (s, mode) => {
  if (mode === 'word' && globalThis.Intl?.Segmenter)
    return Array.from(new Intl.Segmenter('zh', { granularity: 'word' }).segment(s), (x) => x.segment);
  if (mode === 'sentence') return s.match(/[^。？！!?；;\n]+[。？！!?；;\n]*|[。？！!?；;\n]+/g) || [];
  if (mode === 'para') return [s].filter(Boolean);
  if (mode === 'line') return s.match(/[^\n]*\n|[^\n]+$/g) || [];
  if (/[\u200d\ufe0f\ud800-\udfff]/.test(s) && globalThis.Intl?.Segmenter)
    return Array.from(new Intl.Segmenter('zh', { granularity: 'grapheme' }).segment(s), (x) => x.segment);
  return Array.from(s);
};
// Ranges always refer to offsets in the untouched UTF-16 strings.
export function hunks(a, b, o = {}) {
  if (a === b || normalize(a, o) === normalize(b, o)) return [];
  const tok = (s) => cut(s, o.mode).map((t) => ({ raw: t, key: normalize(t, o) }));
  const A = tok(a),
    B = tok(b);
  // Anchor both ends first so repeated characters do not produce scattered edits.
  let first = 0,
    end = 0;
  while (first < A.length && first < B.length && A[first].key === B[first].key) first++;
  while (
    end < Math.min(A.length, B.length) - first &&
    A[A.length - 1 - end].key === B[B.length - 1 - end].key
  )
    end++;
  const parts = diffArrays(A.slice(first, A.length - end), B.slice(first, B.length - end), {
    comparator: (x, y) => x.key === y.key,
    maxEditLength: Math.min(1600, Math.floor(4000000 / (A.length + B.length + 1)) + 180),
    timeout: 100,
  });
  if (!parts) return [{ a: 0, b: 0, x: a.length, y: b.length, coarse: true }];
  const offset = (ts) => ts.slice(0, first).reduce((sum, t) => sum + t.raw.length, 0);
  let i = offset(A),
    j = offset(B),
    hs = [],
    h,
    ai = first,
    bi = first;
  for (const part of parts) {
    const n = part.count;
    const pos = (arr, start) => arr.slice(start, start + n).reduce((s, t) => s + t.raw.length, 0);
    if (part.added || part.removed) {
      if (!h) {
        h = { a: i, b: j };
        hs.push(h);
      }
      let len = part.value.reduce((s, t) => s + t.raw.length, 0);
      if (part.added) j += len;
      else i += len;
      h.x = i;
      h.y = j;
    } else {
      h = null;
      i += pos(A, ai);
      j += pos(B, bi);
    }
    if (!part.added) ai += n;
    if (!part.removed) bi += n;
  }
  return hs.filter((h) => normalize(a.slice(h.a, h.x), o) !== normalize(b.slice(h.b, h.y), o));
}
function chunks(s, o) {
  const out = [];
  for (const m of s.matchAll(/[^\r\n]+/gu)) {
    if (!m[0].trim()) continue;
    const raw = m[0],
      key = normalize(raw, o);
    out.push({ raw, key, start: m.index, end: m.index + raw.length, n: out.length });
  }
  return out;
}
function similarity(a, b) {
  if (a === b) return 1;
  if (!a || !b) return 0;
  let count = 0,
    map = new Map(),
    k = Math.min(a.length, b.length) < 10 ? 1 : 2;
  for (let i = 0; i <= a.length - k; i++) {
    let t = a.slice(i, i + k);
    map.set(t, (map.get(t) || 0) + 1);
  }
  for (let i = 0; i <= b.length - k; i++) {
    let t = b.slice(i, i + k);
    if (map.get(t)) {
      map.set(t, map.get(t) - 1);
      count++;
    }
  }
  return (2 * count) / (a.length + b.length - 2 * k + 2);
}
// Longest increasing subsequence avoids tagging every subsequent paragraph as moved.
export function steady(pairs) {
  const tail = [],
    ids = [],
    prev = [];
  pairs.forEach(([a, b], i) => {
    let l = 0,
      r = tail.length;
    while (l < r) {
      let m = (l + r) >> 1;
      if (tail[m] < b) l = m + 1;
      else r = m;
    }
    prev[i] = ids[l - 1];
    tail[l] = b;
    ids[l] = i;
  });
  const keep = new Set();
  for (let i = ids.at(-1); i != null; i = prev[i]) keep.add(pairs[i][0]);
  return keep;
}
export function compare(a, b, o = {}, manual = []) {
  if (a === b) return [];
  let A = chunks(a, o),
    B = chunks(b, o),
    pairs = new Map(),
    used = new Set(),
    uncertain = new Set();
  function pair(i, j) {
    if (A[i] && B[j] && !pairs.has(i) && !used.has(j)) {
      pairs.set(i, j);
      used.add(j);
    }
  }
  for (let [i, j] of manual) pair(i, j);
  const indices = new Map();
  B.forEach((v) => {
    if (!indices.has(v.key)) indices.set(v.key, []);
    indices.get(v.key).push(v.n);
  });
  for (let v of A) {
    if (pairs.has(v.n)) continue;
    const js = indices.get(v.key)?.filter((j) => !used.has(j)) || [];
    if (js.length > 1) uncertain.add(v.n);
    if (js.length) pair(v.n, js.sort((x, y) => Math.abs(v.n - x) - Math.abs(v.n - y))[0]);
  }
  const candidates = [];
  let trials = 0;
  for (let u of A)
    if (!pairs.has(u.n))
      for (let v of B)
        if (!used.has(v.n)) {
          if (trials++ > 16000 && Math.abs(u.n - v.n) > 2) continue;
          let val = similarity(u.key.slice(0, 700), v.key.slice(0, 700));
          if (val >= 0.36) candidates.push([val + (u.n === v.n ? 0.025 : 0), u.n, v.n]);
        }
  for (const [score, i, j] of candidates.sort((x, y) => y[0] - x[0])) {
    if (pairs.has(i) || used.has(j)) continue;
    pair(i, j);
    if (score < 0.58) uncertain.add(i);
  }
  // Pair a single unmatched replacement at the same position even when wording changed entirely.
  if (A.length === B.length && pairs.size === A.length - 1) {
    const u = A.find((x) => !pairs.has(x.n));
    if (u && !used.has(u.n)) {
      pair(u.n, u.n);
      uncertain.add(u.n);
    }
  }
  const keep = steady([...pairs].sort((x, y) => x[0] - y[0]));
  const hs = [];
  function add(i, j, ax, bx, type, more = {}) {
    const u = A[i],
      v = B[j];
    hs.push({ a: ax, x: u?.end ?? ax, b: bx, y: v?.end ?? bx, i, j, type, maybe: uncertain.has(i), ...more });
  }
  for (const u of A) {
    const i = u.n,
      j = pairs.get(i),
      v = B[j];
    if (!v) {
      let next = A.slice(i + 1).find((t) => keep.has(t.n));
      add(i, null, u.start, next ? B[pairs.get(next.n)].start : b.length, '删除');
      continue;
    }
    if (!keep.has(i)) {
      let next = A.find((t) => keep.has(t.n) && pairs.get(t.n) > j);
      add(i, j, u.start, v.start, '移动', { to: next?.start ?? a.length, also: u.key !== v.key });
    }
    for (const h of hunks(u.raw, v.raw, o))
      add(i, j, u.start + h.a, v.start + h.b, '修改', {
        x: u.start + h.x,
        y: v.start + h.y,
        coarse: h.coarse,
      });
    if (keep.has(i)) {
      const un = A[i + 1],
        vn = B[j + 1];
      if ((!un && !vn) || (un && vn && pairs.get(i + 1) === j + 1 && keep.has(i + 1))) {
        let x = un?.start ?? a.length,
          y = vn?.start ?? b.length;
        if (normalize(a.slice(u.end, x), o) !== normalize(b.slice(v.end, y), o))
          add(i, j, u.end, v.end, '排版', { x, y });
      }
    }
  }
  for (const v of B)
    if (!used.has(v.n)) {
      let next = A.find((t) => keep.has(t.n) && pairs.get(t.n) > v.n);
      add(null, v.n, next?.start ?? a.length, v.start, '新增');
    }
  if (pairs.get(0) === 0 && normalize(a.slice(0, A[0].start), o) !== normalize(b.slice(0, B[0].start), o))
    add(0, 0, 0, 0, '排版', { x: A[0].start, y: B[0].start });
  if (!A.length && !B.length && normalize(a, o) !== normalize(b, o))
    hs.push({ a: 0, x: a.length, b: 0, y: b.length, type: '排版' });
  if (o.breaks && normalize(a, o) === normalize(b, o)) return [];
  return hs.sort((x, y) => x.a - y.a || x.b - y.b);
}
export function lineRange(s, start, end) {
  const next = s.slice(end).match(/^(?:[ \t]*\r?\n)+/);
  if (next) return [start, end + next[0].length];
  return [start - (s.slice(0, start).match(/(?:\r?\n[ \t]*)+$/)?.[0].length || 0), end];
}
export function inject(s, pos, val, src = '') {
  const nl = (s || src).includes('\r\n') ? '\r\n' : '\n',
    sep = /(?:\r?\n){2}/.test(s || src) ? nl + nl : nl;
  return splice(
    s,
    pos,
    pos,
    (pos && !s.slice(0, pos).endsWith('\n') ? sep : '') +
      val +
      (pos < s.length && !s.slice(pos).startsWith('\n') ? sep : ''),
  );
}
export function apply(a, b, h, val, moveWith = false) {
  if (!h) throw Error('请选择一处差异');
  val ??= b.slice(h.b, h.y);
  if (h.type === '新增') return inject(a, h.a, val, b);
  if (h.type === '删除' && val === '') {
    let [l, r] = lineRange(a, h.a, h.x);
    return splice(a, l, r, '');
  }
  if (h.type === '移动') {
    let [l, r] = lineRange(a, h.a, h.x),
      rest = splice(a, l, r, '');
    return inject(rest, h.to >= r ? h.to - (r - l) : h.to, moveWith ? val : a.slice(h.a, h.x), a);
  }
  return splice(a, h.a, h.x, val);
}
export function blockRange(s, l, r, mode) {
  if (mode === '全文') return [0, s.length];
  const re = mode === '句子' ? /[。！？!?；;\r\n]/ : /[\r\n]/;
  while (l > 0 && !re.test(s[l - 1])) l--;
  if (r === l || !re.test(s[r - 1])) {
    while (r < s.length && !re.test(s[r])) r++;
    if (mode === '句子' && r < s.length && !/[\r\n]/.test(s[r])) r++;
  }
  return [l, r];
}
export function format(s, { blank = 1, indent = 0, trim = true } = {}) {
  if (/^\s*[{[]/.test(s) && !s.trimStart().startsWith('{{')) return s;
  const nl = s.includes('\r\n') ? '\r\n' : '\n';
  // Unbalanced or multiline macros may contain literal whitespace.
  if (s.split(/\r?\n/).some((x) => (x.match(/{{/g) || []).length !== (x.match(/}}/g) || []).length)) return s;
  const out = [];
  let fence = '',
    special = '',
    skips = 0;
  for (let line of s.split(/\r?\n/)) {
    let f = line.trimStart().match(/^(`{3,}|~{3,})/)?.[0],
      block = line.match(/<(pre|script|style|code|textarea|regex|json|raw|noformat)\b/i)?.[1];
    if (block && !special && !fence) special = block;
    if (fence || f || special) {
      while (skips > 0) {
        out.push('');
        skips--;
      }
      out.push(line);
      if (f && fence === f) fence = '';
      else if (f && !fence) fence = f;
      if (special && line.toLowerCase().includes('</' + special.toLowerCase() + '>')) special = '';
      continue;
    }
    if (!line.trim()) {
      skips++;
      continue;
    }
    const safe = (x) =>
      !!x && !/^([\s\u3000]|[#>*+\-/|[{<\x60~\\]|\d+[.)、])/.test(x) && !/[<>{}\[\]\\\x60]| {2}$/.test(x);
    if (out.length) {
      if (safe(line) && safe(out.at(-1).replace(/^　+/, '')) && blank >= 0) skips = blank;
      else if (trim && skips > 1 && safe(line) && !/[{}<>\x60~]/.test(out.at(-1))) skips = 1;
      while (skips-- > 0) out.push('');
    } else
      while (skips > 0) {
        out.push('');
        skips--;
      }
    skips = 0;
    if (safe(line)) line = '　'.repeat(indent) + (trim ? line.trimEnd() : line);
    out.push(line);
  }
  if (fence || special) throw Error('代码块或保护区未闭合，已跳过。');
  while (skips > 0) {
    out.push('');
    skips--;
  }
  return out.join(nl);
}
export function check(d, g, trigger = 'normal') {
  let notes = [],
    stack = [],
    dynamic = [],
    seen = new Map(),
    code = false;
  for (let e of order(d, g)) {
    let p = by(d, e.identifier);
    if (!p) {
      notes.push('找不到条目 ' + e.identifier);
      continue;
    }
    if (e.enabled === false || (p.injection_trigger?.length && !p.injection_trigger.includes(trigger)))
      continue;
    if (p.marker || Number(p.injection_position) === 1) {
      dynamic.push(p.name);
      continue;
    }
    let s = textOf(p);
    if (s.includes('{{')) dynamic.push(p.name);
    for (const l of s.split('\n')) {
      if (/^\s*(```|~~~)/.test(l)) {
        code = !code;
        continue;
      }
      if (code) continue;
      if (l.trim().length >= 12) {
        if (seen.has(l.trim()))
          notes.push('重复段落 · ' + seen.get(l.trim()) + ' / ' + p.name + '　' + l.trim().slice(0, 26));
        seen.set(l.trim(), p.name);
      }
      if ((l.match(/{{/g) || []).length !== (l.match(/}}/g) || []).length)
        notes.push('检查跨行宏 · ' + p.name);
      for (const m of l
        .replace(/`[^`]*`/g, '')
        .matchAll(/<(\/?)([\w\u3400-\u9fff:-]+)(?:\s[^<>]*?)?\s*(\/?)>/g)) {
        if (m[3] || /^(br|hr|img|input|link|meta|wbr)$/i.test(m[2])) continue;
        if (!m[1]) stack.push([m[2], p.name]);
        else {
          let i = stack.map((a) => a[0]).lastIndexOf(m[2]);
          if (i === -1) notes.push('未找到起始标签 · ' + m[0] + '　' + p.name);
          else {
            let t = stack.splice(i, 1)[0];
            notes.push(
              (i === stack.length ? '已配对' : '嵌套顺序待确认') +
                ' · <' +
                t[0] +
                '>　' +
                t[1] +
                ' → ' +
                p.name,
            );
          }
        }
      }
    }
  }
  for (let [t, n] of stack) notes.push('未见 </' + t + '> · ' + n + '（含动态内容时请核对实际结果）');
  if (dynamic.length) notes.push('未展开的占位符、宏或聊天内注入 · ' + [...new Set(dynamic)].join('、'));
  return notes;
}
export const settings = (d) =>
  Object.fromEntries(Object.entries(d).filter(([k]) => !['prompts', 'prompt_order'].includes(k)));
export function changes(a, b, g = groupIndex(b)) {
  const old = sorted(a, g),
    now = sorted(b, g),
    pos = new Map(old.map((p, i) => [p.identifier, i]));
  const pairs = now.map((p, i) => [i, pos.get(p.identifier)]).filter((v) => v[1] != null);
  const stable = steady(pairs);
  let report = [];
  for (let [i, p] of now.entries()) {
    let id = p.identifier,
      q = by(a, id),
      types = [];
    if (!q) types.push('新增');
    else {
      if (textOf(q) !== textOf(p)) types.push('正文');
      if (!eq({ ...p, content: 0 }, { ...q, content: 0 })) types.push('属性');
      if (!eq(entry(a, id, g), entry(b, id, g))) types.push('启用 / 位置设置');
      if (!stable.has(i)) types.push('移动 ' + (pos.get(id) + 1) + ' → ' + (i + 1));
    }
    if (types.length) report.push({ id, name: p.name || id, kind: types.join('、') });
  }
  for (let p of old) if (!by(b, p.identifier)) report.push({ id: p.identifier, name: p.name, kind: '删除' });
  const fields = [...new Set([...Object.keys(settings(a)), ...Object.keys(settings(b))])].filter(
    (k) => !eq(a[k], b[k]),
  );
  if (fields.length) report.push({ kind: '预设参数', name: fields.join('、') });
  if (
    !eq(
      a.prompt_order.filter((_, i) => i !== g),
      b.prompt_order.filter((_, i) => i !== g),
    )
  )
    report.push({ kind: '顺序组', name: '其他顺序组有改动' });
  if (!report.length && !eq(a, b)) report.push({ kind: '其他', name: '原始字段或数组顺序变化' });
  return report;
}
// Three-way merge. Accept only unambiguous changes, expose conflicts to the editor.
function mergeText(base, ours, theirs) {
  let A = hunks(base, ours),
    B = hunks(base, theirs);
  const patches = (s, h) => ({ i: h.a, j: h.x, t: s.slice(h.b, h.y) });
  let ops = A.map((h) => patches(ours, h));
  for (let y of B) {
    let n = patches(theirs, y);
    if (ops.some((p) => eq(n, p))) continue;
    if (ops.some((p) => p.i === n.i || (p.i < n.j && n.i < p.j))) return null;
    ops.push(n);
  }
  return ops.sort((p, q) => q.i - p.i).reduce((s, p) => splice(s, p.i, p.j, p.t), base);
}
export function merge3(base, mine, fresh, options = {}) {
  let conflicts = [],
    accepted = [];
  function walk(old, l, r, label) {
    if (eq(l, r) || eq(old, r)) return clone(l);
    if (eq(l, old)) {
      accepted.push(label);
      return clone(r);
    }
    if ([old, l, r].every((s) => typeof s === 'string') && label.endsWith(' · content')) {
      const joined = mergeText(old, l, r);
      if (joined !== null) {
        accepted.push(label);
        return joined;
      }
    }
    if ([old, l, r].every((v) => v && typeof v === 'object' && !Array.isArray(v)))
      return object(old, l, r, label);
    const k = conflicts.length;
    conflicts.push({ label, l, r, old });
    return clone(Object.hasOwn(options, k) ? options[k] : l);
  }
  function object(a, b, c, title) {
    const keys = [...new Set([...Object.keys(b), ...Object.keys(c), ...Object.keys(a)])];
    return Object.fromEntries(
      keys.map((k) => [k, walk(a[k], b[k], c[k], title + ' · ' + k)]).filter(([, v]) => v !== undefined),
    );
  }
  const result = object(settings(base), settings(mine), settings(fresh), '预设');
  result.prompts = [];
  for (const id of new Set([...mine.prompts, ...fresh.prompts, ...base.prompts].map((p) => p.identifier))) {
    const [a, b, c] = [base, mine, fresh].map((d) => by(d, id));
    const p = walk(a, b, c, b?.name || c?.name || id);
    if (p) result.prompts.push(p);
  }
  result.prompt_order = walk(base.prompt_order, mine.prompt_order, fresh.prompt_order, '顺序组与启用状态');
  return { result, conflicts, accepted };
}
