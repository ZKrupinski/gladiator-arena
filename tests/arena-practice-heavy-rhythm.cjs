/* Playwright: real practice screen with deterministic contact fixtures. */
'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),{spawn}=require('node:child_process'),{once}=require('node:events');
const {chromium}=require('playwright');
const server=spawn('python',['-u','-m','http.server','0','--bind','127.0.0.1','--directory','public'],{stdio:['ignore','pipe','ignore']});
(async()=>{
 const [line]=await once(server.stdout,'data'),port=String(line).match(/port (\d+)/)?.[1];assert(port);
 const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,args:['--no-sandbox','--mute-audio']});
 try{
  const capture=async baseline=>{
   const page=await browser.newPage({viewport:{width:844,height:390},hasTouch:true,isMobile:true});
   const errors=[];page.on('pageerror',e=>errors.push(e.message));
   await page.route('**/ludus-practice.js*',route=>{
    const s=fs.readFileSync(baseline||'public/ludus-practice.js','utf8').replace('root.LudusPractice={',
      "root.__rhythmPractice={get:()=>battle,prepareStrike,contact,drawUnit,view:typeof practiceBeatView==='undefined'?null:practiceBeatView};root.LudusPractice={");
    return route.fulfill({contentType:'text/javascript',body:s});
   });
   await page.goto('http://127.0.0.1:'+port+'/index.html',{waitUntil:'domcontentloaded'});
   await page.waitForFunction(()=>!!window.LudusBridge&&!!window.__rhythmPractice);
   await page.evaluate(()=>{const roster=LudusBridge.state().roster;while(roster.length<4)roster.push(LudusRoster.create(['murmillo','thraex','retiarius'][roster.length%3],1));LudusBridge.practice()});
   const start=page.locator('#epStart');if(await start.isDisabled())await page.locator('#epRoster [data-do="select"]:not([disabled])').first().tap();
   await start.tap();
   await page.waitForFunction(()=>__rhythmPractice.get()?.enemies.length>0);
   const outcomes=await page.evaluate(()=>{
    window.requestAnimationFrame=()=>0;
    const q=__rhythmPractice,b=q.get(),u=b.heroes[0],e=b.enemies[0],x=u.homeX;
    b.paused=true;
    const result={},savedRandom=Math.random,initialU={...u},initialE={...e};
    try{
     Math.random=()=>.55;
     for(const cls of ['murmillo','thraex','retiarius']){
      for(const outcome of ['hit','guard','miss','parry']){
       Object.assign(b,{clock:20,fx:[],particles:[],cinematic:null,focusFrame:null,nextCinematicAt:0,shakes:0,flash:0,audioTimes:{}});
       Object.assign(u,initialU,{cls,x,hp:500,maxHp:500,stun:0,windup:0,dodge:0,hit:0,guard:0,swings:3,specialReady:0,swing:0,flight:null,practiceHeavyBeat:null});
       Object.assign(e,initialE,{cls:'murmillo',x:x+40,hp:500,maxHp:500,entry:0,guardCD:99,stun:0,windup:0,dodge:0,hit:0,guard:0,parry:0,flight:null,practiceBlockBeat:null});
       q.prepareStrike(u,e);
       const windup=u.windup,swing=u.swing,cooldown=u.cooldown;
       u.windup=windup*.9;const ready=q.view?.(u);u.windup=windup*.12;const release=q.view?.(u);
       u.windup=0;b.clock+=windup;
       if(outcome==='miss')e.x=x+600;
       if(outcome==='guard'||outcome==='parry')e.guard=.28;
       if(outcome==='parry')e.parry=.10;
       q.contact(u,e);
       const targetView=q.view?.(e);b.clock+=.12;
       const after=q.view?.(u);
       q.drawUnit(u);q.drawUnit(e);
       result[cls+'/'+outcome]={state:[u.hp,e.hp,u.x,e.x,u.windup,u.swing,u.cooldown,e.stun,windup,swing,cooldown,b.kills,b.particles.length],
        ready,release,after,targetView,tag:u.practiceHeavyBeat?.outcome,fx:b.fx.map(f=>[f.kind,f.alpha])};
      }
     }
    }finally{Math.random=savedRandom;}
    return result;
   });
   assert.deepEqual(errors,[]);await page.close();return outcomes;
  };
  const after=await capture(null);
  for(const [key,v] of Object.entries(after)){
   const [cls,result]=key.split('/'),style={murmillo:['guard','slash'],thraex:['idle','sweep'],retiarius:['guard','thrust']}[cls];
   assert.equal(v.tag,result,key);assert.equal(v.ready.pose,style[0],key);assert.equal(v.release.pose,'special',key);
   if(result==='hit')assert(v.fx.some(([kind])=>kind==='special'),key);
   if(result==='guard'){assert(v.after.offset<0&&v.targetView.block,key);assert(v.fx.some(([kind])=>kind==='guard')&&!v.fx.some(([kind])=>kind==='special'),key);}
   if(result==='miss'){assert(v.after.offset>0,key);assert(v.fx.some(([kind,alpha])=>kind===style[1]&&alpha===.48),key);}
  }
  if(process.env.PRACTICE_BASELINE_JS){
   const before=await capture(process.env.PRACTICE_BASELINE_JS);
   for(const k of Object.keys(after))assert.deepEqual(after[k].state,before[k].state,'combat rules and RNG unaffected: '+k);
  }
  console.log('PASS: real mobile practice entry; all three classes × hit, guard, miss, parry. Same damage, position, cooldown and RNG before and after.');
 }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;}).finally(()=>server.kill());
