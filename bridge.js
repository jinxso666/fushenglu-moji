// 酒馆接口集中在这里。所有聊天切换都从当前账号的聊天清单取名，
// 不把导入文件中的文字直接当作命令、URL 或待创建的聊天名。
import {ensure} from './core.js';
export const ctx=()=>window.SillyTavern.getContext();
const main=()=>import('../../../../script.js');
const groups=()=>import('../../../group-chats.js');
export async function account(){
    const u=await import('../../../user.js');
    const handle=u.getCurrentUserHandle?.() || u.currentUser?.handle;
    ensure(handle,'无法识别酒馆账户。请更新酒馆并刷新，避免账号混用。');
    return handle;
}
export function owners(c=ctx()){
    const people=Object.entries(c.characters||{}).filter(([,v])=>v?.avatar).map(([id,v])=>({
        kind:'char',owner:String(v.avatar),id,name:String(v.name||v.avatar)
    }));
    const teams=(c.groups||[]).map(v=>({kind:'group',owner:String(v.id),id:v.id,name:String(v.name||v.id)}));
    return [...people,...teams];
}
export function current(c=ctx()){
    const group=c.groupId!=null && c.groupId!=='';
    const obj=group?c.groups.find(x=>String(x.id)===String(c.groupId)):c.characters?.[c.characterId];
    const chat=c.getCurrentChatId?.()??c.chatId;
    if(!obj || !chat || !(group||obj.avatar)) return null;
    return {kind:group?'group':'char',owner:String(group?obj.id:obj.avatar),name:String(obj.name||''),chat:String(chat)};
}
export const sameOwner=(a,b)=>!!a&&!!b&&a.kind===b.kind&&a.owner===b.owner;
export const sameChat=(a,b)=>sameOwner(a,b)&&a.chat===b.chat;
export function snapshot(index){
    const c=ctx(),m=c.chat[index],where=current(c);
    ensure(m&&typeof m.mes==='string','无法读取这条消息，请刷新后重试。');
    ensure(!(c.isGenerating?.() && index===c.chat.length-1),'这条回复可能还没写完，请等生成结束。');
    const source=where?{...where,index,date:String(m.send_date??''),speaker:String(m.name??''),user:!!m.is_user,
        swipe:Number.isSafeInteger(m.swipe_id)&&m.swipe_id>=0?m.swipe_id:0}:null;
    const extra=m.extra||{};
    const refs=[extra.image,extra.file?.url,...[extra.media,extra.files].flatMap(arr=>Array.isArray(arr)?arr.map(x=>x?.url):[])]
        .filter(x=>typeof x==='string'&&x);
    ensure(m.mes.length||refs.length,'空消息没有可收藏的内容。');
    return {source,body:m.mes,refs:[...new Set(refs)]};
}
export async function chatsFor(o){
    const c=ctx(), live=owners(c).find(p=>sameOwner(o,p));
    ensure(live,'未找到原角色或群组，可能已改名或删除。收藏副本仍在。');
    if(live.kind==='group'){
        const g=c.groups.find(x=>x.id===live.id);
        return (g?.chats||[]).map(String);
    }
    const {getPastCharacterChats}=await main();
    ensure(getPastCharacterChats,'此版本无法列出聊天，请先手动打开目标聊天。');
    const list=await getPastCharacterChats(live.id);
    return list.map(row=>row.file_name?.replace(/\.jsonl$/i,'')).filter(Boolean);
}
export function inputBox(){
    const box=document.querySelector('#send_textarea');
    ensure(box,'找不到酒馆输入框，请先打开聊天。');
    return box;
}
export async function openTarget(t){
    const now=current();
    if(sameChat(now,t)) return;
    const check=()=>{
        ensure(!ctx().isGenerating?.(),'生成中，请结束后再切换聊天。');
        ensure(!document.querySelector('#chat .edit_textarea'),'请先结束楼层编辑。');
        ensure(!document.querySelector('#send_textarea')?.value,'当前输入框有草稿。请先自行保存或清空，再切换聊天。');
    };
    check();
    ensure((await chatsFor(t)).includes(t.chat),'未找到来源聊天，可能已改名、删除或暂时无法读取。收藏内容仍在。');
    check();
    const o=owners().find(p=>sameOwner(t,p));
    ensure(o,'未找到目标角色。');
    if(o.kind==='group'){
        if(!sameOwner(current(),o)) await (await groups()).openGroupById(o.id);
        ensure(sameOwner(current(),o),'未能切换到群聊，请手动打开后重试。');
        if(!sameChat(current(),t)) {check();await ctx().openGroupChat(o.id,t.chat);}
    }else{
        if(!sameOwner(current(),o)) await ctx().selectCharacterById(o.id,{switchMenu:false});
        ensure(sameOwner(current(),o),'未能切换到目标角色，请稍后重试。');
        if(!sameChat(current(),t)) {check();await ctx().openCharacterChat(t.chat);}
    }
    ensure(sameChat(current(),t),'未能打开指定聊天，请确认酒馆已经完成加载。');
}
// 楼层序号会随删楼而改变。先比时间与正文，再考虑唯一匹配。
// 不代替用户切换 Swipe，也不向聊天记录写入追踪标记。
export function locate(chat,s,body){
    const hits=[];
    for(const [i,m] of chat.entries()){
        if(!m||!!m.is_user!==s.user) continue;
        const visible=m.mes===body;
        const alts=Array.isArray(m.swipes)?m.swipes:[];
        const alt=alts.findIndex((text,j)=>text===body && (s.date&&m.swipe_info?.[j]?.send_date!=null?String(m.swipe_info[j].send_date)===s.date:j===s.swipe));
        const date=!!s.date&&String(m.send_date??'')===s.date;
        const speaker=String(m.name??'')===s.speaker;
        const strong=date&&visible;
        const score=strong?5:alt>=0&&s.date&&(date||m.swipe_info?.[alt]?.send_date!=null)?4:date&&speaker?3:visible&&speaker?2:alt>=0&&speaker?1:0;
        if(score) hits.push({i,score,visible,alt});
    }
    hits.sort((a,b)=>b.score-a.score);
    const h=hits[0];
    ensure(h && h.score!==hits[1]?.score,'无法唯一识别原楼层，可能已删改。请按来源信息手动查找，收藏副本仍在。');
    ensure(h.score>=4 || !s.date || h.score===3,'发现相同文字，但时间与收藏记录不符，已停止定位。');
    return {...h,notice:h.visible?'':h.alt>=0?'收藏的是候选回复 '+(h.alt+1)+'，当前楼层显示另一版。':'楼层时间相同，当前正文已变化，请核对。'};
}
export async function reveal(s,body){
    await openTarget(s);
    let hit=locate(ctx().chat,s,body);
    const find=()=>document.querySelector('#chat .mes[mesid="'+hit.i+'"]');
    if(!find()){
        const {showMoreMessages}=await main();
        const first=()=>Number(document.querySelector('#chat .mes[mesid]')?.getAttribute('mesid')??ctx().chat.length);
        while(!find()&&first()>hit.i){
            ensure(sameChat(current(),s)&&showMoreMessages,'请手动加载更多历史记录。');
            const before=first();
            await showMoreMessages(Math.min(200,before-hit.i));
            await new Promise(resolve=>requestAnimationFrame(resolve));
            if(!sameChat(current(),s)||first()>=before)break;
        }
    }
    ensure(sameChat(current(),s),'聊天已切换，停止定位。');
    hit=locate(ctx().chat,s,body);
    const node=find();
    ensure(node,'找到了第 '+hit.i+' 楼，但酒馆尚未显示这一楼。请先加载历史消息。');
    return {node,notice:hit.notice};
}
export function fill(t,value,mode,position){
    ensure(sameChat(current(),t),'目标聊天已变化，没有写入。');
    const box=inputBox();
    ensure(!box.disabled&&!box.readOnly&&!ctx().isGenerating?.(),'输入框暂时不可用。');
    const n=mode==='start'?0:mode==='cursor'?Math.min(position,box.value.length):box.value.length;
    const left=box.value.slice(0,n),right=box.value.slice(n);
    const add=(left&&mode==='end'?'\n\n':'')+value+(right&&mode==='start'?'\n\n':'');
    box.setRangeText(add,n,n,'end');
    box.dispatchEvent(new Event('input',{bubbles:true}));
    return box;
}

