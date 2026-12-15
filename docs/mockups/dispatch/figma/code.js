// @ts-check
'use strict';

const C = { paper:'#f6f3eb', card:'#fffcf5', ink:'#151f28', slate:'#495750', rule:'#d9d1c3',
  copper:'#a74629', tint:'#f6e6dc', white:'#fffdf7', soft:'#aeb9b5', high:'#ffac8d', green:'#346248' };
const DEMO = 'Data Engineer, Product Analytics';
const COMPANY = 'Northline Systems';
const stages = ['login','find','selected','review','confirmedYes','confirmedNo','draft','receipt'];
const stageNames = ['Sign in','Find · results','Find · exact posting','Review · question','Review · yes confirmed','Review · no confirmed','Approve · draft','Approve · receipt'];
const sans = { family:'Inter', style:'Regular' };
const bold = { family:'Inter', style:'Bold' };
let serif = { family:'Georgia', style:'Regular' };

/** @param {string} hex @returns {SolidPaint[]} */
const solid = hex => [{type:'SOLID',color:{r:parseInt(hex.slice(1,3),16)/255,g:parseInt(hex.slice(3,5),16)/255,b:parseInt(hex.slice(5,7),16)/255}}];
/** @param {FrameNode|PageNode} p @param {string} name @param {number} x @param {number} y @param {number} w @param {number} h @param {string|null} color */
function box(p,name,x,y,w,h,color) {
  const n=figma.createFrame(); p.appendChild(n); n.name=name; n.resize(w,h); n.x=x; n.y=y; n.fills=color?solid(color):[]; n.clipsContent=false; return n;
}
/** @param {FrameNode} p @param {string} name @param {string} value @param {number} x @param {number} y @param {number} w @param {number} size @param {string} color @param {FontName} [font] */
function text(p,name,value,x,y,w,size,color,font=sans) {
  const n=figma.createText(); p.appendChild(n); n.name=name;
  n.fontName=font; n.fontSize=size; n.lineHeight={unit:'PIXELS',value:Math.ceil(size*1.24)};
  n.characters=value; n.fills=solid(color);
  n.textAutoResize='HEIGHT'; n.resize(w,Math.max(1,n.height)); n.x=x;n.y=y;return n;
}
/** @param {FrameNode} p @param {string} n @param {number} x @param {number} y @param {number} w */
const rule=(p,n,x,y,w)=>box(p,n,x,y,w,1,C.rule);
/** @param {FrameNode} p @param {string} n @param {string} value @param {number} x @param {number} y @param {number} w */
const cap=(p,n,value,x,y,w)=>text(p,n,value,x,y,w,10,C.copper,bold);

/** @typedef {{node: FrameNode, to: string, seconds: number}} Link */
/** @param {FrameNode} p @param {Link[]} links @param {string} n @param {string} label @param {number} x @param {number} y @param {number} w @param {string} to @param {boolean} [primary] @param {number} [seconds] */
function btn(p,links,n,label,x,y,w,to,primary=true,seconds=.22) {
  const b=box(p,n,x,y,w,44,primary?C.copper:C.card);
  b.cornerRadius=3;
  if(!primary){b.strokes=solid(C.rule);b.strokeWeight=1;b.strokeAlign='INSIDE';}
  b.layoutMode='HORIZONTAL'; b.primaryAxisSizingMode='FIXED';b.counterAxisSizingMode='FIXED';
  b.primaryAxisAlignItems='CENTER';b.counterAxisAlignItems='CENTER';b.resize(w,44);
  const labelNode=text(b,'Label',label,0,0,w-12,12,primary?C.white:C.ink,bold);labelNode.textAlignHorizontal='CENTER';
  links.push({node:b,to,seconds});return b;
}

/** @param {FrameNode} frame @param {number} step @param {boolean} mobile */
function shell(frame,step,mobile) {
  const w=mobile?390:220, height=mobile?115:frame.height;
  const rail=box(frame,'Navigation spine',0,0,w,height,C.ink);
  box(rail,'Copper brand rule',mobile?18:25,mobile?24:36,4,25,C.high);
  text(rail,'Wordmark','Karera',mobile?31:41,mobile?18:27,150,31,C.white,serif);
  text(rail,'Edition','DISPATCH / 001',mobile?255:26,mobile?31:80,130,10,C.soft,bold);
  const names=['Find','Review','Approve'];
  names.forEach((item,i)=>{
    const posX=mobile?20+i*121:25, y=mobile?79:192+i*58;
    box(rail,'Step indicator '+i,posX-5,y-6,mobile?110:179,35,i===step?'#293740':null);
    text(rail,'Step '+i,String(i+1).padStart(2,'0'),posX+4,y+4,25,10,i===step?C.high:C.soft,bold);
    text(rail,'Step name '+i,item,posX+31,y+2,mobile?75:130,13,i===step?C.white:C.soft,bold);
  });
  if(!mobile){
    box(rail,'Rail divider',25,height-117,167,1,'#3a4750');
    text(rail,'Environment','PROTECTED REHEARSAL',25,height-91,170,10,C.high,bold);
    text(rail,'Scope','Sample data · Nothing sent',25,height-65,170,12,C.soft,sans);
  }
}

