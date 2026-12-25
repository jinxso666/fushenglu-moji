// 只与本酒馆账号的文件接口通信。每次修订单独写新文件，不覆盖共享索引。
import {parseBackup,pack,ensure} from './core.js';
import {key,obsolete} from './store.js';
import {cleanTemplates} from './sections.js';
const prefix='fushenglu-moji-v2-';
const pattern=/^fushenglu-moji-v2-([gt]-[0-9a-f]{32}-[0-9a-f]{32})\.txt$/;
const file=k=>prefix+k+'.txt';
const path=k=>'/user/files/'+file(k);
const bad='同步文件校验失败，已停止处理。请保留本地备份。';
function decode(data,k,handle){
    ensure(data?.format==='moji-sync/2'&&data.owner===handle&&key(data)===k,bad);
    const {root,rev,kind,past,gone}=data;
    ensure(typeof gone==='boolean'&&Array.isArray(past)&&past.every(r=>typeof r==='string'&&/^[a-f0-9]{32}$/.test(r)&&r!==rev),bad);
    let value=null;
    if(gone)ensure(data.value===null,bad);
    else if(kind==='g'){
        [value]=parseBackup(JSON.stringify(pack([data.value])));
        ensure(value.id===root&&value.rev===rev,bad);
    }else [value]=cleanTemplates([data.value]);
    return {root,rev,kind,past,gone,value};
}
async function base64(text){
    const reader=new FileReader();
    return new Promise((ok,no)=>{
        reader.onload=()=>ok(reader.result.split(',')[1]);reader.onerror=()=>no(reader.error);
        reader.readAsDataURL(new Blob([text],{type:'text/plain'}));
    });
}
async function batches(items,fn){
    const results=[];
    for(let n=0;n<items.length;n+=4){
        const group=await Promise.allSettled(items.slice(n,n+4).map(fn));
        for(const x of group){if(x.status==='rejected')throw x.reason;results.push(x.value);}
    }
    return results;
}
export async function exchange(db,handle,headers,enabled,canReceive=()=>true){
    const check=()=>ensure(enabled(),'同步已暂停或账号已变更。');
    async function request(url,body){
        check();
        const ctl=new AbortController(),timer=setTimeout(()=>ctl.abort(),45000);
        try{
            const r=await fetch(url,{method:body?'POST':'GET',cache:'no-store',redirect:'error',
                credentials:'same-origin',signal:ctl.signal,
                ...(body?{headers:{...headers(),'Content-Type':'application/json'},body:JSON.stringify(body)}:{})});
            if(url==='/api/files/delete'&&r.status===404)return;
            if(!r.ok){
                if(url==='/api/files/list'&&r.status===404)throw Error('酒馆缺少文件列表接口，请更新 SillyTavern。');
                if(r.status===413)throw Error('单组附件过大，请检查酒馆上传限制。');
                if([401,403].includes(r.status))throw Error('登录已过期，请刷新酒馆页面。');
                throw Error('酒馆文件接口返回 '+r.status+'，稍后重试。');
            }
            if(url==='/api/files/delete')return;
            return await r.json();
        }catch(e){
            if(e.name==='AbortError'||e instanceof TypeError)throw Error('酒馆连接中断，将自动重试。');
            if(e instanceof SyntaxError)throw Error('酒馆没有返回有效数据，请检查登录状态与版本。');
            throw e;
        }finally{clearTimeout(timer);}
    }
    async function verify(){
        const me=await request('/api/users/me');
        ensure(me?.handle===handle,'酒馆账号已切换，请刷新后再操作。');check();
    }
    await verify();
    const list=await request('/api/files/list',{prefix});
    ensure(Array.isArray(list)&&list.every(x=>typeof x==='string'),'酒馆未提供文件列表。');
    const remote=new Set(list.map(x=>x.match(pattern)?.[1]).filter(Boolean));
    const before=await db.heads();
    const local=new Set(before.map(key)),old=obsolete(before);
    const incoming=await batches([...remote].filter(k=>!local.has(k)&&!old.has(k)),
        async k=>decode(await request(path(k)),k,handle));
    check();
    const deferred=incoming.length>0&&!canReceive();
    const result=incoming.length&&!deferred?await db.receive(incoming):{changed:0,conflicts:0};
    const heads=await db.heads();
    // 编辑中暂缓接收时，也不能把另一端已替代或已删除的旧稿重新上传。
    const superseded=obsolete(incoming);
    const pending=heads.filter(h=>!remote.has(key(h))&&!superseded.has(key(h)));
    if(pending.length)await verify();
    await batches(pending,async h=>{
        const k=key(h),value=await db.item(h);
        const record={format:'moji-sync/2',owner:handle,kind:h.kind,root:h.root,
            rev:h.rev,past:h.past,gone:h.gone,value};
        const canonical=decode(record,k,handle);
        const data=await base64(JSON.stringify(record));
        const out=await request('/api/files/upload',{name:file(k),data});
        ensure(out.path===path(k)||out.path===path(k).slice(1),'酒馆文件路径异常，已停止。');
        const saved=decode(await request(path(k)),k,handle);
        ensure(JSON.stringify(canonical)===JSON.stringify(saved),bad);
        remote.add(k);
    });
    // 只清理由已保存且已核验的后继明确取代的本插件文件。删除标记不带正文。
    const inactive=obsolete(heads);
    const cleanup=[...remote].filter(k=>inactive.has(k));
    if(cleanup.length){
        await verify();
        await batches(cleanup,k=>request('/api/files/delete',{path:path(k)}));
    }
    return {...result,deferred,sent:pending.length};
}
