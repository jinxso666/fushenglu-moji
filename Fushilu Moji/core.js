// 一份收藏是一个独立的组。版本号仅在组内有效，永不重排。
// 每一稿存完整正文。base 只描述来源，不参与正文读取或拼接。
export function uid() {
    const bytes = crypto.getRandomValues(new Uint8Array(16));
    return Array.from(bytes, x => x.toString(16).padStart(2,'0')).join('');
}
export function ensure(condition, message = '备份格式不正确，未写入任何内容。') {
    if (!condition) throw new Error(message);
}
export function titleOf(s) {
    const line = s.split(/\r?\n/).map(x=>x.trim()).find(x=>x && !/^<[^>]*>$/.test(x));
    return Array.from(line || '未命名收藏').slice(0,32).join('');
}
export function makeGroup(body, source=null, info={}) {
    const now = Date.now();
    return {id:uid(), rev:uid(), source, deleted:0, updated:now, last:0, files:[], refs:[],
        items:[{n:0,base:null,created:now,deleted:0,body,title:titleOf(body),category:'',tags:'',note:'',...info}]};
}
export function appendVersion(group, base, body, info) {
    ensure(group.items.some(x=>x.n===base && !x.deleted),'来源版本已不存在。');
    const n=++group.last;
    group.items.push({...info, n,base,created:Date.now(),deleted:0,body});
    return n;
}
export function matches(item, query, category, source) {
    if (category && item.category!==category) return false;
    if (!query.trim()) return true;
    const hay=[item.title,item.note,item.tags,item.category,item.body,source?.chat,source?.name,source?.speaker].join('\n').toLowerCase();
    return query.toLowerCase().trim().split(/\s+/).every(word=>hay.includes(word));
}
// 沿用 1.0.0 的备份格式和 IndexedDB 库名，升级后无需手动搬移数据。
export const format='ShiYe/1';
export const pack=groups=>({format,exportedAt:new Date().toISOString(),groups});
const str=x=>typeof x==='string';
const tick=x=>Number.isSafeInteger(x)&&x>=0;
const key=x=>str(x)&&/^[0-9a-f]{32}$/.test(x);
// 白名单重建导入数据。备份中的内容、标签、网址都只用作文本。
export function parseBackup(raw) {
    let data;
    try {data=JSON.parse(raw);} catch {throw Error('无法解析 JSON，请选择浮生录·墨迹导出的备份。');}
    ensure(data?.format===format && Array.isArray(data.groups),'请选择浮生录·墨迹 1.x 的 JSON 备份。');
    const ids=new Set();
    return data.groups.map(g=>{
        ensure(g && key(g.id)&&key(g.rev)&&!ids.has(g.id)&&tick(g.deleted)&&tick(g.updated));
        ids.add(g.id);
        let source=null;
        if (g.source!==null) {
            const s=g.source;
            ensure(s && ['char','group'].includes(s.kind)&&[s.owner,s.chat,s.name,s.speaker,s.date].every(str)
                && tick(s.index)&&tick(s.swipe)&&s.owner&&s.chat&&typeof s.user==='boolean');
            source={kind:s.kind,owner:s.owner,chat:s.chat,name:s.name,speaker:s.speaker,date:s.date,index:s.index,swipe:s.swipe,user:s.user};
        }
        ensure(Array.isArray(g.refs)&&g.refs.every(str)&&Array.isArray(g.files));
        const files=g.files.map(f=>{
            ensure(f && str(f.name)&&str(f.data)&&/^data:image\/(png|jpeg|webp|gif);base64,[a-zA-Z0-9+/]+=*$/.test(f.data));
            return {name:f.name,data:f.data};
        });
        ensure(Array.isArray(g.items)&&g.items.length>0);
        const items=g.items.map((v,i)=>{
            ensure(v && tick(v.n)&&tick(v.created)&&tick(v.deleted)&&[v.title,v.category,v.tags,v.note,v.body].every(str));
            ensure(i===0 ? v.n===0 && v.base===null && !v.deleted :
                v.n>g.items[i-1].n && tick(v.base)&&v.base<v.n);
            const {n,base,created,deleted,body,title,category,tags,note}=v;
            return {n,base,created,deleted,body,title,category,tags,note};
        });
        ensure(tick(g.last)&&g.last>=items.at(-1).n);
        ensure(g.pinnedAt===undefined||tick(g.pinnedAt));
        return {id:g.id,rev:g.rev,...(g.pinnedAt?{pinnedAt:g.pinnedAt}:{}),source,deleted:g.deleted,updated:g.updated,last:g.last,files,refs:g.refs,items};
    });
}
// 同一份备份重复导入要跳过。发生编辑冲突时保留两份，绝不覆盖本机数据。
export function planMerge(local, incoming) {
    const byId=new Map(local.map(g=>[g.id,g]));
    const result=[];
    let conflicts=0;
    const canonical=g=>JSON.stringify({...g,id:''});
    const known=new Map();
    // parseBackup 已将每条记录字段排序，只忽略为解决冲突分配的新组 ID。
    for (const g of parseBackup(JSON.stringify(pack(local)))) {
        const list=known.get(g.rev)||[];
        list.push(g);known.set(g.rev,list);
    }
    for (const g of incoming) {
        if(known.get(g.rev)?.some(old=>canonical(old)===canonical(g))) continue;
        if (byId.has(g.id)) {result.push({...g,id:uid()}); conflicts++;}
        else result.push(g);
    }
    return {result,conflicts,skipped:incoming.length-result.length};
}