/** @param {PageNode} page @param {string} id @param {boolean} mobile @param {number} ix @param {number} colY @param {string} [prefix] */
function makeScreen(page,id,mobile,ix,colY,prefix='') {
  /** @type {Link[]} */ const links=[];
  const fw=mobile?390:1440, fh=mobile?900:890;
  const stage=stages.indexOf(id);
  const step=stage<3?0:stage<6?1:2;
  const f=box(page,prefix+String(stage+1).padStart(2,'0')+' '+stageNames[stage],ix*(fw+70),colY,fw,fh,C.paper);
  f.clipsContent=true;
  shell(f,step,mobile);
  const px=mobile?20:268, py=mobile?139:48, width=mobile?350:mobile===false&&id==='login'?805:774;
  const main=box(f,'Work surface',px,py,width,fh-py-10,null);
  const mw=main.width;
  cap(main,'Context',id==='login'?'PRIVATE CAREER WORKSPACE':id==='receipt'?'APPROVAL RECEIPT':stage<3?'OPPORTUNITY DESK':stage<6?'APPLICATION REVIEW':'OUTREACH DESK',0,0,mw);
  if(id==='login') {
    text(main,'Title','A clearer search.',0,mobile?30:64,mw,mobile?45:78,C.ink,serif);
    text(main,'Support','Find roles worth pursuing. Review what Karera prepares. Keep the final decision yours.',0,mobile?100:180,mobile?340:553,mobile?16:20,C.slate);
    rule(main,'Login divider',0,mobile?181:254,mobile?350:515);
    cap(main,'Demo marker','SYNTHETIC WORKSPACE',0,mobile?206:286,mw);
    text(main,'Sign-in direction','This prototype doesn’t collect a password or connect to your account.',0,mobile?231:318,mobile?330:480,14,C.slate);
    btn(main,links,'Enter workspace','Open sample workspace  ↗',0,mobile?300:378,218,'find');
    if(!mobile){
      const memo=box(f,'Cover index',1108,48,278,718,C.tint);
      cap(memo,'Issue number','FIELD GUIDE / 001',26,32,225);
      text(memo,'Cover numeral','01',23,194,226,144,C.copper,serif);
      rule(memo,'Section ruled',27,404,224);
      text(memo,'Cover description','Your search,\nin good order.',27,430,220,30,C.ink,serif);
      text(memo,'Cover status','REVIEW FIRST · NO SENDS',27,660,223,10,C.copper,bold);
    }
    return {id,frame:f,links};
  }

  let title= id==='find'?'The career desk.': stage===6?'Outreach dispatch.':stage===7?'Preview approved.':stage>=3?'Application dossier.':DEMO;
  const titleY=mobile?24:id==='find'?35:50;
  text(main,'Title',title,0,titleY,mw,mobile?(id==='selected'?22:34):id==='selected'?46:62,C.ink,serif);
  const subtitle=id==='find'?'Search briefing / 01':stage===6?COMPANY+' · Draft only':stage===7?'No email sent · No application submitted':COMPANY+' · Remote · Europe';
  text(main,'Posting metadata',subtitle,0,mobile?88:id==='find'?120:142,mw,14,C.slate);
  rule(main,'Title baseline',0,mobile?113:180,mw);
  let y=mobile?134:206;
  if(id==='find'){
    const prompt=box(main,'Karera command thread',0,y,mw,mobile?87:82,C.tint);
    cap(prompt,'Prompt marker','SEARCH REQUEST',14,12,mw-28);
    text(prompt,'Prompt','Find remote data engineering roles.',14,32,mw-28,16,C.ink,bold);
    text(prompt,'Response','3 sample matches · Remote preferred',14,57,mw-28,11,C.slate);
    y+=mobile?112:112;
    cap(main,'Results heading','SHORTLIST / 03 ROLES',0,y,mw);
    y+=24;
    const row=box(main,'Active job dossier',0,y,mw,mobile?148:124,C.card);
    text(row,'Dossier title',DEMO,14,13,mw-28,mobile?20:33,C.ink,serif);
    text(row,'Dossier subtitle',COMPANY+' · Remote · Europe',14,mobile?53:60,mw-28,13,C.slate);
    btn(row,links,'View job','Open posting  ↗',mobile?14:mw-177,mobile?89:42,159,'selected',true,.28);
    y+=mobile?176:155;
    rule(main,'Result baseline',0,y,mw);
    text(main,'Other role','Analytics Engineer, Data Platform',0,y+14,mw,20,C.ink,serif);
    text(main,'Other employer','Aster Labs · Lever · Remote · Europe',0,y+43,mw,13,C.slate);
    rule(main,'Third result baseline',0,y+73,mw);
    text(main,'Third role','Data Engineer, Infrastructure',0,y+85,mw,20,C.ink,serif);
    text(main,'Third employer','Fieldwork Systems · Greenhouse · Hybrid · Berlin',0,y+114,mw,13,C.slate);
  } else if(id==='selected') {
    const row=box(main,'Active job dossier',0,y,mw,152,C.card);
    cap(row,'Dossier label','01 / EXACT POSTING',14,14,mw-28);
    text(row,'Dossier title',DEMO,14,38,mw-28,mobile?20:30,C.ink,serif);
    text(row,'Dossier subtitle',COMPANY+' · Greenhouse',14,81,mw-28,13,C.slate);
    text(row,'Dossier description','Build dependable data models for the product team.',14,107,mw-28,13,C.ink);
    y+=176;
    cap(main,'Source marker','01 / SOURCE LINKED',0,y,mw);
    text(main,'Source summary','Sample Greenhouse posting · Northline Systems',0,y+21,mw,14,C.slate);
    y+=69;
    btn(main,links,'Start review','Review application  →',0,y,183,'review');
    btn(main,links,'Back to search','Back to results',194,y,132,'find',false);
  } else if(stage<6) {
    const confirmed=id!=='review';
    const answer=id==='confirmedYes'?'Yes':'No';
    cap(main,'Ledger title','REQUIRED FIELDS / 03',0,y,mw); y+=25;
    const data=[['Candidate name','Approved profile'],['Primary skill','Approved profile · Python'],['Prior work at Northline',confirmed?'Confirmed here · '+answer:'Needs your answer']];
    data.forEach(([label,status],i)=>{
      const row=box(main,'Answer row '+i,0,y,mw,44,i===2?(confirmed?'#e9eee4':C.tint):null);
      rule(row,'Rule',0,43,mw);text(row,'Field',label,10,13,mobile?150:350,12,C.ink,bold);
      text(row,'Status',status,mobile?165:460,13,mobile?175:285,12,i===2&&!confirmed?C.copper:C.green); y+=46;
    });
    y+=18;
    const question=box(main,'Question sheet',0,y,mw,132,C.card);
    cap(question,'Question status',confirmed?'CONFIRMED FOR THIS REVIEW':'ONE ANSWER NEEDED',12,13,mw-24);
    text(question,'Question','Have you previously worked at or consulted for Northline Systems?',12,34,mw-24,13,C.ink,bold);
    if(confirmed){btn(question,links,'Change answer','Change answer',12,77,129,'review',false,.16);}
    else {
      btn(question,links,'Answer yes','Yes',12,77,82,'confirmedYes',false,.16);
      btn(question,links,'Answer no','No',104,77,82,'confirmedNo',false,.16);
    }
    y+=151;
    if(confirmed)btn(main,links,'Review outreach','Review outreach draft  →',0,y,203,'draft');
    else btn(main,links,'Back to posting','Back to posting',0,y,151,'selected',false);
  } else if(id==='draft') {
    const memo=box(main,'Draft sheet',0,y,mw,mobile?234:228,C.card);let draftW=mw-32;
    cap(memo,'Draft marker','DRAFT / NOT SENT',16,16,draftW);
    text(memo,'Subject','Data Engineer · an introduction',16,43,draftW,mobile?22:27,C.ink,serif);
    text(memo,'Body','Hello Northline team,\n\nYour posting highlights reliable data systems. My approved sample profile includes Python. I would welcome a conversation about the role.',16,mobile?93:92,draftW,14,C.ink);
    text(memo,'Evidence markers','[1] Sample posting   [2] Approved sample profile',16,mobile?200:195,draftW,11,C.slate,bold);
    y+=mobile?257:255;
    btn(main,links,'Approve preview','Approve preview only  →',0,y,193,'receipt');
    btn(main,links,'Find another role','Back to results',203,y,135,'find',false);
    text(main,'Boundary','Creates a rehearsal receipt. Sends nothing.',0,y+62,mw,13,C.slate);
  } else {
    const receipt=box(main,'Receipt sheet',0,y,mw,226,C.ink);
    text(receipt,'Dispatch number','00',14,11,mw-28,mobile?76:85,C.high,serif);
    text(receipt,'Receipt state','EMAILS SENT',17,mobile?107:118,mw-34,11,C.white,bold);
    text(receipt,'Receipt ID','REHEARSAL / K-001',17,mobile?150:153,mw-34,11,C.soft,bold);
    text(receipt,'Receipt detail','One simulated approval recorded.',17,177,mw-34,13,C.white);
    btn(main,links,'Reset to results','Return to results  ↗',0,y+253,192,'find');
  }
  const panel=box(f,'Source rail',mobile?20:1093,mobile?804:48,mobile?350:294,mobile?67:700,mobile?null:C.card);
  if(!mobile){
    cap(panel,'Rail index','REFERENCE / '+String(stage).padStart(2,'0'),18,19,249);
    text(panel,'Rail header',id==='find'?'Search brief':stage===7?'Run status':'Evidence',18,49,249,31,C.ink,serif);
    rule(panel,'Rail top rule',18,99,252);
    text(panel,'Source name',stage===7?'Receipt K-001':'01 / '+(id==='find'?'Sample ATS feeds':'Sample Greenhouse posting'),18,121,252,12,C.ink,bold);
    text(panel,'Source detail',stage===7?'Zero external actions.':id==='find'?'Three entries in a synthetic shortlist.':COMPANY+' · exact sample posting',18,150,252,12,C.slate);
    rule(panel,'Rail mid rule',18,207,252);
    text(panel,'Secondary source name','02 / Approved sample profile',18,226,252,12,C.ink,bold);
    text(panel,'Secondary source detail','Used only for sample fields or draft evidence.',18,254,252,12,C.slate);
    rule(panel,'Rail bottom rule',18,592,252);
    cap(panel,'Rail explicit boundary','NOTHING SENT',18,621,252);
    text(panel,'Rail boundary detail','Private sample workspace',18,646,252,12,C.slate);
  }else{
    rule(panel,'Rail bottom rule',0,0,350);
    cap(panel,'Rail explicit boundary','SAMPLE DATA / NOTHING SENT',0,14,350);
  }
  return {id,frame:f,links};
}

