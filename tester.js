// Run user regexes off the UI thread. This worker never evaluates replacement scripts.
self.onmessage = ({ data: { rules, source } }) => {
  try {
    let trace = [];
    for (const rule of rules) {
      let s = rule.findRegex,
        m = s.match(/^\/(.*)\/([a-z]*)$/s),
        r = m ? new RegExp(m[1], m[2]) : new RegExp(s, 'g');
      if (!r.source || !s) throw Error('请输入正则');
      let groups = [];
      const iter = r.global ? source.matchAll(r) : [r.exec(source)];
      for (const match of iter) {
        if (match)
          groups.push({
            位置: match.index,
            命中: match[0].slice(0, 500),
            捕获: match.slice(1, 30).map((t) => t?.slice(0, 500)),
          });
        if (groups.length >= 100) break;
      }
      let to = String(rule.replaceString ?? '').replace(/{{match}}/gi, '$$&');
      if (
        source.length > 250000 ||
        to.length > 32000 ||
        (groups.length === 100 && (to.length > 200 || /\$['`]/.test(to)))
      )
        throw Error('请缩小测试样本');
      let out = source.replace(r, to);
      if (out.length > 500000) throw Error('输出过长');
      trace.push({ 规则: rule.scriptName, 匹配: groups, 处理后: out.slice(0, 3000) });
      source = out;
    }
    postMessage({ trace, source });
  } catch (e) {
    postMessage({ error: e.message });
  }
};