export function connect(handle) {
    return new Promise((resolve,reject)=>{
        const req=indexedDB.open('ShiYe.library.v1.'+handle,1);
        req.onupgradeneeded=()=>req.result.createObjectStore('groups',{keyPath:'id'});
        req.onerror=()=>reject(Error('无法打开本地收藏库。请允许站点使用 IndexedDB。'));
        req.onsuccess=()=>{
            const db=req.result;
            db.onversionchange=()=>db.close();
            resolve({
                read:()=>new Promise((ok,no)=>{
                    const r=db.transaction('groups').objectStore('groups').getAll();
                    r.onsuccess=()=>ok(r.result); r.onerror=()=>no(r.error);
                }),
                // 比较上次读取的修订号，防止两个标签页互相覆盖。整批提交或整批回滚。
                write:changes=>new Promise((ok,no)=>{
                    const tx=db.transaction('groups','readwrite'),store=tx.objectStore('groups');
                    let reason;
                    tx.oncomplete=()=>ok();
                    tx.onabort=()=>no(reason||Error(tx.error?.name==='QuotaExceededError'?'浏览器空间不足，本次未保存。先复制未保存文字，再导出全部 JSON。清理不需要的附件或清空回收站后重试。':'保存失败，本批未写入。'));
                    for(const {before,after} of changes){
                        const id=(before||after).id, read=store.get(id);
                        read.onsuccess=()=>{
                            if(read.result?.rev!==before?.rev){
                                reason=Error('另一窗口已修改此收藏。请先复制未保存内容，再重新打开收藏夹。');
                                tx.abort();return;
                            }
                            if(after) store.put(after); else store.delete(id);
                        };
                    }
                })
            });
        };
    });
}

// 按非空行选段，连续选中时保留行间的空白。
export function paragraphs(text){
    return [...text.matchAll(/[^\r\n]+/g)].filter(m=>m[0].trim()).map(m=>({start:m.index,end:m.index+m[0].length,text:m[0]}));
}
export function excerpt(p){
    if(p.all)return p.text;
    let out='',prev;
    for(const [i,line] of p.lines.entries()){
        if(!p.selected.has(i))continue;
        if(prev)out+=p.text.slice(prev.end,line.start).trim()?'\n\n':p.text.slice(prev.end,line.start);
        out+=line.text;prev=line;
    }
    return out;
}
export function spliceText(base,at,text,sep){
    const left=base.slice(0,at),right=base.slice(at);
    const join=(a,b)=>{
        if(!a||!b||!sep)return a+b;
        if(sep.includes('---'))return a+sep+b;
        const existing=a.match(/\n*$/)[0].length+b.match(/^\n*/)[0].length;
        return a+sep.slice(existing)+b;
    };
    const before=join(left,text);
    return {value:join(before,right),cursor:before.length};
}

// 每段独立保留出处及原始间距，顺序只由编排列表决定。
export function material(name,text,tag,cursor=-1){
    const lines=paragraphs(text).flatMap((l,i)=>{
        const item={...l,no:String(i+1)};
        if(cursor<=l.start||cursor>=l.end)return [item];
        return [{...item,end:cursor,text:text.slice(l.start,cursor),no:item.no+'前'},
            {...item,start:cursor,text:text.slice(cursor,l.end),no:item.no+'后'}];
    });
    const source={name,text,tag};
    source.blocks=lines.map((line,index)=>({...line,index,source}));
    return source;
}
export function composeBlocks(blocks,sep){
    let value='',prev;
    for(const b of blocks){
        const s=b.source;
        if(!prev)value=s.blocks[0]===b?s.text.slice(0,b.start):'';
        else value+=prev.source===s&&prev.index+1===b.index?s.text.slice(prev.end,b.start):sep;
        value+=b.text;prev=b;
    }
    if(prev&&prev.source.blocks.at(-1)===prev)value+=prev.source.text.slice(prev.end);
    return value;
}
export function placeBlock(order,b,at){
    const from=order.indexOf(b);
    if(from<0)return order;
    const next=order.slice();next.splice(from,1);
    next.splice(at>from?at-1:at,0,b);
    return next;
}
