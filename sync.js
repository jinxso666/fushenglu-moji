// 只与本酒馆账号的文件接口通信。每次修订单独写新文件。
import {parseBackup,pack,ensure,uid} from './core.js';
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
// 老版酒馆没有 /list，但 /verify 可批量检查一组明确的文件名。
// 每个浏览器各写一份目录，目录只含修订编号。先核验正文，再发布目录，最后清理旧稿。
// 目录未及时更新时，以实际存在的文件为准。升级酒馆后 /list 可以直接发现同一批正文。
let legacyUntil=0;
async function compatibility(request,handle){
    const exists=async urls=>{
        if(!urls.length)return [];
        const reply=await request('/api/files/verify',{urls});
        ensure(urls.every(x=>typeof reply?.[x]==='boolean'),'酒馆未能核对同步文件，请检查文件接口。');
        return urls.filter(x=>reply[x]);
    };
    const pref='FuShiLu.catalog.v1.'+handle;
    let device=localStorage.getItem(pref);
    if(!/^[0-9a-f]{32}$/.test(device||'')){
        device=uid();localStorage.setItem(pref,device);
    }
    const catalogPath=i=>'/user/files/'+prefix+'catalog-'+i+'.txt';
    async function read(url){
        const d=await request(url);
        ensure(d?.format==='moji-catalog/1'&&d.owner===handle&&/^[0-9a-f]{32}$/.test(d.device)
            &&Array.isArray(d.keys)&&d.keys.every(k=>typeof k==='string'&&pattern.test(file(k))),bad);
        return d;
    }
    const known=new Set();
    let mine,free;
    // 每批探测 32 个目录。当前批次用满才开下一批，不因重装或更换设备限制总数。
    for(let page=0;!free;page++){
        const urls=Array.from({length:32},(_,i)=>catalogPath(page*32+i));
        const found=await exists(urls);
        const records=await batches(found,read);
        records.forEach((d,i)=>{
            for(const k of d.keys)known.add(k);
            if(d.device===device)mine=found[i];
        });
        const empty=urls.filter(x=>!found.includes(x));
        if(empty.length)free=empty[parseInt(device.slice(0,8),16)%empty.length];
    }
    const remote=new Set();
    const keys=[...known];
    for(let i=0;i<keys.length;i+=256){
        const block=keys.slice(i,i+256);
        const available=new Set(await exists(block.map(path)));
        for(const k of block)if(available.has(path(k)))remote.add(k);
    }
    async function publish(){
        const url=mine||free;
        const race='其他设备正在更新同步目录，稍后自动重试。';
        const prior=(await exists([url])).length?await read(url):null;
        ensure(!prior||prior.device===device,race);
        const snapshot={format:'moji-catalog/1',owner:handle,device,
            keys:[...new Set([...remote,...(prior?.keys||[]).filter(k=>!known.has(k))])].sort()};
        const data=await base64(JSON.stringify(snapshot));
        const out=await request('/api/files/upload',{name:url.split('/').pop(),data});
        ensure(out.path===url||out.path===url.slice(1),bad);
        const saved=await read(url);
        ensure(saved.device===device&&JSON.stringify(saved.keys)===JSON.stringify(snapshot.keys),race);
    }
    return {remote,publish};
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
                if(url==='/api/files/list'&&[404,405,501].includes(r.status))return undefined;
                if(url==='/api/files/verify'&&r.status===404)throw Error('酒馆不支持文件核对接口，请检查服务端版本。');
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
    const list=Date.now()<legacyUntil?undefined:await request('/api/files/list',{prefix});
    let remote,publish;
    if(list===undefined){
        if(Date.now()>=legacyUntil)legacyUntil=Date.now()+15*60*1000;
        ({remote,publish}=await compatibility(request,handle));
    }else{
        ensure(Array.isArray(list)&&list.every(x=>typeof x==='string'),'酒馆未提供文件列表。');
        remote=new Set(list.map(x=>x.match(pattern)?.[1]).filter(Boolean));
    }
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
    if(publish&&pending.length){await verify();await publish();}
    // 只清理由已保存且已核验的后继明确取代的本插件文件。删除标记不带正文。
    const inactive=obsolete(heads);
    const cleanup=[...remote].filter(k=>inactive.has(k));
    if(cleanup.length){
        await verify();
        await batches(cleanup,k=>request('/api/files/delete',{path:path(k)}));
    }
    return {...result,deferred,sent:pending.length,compat:!!publish};
}
