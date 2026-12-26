import {ensure,composeBlocks} from './core.js';
export const defaults=[['时间栏','timebar'],['正文','content'],['状态栏','status'],['剧情选项','options'],['总结','summary']].map(([name,tag])=>({name,tag,space:'blank'}));
export const spaces={blank:'\n\n',line:'\n',none:'',rule:'\n\n---\n\n'};
export const validTag=t=>typeof t==='string'&&(!t||/^[\p{L}_][\p{L}\p{N}_.:-]*$/u.test(t));
export function scan(text){
    const stack=[],pairs=[];
    const re=/<!--[\s\S]*?-->|\x60\x60\x60[\s\S]*?\x60\x60\x60|\x60[^\n\x60]*\x60|<(\/?)([\p{L}_][\p{L}\p{N}_.:-]*)(?:\s+(?:[^<>"']|"[^"]*"|'[^']*')*)?>/gu;
    for(const m of text.matchAll(re)){
        if(!m[2]||/\/\s*>$/.test(m[0]))continue;
        const tag=m[2],start=m.index,end=start+m[0].length;
        if(!m[1])stack.push({tag,start,end});
        else{
            const i=stack.findLastIndex(x=>x.tag===tag);
            if(i<0)continue;
            const open=stack[i];stack.length=i;
            pairs.push({tag,start:open.start,inner:open.end,close:start,end});
        }
    }
    return pairs.sort((a,b)=>a.start-b.start);
}
export function extract(text,pairs,selected,mode){
    if(!selected.length)return text;
    if(mode==='inside')return selected.map(p=>text.slice(p.inner,p.close)).join('\n\n');
    const ranges=mode==='exclude'?selected.map(p=>[p.start,p.end]):selected.flatMap(p=>[[p.start,p.inner],[p.close,p.end]]);
    let out='',at=0;
    for(const [a,b] of ranges.sort((x,y)=>x[0]-y[0])){
        if(a>at)out+=text.slice(at,a);
        at=Math.max(at,b);
    }
    return out+text.slice(at);
}
export function renderSections(zones){
    return zones.map(z=>{
        const text=composeBlocks(z.order,spaces[z.space]);
        if(!text.trim())return '';
        return z.tag?'<'+z.tag+'>\n'+text+'\n</'+z.tag+'>':text;
    }).filter(Boolean).join('\n\n');
}
export function cleanTemplates(items=[]){
    ensure(Array.isArray(items),'模板列表格式错误。');
    return items.map(t=>{
        ensure(typeof t?.name==='string'&&t.name.trim()&&Array.isArray(t.zones)&&t.zones.length,'模板缺少名称或分区。');
        return {name:t.name,zones:t.zones.map(z=>{
            ensure(typeof z?.name==='string'&&z.name.trim()&&validTag(z.tag)&&typeof z.space==='string'&&Object.hasOwn(spaces,z.space),'分区名称、标签或间隔无效。');
            return {name:z.name,tag:z.tag,space:z.space};
        })};
    });
}
export function mergeTemplates(local,other){
    const merged=local.slice();
    for(const t of other){
        if(merged.some(x=>JSON.stringify(x.zones)===JSON.stringify(t.zones)&&(x.name===t.name||x.name.startsWith(t.name+' ('))))continue;
        let name=t.name,i=2;
        while(merged.some(x=>x.name===name))name=t.name+' ('+(i++)+')';
        merged.push({...t,name});
    }
    return merged;
}