/** @param {ReturnType<typeof makeScreen>[]} screens @param {boolean} motion */
async function wire(screens,motion){
  for(const screen of screens)for(const link of screen.links){
    const target=screens.find(s=>s.id===link.to);
    if(!target)throw Error('Missing target: '+link.to);
    await link.node.setReactionsAsync([{trigger:{type:'ON_CLICK'},actions:[{
      type:'NODE',destinationId:target.frame.id,navigation:'NAVIGATE',
      transition:motion?{type:'SMART_ANIMATE',duration:link.seconds,easing:{type:'EASE_OUT'}}:null
    }]}]);
  }
}
async function run(){
  await Promise.all([figma.loadFontAsync(sans),figma.loadFontAsync(bold)]);
  try{await figma.loadFontAsync(serif);}catch{serif=sans;}
  const former=figma.currentPage;
  const page=figma.createPage(); page.name='Karera Dispatch / Prototype';
  await figma.setCurrentPageAsync(page);
  try{
    const flows=[
      stages.map((id,i)=>makeScreen(page,id,false,i,0)),
      stages.map((id,i)=>makeScreen(page,id,true,i,1050)),
      stages.map((id,i)=>makeScreen(page,id,false,i,2110,'Instant / ')),
      stages.map((id,i)=>makeScreen(page,id,true,i,3180,'Instant / ')),
    ];
    await Promise.all(flows.map((screens,index)=>wire(screens,index<2)));
    const labels=['Desktop · motion','Mobile · motion','Desktop · instant','Mobile · instant'];
    page.flowStartingPoints=flows.map((s,i)=>({nodeId:s[0].frame.id,name:labels[i]}));
    page.selection=[flows[0][0].frame,flows[0][1].frame];
    figma.viewport.scrollAndZoomIntoView(page.selection);
  }catch(error){await figma.setCurrentPageAsync(former);page.remove();throw error;}
}

run().then(()=>figma.closePlugin('Karera Dispatch created: desktop, mobile, and instant flows.'))
  .catch(error=>figma.closePlugin('Karera Dispatch could not be created: '+(error instanceof Error?error.message:String(error))));
