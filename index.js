import {connect} from './store.js';
import {exchange} from './sync.js?v=1.2.1';
import {defaults,scan,extract,renderSections,cleanTemplates,mergeTemplates,validTag} from './sections.js';
import {material,composeBlocks,placeBlock,ensure, makeGroup, titleOf, appendVersion, uid, matches, pack, parseBackup, planMerge} from './core.js';
import {ctx,account,owners,sameOwner,current,sameChat,snapshot,chatsFor,openTarget,inputBox,reveal,fill} from './bridge.js';

// UI 和宿主的样式隔离。正文、标题、导入内容始终作为文本节点或输入框值处理。
const $=s=>document.querySelector(s);
function el(tag,cls,...kids){
    const a=document.createElement(tag);
    if(cls)a.className=cls;
    a.append(...kids.filter(x=>x!=null));
    return a;
}
const row=(...x)=>el('div','row',...x);
const hint=(...x)=>el('div','hint',...x);
const head=t=>el('h3','',t);
const when=ms=>new Date(ms).toLocaleString('zh-CN',{hour12:false});
const label=n=>n?'V'+n:'原文';
const origin=s=>s?[s.name,s.chat,'#'+s.index,s.speaker].filter(Boolean).join('  ·  '):'独立收藏';
const get=id=>library.find(g=>g.id===id);
const one=(g,n)=>g.items.find(x=>x.n===n);
const baseLine=(g,v)=>v.n?'基于 '+label(v.base)+(one(g,v.base)&&!one(g,v.base).deleted?'':'（已移除）'):'';
const visible=g=>g.items.filter(x=>!x.deleted);
const keyOf=(g,v)=>g.id+':'+v.n;
const nameOf=(g,v)=>!v.n&&!g.source?'独立稿':label(v.n);
const cut=(s,n=96)=>s.length>n?s.slice(0,n)+'…':s;
let library=[],storage,handle,stack=[],busy=false,toastTimer;
let query='',category='',sort='new',pickMode=false;
const picked=new Set(),expanded=new Set();
const host=el('div');host.id='fushilu-host';
const shadow=host.attachShadow({mode:'open'});
const css=el('link');css.rel='stylesheet';css.href=new URL('reader.css',import.meta.url).href;
const panel=el('dialog'),main=el('main'),bar=el('header'),notice=el('div','notice');
panel.setAttribute('aria-label','浮生录·墨迹 · 消息收藏夹');
notice.setAttribute('role','status');notice.hidden=true;
const toTop=button('↑ 回顶',()=>{main.scrollTop=0;},'toTop','返回本页顶部');
function syncTop(){toTop.hidden=main.scrollTop<220;}
main.addEventListener('scroll',syncTop,{passive:true});
syncTop();
panel.append(bar,main,notice,toTop);shadow.append(css,panel);document.body.append(host);
function tell(message,error=false){
    if(!panel.open){
        if(window.toastr)window.toastr[error?'warning':'success'](String(message),'浮生录·墨迹',{escapeHtml:true});
        else window.alert(message);
        return;
    }
    clearTimeout(toastTimer);notice.textContent=message;notice.hidden=false;
    notice.classList.toggle('error',error);
    toastTimer=setTimeout(()=>notice.hidden=true,error?6500:2800);
}
async function run(action){
    if(busy)return;
    busy=true;
    try{await action();}
    catch(e){tell(e.name==='QuotaExceededError'?'空间不足，本次未保存。先复制未保存文字，备份后腾出空间再试。':e.message||'操作未成功，请重试。',true);}
    finally{busy=false;}
}
function button(text,action,cls='',tooltip=''){
    const b=el('button',cls,text);b.type='button';b.title=tooltip||text;
    b.onclick=()=>run(action);return b;
}
function field(value='',placeholder='',multi=false){
    const i=el(multi?'textarea':'input');i.value=value;i.placeholder=placeholder;i.setAttribute('aria-label',placeholder||'编辑内容');
    if(multi)i.spellcheck=false;return i;
}
function choice(list,value){
    const s=el('select');
    for(const [v,name] of list){const o=el('option','',name);o.value=v;s.append(o);}
    s.value=value;return s;
}
const labeled=(title,node)=>el('label','field',title,node);
function tick(on,action){
    const c=el('input');c.type='checkbox';c.checked=on;c.onchange=()=>action(c.checked);return c;
}
function download(content,name,type='text/plain;charset=utf-8'){
    const a=el('a');a.download=name.replace(/[\\/:*?"<>|\x00-\x1f]/g,'_');
    a.href=URL.createObjectURL(new Blob([content],{type}));a.click();setTimeout(()=>URL.revokeObjectURL(a.href),30000);
}
function backup(arr,all=false){
    const data=pack(arr);
    if(all)data.templates=templates();
    ensure(arr.length||data.templates?.length,'没有可导出的收藏或模板。');
    download(JSON.stringify(data),'浮生录·墨迹备份-'+Date.now()+'.json','application/json');
}
async function copy(text){
    try{await navigator.clipboard.writeText(text);}
    catch{
        const box=field(text,'复制正文',true);panel.append(box);box.focus();box.select();
        let ok=false;try{ok=document.execCommand('copy');}catch{/* 进入手动复制 */}finally{box.remove();}
        if(!ok){const manual=field(text,'复制正文',true);push('手动复制',el('section','',hint('浏览器限制了剪贴板，请全选复制。'),manual));manual.select();return;}
    }
    tell('已复制正文，未附带备注和聊天信息。');
}
const syncPref=user=>'FuShiLu.sync.v2.'+user;
const enabled=user=>!!user&&localStorage.getItem(syncPref(user))==='on';
let running=false,dirty=false,scheduled,lastStatus='',changedWhileAway=false;
function showStatus(msg=lastStatus){
    lastStatus=msg;
    for(const n of shadow.querySelectorAll('.syncState')){
        n.textContent=enabled(handle)?(msg||'准备同步…'):'仅此浏览器';
    }
}
function scheduleSync(push=false,ms=300){
    dirty ||= push;
    clearTimeout(scheduled);
    scheduled=setTimeout(()=>synchronize(),ms);
}
function freeHome(){
    return !panel.open||(stack.length===1&&!pickMode&&!main.querySelector('input:focus,select:focus,textarea:focus'));
}
async function synchronize(manual=false){
    if(!storage||!enabled(handle))return;
    if(running){if(manual)tell('正在同步，请稍候。');return;}
    if(!manual&&(busy||!freeHome())&&!dirty)return;
    running=true;
    dirty=false;
    const user=handle,db=storage;
    showStatus('正在同步…');
    try{
        ensure(await account()===user,'账号已切换，请刷新。');
        const ok=()=>user===handle&&db===storage&&enabled(user);
        const result=await exchange(db,user,()=>ctx().getRequestHeaders(),ok,
            ()=>manual||(!busy&&freeHome()));
        if(!ok())return;
        const now=new Date().toLocaleTimeString('zh-CN',{hour12:false});
        changedWhileAway ||= !!result.changed;
        if((manual||changedWhileAway)&&!dirty&&(manual||(!busy&&freeHome()))){
            const fresh=await db.read();
            if(ok()&&(manual||(!busy&&freeHome()))&&!dirty){
                const diff=fresh.length!==library.length||fresh.some((g,i)=>library[i].rev!==g.rev||library[i].id!==g.id);
                library=fresh;
                if(diff||changedWhileAway){
                    syncStars();
                    if(panel.open)home(true);
                    changedWhileAway=false;
                }
            }
        }
        const report=result.conflicts?' · 已分开保留 '+result.conflicts+' 处冲突':'';
        showStatus((dirty?'本机有新改动，等待同步':result.deferred?'已上传，返回列表后接收其他设备的更改':'已同步'+(result.compat?'（兼容模式）':'')+' · '+now)+report);
        if(result.conflicts||manual)tell('已上传 '+result.sent+' 项，接收 '+result.changed+' 项'+report);
    }catch(e){
        showStatus('未同步 · '+e.message);
        if(manual)tell('同步未完成，保留本地数据。'+e.message,true);
    }finally{
        running=false;
        if(dirty)scheduleSync(true);
    }
}
function syncControls(){
    const state=el('span','syncState',enabled(handle)?lastStatus||'准备同步…':'仅此浏览器');
    state.setAttribute('role','status');
    const toggle=button(enabled(handle)?'暂停':'开启同步',async()=>{
        if(running)return tell('请等当前同步完成。');
        ensure(await account()===handle,'账号已切换，请刷新。');
        if(enabled(handle)){
            localStorage.removeItem(syncPref(handle));lastStatus='';home(true);
            return tell('本机已暂停，服务器和本地收藏均保留。');
        }
        if(!confirm('与当前酒馆账号「'+handle+'」同步？\n\n收藏、改编、图片附件、模板及回收站将以明文合并到本酒馆服务器。使用相同账号的设备可读取。不同改动分开保留，删除也会同步。请先在两端分别导出全部 JSON。'))return;
        localStorage.setItem(syncPref(handle),'on');home(true);await synchronize(true);
    },enabled(handle)?'quiet':'primary');
    return el('div','syncRow',el('strong','','账号同步'),state,
        ...enabled(handle)?[button('立即同步',()=>synchronize(true),'accent')]:[],toggle);
}
function resumeSync(){
    if(!document.hidden&&enabled(handle))scheduleSync(false,150);
}
window.addEventListener('online',resumeSync);
window.addEventListener('focus',resumeSync);
document.addEventListener('visibilitychange',resumeSync);
window.addEventListener('storage',e=>{
    if(e.key===syncPref(handle)){
        if(freeHome()&&panel.open)home(true);
        resumeSync();
    }
});
setInterval(()=>{
    if(enabled(handle)&&!document.hidden&&!running&&!busy&&freeHome())scheduleSync(false,0);
},30000);

async function refresh(){
    const user=await account();
    if(!storage||user!==handle){storage=await connect(user);handle=user;lastStatus='';}
    library=await storage.read();
    syncStars();resumeSync();
}
async function commit(changes){
    ensure(await account()===handle,'酒馆账户已变化，请刷新页面。');
    await storage.write(changes);
    if(enabled(handle))scheduleSync(true,50);
    library=await storage.read();
    syncStars();
}
function change(g,modify){
    const after=structuredClone(g);
    modify(after);after.rev=uid();after.updated=Date.now();
    return {before:g,after};
}
const frame=()=>stack.at(-1);
function render(){
    const f=frame();
    bar.replaceChildren(stack.length>1?button('‹ 返回',back,'quiet'):el('span','mark','墨'),
        el('h2','',f.title),stack.length===1?button('使用说明',help,'quiet'):el('span'),button('×',close,'close','关闭浮生录·墨迹'));
    main.replaceChildren(f.node);main.scrollTop=f.scroll||0;syncTop();
    notice.hidden=true;if(!panel.open)panel.showModal();
}
function push(title,node,dirty){
    if(frame())frame().scroll=main.scrollTop;
    stack.push({title,node,dirty});render();
}
function back(){
    if(stack.length<2)return close();
    if(frame().dirty?.()&&!confirm('放弃本页未保存的修改？'))return;
    stack.pop();render();if(stack.length===1)resumeSync();
}
function canLeave(){return !stack.some(f=>f.dirty?.())||confirm('离开后将丢弃尚未保存的编辑，确定继续？');}
function close(){if(canLeave()){stack=[];panel.close();resumeSync();}}
panel.addEventListener('cancel',e=>{e.preventDefault();if(!busy)back();});
panel.addEventListener('keydown',e=>{e.stopPropagation();});
window.addEventListener('beforeunload',e=>{if(stack.some(f=>f.dirty?.())){e.preventDefault();e.returnValue='';}});
let page=1,scope='all';
const perPage=20;
const pinOrder=(a,b)=>(b.pinnedAt||0)-(a.pinnedAt||0);
function pager(total,current,go){
    const pages=Math.ceil(total/perPage),nav=row();
    if(pages<2)return nav;
    nav.className='row pager';
    const prev=button('上一页',()=>go(current-1)),next=button('下一页',()=>go(current+1));
    prev.disabled=current===1;next.disabled=current===pages;
    const jump=choice(Array.from({length:pages},(_,i)=>[i+1,(i+1)+' / '+pages+' 页']),current);
    jump.setAttribute('aria-label','跳到指定页');jump.onchange=()=>go(Number(jump.value));
    nav.append(prev,jump,next);return nav;
}
function home(keep=false){
    if(!keep){page=1;scope='all';}
    const scroll=keep?(stack.length===1?main.scrollTop:stack[0]?.scroll)||0:0;
    stack=[];picked.clear();pickMode=false;
    push('浮生录·墨迹  v1.2.1',listPage());main.scrollTop=scroll;
}
async function start(){await refresh();query=category='';home();}
// 相同文字可能在不同聊天重复出现，去重同时比较来源、日期与附件。
function savedCopy({source,body,refs},candidates=library){
    if(!source)return;
    const hits=candidates.filter(g=>!g.deleted&&sameOwner(g.source,source)&&g.source.date===source.date
        &&g.source.user===source.user&&g.source.speaker===source.speaker
        &&(source.date||g.source.index===source.index)&&g.items[0].body===body
        &&g.refs.length===refs.length&&refs.every((r,i)=>r===g.refs[i]));
    return hits.find(g=>sameChat(g.source,source))||(source.date&&hits.length===1?hits[0]:undefined);
}
function syncStars(){
    const here=current();
    const candidates=library.filter(g=>!g.deleted&&sameOwner(g.source,here));
    for(const star of document.querySelectorAll('#chat .mes_buttons > .fushilu-star')){
        const i=Number(star.closest('.mes[mesid]')?.getAttribute('mesid'));
        let on=false;
        try{on=!!candidates.length&&!!savedCopy(snapshot(i),candidates);}catch{/* 生成中的末楼尚未定稿 */}
        star.classList.toggle('fa-solid',on);star.classList.toggle('fa-regular',!on);
        star.title=on?'浮生录·墨迹 · 已收藏，点击阅读副本':'浮生录·墨迹 · 收藏当前这版全文';
        star.setAttribute('aria-label',star.title);
    }
}
async function saveMessage(index){
    return saveSnapshot(snapshot(index));
}
async function saveSnapshot({source,body,refs}){
    await refresh();
    const existing=savedCopy({source,body,refs});
    if(existing){home();read(existing,existing.items[0]);tell('这一版已经收藏，为你打开了副本。');return;}
    const g=makeGroup(body,source);g.refs=refs;
    await commit([{after:g}]);
    ensure(get(g.id)?.items[0]?.body===body,'未能核对已保存的全文，请检查收藏夹。');
    if(panel.open){query=category='';home();read(get(g.id),get(g.id).items[0]);}
    tell(source?'已收藏当前回复 · 从魔杖菜单打开「浮生录·墨迹」'+(refs.length?'。附件仅记录引用。':''):'已保存独立副本。此消息没有可定位的聊天来源。');
}
function historySearch(){
    const here=current(),chat=ctx().chat;
    ensure(here,'请先打开要找的那段聊天。');
    const q=field('','输入记得的一句话或几个字'),list=el('div','list');
    let limit=30;
    function draw(){
        list.replaceChildren();
        const term=q.value.trim().toLowerCase();
        if(!term)return;
        let count=0;
        for(let i=chat.length-1;i>=0;i--){
            const m=chat[i];
            if(!m)continue;
            const texts=new Set([m.mes,...(Array.isArray(m.swipes)?m.swipes:[])]);
            for(const body of texts){
                if(typeof body!=='string')continue;
                const at=body.toLowerCase().indexOf(term);
                if(at<0)continue;
                if(++count>limit){list.append(button('更多结果',()=>{limit+=30;draw();}));return;}
                const alt=body!==m.mes,sw=alt?m.swipes.indexOf(body):m.swipe_id;
                const title='#'+i+' · '+m.name+(alt?' · 候选 '+(sw+1):'');
                list.append(el('article','',head(title),el('div','preview',cut(body.slice(Math.max(0,at-38)),160)),
                    button('查看全文',()=>{
                        ensure(sameChat(here,current())&&ctx().chat[i]===m&&(alt?m.swipes?.[sw]:m.mes)===body,'聊天已改变，请重新搜索。');
                        const snap=snapshot(i);
                        if(alt){
                            snap.source.swipe=sw;snap.source.date=String(m.swipe_info?.[sw]?.send_date??'');
                            snap.body=body;snap.refs=[];
                        }
                        push(title,el('section','',button('收藏这版文字',()=>saveSnapshot(snap),'primary'),el('div','body',body)));
                    })));
            }
        }
        if(!count)list.append(hint('没找到。请确认打开的是原来的聊天，或换个短一些的词。'));
    }
    q.oninput=()=>{limit=30;draw();};
    push('从聊天补收藏',el('section','',hint('只搜索当前聊天「'+here.chat+'」及保留的候选回复，包括没有滚动到的楼层。'),q,list));q.focus();
}
function listPage(){
    const node=el('section'),list=el('div','list'),tools=el('div','tools'),batch=row(),counter=hint();
    const search=field(query,'搜索标题、正文、角色、标签或备注');search.type='search';
    let active=library.filter(g=>!g.deleted);
    const categories=[...new Set(active.flatMap(g=>visible(g).map(v=>v.category)).filter(Boolean))].sort();
    if(!categories.includes(category))category='';
    const cat=choice([['','全部分类'],...categories.map(x=>[x,x])],category);
    cat.setAttribute('aria-label','筛选分类');
    const order=choice([['new','最新收藏'],['updated','最近修改'],['old','最早收藏'],['title','按标题']],sort);
    order.setAttribute('aria-label','排序方式');
    const toolsRow=row(button('＋ 新建',()=>edit(null,null),'primary'),button('自由拼接',()=>edit(null,null,true),'accent'),button('分区拼接',()=>edit(null,null,'zones'),'accent'),button('多选',()=>{pickMode=!pickMode;picked.clear();draw();}),
        button('从聊天补收藏',historySearch),button('备份与导入',dataPage),button('回收站',trash));
    tools.append(syncControls(),el('details','overview',el('summary','','收藏、拼接和数据去向'),hint('点 ☆ 保存这版全文，删聊天后也能读。自由拼接可任意排段，分区拼接可分开组装时间、正文等，再套自己的标签。'),
        hint('点标题读全文，点「展开」看预览和操作。收藏先存本机。两端分别开启同步后，使用同一台酒馆、同一账号即可互通。换设备或清网站数据前先导出全部 JSON。')),toolsRow,el('div','filters',search,cat,order),batch,counter);
    const tabs=row(),nav=el('div'),bottom=el('div');
    tabs.classList.add('tabs');node.append(tools,tabs,nav,list,bottom);
    const update=()=>{page=1;query=search.value;category=cat.value;sort=order.value;draw();};
    search.oninput=cat.onchange=order.onchange=update;
    let wide=false;
    const opened=new Set();
    const setAll=on=>{wide=on;opened.clear();draw();};
    tools.append(row(button('本页展开',()=>setAll(true),'quiet'),button('本页收起',()=>setAll(false),'quiet'),button('能存多少？',()=>push('收藏容量',el('section','',storageInfo())),'quiet')));
    function draw(){
        const found=active.filter(g=>visible(g).some(v=>matches(v,query,category,g.source)));
        const count=found.filter(g=>g.pinnedAt).length;
        const showing=found.filter(g=>scope==='all'||!!g.pinnedAt===(scope==='pins'));
        tabs.replaceChildren();
        for(const [key,text,n] of [['all','全部',found.length],['pins','置顶',count],['rest','未置顶',found.length-count]]){
            const tab=button(text+' '+n,()=>{scope=key;go(1);},scope===key?'accent':'quiet');
            tab.setAttribute('aria-pressed',String(scope===key));tabs.append(tab);
        }
        function go(n){page=n;wide=false;opened.clear();draw();main.scrollTop=0;}
        page=Math.max(1,Math.min(page,Math.ceil(showing.length/perPage)));
        nav.replaceChildren(pager(showing.length,page,go));
        bottom.replaceChildren(pager(showing.length,page,go));
        showing.sort((a,b)=>pinOrder(a,b)||(sort==='title'?a.items[0].title.localeCompare(b.items[0].title,'zh'):sort==='updated'?b.updated-a.updated:
            (sort==='new'?-1:1)*(a.items[0].created-b.items[0].created)));
        const selected=()=>active.filter(g=>picked.has(g.id));
        batch.replaceChildren();
        if(pickMode) batch.append(button('全选筛选结果',()=>{showing.forEach(g=>picked.add(g.id));draw();}),
            button('导出所选',()=>backup(selected()),'','包含所选整组及其已移除的改编稿'),button('删除所选 ('+picked.size+')',()=>removeGroups(selected()),'danger'),
            button('退出多选',()=>{pickMode=false;picked.clear();draw();}));
        counter.textContent='共 '+active.length+' 条收藏 · 匹配 '+showing.length+' 条 · 每页 20 条'+(pickMode?' · 按整组选择，含改编稿':'');
        list.replaceChildren();
        for(const g of showing.slice((page-1)*perPage,page*perPage)){
            const v=g.items[0],versions=visible(g).slice(1).reverse();
            const show=expanded.has(g.id)||!!(query.trim()||category)&&versions.some(t=>matches(t,query,category,g.source));
            const check=pickMode?tick(picked.has(g.id),on=>{if(on)picked.add(g.id);else picked.delete(g.id);draw();}):null;
            if(check)check.setAttribute('aria-label','选择整组 '+v.title);
            const card=el('article','compact');
            const pin=button(g.pinnedAt?'已置顶':'置顶',async()=>{
                const update=change(g,item=>{
                    if(item.pinnedAt)delete item.pinnedAt;
                    else item.pinnedAt=Date.now();
                });
                update.after.updated=g.updated;
                await commit([update]);
                active=library.filter(x=>!x.deleted);
                draw();tell(g.pinnedAt?'已取消置顶':'已置顶，常用素材可在「置顶」中查看。');
            },'pin',g.pinnedAt?'取消置顶':'置顶整组收藏');
            pin.setAttribute('aria-pressed',String(!!g.pinnedAt));
            if(g.pinnedAt)card.classList.add('pinned');
            const extra=el('div','tools',
                hint(origin(g.source)),el('p','preview',cut(v.body.trim()||'（仅附件）',160)),meta(v),
                row(button(g.source?'查看收藏原文':'查看全文',()=>read(g,v),'accent'),g.source?button('跳回原聊天 ↗',()=>jump(g),'','回到酒馆的原始楼层'):null,
                    button('拼接',()=>edit(g,v,true)),button('改编',()=>edit(g,v)),button('整理',()=>organize(g,v)),
                    button('删除',()=>removeGroups([g]),'danger')));
            if(versions.length){
                const details=el('details','',el('summary','', '改编版本 · '+versions.length));
                details.open=show;
                details.ontoggle=()=>{if(details.open)expanded.add(g.id);else expanded.delete(g.id);};
                for(const t of versions){
                    const line=el('div','version',row(el('b','badge',label(t.n)),button(t.title,()=>read(g,t),'title'),
                        button('复制',()=>copy(t.body)),button('改编',()=>edit(g,t))),hint(baseLine(g,t)+' · '+when(t.created)),meta(t));
                    if((query||category)&&matches(t,query,category,g.source))line.classList.add('match');
                    details.append(line);
                }
                extra.append(details);
            }
            const toggle=button('展开',()=>{
                if(opened.has(g.id))opened.delete(g.id);else opened.add(g.id);
                layout();
            },'quiet');
            function layout(){
                const on=wide!==opened.has(g.id);
                extra.hidden=!on;toggle.textContent=on?'收起':'展开';toggle.setAttribute('aria-expanded',String(on));
            }
            layout();
            card.append(row(check,pin,button(v.title,()=>read(g,v),'title',v.title),versions.length?el('span','badge','稿 '+versions.length):null,
                el('time','',when(v.created)),button('复制',()=>copy(v.body),'quiet'),toggle),extra);
            list.append(card);
        }

        if(!showing.length)list.append(el('article','empty',head(active.length?'没有匹配的收藏':'遇到喜欢的回复，点一下 ☆'),
            active.length?button('清空条件',()=>{query=category='';home();}):hint('消息右上角的星标会保存当前这版全文。以后从魔杖菜单打开浮生录·墨迹，也可以在这里新建一条。')));
    }
    draw();return node;
}
function meta(v){
    const box=el('div','meta');
    if(v.category)box.append(el('span','badge',v.category));
    if(v.tags)box.append(el('span','tags',v.tags));
    if(v.note)box.append(hint(cut(v.note,100)));
    return box;
}
async function jump(g){
    const {node,notice}=await reveal(g.source,g.items[0].body);
    stack=[];panel.close();resumeSync();
    requestAnimationFrame(()=>{
        node.scrollIntoView({block:'center',behavior:'instant'});node.classList.add('fushilu-focus');
        setTimeout(()=>node.classList.remove('fushilu-focus'),4200);
        if(notice)tell(notice,true);
    });
}
function read(g,v){
    const top=row(button('复制正文',()=>copy(v.body),'primary'),button('拼接',()=>edit(g,v,true)),button('改编',()=>edit(g,v)),button('整理',()=>organize(g,v)),
        button('填入聊天',()=>target([v.body])),g.source?button('跳回原聊天 ↗',()=>jump(g)):null);
    if(v.n)top.prepend(button('查看原稿',()=>read(g,g.items[0])));
    const note=el('div','meta',v.category?el('span','badge',v.category):null,v.tags||null);
    const body=el('div','body',v.body||'（仅附件）');
    const sec=el('section','',head(v.title),hint([nameOf(g,v),baseLine(g,v),when(v.created)].filter(Boolean).join(' · ')),hint(origin(g.source)),
        note,v.note?el('aside','',v.note):null,top,body,
        row(...['txt','md'].map(ext=>button('导出 '+ext.toUpperCase(),()=>download(v.body,cut(v.title,64)+'.'+ext))),
            button('整组备份',()=>backup([g]),'','含回收站中的改编稿、组内图片、备注和来源'),button('组内附件 ('+g.files.length+')',()=>attachments(g)),
            button(v.n?'删除此版':'删除整组',()=>v.n?removeVersion(g,v):removeGroups([g]),'danger')));
    if(g.refs.length)sec.append(hint('原消息含 '+g.refs.length+' 条附件引用。打开组内附件查看，文件本身需另行添加。'));
    push(v.n?'阅读改编稿':g.source?'收藏原文':'独立收藏',sec);
}

// “整理”只动说明字段；正文只能通过“改编”产生一个完整的新副本。
function infoFields(v){
    const title=field(v?.title||'','标题，留空自动取首行'),cat=field(v?.category||'','分类，例如剧情'),tags=field(v?.tags||'','标签，例如雨夜、重逢');
    const note=field(v?.note||'','备注，例如喜欢这段对白的原因',true);note.className='short';
    const node=el('div','info',title,el('div','two',cat,tags),note);
    const value=()=>({title:title.value.trim(),category:cat.value.trim(),tags:tags.value.trim(),note:note.value});
    const initial=JSON.stringify(value());
    return {node,value,dirty:()=>JSON.stringify(value())!==initial};
}
function organize(g,v){
    const f=infoFields(v);
    push('整理 · '+nameOf(g,v),el('section','',hint('只修改标题、分类、标签和备注。已收藏的正文不会变化。'),f.node,
        button('保存资料',async()=>{
            const data=f.value();data.title||=titleOf(v.body);
            await commit([change(g,d=>Object.assign(one(d,v.n),data))]);home(true);tell('已保存资料。');
        },'primary')),f.dirty);
}
function edit(g,v,splice=false){
    const f=infoFields(v?{...v,title:v.title+' · 改编',note:''}:null);
    const original=v?.body||'',box=field(original,'在这里写下正文…',true),count=hint();
    box.className='editor';
    // 程序插入与手动输入共用撤销记录，保留光标和滚动位置。
    let steps=[],at=-1,limit=0;
    function record(){
        const state={s:box.value,a:box.selectionStart,b:box.selectionEnd};
        if(steps[at]?.s===state.s){steps[at]=state;return;}
        steps.splice(at+1);steps.push(state);
        limit=Math.max(3,Math.min(100,Math.floor(5000000/(box.value.length+1))));
        if(steps.length>limit)steps.splice(0,steps.length-limit);
        at=steps.length-1;update();
    }
    const update=()=>count.textContent=box.value.length+' 字符 · '+(g?'保存后会新增一稿，原稿不变':'保存为独立收藏');
    function travel(d){
        if(!steps[at+d])return;
        at+=d;const s=steps[at];box.value=s.s;box.focus();box.setSelectionRange(s.a,s.b);update();
    }
    box.oninput=e=>{if(!e.isComposing)record();};box.oncompositionend=record;
    box.onkeydown=e=>{
        if((e.metaKey||e.ctrlKey)&&['z','y'].includes(e.key.toLowerCase())){
            e.preventDefault();travel(e.shiftKey||e.key.toLowerCase()==='y'?1:-1);
        }
    };
    record();
    const find=field('','查找文字'),replace=field('','替换为，可留空');
    function replaceAll(){
        ensure(find.value,'先输入查找内容。');
        const split=box.value.split(find.value);
        ensure(split.length>1,'没有找到匹配文字。');
        if(confirm('替换全部 '+(split.length-1)+' 处？')){record();box.value=split.join(replace.value);record();}
    }
    function choose(sectioned=false){
        const pos=box.selectionStart;
        compose(box.value,pos,({value,cursor})=>{
            record();box.value=value;box.focus();box.setSelectionRange(cursor,cursor);record();
        },sectioned);
    }
    async function save(independent){
        ensure(box.value.trim(),'正文不能为空。');
        const data=f.value();data.title||=titleOf(box.value);
        let id,n=0;
        if(independent||!g){
            const fresh=makeGroup(box.value,null,data);id=fresh.id;
            await commit([{after:fresh}]);
        }else{
            id=g.id;
            await commit([change(g,d=>{n=appendVersion(d,v.n,box.value,data);})]);
            expanded.add(id);
        }
        query=category='';sort='updated';home();const saved=get(id);read(saved,one(saved,n));
        tell(n?'已保存 '+label(n)+'，来源稿仍保留。':'已另存为独立收藏。');
    }
    const sec=el('section','',hint(g?'基于「'+v.title+'」的 '+nameOf(g,v)+' 修改。另存独立收藏只带走当前文字与资料。':'可以从零开始，也可以插入多条收藏。'),
        f.node,row(button('插入其他收藏',choose,'accent'),button('撤销',()=>travel(-1)),button('重做',()=>travel(1)),button('复制',()=>copy(box.value))),
        el('details','',el('summary','','查找与替换'),el('div','two',find,replace),button('全部替换',replaceAll)),
        box,count,row(g?button('保存为新版本',()=>save(false),'primary'):null,button('另存为独立收藏',()=>save(true),g?'':'primary'),button('放弃',back,'danger')));
    push(g?'改编 · '+nameOf(g,v):'新建收藏',sec,()=>box.value!==original||f.dirty());
    if(splice){box.setSelectionRange(box.value.length,box.value.length);choose(splice==='zones');}
}
function picker(done){
    let currentPage=1;
    const navigation=el('div');
    const search=field('','搜索原文与改编稿'),list=el('div','list'),chosen=new Map();
    const next=button('添加所选 (0)',()=>{
        ensure(chosen.size,'请先选择要插入的内容。');
        stack.pop();render();if(stack.length===1)resumeSync();done([...chosen.values()].map(v=>({name:v.title+' · '+label(v.n),text:v.body})));
    },'primary');
    function draw(){
        list.replaceChildren();
        const entries=[];
        for(const g of library.filter(g=>!g.deleted).sort(pinOrder)){
            for(const v of visible(g)){
                if(!matches(v,search.value,'',g.source)||!v.body.trim())continue;
                entries.push({g,v});
            }
        }
        navigation.replaceChildren(pager(entries.length,currentPage,n=>{currentPage=n;draw();main.scrollTop=0;}));
        for(const {g,v} of entries.slice((currentPage-1)*perPage,currentPage*perPage)){
                const k=keyOf(g,v);
                const c=tick(chosen.has(k),on=>{if(on)chosen.set(k,v);else chosen.delete(k);next.textContent='添加所选 ('+chosen.size+')';});
                list.append(el('label','pick',c,el('div','',el('b','',(g.pinnedAt?'置顶 · ':'')+nameOf(g,v)+' · '+v.title),hint(cut(v.body,88)))));
        }
        if(!list.childElementCount)list.append(hint('暂无匹配的正文。'));
    }
    search.oninput=()=>{currentPage=1;draw();main.scrollTop=0;};draw();
    push('选择素材',el('section','',el('div','tools composeTop',search,row(next),hint('添加后展开标题选段。可以多次添加同一篇。'),navigation),list));
}
function templates(){return storage.templates();}
async function writeTemplates(items){
    ensure(await account()===handle,'账号已切换，请刷新。');
    await storage.writeTemplates(items);
    if(enabled(handle))scheduleSync(true,50);
}
function takeTags(source,accept){
    const text=source.text,pairs=scan(text);
    ensure(pairs.length,'未找到成对标签，原文已保留。可以直接勾选段落。');
    const mode=choice([['inside','只取选中标签里面的文字'],['strip','只去掉选中的标签，保留文字'],['exclude','去掉选中的标签和里面的文字']],'inside');
    const rows=el('div','sourceRows'),preview=el('div','body sample'),selected=new Set(),boxes=[];
    let result='';
    const ok=button('加入当前分区',()=>{stack.pop();render();if(stack.length===1)resumeSync();accept(result);},'primary');
    function update(){
        const picked=pairs.filter(p=>selected.has(p));
        result=extract(text,pairs,picked,mode.value);
        preview.textContent=result||'（没有剩余文字）';ok.disabled=!picked.length||!result.trim();
    }
    function all(on){boxes.forEach((c,i)=>{c.checked=on;if(on)selected.add(pairs[i]);else selected.delete(pairs[i]);});update();}
    for(const p of pairs){
        const check=tick(false,on=>{if(on)selected.add(p);else selected.delete(p);update();});
        boxes.push(check);rows.append(el('label','pick',check,el('span','',el('b','','<'+p.tag+'> '),cut(text.slice(p.inner,p.close).trim(),84))));
    }
    mode.onchange=update;update();
    push('按标签取文字',el('section','',hint('只在本机找成对标签，不判断含义。嵌套时同时选里外两层可能重复。格式不完整、代码或网页标签请对照预览。'),
        mode,row(button('全选',()=>all(true)),button('取消全选',()=>all(false))),rows,head('将加入的内容'),preview,ok,
        hint('会新增一份素材。已经选过的原文不会自动移除。')));
}

function compose(base,pos,done,sectioned=false){
    let sources=[],order=[],history=[],serial=0,drag=null,moving=null,anchor=null;
    const shelf=el('div','shelf'),board=el('div','board'),preview=el('div','body sample');
    const separator=choice([['blank','空一行'],['line','换行'],['none','直接相连'],['rule','分隔线']],'blank');
    const count=hint(),status=hint(),full=el('details','',el('summary','','预览全文'),preview);
    const single=()=>order.length===initial.length&&order.every((b,i)=>initial[i]===b)?base:composeBlocks(order,({blank:'\n\n',line:'\n',none:'',rule:'\n\n---\n\n'})[separator.value]);
    const name=()=>{let n=++serial,t='';while(n){n--;t=String.fromCharCode(65+n%26)+t;n=Math.floor(n/26);}return t;};
    if(base.trim()){
        const s=material('编辑中的正文',base,name(),pos);
        sources=[s];order=s.blocks.slice();anchor=order.find(b=>b.start>=pos)||null;
    }
    const initial=order.slice();
    const zone=z=>({...z,order:[],anchor:null});
    let zones=(sectioned?defaults:[{name:'自由拼接',tag:'',space:'blank'}]).map(zone),active=sectioned?1:0;
    const controls=el('div','zones'),summaryList=el('div','shelf');
    const syncZone=()=>Object.assign(zones[active],{order,anchor,space:separator.value});
    const result=()=>{
        if(!sectioned)return single();
        syncZone();return renderSections(zones);
    };
    function activate(i){
        active=i;moving=drag=null;
        ({order,anchor}=zones[i]);separator.value=zones[i].space;
        draw();main.scrollTop=0;
    }
    const snap=()=>{syncZone();return zones.map(z=>({...z,order:z.order.slice()}));};
    function configure(i){
        const z=zones[i],title=field(z?.name||'','如：人物日记'),tag=field(z?.tag||'','留空就不加标签');
        const menu=el('select'),append=(title,tags)=>{
            if(!tags.length)return;
            const group=el('optgroup');group.label=title;
            for(const t of new Set(tags)){const opt=el('option','','<'+t+'>');opt.value=t;group.append(opt);}
            menu.append(group);
        };
        const empty=el('option','','不加外层标签');empty.value='';menu.append(empty);
        append('浮生录·墨迹默认',defaults.map(d=>d.tag));
        append('本次素材',sources.flatMap(s=>scan(s.text).map(p=>p.tag)));
        append('个人模板',templates().flatMap(t=>t.zones.map(x=>x.tag)).filter(Boolean));
        if(z?.tag&&!Array.from(menu.options).some(o=>o.value===z.tag))append('当前',[z.tag]);
        menu.value=z?.tag||'';menu.onchange=()=>{tag.value=menu.value;};
        tag.oninput=()=>{menu.value=tag.value.trim();};
        const save=button('确定',()=>{
            const name=title.value.trim(),t=tag.value.trim().replace(/^<([^<>]+)>$/,'$1');
            ensure(name,'请填写分区名称。');ensure(validTag(t),'只填标签名，例如 story。不要填属性或结束标签。');
            remember();
            if(z)Object.assign(z,{name,tag:t});
            else zones.push(zone({name,tag:t,space:'blank'}));
            stack.pop();render();if(stack.length===1)resumeSync();activate(z?i:zones.length-1);
        },'primary');
        push(z?'设置分区':'新建分区',el('section','',labeled('分区名称（只在插件里显示）',title),
            labeled('从已有标签选',menu),labeled('输出标签，也可以自己填',tag),
            hint('例如填 story，会给整区加一对 <story> 和 </story>。已有标签会保留，只想换外层时请先从素材中取出里面的文字。'),save));
    }
    function templatesPage(){
        syncZone();
        const sec=el('section','',hint('模板只记分区、顺序、标签和间隔。应用模板会重排分区并清空已选段落，素材仍在，可点「撤销」。'));
        const title=field('','例如：武侠双世界');
        function apply(layout){
            if(zones.some(z=>z.order.length)&&!confirm('替换当前分区并清空已选段落？素材仍保留。'))return;
            remember();zones=layout.map(zone);stack.pop();render();if(stack.length===1)resumeSync();activate(0);
        }
        const list=el('div','list');
        function refreshList(){
            list.replaceChildren();
            for(const t of templates())list.append(el('article','',head(t.name),hint(t.zones.map(z=>z.name+(z.tag?' <'+z.tag+'>':'')).join(' · ')),
                row(button('使用',()=>apply(t.zones)),button('删除模板',async()=>{
                    if(!confirm('删除模板「'+t.name+'」？已保存的文章不受影响。'))return;
                    await writeTemplates(templates().filter(x=>x.name!==t.name));refreshList();
                },'danger'))));
        }
        refreshList();
        sec.append(row(button('默认五区',()=>apply(defaults)),button('从空白开始',()=>apply([{name:'自定义',tag:'',space:'blank'}]))),
            head('把当前分区存成模板'),title,button('保存模板',async()=>{
                const name=title.value.trim();ensure(name,'请填模板名。');
                const items=templates();
                if(items.some(t=>t.name===name)&&!confirm('覆盖同名模板？'))return;
                await writeTemplates([...items.filter(t=>t.name!==name),{name,zones}]);refreshList();title.value='';tell('模板已保存。');
            },'primary'),list);
        push('拼接模板',sec);
    }
    function addPlain(){
        remember();
        zones.splice(active+1,0,zone({name:'散段',tag:'',space:'blank'}));activate(active+1);
    }
    function flatten(){
        syncZone();
        if(zones.some(z=>z.order.length)&&!confirm('把所有已选文字按当前顺序合到一起？不加分区标签，原文自带的标签仍保留。可以撤销。'))return;
        remember();
        const text=renderSections(zones.map(z=>({...z,tag:''})));
        const flat=zone({name:'不分区',tag:'',space:'blank'});
        if(text){
            const s=material('合并后的文字',text,name());sources.push(s);flat.order=s.blocks.slice();
        }
        zones=[flat];activate(0);
    }
    function relocate(i,items){
        syncZone();
        const from=zones[i],selected=new Set(items),movingList=from.order.filter(b=>selected.has(b));
        ensure(movingList.length,'请先勾选要移动的段落。');
        const dest=choice([...zones.map((z,j)=>[String(j),(j+1)+' · '+z.name+(z.tag?' <'+z.tag+'>':'（无标签）')]),
            ['plain','新建散段（不加标签）']],String(i));
        const place=el('select');
        function refreshPlace(){
            const target=zones[dest.value];
            const list=target?target.order.filter(b=>!selected.has(b)):zones;
            place.replaceChildren();
            list.forEach((b,j)=>{
                const o=el('option','',target?'放在 '+id(b)+' 前 · '+cut(b.text,26):'放在第 '+(j+1)+' 区「'+b.name+'」前');
                o.value=String(j);place.append(o);
            });
            const end=el('option','',target?'本区末尾':'全文末尾');end.value=String(list.length);place.append(end);
            place.value=end.value;
        }
        dest.onchange=refreshPlace;refreshPlace();
        const ok=button('确认移动',()=>{
            const target=zones[dest.value],at=Number(place.value);
            if(target&&target!==from&&target.order.some(b=>selected.has(b))&&!confirm('目标里已有相同素材段落。要把已有的那份一起移到新位置吗？'))return;
            remember();
            from.order=from.order.filter(b=>!selected.has(b));
            if(selected.has(from.anchor))from.anchor=null;
            if(target){
                target.order=target.order.filter(b=>!selected.has(b));
                target.order.splice(at,0,...movingList);
            }else{
                const free=zone({name:'散段',tag:'',space:'blank'});free.order=movingList;
                zones.splice(at,0,free);
            }
            stack.pop();render();if(stack.length===1)resumeSync();activate(target?zones.indexOf(target):at);
        },'primary');
        push('移动 '+movingList.length+' 段',el('section','',hint('多段会按当前顺序一起移动。选「新建散段」可直接放到两个分区之间。'),
            labeled('移到哪里',dest),labeled('具体位置',place),el('div','body sample',movingList.map(b=>b.text).join('\n\n')),ok));
    }
    function adjustBody(i,actions){
        const z=zones[i],checked=new Set(),list=el('div','sourceRows');
        if(!z.order.length){actions.append(hint('还没放文字。点左边的名称，再从素材里选段。'));return;}
        const boxes=[],multi=button('移动所选',()=>relocate(i,[...checked]),'accent');
        const updateCount=()=>{multi.disabled=!checked.size;multi.textContent='移动所选（'+checked.size+'）';};
        const all=button('全选 / 取消',()=>{
            const on=checked.size!==z.order.length;
            boxes.forEach((c,j)=>{c.checked=on;if(on)checked.add(z.order[j]);else checked.delete(z.order[j]);});
            updateCount();
        });
        for(const [j,b] of z.order.entries()){
            const c=tick(false,on=>{if(on)checked.add(b);else checked.delete(b);updateCount();});boxes.push(c);
            const detail=el('div','blocktext',b.text);detail.hidden=true;
            const shift=d=>{
                remember();[z.order[j],z.order[j+d]]=[z.order[j+d],z.order[j]];
                reopen=i;activate(i);
            };
            list.append(el('div','blockline',c,el('b','badge',id(b)),button(cut(b.text,100),()=>{detail.hidden=!detail.hidden;},'snippet','展开这段'),
                j?button('↑',()=>shift(-1),'quiet','段落上移'):null,j+1<z.order.length?button('↓',()=>shift(1),'quiet','段落下移'):null,
                button('移动',()=>relocate(i,[b]))),detail);
        }
        updateCount();actions.append(row(all,multi),list);
    }
    let reopen=-1;
    function guide(){
        push('分区拼接怎么用',el('section','help',
            head('分区有什么用？'),el('p','','比如想把甲的时间、乙的故事和丙的状态拼成一条回复。分区把它们分开排，最后每区只加一对你选好的外层标签。空区会跳过。'),
            head('1　先决定要不要标签'),el('p','','只想排文字，点「不分区」。有些话想放在标签外，选中前一个区，点「＋ 散段」。要加人物日记之类的新区，点「＋ 分区」，填名字，选标签或留空。'),
            head('2　选文字放进去'),el('p','','点「＋ 添加收藏」，选好素材。点要放入的分区名，看到 ✓ 后展开素材，勾几段或整篇加入。要用另一篇的时间，就切到时间栏再选。'),
            head('3　原文已有标签怎么办？'),el('p','','直接勾选会保留原标签。只想把 <story> 换成 <content>，先选正文区，在素材里点「按标签取文字」，勾 <story>，只取里面的文字。'),
            head('4　调整和保存'),el('p','','点分区旁的「调整」，能连文字一起移动整个区，也能单独移动一段或多段。点「预览」检查全文，放入编辑器精修后记得保存。常用的排法可以存成模板。')));
    }
    function zoneList(){
        if(!sectioned)return;
        syncZone();summaryList.replaceChildren();
        const swap=(i,j)=>{remember();const current=zones[active];[zones[i],zones[j]]=[zones[j],zones[i]];activate(zones.indexOf(current));};
        for(const [i,z] of zones.entries()){
            const title=button((i===active?'✓ ':'')+z.name+' · '+z.order.length+' 段'+(z.tag?' <'+z.tag+'>':'（无标签）'),()=>{syncZone();activate(i);},i===active?'grow accent':'grow');
            const actions=el('details','zoneActions',el('summary','','调整'),row(
                button('名称和标签',()=>configure(i)),i?button('整区上移',()=>swap(i,i-1)):null,
                i<zones.length-1?button('整区下移',()=>swap(i,i+1)):null,
                zones.length>1?button('删除分区',()=>{
                    if(z.order.length&&!confirm('移除这个分区及已选段落？原素材仍在。'))return;
                    remember();const current=zones[active];zones.splice(i,1);activate(Math.max(0,zones.indexOf(current)));
                },'danger'):null));
            const populate=()=>{if(!actions.filled){actions.filled=true;adjustBody(i,actions);}};
            actions.ontoggle=()=>{if(actions.open)populate();};
            if(reopen===i){actions.open=true;populate();reopen=-1;}
            summaryList.append(row(title,actions));
        }
    }
    if(sectioned)controls.append(row(button('怎么用？',guide,'accent'),button('不分区',flatten),button('＋ 散段',addPlain),button('＋ 分区',()=>configure(-1)),button('拼接模板',templatesPage)),
        hint('分区把时间、正文等分开排，按列表顺序输出。散段放在标签外。空区会跳过。'),
        summaryList,hint('点分区名选好去处，再展开素材勾段。点「调整」移动整个区或里面的段落。'));

    const remember=()=>{
        history.push({sources:sources.slice(),zones:snap(),active});
        if(history.length>80)history.shift();
    };
    const undo=button('撤销',()=>{
        if(!history.length)return;
        ({sources,zones,active}=history.pop());activate(active);
    });
    function insert(items){
        const i=order.indexOf(anchor);
        order.splice(i<0?order.length:i,0,...items);
    }
    function add(){
        picker(items=>{
            remember();
            moving=null;
            for(const item of items){
                const s=material(item.name,item.text,name());
                if(!s.blocks.length)continue;
                sources.push(s);
                s.open=items.length===1;
            }
            for(const s of sources.slice(0,-items.length))s.open=false;
            draw();main.scrollTop=0;
        });
    }
    const finish=button('放入编辑器',()=>{
        const value=result();ensure(value.trim(),'请先选择正文。');
        stack.pop();render();if(stack.length===1)resumeSync();done({value,cursor:value.length});
    },'primary');
    const addBtn=button('＋ 添加收藏',add,'accent');
    const cancel=button('取消移动',()=>{moving=null;drawBoard();});
    function update(){
        undo.disabled=!history.length;zoneList();finish.disabled=sectioned?!zones.some(z=>z.order.length):!order.length;
        count.textContent=(sectioned?cut(zones[active].name,16)+' · ':'')+order.length+' 段';
        cancel.hidden=!moving;
        transfer.replaceChildren();
        if(sectioned&&moving)transfer.append(button('移到其他分区或散段',()=>relocate(active,[moving]),'accent'));
        status.textContent=moving?'正在移动 '+id(moving)+'，点目标段旁的「前」或「后」。':
            anchor&&order.includes(anchor)?'新选内容将插到 '+id(anchor)+' 前面。':'新选内容将加到末尾。';
        if(full.open)preview.textContent=result();
    }
    const id=b=>b.source.tag+b.no;
    separator.onchange=update;full.ontoggle=update;
    function move(b,i){
        if(!order.includes(b))return;
        remember();order=placeBlock(order,b,i);moving=drag=null;drawBoard();
    }
    function remove(b){
        remember();order=order.filter(x=>x!==b);moving=null;
        if(anchor===b)anchor=null;
        draw();
    }
    const position=choice([['end','末尾']],'end');
    position.onchange=()=>{anchor=order[Number(position.value)]||null;update();};
    function drawBoard(){
        position.replaceChildren();
        const end=el('option','','末尾');end.value='end';position.append(end);
        order.forEach((b,i)=>{const o=el('option','',id(b)+' 前 · '+cut(b.text,24));o.value=String(i);position.append(o);});
        position.value=order.includes(anchor)?String(order.indexOf(anchor)):'end';

        board.replaceChildren();
        if(!order.length)board.append(hint('展开上面的收藏，勾选段落或点「整篇加入」。'));
        order.forEach((b,i)=>{
            const handle=el('span','grip','⠿');handle.draggable=true;handle.title='拖到另一段的上方或下方';
            handle.ondragstart=e=>{drag=b;e.dataTransfer.setData('text/plain',id(b));e.dataTransfer.effectAllowed='move';};
            handle.ondragend=()=>{drag=null;};
            const line=el('div','blockline'+(moving===b?' chosen':''),handle,el('b','badge',id(b)));
            const body=button(cut(b.text,110),()=>{detail.hidden=!detail.hidden;},'snippet','展开或收起这段');
            const detail=el('div','blocktext',b.text);detail.hidden=true;
            const dest=button('移到',()=>{moving=b;drawBoard();},'quiet','选择这段，再点想放的位置');
            const before=button('前',()=>move(moving,i),'accent','放在这段前面');
            const after=button('后',()=>move(moving,i+1),'accent','放在这段后面');
            line.append(body,...(moving?(moving===b?[button('取消',()=>{moving=null;drawBoard();})]:[before,after]):
                [dest,button('×',()=>remove(b),'quiet danger','移除 '+id(b))]));
            const at=e=>e.clientY<line.getBoundingClientRect().top+line.offsetHeight/2?i:i+1;
            line.ondragover=e=>{if(drag){e.preventDefault();line.dataset.drop=at(e)===i?'before':'after';}};
            line.ondragleave=()=>{delete line.dataset.drop;};
            line.ondrop=e=>{if(drag){e.preventDefault();move(drag,at(e));}};
            board.append(line,detail);
        });update();
    }
    function draw(){
        shelf.replaceChildren();
        for(const s of sources){
            const summary=el('summary',''),rows=el('div','sourceRows'),controls=row();
            const card=el('details','sourceCard',summary,controls,rows);
            const checks=[];
            function sync(redraw=true){
                const set=new Set(order);
                summary.textContent=s.tag+' · '+cut(s.name,38)+'　'+s.blocks.filter(b=>set.has(b)).length+'/'+s.blocks.length+' 段';
                checks.forEach((c,i)=>c.checked=set.has(s.blocks[i]));
                if(redraw)drawBoard();
            }
            function fillRows(){
                if(checks.length)return;
                for(const b of s.blocks){
                    const c=tick(order.includes(b),on=>{
                        remember();moving=null;
                        if(on)insert([b]);else{order=order.filter(x=>x!==b);if(anchor===b)anchor=null;}
                        sync();
                    });
                    checks.push(c);rows.append(el('label','pick',c,el('span','',el('b','',id(b)+'　'),b.text)));
                }
            }
            card.open=!!s.open;
            if(s.open)fillRows();
            card.ontoggle=()=>{s.open=card.open;if(s.open)fillRows();};
            controls.append(button('按标签取文字',()=>takeTags(s,text=>{
                remember();moving=null;const part=material(s.name+' · 摘取',text,name());
                sources.push(part);insert(part.blocks);s.open=false;draw();tell('已加入 '+part.blocks.length+' 段，可继续调序。');
            })),button('整篇加入',()=>{
                remember();moving=null;
                if(anchor?.source===s)anchor=null;
                order=order.filter(b=>b.source!==s);insert(s.blocks);sync();card.open=s.open=false;
            },'accent','将这篇的全部段落按原顺序放到插入位置'),
            button('清空已选',()=>{remember();moving=null;order=order.filter(b=>b.source!==s);if(anchor?.source===s)anchor=null;sync();}),
            button('移除这篇',()=>{
                syncZone();
                if(sectioned&&zones.some((z,j)=>j!==active&&z.order.some(b=>b.source===s))&&!confirm('这篇也用于其他区。要从所有分区移除这篇吗？仅清空当前区请点「清空已选」。'))return;
                remember();moving=null;sources=sources.filter(x=>x!==s);
                for(const z of zones){z.order=z.order.filter(b=>b.source!==s);if(z.anchor?.source===s)z.anchor=null;}
                order=order.filter(b=>b.source!==s);
                if(anchor?.source===s)anchor=null;draw();
            },'danger'),button('收起',()=>{card.open=s.open=false;}));
            shelf.append(card);sync(false);
        }
        drawBoard();
    }
    const inspect=button('预览',()=>push('成稿预览',el('section','',hint('这里显示最终文字和标签。返回可继续调整，放入编辑器后再精修保存。'),el('div','body',result()||'还没有选段。'))));
    const transfer=el('div');
    const top=el('div','composeTop',row(addBtn,undo,inspect,finish),row(count,status,cancel),transfer);
    const orderPanel=el('details','orderPanel',el('summary','','段落顺序'),
        hint('拖动 ⠿ 排序，或点「移到」再选目标段的「前」或「后」。点短句可展开。'),board);
    orderPanel.open=true;
    const sec=el('section','composer',top,sectioned?controls:null,labeled('新选段落插到哪里',position),shelf,
        row(button('收起所有素材',()=>{for(const s of sources)s.open=false;draw();},'quiet')),
        orderPanel,labeled('新拼接处的间隔（原文相邻段保留原间隔）',separator),full);
    draw();push(sectioned?'分区拼接':'自由拼接',sec,()=>sectioned?history.length>0:order.length!==initial.length||order.some((b,i)=>initial[i]!==b));
    if(!sources.length&&!sectioned)add();
}
// 到聊天只使用原生文本输入框，不执行斜杠命令、不点击发送。
function target(texts){
    const now=current(),all=owners().sort((a,b)=>a.name.localeCompare(b.name,'zh'));
    const who=choice([['','当前聊天'],...all.map((x,i)=>[String(i),(x.kind==='group'?'群聊 · ':'角色 · ')+x.name+' / '+x.owner])],'');
    const where=el('select'),position=choice([['end','追加到末尾'],['start','插到开头'],['cursor','当前光标处']],'end');
    let available=[],seq=0;
    function loadNow(){where.replaceChildren(el('option','',now?.chat||'未打开聊天'));where.disabled=true;}
    loadNow();
    who.onchange=async()=>{
        const n=++seq;available=[];position.value='end';position.options[2].disabled=who.value!=='';
        if(!who.value)return loadNow();
        where.disabled=true;where.replaceChildren(el('option','','正在读取聊天列表…'));
        try{
            const list=await chatsFor(all[Number(who.value)]);
            if(n!==seq)return;available=list;
            where.replaceChildren(...list.map(x=>el('option','',x)));
            if(!list.length)where.append(el('option','','没有可读取的聊天'));
            where.disabled=!list.length;
        }catch(e){if(n===seq){where.replaceChildren(el('option','','读取失败'));tell(e.message,true);}}
    };
    async function apply(){
        const t=who.value?{...all[Number(who.value)],chat:available[where.selectedIndex]}:now;
        ensure(t?.chat,'请先选择一个已有聊天。');
        if(!sameChat(current(),t)&&!confirm('将切换到「'+t.name+' / '+t.chat+'」。仅填入输入框，是否继续？'))return;
        const pos=inputBox().selectionStart;
        await openTarget(t);
        const box=fill(t,texts[0],position.value,pos);
        stack=[];panel.close();resumeSync();box.focus();tell('已填入，请检查内容后自行发送。');
    }
    push('填入聊天',el('section','',hint('只填入正文，不自动发送。跨聊天时若输入框有草稿会停止。发送前请检查开头的 / 命令和宏。'),
        labeled('目标角色或群组',who),labeled('目标聊天',where),labeled('插入位置',position),el('div','body sample',texts[0]),button('确认填入',apply,'primary')));
}

async function removeGroups(arr){
    ensure(arr.length,'请先选择要删除的收藏。');
    const count=arr.reduce((a,g)=>a+g.items.length-1,0);
    if(!confirm('将 '+arr.length+' 组收藏及 '+count+' 份改编稿移入回收站？不会删除酒馆聊天。'))return;
    await commit(arr.map(g=>change(g,d=>d.deleted=Date.now())));home(true);tell('已移入回收站，可随时恢复。');
}
async function removeVersion(g,v){
    if(!confirm('将 '+label(v.n)+' 移入回收站？其他版本仍保留。'))return;
    await commit([change(g,d=>one(d,v.n).deleted=Date.now())]);home(true);tell('可从回收站恢复此版。');
}
function trash(){
    const sec=el('section','',hint('回收站不会自动清空。恢复整组后，之前单独移除的稿件仍在回收站。彻底删除无法撤销，开启同步后删除也会传到其他设备。'));
    async function act(g,v,erase){
        if(erase&&!confirm(v?'永久删除该稿？其他稿件将保留来源编号。':'永久删除整组及所有改编和附件？此操作不可撤销。'))return;
        const op=erase&&!v?{before:g}:change(g,d=>{
            if(!v)d.deleted=0;
            else if(!erase)one(d,v.n).deleted=0;
            else d.items=d.items.filter(x=>x.n!==v.n);
        });
        await commit([op]);home();trash();tell(erase?'已彻底删除。':'已恢复。');
    }
    const gone=library.filter(g=>g.deleted||g.items.some(v=>v.deleted));
    if(!gone.length)sec.append(el('article','empty','回收站是空的。'));
    for(const g of gone){
        for(const v of (g.deleted?[null]:g.items.filter(x=>x.deleted))){
            sec.append(el('article','',head(v?label(v.n)+' · '+v.title:'整组 · '+g.items[0].title),
                hint(when(v?.deleted||g.deleted)),el('p','preview',cut((v||g.items[0]).body)),
                row(button('恢复',()=>act(g,v,false),'accent'),button('彻底删除',()=>act(g,v,true),'danger'))));
        }
    }
    if(gone.length)sec.append(button('清空回收站',async()=>{
        if(!confirm('永久删除回收站内所有整组收藏、已移除的版本及关联附件？此操作不可撤销。'))return;
        await commit(gone.map(g=>g.deleted?{before:g}:change(g,d=>d.items=d.items.filter(v=>!v.deleted))));
        home();tell('回收站已清空。');
    },'danger'));
    push('回收站',sec);
}
function attachments(g){
    const node=el('section','',hint('原消息的附件只保留地址。可手动添加本机图片，整组共用，随 JSON 备份导出。不会主动访问图片网址。'));
    for(const ref of g.refs)node.append(el('article','',hint(cut(ref,220)),button('复制引用',()=>copy(ref))));
    const input=el('input');input.type='file';input.accept='image/png,image/jpeg,image/webp,image/gif';input.multiple=true;
    async function reload(edit){
        await commit([change(g,edit)]);const fresh=get(g.id);home(true);attachments(fresh);
    }
    for(const [i,file] of g.files.entries()){
        const img=el('img');img.src=file.data;img.alt=file.name;img.loading='lazy';
        node.append(el('article','',head(file.name),img,row(button('保存图片',()=>{
            const a=el('a');a.href=file.data;
            a.download='浮生录·墨迹-'+(i+1)+'.'+file.data.split('/')[1].split(';')[0];a.click();
        }),button('移除图片',async()=>{
            if(confirm('从本组永久移除此图片？此操作不会进入回收站。'))await reload(d=>d.files.splice(i,1));
        },'danger'))));
    }
    node.append(labeled('添加本地图片 · 单次合计最多 10 MB',input),button('保存所选图片',async()=>{
        const selected=[...input.files];
        ensure(selected.length&&selected.reduce((s,f)=>s+f.size,0)<=10*1024*1024,'请选择合计不超过 10 MB 的图片。');
        const files=[];
        for(const f of selected){
            ensure(/^image\/(png|jpeg|webp|gif)$/.test(f.type)&&f.size,'仅支持 PNG、JPEG、WebP、GIF。');
            const data=await new Promise((ok,no)=>{const r=new FileReader();r.onload=()=>ok(r.result);r.onerror=()=>no(r.error);r.readAsDataURL(f);});
            files.push({name:f.name,data});
        }
        await reload(d=>d.files.push(...files));tell('图片已保存。');
    },'primary'));
    push('组内附件',node);
}
function storageInfo(){
    const usage=hint('正在读取浏览器估算值…');
    async function estimate(){
        try{
            const {usage:used,quota}=await navigator.storage.estimate();
            if(!Number.isFinite(used)||!Number.isFinite(quota)||quota<=0)throw Error();
            const fmt=n=>n>=1073741824?(n/1073741824).toFixed(2)+' GB':(n/1048576).toFixed(2)+' MB';
            usage.textContent='整个酒馆网站约用了 '+fmt(used)+' / '+fmt(quota)+'（'+(100*used/quota).toFixed(1)+'%）。包含其他插件，实际能存多少还要看磁盘剩余空间。';
        }catch{usage.textContent='这个浏览器暂时无法估算网站用量，仍可导出备份。';}
    }
    estimate();
    return el('div','tools',head('还能存多少？'),usage,button('刷新用量',estimate),
        hint('浮生录·墨迹不限制条数、单篇字数或保存天数，也不会自动淘汰旧收藏。列表每页 20 条，可直接选页。'),
        hint('提示空间不足时，这次没有存好。先复制未保存的文字，导出全部 JSON 并检查文件，再清理不需要的图片或收藏、清空回收站后重试。只移入回收站不会腾出空间。不要直接清除网站数据。'));
}
function dataPage(){
    const input=el('input');input.type='file';input.accept='.json,application/json';
    const sec=el('section','',head('备份到本机'),hint('完整备份含原文、改编、备注、来源、手动添加的图片、模板和回收站。只有「导出全部 JSON」包含模板。文件为明文，请勿直接公开。分享正文请使用复制或 TXT。'),
        row(button('导出全部 JSON',()=>backup(library,true),'primary'),button('导出在用收藏',()=>backup(library.filter(g=>!g.deleted).map(g=>({...g,items:visible(g)}))))),
        head('合并导入'),hint('重复记录自动跳过。相同收藏有不同改动会保留两份。原聊天与媒体网址的内容不会恢复。'),
        input,button('检查并导入',async()=>{
            const file=input.files[0];ensure(file,'请先选择 JSON 备份。');
            const raw=await file.text(),incoming=parseBackup(raw);
            const local=templates(),merged=mergeTemplates(local,cleanTemplates(JSON.parse(raw).templates));
            const added=merged.length-local.length;
            const {result,skipped,conflicts}=planMerge(library,incoming);
            ensure(result.length||added,'没有新增内容，已跳过 '+skipped+' 组。');
            if(!confirm('准备新增 '+added+' 个模板和 '+result.length+' 组，其中 '+conflicts+' 组存在冲突，将作为另一份保留。跳过 '+skipped+' 组重复记录。继续？'))return;
            if(result.length)await commit(result.map(after=>({after})));
            if(added){
                try{await writeTemplates(merged);}catch{throw Error('收藏已合并，模板未写入。请检查浏览器存储权限或容量后重新导入。');}
            }
            query=category='';home();tell('已导入 '+added+' 个模板和 '+result.length+' 组。原先删除的内容请到回收站查看。');
        },'accent'),head('本地数据'),hint('当前酒馆账户 · '+handle+'。数据按浏览器、网站地址和酒馆账号区分。清理网站数据或使用隐私窗口可能导致收藏丢失。'));
    if(navigator.storage?.persist)sec.append(button('申请浏览器持久存储',async()=>{
        tell(await navigator.storage.persist()?'浏览器已允许此站点持久存储。仍请定期导出备份。':'浏览器未授予持久存储。请定期备份。');
    }));
    sec.append(storageInfo(),head('找回或彻底删除'),hint('找回时请用原浏览器的同一用户资料、原酒馆网址（包括端口）和原账号，重装后打开收藏夹。换过环境就在上面导入 JSON。'),
        hint('要彻底清掉本账号的浮生录·墨迹数据，先把全部收藏移入回收站，再到「回收站」点「清空回收站」，并在这里删除全部模板。开启同步后删除也会同步。暂停或离线设备仍可能保留副本。不会删除聊天和已下载的备份。'),
        button('删除全部个人模板',async()=>{
            ensure(templates().length,'还没有个人模板。');
            if(confirm('删除全部个人模板？同步开启后，其他设备也会删除这些模板。')){await writeTemplates([]);tell('个人模板已删除。');}
        },'danger'),button('将全部收藏移入回收站',()=>removeGroups(library.filter(g=>!g.deleted)),'danger'));
    push('备份与导入',sec);
}
function help(){
    const sec=el('section','help',head('浮生录·墨迹 v1.2.1'),hint('作者 · 钟意'),head('电脑和手机怎么同步？'),hint('先在两端导出全部 JSON，再分别在首页开启同步。保存后自动上传，空闲时约 30 秒检查一次。编辑时暂缓接收，回列表后可点立即同步。只使用本酒馆的文件接口。冲突时分开保留。暂停不会移除服务器副本。'));
    sec.append(head('常用收藏怎么放在前面？'),el('p','','点标题左边的「置顶」，再点「已置顶」取消。置顶按整组保存，数量不限，新置顶的排在前面。可切换全部、置顶、未置顶。点「复制」直接复制原稿，展开后可选改编稿。'),
        head('怎么翻页？'),el('p','','每页 20 条，上下均可翻页或选页。多选可跨页，「全选筛选结果」包含当前筛选的所有页。向下滚动后点「↑ 回顶」。'),
        head('怎么复用分区？'),el('p','','进入「分区拼接」，调整好分区后点「拼接模板」，输入名称并保存。下次在同一处点「使用」。模板只存分区名、顺序、标签和间隔。套用会清空已选段落，保留素材，可撤销。'));
    for(const [title,body] of [
    [
        "收藏原文去了哪里？",
        "点消息旁的 ☆，浮生录·墨迹会在这个浏览器里存下当时的全文。改路线、删聊天后，点收藏标题仍能读。「跳回原聊天」才需要原记录。消息里的图片只记地址，重要图片请在「组内附件」手动添加。"
    ],
    [
        "删了插件，为什么收藏还在？",
        "插件文件夹里只有程序。收藏和个人模板留在浏览器里，已同步的数据在酒馆账号下也有一份。用原来的浏览器用户资料、酒馆网址和账号重装就能再看到。找不到时先检查这三项和回收站。"
    ],
    [
        "换电脑或清理浏览器前",
        "在「备份与导入」点「导出全部 JSON」。换环境后选这个文件，点「检查并导入」。清除网站数据、退出无痕窗口或浏览器回收空间都可能让本地数据消失。没有备份就不能保证找回。"
    ],
    [
        "不想保留了？",
        "列表删除会先移到回收站。彻底删除请去「回收站」。想全部删掉，先到「备份与导入」把全部收藏移入回收站并删除个人模板，再清空回收站。已卸载可先重装。下载的文件需自己另删。"
    ],
    [
        "选哪种拼接？",
        "只想排几段就用「自由拼接」。想把时间、正文、状态栏等分别组合，就用「分区拼接」。分区可以随便取名、调序，加标签或不加都行。按标签取文字在本机完成，不用 API。"
    ],
    [
        "保存和复用",
        "「整理」改标题和备注等资料。「改编」保留原稿，可存为新版本或独立收藏。拼好放入编辑器后还能改，记得保存。复制、导出 TXT 或 Markdown 只带正文。「填入聊天」只放进输入框，不会自动发送。"
    ]
])sec.append(head(title),el('p','',body));
    sec.append(head('能存多久、多少篇？'),hint('插件没有设保存期限、字数或条数上限。空间不足不会自动覆盖旧收藏。到「备份与导入」查看用量和处理方法。'));
    push('浮生录·墨迹 · 使用说明',sec);
}
// 直接星标是常用入口；魔杖和扩展设置都能打开收藏夹。
function init(){
    const open=()=>run(start);
    const wand=$('#extensionsMenu');
    if(ctx().actions?.register&&wand){
        ctx().actions.register('fushilu:open',{place:'wand',icon:'fa-bookmark',label:'浮生录·墨迹 · 消息收藏夹',run:open});
    }else if(wand){
        const b=el('div','list-group-item flex-container flexGap5 interactable',el('i','fa-solid fa-bookmark'),'浮生录·墨迹 · 消息收藏夹');
        b.onclick=open;wand.append(b);
    }
    const settings=$('#extensions_settings2')||$('#extensions_settings');
    if(settings)settings.append(button('浮生录·墨迹 v1.2.1 · 钟意 · 打开消息收藏夹',start,'menu_button fushilu-open'));
    function mark(m){
        const box=m.querySelector('.mes_buttons');
        if(!box||box.querySelector('.fushilu-star'))return;
        const star=el('div','mes_button fushilu-star fa-regular fa-star');
        star.title='浮生录·墨迹 · 收藏当前这版全文';star.setAttribute('aria-label',star.title);
        star.tabIndex=0;star.setAttribute('role','button');
        box.prepend(star);
    }
    const chat=$('#chat');
    if(!chat)return;
    chat.querySelectorAll('.mes[mesid]').forEach(mark);
    new MutationObserver(records=>{
        for(const r of records)for(const node of r.addedNodes){
            if(node.nodeType!==1)continue;
            if(node.matches('.mes[mesid]'))mark(node);
            else if(node.matches('.mes_buttons,.mes_block,.ch_name')){const m=node.closest('.mes[mesid]');if(m)mark(m);}
            else if(node.querySelector('.mes[mesid]'))node.querySelectorAll('.mes[mesid]').forEach(mark);
        }
    }).observe(chat,{subtree:true,childList:true});
    function capture(e){
        const star=e.target.closest?.('.fushilu-star');
        if(!star||e.type==='keydown'&&!['Enter',' '].includes(e.key))return;
        const m=star.closest('.mes[mesid]');if(!m||!star.parentElement.matches('.mes_buttons'))return;
        e.preventDefault();e.stopPropagation();
        run(()=>saveMessage(Number(m.getAttribute('mesid'))));
    }
    let timer;
    const schedule=()=>{clearTimeout(timer);timer=setTimeout(syncStars,100);};
    const {eventSource,eventTypes}=ctx();
    for(const name of ['CHAT_CHANGED','MESSAGE_SWIPED','MESSAGE_UPDATED','MESSAGE_DELETED','MORE_MESSAGES_LOADED','GENERATION_ENDED','CHARACTER_MESSAGE_RENDERED','USER_MESSAGE_RENDERED']){
        if(eventTypes?.[name])eventSource?.on(eventTypes[name],schedule);
    }
    // 仅在酒馆加载完用户信息后预读；实际保存和打开时始终重新读取。
    if(document.readyState==='complete')refresh().catch(()=>{});
    if(eventTypes?.APP_READY)eventSource?.on(eventTypes.APP_READY,()=>{if(!busy)refresh().catch(()=>{});});
    chat.addEventListener('click',capture);chat.addEventListener('keydown',capture);
}
init();

