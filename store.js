// 同一笔 IndexedDB 事务写本机收藏和版本记录。断网或关页不丢待同步的更改。
import {uid,ensure} from './core.js';
import {cleanTemplates} from './sections.js';

const makeHead=(kind,id,rev,previous,gone=false)=>({
    id,kind,root:previous?.root||id,rev,gone,
    past:previous?[...previous.past,previous.rev]:[],
});
export const key=h=>h.kind+'-'+h.root+'-'+h.rev;
const ancestor=(h,rev)=>key({...h,rev});
export function obsolete(heads){
    const old=new Set();
    for(const h of heads)for(const v of h.past)old.add(ancestor(h,v));
    return old;
}

// 同名模板按版本分配稳定的显示名，原始名称与内容不被改写。
function templateRows(heads){
    const used=new Set(),rows=[];
    for(const h of heads.filter(h=>h.kind==='t'&&!h.gone).sort((a,b)=>key(a).localeCompare(key(b)))){
        const same=rows.find(r=>JSON.stringify(r.original)===JSON.stringify(h.value));
        if(same){same.heads.push(h);continue;}
        let name=h.value.name,i=2;
        while(used.has(name))name=h.value.name+' ('+(i++)+')';
        used.add(name);
        rows.push({heads:[h],original:h.value,shown:{...h.value,name}});
    }
    return rows;
}
export function connect(handle){
    return new Promise((resolve,reject)=>{
        const req=indexedDB.open('ShiYe.library.v1.'+handle,2);
        const legacy='FuShiLu.templates.v1.'+handle;
        let fail,blocked=false;
        req.onblocked=()=>{blocked=true;reject(Error('请关闭其他酒馆标签页再刷新，原收藏仍在。'));};
        req.onupgradeneeded=e=>{
            const db=req.result;
            if(blocked){req.transaction.abort();return;}
            const groups=e.oldVersion?req.transaction.objectStore('groups'):db.createObjectStore('groups',{keyPath:'id'});
            const heads=db.createObjectStore('heads',{keyPath:'id'});
            const cursor=groups.openCursor();
            cursor.onsuccess=()=>{
                const c=cursor.result;
                if(c){
                    heads.put(makeHead('g',c.value.id,c.value.rev));
                    c.continue();
                }
            };
            try{
                for(const value of cleanTemplates(JSON.parse(localStorage.getItem(legacy)||'[]'))){
                    heads.put({...makeHead('t',uid(),uid()),value});
                }
            }catch{
                fail=Error('旧模板读取失败，未迁移。请先备份原浏览器数据。');
                req.transaction.abort();
            }
        };
        req.onerror=()=>reject(fail||Error('无法打开本地收藏库。请允许使用 IndexedDB。'));
        req.onsuccess=()=>{
            const db=req.result;
            if(blocked){db.close();return;}
            db.onversionchange=()=>db.close();
            // 旧模板已提交到新库，清理旧键，避免日后删除模板后仍留有明文。
            try{localStorage.removeItem(legacy);}catch{}
            let rows=[];
            const stale='另一窗口或设备已修改收藏，请先复制未保存内容，再重新打开收藏夹。';
            function transaction(mode,fn){
                return new Promise((ok,no)=>{
                    const tx=db.transaction(['groups','heads'],mode);
                    const g=tx.objectStore('groups'),s=tx.objectStore('heads');
                    let result,err;
                    tx.oncomplete=()=>ok(result);
                    tx.onabort=()=>no(err||tx.error||Error('本次未写入，请稍后重试。'));
                    const list=s.getAll();
                    list.onsuccess=()=>{
                        try{result=fn(list.result,g,s);}
                        catch(e){err=e;tx.abort();}
                    };
                });
            }
            resolve({
                async read(){
                    const {hs,request}=await transaction('readonly',(hs,g)=>({hs,request:g.getAll()}));
                    rows=templateRows(hs);
                    return request.result;
                },
                heads:()=>transaction('readonly',hs=>hs),
                async item(h){
                    if(h.gone)return null;
                    if(h.kind==='t')return h.value;
                    const r=await transaction('readonly',(_,g)=>g.get(h.id));
                    ensure(r.result?.rev===h.rev,stale);
                    return {...r.result,id:h.root};
                },
                templates:()=>rows.map(r=>r.shown),
                async writeTemplates(values){
                    const next=cleanTemplates(values);
                    rows=await transaction('readwrite',(hs,g,s)=>{
                        const existing=templateRows(hs);
                        ensure(JSON.stringify(rows)===JSON.stringify(existing),stale);
                        const index=new Map(next.map(t=>[t.name,t])),out=[];
                        for(const r of existing){
                            const v=index.get(r.shown.name);
                            if(JSON.stringify(v)===JSON.stringify(r.shown))out.push(...r.heads);
                            else for(const h of r.heads){
                                const x=makeHead('t',h.id,uid(),h,!v);
                                if(v)x.value=v;
                                s.put(x);out.push(x);
                            }
                            index.delete(r.shown.name);
                        }
                        for(const value of index.values()){
                            const h={...makeHead('t',uid(),uid()),value};
                            s.put(h);out.push(h);
                        }
                        return templateRows(out);
                    });
                },
                write:changes=>transaction('readwrite',(hs,g,s)=>{
                    const byId=new Map(hs.map(h=>[h.id,h]));
                    for(const {before,after} of changes){
                        const id=(before||after).id,prior=byId.get(id);
                        ensure((prior?.gone?undefined:prior?.rev)===before?.rev,stale);
                        // 恢复一份已彻底删除的旧备份，也是一条新修订。
                        if(after&&prior?.gone)after.rev=uid();
                        const head=makeHead('g',id,after?.rev||uid(),prior,!after);
                        if(after)g.put(after);else g.delete(id);
                        byId.set(id,head);s.put(head);
                    }
                }),
                // 只用后继替代它明确继承的版本。并发分支没有继承关系，各自保留。
                receive:incoming=>transaction('readwrite',(hs,g,s)=>{
                    const all=[...hs,...incoming],old=obsolete(all);
                    const existing=new Set(hs.map(key)),ids=new Set(hs.map(h=>h.id));
                    const active=hs.filter(h=>!old.has(key(h)));
                    const removed=hs.filter(h=>old.has(key(h)));
                    for(const h of removed){s.delete(h.id);ids.delete(h.id);if(h.kind==='g')g.delete(h.id);}
                    let changed=0,conflicts=0;
                    for(const r of incoming.sort((a,b)=>key(a).localeCompare(key(b)))){
                        if(existing.has(key(r))||old.has(key(r)))continue;
                        const prev=removed.find(h=>h.kind===r.kind&&h.root===r.root&&r.past.includes(h.rev));
                        let id=prev?.id||r.root;
                        if(ids.has(id))id=uid();
                        ids.add(id);
                        const h={id,root:r.root,rev:r.rev,past:r.past,kind:r.kind,gone:r.gone};
                        if(!h.gone){
                            if(h.kind==='t')h.value=r.value;
                            else g.put({...r.value,id});
                        }
                        if(active.some(a=>a.root===r.root&&a.kind===r.kind&&!(a.gone&&r.gone)))conflicts++;
                        active.push(h);s.put(h);changed++;
                    }
                    return {changed,conflicts};
                })
            });
        };
    });
}
