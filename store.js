// One database per origin and SillyTavern account. Workspace writes check the last known revision.
export async function openStore(handle) {
  const meta = ({ data, after, before, ...small }) => small;
  const open = indexedDB.open('Jiaomo-1:' + handle, 2);
  open.onupgradeneeded = () => {
    const d = open.result;
    for (const key of ['workspace', 'history', 'titles'])
      if (!d.objectStoreNames.contains(key)) d.createObjectStore(key);
    const tx = open.transaction,
      req = tx.objectStore('history').openCursor();
    req.onsuccess = () => {
      const c = req.result;
      if (!c) return;
      tx.objectStore('titles').put(meta(c.value), c.key);
      c.continue();
    };
  };
  const db = await new Promise((ok, no) => {
    open.onsuccess = () => ok(open.result);
    open.onerror = () => no(open.error);
  });
  let revision = 0;
  function read(store, k) {
    return new Promise((ok, no) => {
      const s = db.transaction(store).objectStore(store),
        r = k === undefined ? s.getAll() : s.get(k);
      r.onsuccess = () => ok(r.result);
      r.onerror = () => no(r.error);
    });
  }
  async function get() {
    let w = await read('workspace', 'state');
    revision = w?.rev || 0;
    return w?.data;
  }
  async function write(data, add = [], del = []) {
    return new Promise((ok, no) => {
      const tx = db.transaction(['workspace', 'history', 'titles'], 'readwrite'),
        s = tx.objectStore('workspace'),
        h = tx.objectStore('history'),
        r = s.get('rev');
      tx.oncomplete = () => {
        revision++;
        ok();
      };
      tx.onabort = () => no(tx.error || Error('另一窗口已经更改草稿，请先导出当前工作，再刷新。'));
      r.onsuccess = () => {
        if ((r.result || 0) !== revision) {
          tx.abort();
          return;
        }
        const titles = tx.objectStore('titles');
        for (const rec of add) {
          h.put(rec, rec.id);
          titles.put(meta(rec), rec.id);
        }
        for (const k of del) {
          h.delete(k);
          titles.delete(k);
        }
        s.put({ data, rev: revision + 1 }, 'state');
        s.put(revision + 1, 'rev');
      };
    });
  }
  return {
    get,
    write,
    titles: () => read('titles'),
    all: () => read('history'),
    one: (k) => read('history', k),
  };
}
