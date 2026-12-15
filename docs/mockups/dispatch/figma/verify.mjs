import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
const code=readFileSync(new URL('./code.js',import.meta.url),'utf8');
const manifest=JSON.parse(readFileSync(new URL('./manifest.template.json',import.meta.url),'utf8'));
assert.deepEqual(manifest.networkAccess,{allowedDomains:['none']});
assert.equal(manifest.documentAccess,'dynamic-page');
assert.equal(manifest.main,'code.js');

async function execute({fail=false,fontFallback=false}={}){
  let count=0;
  const pages=[];
  class Node {
    constructor(type){
      this.type=type;this.id='t:'+count++;this.name='';this.children=[];this.x=0;this.y=0;
      this.width=1; this._height=1; this.reactions=[];
    }
    appendChild(n){
      if(n.parent) n.parent.children.splice(n.parent.children.indexOf(n),1);
      this.children.push(n);n.parent=this;
    }
    resize(w,h){assert.ok(w>0&&h>0); this.width=w;this._height=h;}
    get height(){
      if(this.type!=='TEXT'||this.textAutoResize!=='HEIGHT')return this._height;
      const char=(this.fontName?.family==='Georgia'?.53:.52)*(this.fontSize||12);
      const capacity=Math.max(1,Math.floor(this.width/char));
      return this.characters.split('\n').reduce((sum,line)=>sum+Math.max(1,Math.ceil(line.length/capacity)),0)*this.lineHeight.value;
    }
    async setReactionsAsync(reactions){
      if(fail)throw Error('injected reaction error');
      this.reactions=reactions;
    }
    remove(){pages.splice(pages.indexOf(this),1);}
  }
  const initial=new Node('PAGE');pages.push(initial);
  let message; let close;
  const closed=new Promise(resolve=>{close=resolve;});
  const figma={
    currentPage:initial,
    async loadFontAsync(value){if(fontFallback&&value.family==='Georgia')throw Error('missing');},
    createPage(){const node=new Node('PAGE');pages.push(node);return node;},
    async setCurrentPageAsync(node){this.currentPage=node;},
    createFrame(){return new Node('FRAME');}, createText(){return new Node('TEXT');},
    viewport:{scrollAndZoomIntoView(nodes){assert.equal(nodes.length,2);}},
    closePlugin(text){message=text;close();}
  };
  vm.runInNewContext(code,{figma});
  await closed;
  return {figma,initial,pages,message};
}
const flatten = node => [node,...node.children.flatMap(flatten)];
const r=await execute();
assert.match(r.message,/^Karera Dispatch created:/);
const p=r.figma.currentPage;
assert.equal(p.children.length,32);
assert.equal(p.flowStartingPoints.length,4);
assert.equal(r.pages.length,2);
let moving=0,instant=0,auto=0,live=0;
const ids=new Map(p.children.map(n=>[n.id,n]));
for(const screen of p.children){
  const nodes=flatten(screen);
  assert.equal(nodes.filter(n=>n.name==='Navigation spine').length,1);
  assert.equal(nodes.filter(n=>n.name==='Work surface').length,1);
  for(const node of nodes){
    if(node!==screen){
      const coords=[(node.parent.layoutMode==='HORIZONTAL'?0:node.x)+node.width,node.y+node.height];
      assert.ok(coords[0]<=node.parent.width+.1&&coords[1]<=node.parent.height+.1, 'Out of frame bounds: '+screen.name+' / '+node.name+' '+JSON.stringify(coords)+' parent '+node.parent.name+' '+node.parent.width+'x'+node.parent.height);
    }
    if(node.type==='TEXT')live++;
    if(node.layoutMode==='HORIZONTAL')auto++;
    for(const reaction of node.reactions){
      assert.equal(reaction.trigger.type,'ON_CLICK');
      assert.equal(reaction.actions.length,1);
      const a=reaction.actions[0];
      const destination=ids.get(a.destinationId);
      assert.ok(destination);
      assert.equal(destination.y,screen.y,'Must stay within one flow');
      assert.equal(a.navigation,'NAVIGATE');
      if(screen.name.startsWith('Instant')){
        assert.equal(a.transition,null);instant++;
      }else{
        assert.equal(a.transition.type,'SMART_ANIMATE');
        assert.ok(a.transition.duration>=.16&&a.transition.duration<=.28);moving++;
      }
    }
  }
}
assert.equal(moving,instant);
assert.ok(moving===28&&live>=600&&auto===56);
for(const flow of p.flowStartingPoints){
  const reached=new Set();
  const open=[ids.get(flow.nodeId)];
  while(open.length){
    const current=open.pop();if(reached.has(current))continue;
    reached.add(current);
    for(const {reactions} of flatten(current))for(const {actions} of reactions)for(const a of actions)open.push(ids.get(a.destinationId));
  }
  assert.equal(reached.size,8,'All eight states must be reachable');
  const labels=Array.from(reached).flatMap(flatten).flatMap(n=>n.characters||[]);
  for(const label of ['No email sent · No application submitted','Confirmed here · Yes','Confirmed here · No','Data Engineer, Product Analytics']){
    assert.ok(labels.includes(label),'Missing '+label);
  }
}
const f=await execute({fontFallback:true});
assert.match(f.message,/^Karera Dispatch created:/);
assert.ok(flatten(f.figma.currentPage).filter(n=>n.type==='TEXT').every(n=>n.fontName.family==='Inter'));
const e=await execute({fail:true});
assert.match(e.message,/injected reaction error/);
assert.equal(e.figma.currentPage,e.initial);
assert.equal(e.pages.length,1);
console.log('32 editable frames; 4 complete flows; %d Smart Animate + %d instant links; %d live text nodes, %d auto layout buttons. Bounds, font fallback and rollback pass.', moving,instant,live,auto);
