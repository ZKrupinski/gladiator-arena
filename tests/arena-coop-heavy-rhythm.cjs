/* Browser regression: real game entry and real 5v5 contact/pose switches. */
'use strict';
const assert=require('node:assert/strict'),{spawn}=require('node:child_process'),{once}=require('node:events');
const {chromium}=require('playwright');
const server=spawn('python',['-u','-m','http.server','0','--bind','127.0.0.1','--directory',process.env.ARENA_QA_PUBLIC||'public'],{stdio:['ignore','pipe','ignore']});
async function run(){
 const [out]=await once(server.stdout,'data');
 const port=String(out).match(/port (\d+)/)?.[1];assert(port);
 const browser=await chromium.launch({args:['--no-sandbox'],executablePath:process.env.CHROMIUM_PATH||undefined});
 try{
  const page=await browser.newPage({viewport:{width:390,height:844},reducedMotion:'reduce'});
  const errors=[];page.on('pageerror',e=>errors.push(e.message));
  await page.goto('http://127.0.0.1:'+port+'/?__arena_qa=1',{waitUntil:'domcontentloaded'});
  await page.waitForFunction(()=>window.LudusBridge&&window.ArenaCoop&&window.ArenaHeavyRhythm);
  await page.evaluate(()=>{
   const core=ArenaCoopCore,create=core.create,step=core.step;
   core.create=(...args)=>(window.testMatch=create(...args));
   core.step=s=>s;
   window.advanceMatch=(n=1)=>{for(let i=0;i<n;i++)step(window.testMatch,.05);};
   const poses=[],fx=[],retreat=[];
   window.heavySamples={poses,fx,retreat};
   const squad=LudusBridge.squadSprite;
   LudusBridge.squadSprite=(u,pose,tick)=>{
    if(u.id==='ally0')poses.push(pose);
    return squad(u,pose,tick);
   };
   const raster=ArenaRasterFX;
   window.ArenaRasterFX={...raster,draw:(ctx,kind,x,y,w,h,t,alpha,face)=>{fx.push({kind,w,alpha});return raster.draw(ctx,kind,x,y,w,h,t,alpha,face);}};
   const rhythm=ArenaHeavyRhythm;
   window.ArenaHeavyRhythm={...rhythm,recovery:(cls,outcome,age)=>{const dx=rhythm.recovery(cls,outcome,age);retreat.push({outcome,dx});return dx;}};
   const roster=LudusBridge.state().roster;
   while(roster.length<5)roster.push(LudusRoster.create(['murmillo','retiarius','thraex'][roster.length%3],1));
   LudusBridge.fight();
  });
  await page.locator('[data-battle-mode="5v5"]').click();
  for(let i=0;i<5;i++){
   const card=page.locator('[data-candidate="'+i+'"]');
   if(await card.getAttribute('aria-pressed')!=='true')await card.click();
  }
  await page.locator('#lcDeploy').click();
  await page.waitForSelector('.arena-coop .coop-thumb');
  const sample=()=>page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>{
   resolve(Object.fromEntries(Object.entries(heavySamples).map(([k,v])=>[k,v.splice(0)])));
  }))));
  for(const [cls,prep,missFx] of [['murmillo','guard','slash'],['thraex','idle','sweep'],['retiarius','guard','thrust']]){
   const outcomes=cls==='retiarius'?['miss','hit']:['miss','guard','hit'];
   for(const expected of outcomes){
    await page.evaluate(({cls,expected})=>{
     const s=testMatch,attacker=s.units[0],target=s.units[5];
     for(const u of s.units)Object.assign(u,{attack:null,swing:0,hit:0,guard:0,stagger:0,rooted:0,evade:0,evadeReady:90,
      x:u.side==='ally'?130:1110,y:405+u.seat*62,dashReady:90,cooldown:90,specialReady:90,speed:0,
      linkReady:90,parry:0,guardEfficiency:0,armor:0,hp:u.maxHp,flight:null});
     s.links=[];s.random=()=>.25;
     advanceMatch(12);
     Object.assign(attacker,{cls,x:490,y:465,face:1,attack:{target:target.id,special:true,remaining:.63,total:.64}});
     Object.assign(target,{x:expected==='miss'?1090:600,y:465,face:-1,guardEfficiency:expected==='guard'?.30:0});
    },{cls,expected});
    await sample();
    assert((await sample()).poses.includes(prep),cls+' anticipation');
    await page.evaluate(()=>{testMatch.units[0].attack.remaining=.16;});
    await sample();
    assert((await sample()).poses.includes('special'),cls+' native heavy pose');
    await page.evaluate(()=>{testMatch.units[0].attack.remaining=.01;advanceMatch(1);});
    const contact=await page.evaluate(()=>testMatch.events.filter(e=>e.time===testMatch.time));
    const report=await sample();
    assert(contact.some(e=>e.source==='ally0'&&e.heavy===expected),cls+' '+expected+' event');
    if(expected==='miss'){
     assert(report.fx.some(x=>x.kind===missFx&&x.alpha===.48),cls+' class-specific quiet whiff');
     assert.equal(contact.some(e=>e.damage),false);
    }else if(expected==='guard'){
     assert(report.fx.some(x=>x.kind==='guard'&&x.alpha===.48),cls+' small guard cue');
     assert(report.fx.every(x=>x.kind!=='special'),cls+' no big blocked effect');
     assert(contact.some(e=>e.damage>0),cls+' retains chip damage');
    }else{
     assert(report.fx.some(x=>x.alpha>.48),cls+' full clean impact');
     assert(contact.some(e=>e.damage>0),cls+' damage still resolves');
    }
    await page.evaluate(()=>advanceMatch(2));
    const next=await sample();
    const sign=expected==='miss'?1:expected==='guard'?-1:0;
    assert(next.retreat.some(x=>x.outcome===expected&&Math.sign(x.dx)===sign),cls+' '+expected+' recovery direction');
   }
  }
  assert.equal(await page.locator('.coop-scoreboard .coop-thumb').count(),10);
  assert.deepEqual(errors,[]);
  console.log('PASS: actual 5v5 entry, class prep/heavy poses, classified contact cues, follow-through/recoil, and original portrait HUD');
 }finally{await browser.close();}
}
run().catch(e=>{console.error(e);process.exitCode=1;}).finally(()=>server.kill());
