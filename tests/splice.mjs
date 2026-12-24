import assert from 'node:assert/strict';
import {paragraphs,excerpt,spliceText} from '../core.js';
const a='A1\n\nA2\nA3',b='B1\nB2',sep='\n\n';
const part=(...ids)=>excerpt({text:a,lines:paragraphs(a),selected:new Set(ids)});
assert.equal(part(2,1),'A2\nA3');
assert.equal(part(0),'A1');
assert.equal(part(0,2),'A1\n\nA3');
assert.equal(spliceText(b,2,part(2,1),sep).value,'B1\n\nA2\nA3\n\nB2');
assert.equal(spliceText(b,0,a,sep).value,a+sep+b);
assert.equal(spliceText(b,b.length,a,sep).value,b+sep+a);
assert.equal(spliceText(a,2,'B1',sep).value,'A1\n\nB1\n\nA2\nA3');
assert.equal(spliceText(b,1,'X','').value,'BX1\nB2');
console.log('拼接测试通过');
import {material,composeBlocks,placeBlock} from '../core.js';
const A=material('甲',a,'A'),B=material('乙','B1\nB2\nB3\nB4','B');
const input=[...A.blocks.slice(0,2),...B.blocks.slice(2)];
function permute(todo,order=[]){
    if(!todo.length){
        let actual=input;
        order.forEach((b,i)=>{actual=placeBlock(actual,b,i);});
        assert.deepEqual(actual.map(x=>x.text),order.map(x=>x.text));
        assert.equal(composeBlocks(actual,sep).split(/\n+/).join(' '),order.map(x=>x.text).join(' '));
        return;
    }
    for(const x of todo)permute(todo.filter(y=>y!==x),[...order,x]);
}
permute(input);
assert.equal(composeBlocks(A.blocks,sep),a);
const sentence=material('底稿','风吹过','底',1);
assert.equal(composeBlocks([sentence.blocks[0],input[2],sentence.blocks[1]],''),'风B3吹过');
assert.equal(composeBlocks([A.blocks[1],B.blocks[2],A.blocks[0]],'\n'),'A2\nB3\nA1');
console.log('四段全部 24 种顺序、整篇保留、句中插入通过');
