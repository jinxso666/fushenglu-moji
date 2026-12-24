// 仅在 Node 里手动运行，不会被扩展入口加载。无需安装第三方包。
import assert from 'node:assert/strict';
import {makeGroup, appendVersion, pack, parseBackup, planMerge, matches} from '../core.js';
import {locate, sameChat, snapshot, fill} from '../bridge.js';
const test=(s,f)=>{f();console.log('✓ '+s);};
const source={kind:'char',owner:'demo.png',chat:'江上',name:'同舟',speaker:'客人',date:'102',user:false,index:7,swipe:0};
const raw='<content>月下</content>\n**一盏灯**  \n';
const g=makeGroup(raw,source);
const meta={title:'重逢',note:'对白',tags:'月亮、船',category:'剧情'};
const round=arr=>parseBackup(JSON.stringify(pack(arr)));
const msg={mes:raw,send_date:102,is_user:false,name:'客人'};
test('原始标签、空行与尾部空格逐字保留',()=>assert.equal(round([g])[0].items[0].body,raw));
test('从 V1 分别产生 V2、V3，所有版本平级',()=>{
    for(const base of [0,1,1])appendVersion(g,base,'新文本 '+g.last,meta);
    assert.deepEqual(g.items.map(x=>x.base),[null,0,1,1]);
    assert.equal(g.items[0].body,raw);
});
test('彻底删除中间稿后，后续稿件可以单独恢复',()=>{
    g.items.splice(1,1);
    assert.equal(round([g])[0].items[1].body,'新文本 1');
});
test('移除最新稿后不重用已删除的版本号',()=>{
    g.items.pop();assert.equal(appendVersion(g,0,'番外',meta),4);
});
test('跨多个字段搜索和按分类过滤',()=>{
    assert(matches(g.items[1],'重逢 对白 江上','剧情',source));
    assert(!matches(g.items[1],'重逢','人物',source));
});
test('本机图片和原始附件引用随整组导出',()=>{
    g.refs=['/user/images/demo.png'];g.files=[{name:'示意.png',data:'data:image/png;base64,AAAA'}];
    const copy=round([g])[0];assert.deepEqual(copy.files,g.files);assert.deepEqual(copy.refs,g.refs);
});
test('重复导入跳过，冲突另存，旧稿不被覆盖',()=>{
    assert.equal(planMerge([g],round([g])).skipped,1);
    const [other]=round([g]);other.items[0].note='整理';
    const p=planMerge([g],[other]);assert.equal(p.conflicts,1);
    assert.notEqual(p.result[0].id,g.id);assert.equal(g.items[0].note,'');
    assert.equal(planMerge([g,...p.result],[other]).skipped,1);
});
test('拒绝错误格式、非法附件和重复组 ID',()=>{
    assert.throws(()=>parseBackup('[]'));assert.throws(()=>round([g,g]));
    const bad=structuredClone(g);bad.files[0].data='data:text/html,test';assert.throws(()=>round([bad]));
});
test('单聊与群聊同名也不能误配',()=>assert(!sameChat(source,{...source,kind:'group'})));
test('删除前面的楼层后按时间和正文找回',()=>assert.equal(locate([msg],source,raw).i,0));
test('重名同文且时间不同不会误跳，模糊匹配停止',()=>{
    assert.throws(()=>locate([{...msg,send_date:106}],source,raw));
    assert.throws(()=>locate([msg,msg],source,raw));
    assert.throws(()=>locate([],source,raw));
});
test('另一候选回复可定位，当前正文不会被更换',()=>{
    const m={...msg,mes:'另一版',send_date:107,swipes:[raw,'另一版'],swipe_info:[{send_date:102},{send_date:107}]};
    assert.equal(locate([m],source,raw).alt,0);assert.equal(m.mes,'另一版');
});
test('只读取消息正文，不把独立推理区写入收藏',()=>{
    globalThis.window={SillyTavern:{getContext:()=>({characters:[{avatar:source.owner,name:source.name,chat:source.chat}],characterId:0,chatId:source.chat,chat:[{...msg,extra:{reasoning:'private'}}]})}};
    const item=snapshot(0);assert.equal(item.body,raw);assert(!JSON.stringify(item).includes('private'));
});
test('输入框按光标插入，保留原内容，只触发 input',()=>{
    const events=[];
    const box={value:'左右',setRangeText(s,i,j){this.value=this.value.slice(0,i)+s+this.value.slice(j);},dispatchEvent(e){events.push(e.type);}};
    globalThis.document={querySelector:()=>box};
    fill(source,'中','cursor',1);assert.equal(box.value,'左中右');assert.deepEqual(events,['input']);
    assert.throws(()=>fill({...source,chat:'不相干的记录'},'内容','end',0));
});
console.log('浮生录·墨迹逻辑测试通过。');
test('旧备份默认未置顶，置顶可往返导入并校验时间',()=>{
    const old=makeGroup('旧收藏');
    assert.ok(!round([old])[0].pinnedAt);
    const pinned={...old,pinnedAt:Date.now()};
    assert.equal(round([pinned])[0].pinnedAt,pinned.pinnedAt);
    assert.equal(planMerge([pinned],round([pinned])).skipped,1);
    assert.throws(()=>round([{...old,pinnedAt:-1}]));
});
