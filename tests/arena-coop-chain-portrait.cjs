/* Playwright integration: run with local playwright and a Chromium install. */
'use strict';
const assert=require('node:assert/strict');
const {spawn}=require('node:child_process');
const {once}=require('node:events');
const {chromium}=require('playwright');
const server=spawn('python',['-u','-m','http.server','0','--bind','127.0.0.1','--directory','public'],{stdio:['ignore','pipe','ignore']});
async function run(){
 const [out]=await once(server.stdout,'data');
 const port=String(out).match(/port (\d+)/)?.[1];assert(port);
 const browser=await chromium.launch({args:['--no-sandbox'],executablePath:process.env.CHROMIUM_PATH||undefined});
 try{
  const page=await browser.newPage({viewport:{width:390,height:844},reducedMotion:'reduce'});
  const errors=[];page.on('pageerror',e=>errors.push(e.message));
  await page.goto('http://127.0.0.1:'+port+'/?__arena_qa=1',{waitUntil:'domcontentloaded'});
  await page.waitForFunction(()=>!!window.LudusBridge&&!!window.ArenaCoop);
  // Control time only from this fixture; all stepping and DOM still run in the real game.
  await page.evaluate(()=>{
   const core=ArenaCoopCore,create=core.create,step=core.step;
   core.create=(...args)=>(window.testMatch=create(...args));
   core.step=s=>s;
   window.advanceMatch=(ticks)=>{for(let i=0;i<ticks;i++)step(window.testMatch,.05);};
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
  assert.equal(await page.locator('.coop-scoreboard .coop-thumb').count(),10);
  const a=page.locator('[data-unit="ally0"]'),b=page.locator('[data-unit="ally1"]');
  const roles=()=>page.locator('[data-chain-cue]').evaluateAll(cards=>cards.map(c=>[c.dataset.unit,c.dataset.chainCue]));
  const settle=()=>page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));
  // Natural parry schedules a link, but a target out of reach cannot show a cue.
  await page.evaluate(()=>{
   const s=testMatch,[lead,follow]=s.units,target=s.units[5];
   for(const u of s.units){u.cooldown=90;u.dashReady=90;u.speed=0;u.linkReady=90;}
   lead.x=500;lead.y=450;follow.x=320;follow.y=450;target.x=610;target.y=450;
   s.random=()=>0.1;lead.parry=.5;lead.evadeReady=90;lead.dodgeChance=0;follow.linkReady=0;
   target.attack={target:lead.id,special:false,remaining:0,total:.4};
   advanceMatch(1);
  });
  await settle();
  assert(await page.evaluate(()=>testMatch.links.some(l=>l.actor==='ally1'&&l.initiator==='ally0')));
  assert.deepEqual(await roles(),[]);
  await page.evaluate(()=>advanceMatch(8));await settle();
  assert.deepEqual(await roles(),[],'not yet in reach');
  await page.evaluate(()=>{testMatch.units[1].x=790;advanceMatch(1);});
  await page.waitForFunction(()=>document.querySelector('[data-unit="ally0"]').dataset.chainCue==='lead');
  assert.deepEqual(await roles(),[['ally0','lead']]);
  assert((await a.evaluate(el=>getComputedStyle(el,'::after').boxShadow)).includes('inset'));
  assert.equal(await a.getAttribute('aria-pressed'),'false');
  assert.equal(await b.getAttribute('aria-pressed'),'false');
  assert(await page.evaluate(()=>testMatch.events.some(e=>e.type==='assist'&&e.damage>0&&e.source==='ally1'&&e.initiator==='ally0')));
  await page.evaluate(()=>advanceMatch(6));
  await page.waitForFunction(()=>document.querySelector('[data-unit="ally1"]').dataset.chainCue==='finish');
  assert.deepEqual(await roles(),[['ally1','finish']]);
  assert(await page.evaluate(()=>document.querySelector('.arena-coop').scrollWidth<=innerWidth));
  await page.evaluate(()=>advanceMatch(8));await settle();
  assert.deepEqual(await roles(),[],'cue expires');
  await page.evaluate(()=>{
   const s=testMatch,[lead,follow]=s.units,[enemy,other]=s.units.slice(5);
   enemy.x=lead.x+185;enemy.y=lead.y;other.x=lead.x-100;other.y=lead.y;
   follow.x=enemy.x+115;follow.y=enemy.y;
   // Unattributed rally hit and an enemy link still hit; neither marks ally portraits.
   s.links.push({actor:follow.id,target:enemy.id,due:s.time,expires:s.time+1,kind:'총공세'});
   s.links.push({initiator:enemy.id,actor:other.id,target:lead.id,due:s.time,expires:s.time+1,kind:'enemy fixture'});
   advanceMatch(1);
  });
  await settle();
  const finalHits=await page.evaluate(()=>testMatch.events.filter(e=>e.type==='assist'&&e.time===testMatch.time));
  assert(finalHits.some(e=>e.source==='ally1'&&!e.initiator),'rally fixture landed');
  assert(finalHits.some(e=>e.source==='enemy1'&&!e.initiator),'enemy fixture landed');
  assert.deepEqual(await roles(),[]);
  // The HUD floats over the whole viewport without forcing the arena smaller.
  for(const [width,height] of [[1280,720],[960,720],[844,390],[390,844]]){
   await page.setViewportSize({width,height});await settle();
   const layout=await page.evaluate(()=>{
    const box=selector=>{const r=document.querySelector(selector).getBoundingClientRect();return{x:r.x,y:r.y,w:r.width,h:r.height,bottom:r.bottom};};
    const root=document.querySelector('.arena-coop'),canvas=document.querySelector('.coop-stage');
    const elements=[...root.querySelectorAll('.coop-hud button,.coop-gauge')];
    return {field:box('.coop-field'),stage:box('.coop-stage'),hud:box('.coop-hud'),
     scoreboard:box('.coop-scoreboard'),tactics:box('.coop-tactics'),
     pixels:[canvas.width,canvas.height],scale:[canvas.getContext('2d').getTransform().a,canvas.getContext('2d').getTransform().d],
     controls:elements.every(el=>{const r=el.getBoundingClientRect();return r.x>=0&&r.right<=innerWidth&&r.y>=0&&r.bottom<=innerHeight&&r.height>=28;}),
     noScroll:root.scrollWidth<=innerWidth&&root.scrollHeight<=innerHeight};
   });
   assert.deepEqual(layout.field,{x:0,y:0,w:width,h:height,bottom:height});
   assert(Math.abs(layout.scale[0]-layout.scale[1])<.0001,'uniform sprite scaling');
   if(width>=height){
    assert.deepEqual(layout.stage,layout.field);
    assert(Math.abs(layout.pixels[0]/layout.pixels[1]-width/height)<.01);
   }else{
    assert.deepEqual(layout.pixels,[1280,720]);
    assert(Math.abs(layout.stage.w/layout.stage.h-16/9)<.01);
    assert(Math.abs(layout.stage.y*2+layout.stage.h-height)<1);
   }
   assert(layout.controls&&layout.noScroll,'all controls visible with no scroll '+width+'x'+height);
   assert(layout.tactics.bottom<Math.min(165,height*.39),JSON.stringify(layout));
   assert(layout.scoreboard.bottom<=layout.tactics.y);
   if(process.env.COOP_QA_SHOTS)await page.screenshot({path:process.env.COOP_QA_SHOTS+'/'+width+'x'+height+'.png'});
  }
  // A rejected tap cannot select a second portrait in the same team.
  const portrait=id=>page.locator('[data-unit="'+id+'"]');
  const selected=group=>page.locator(group+' [data-unit].is-selected').evaluateAll(els=>els.map(el=>el.dataset.unit));
  for(const [side,group,mode,cooldown] of [['enemy','.coop-enemies','focus',10],['ally','.coop-allies','cover',15]]){
   const idA=side+'0',idB=side+'1';
   await portrait(idA).click();
   await page.waitForFunction(id=>document.querySelector('[data-unit="'+id+'"]').getAttribute('aria-pressed')==='true',idA);
   await portrait(idB).click();
   assert.match(await page.locator('.coop-callout').textContent(),new RegExp('^전술 재사용 '+cooldown+'초 남음$'));
   await page.waitForTimeout(150);
   assert.deepEqual(await selected(group),[idA],'the accepted target keeps the only outline');
   assert.equal(await portrait(idB).getAttribute('aria-pressed'),'false');
   assert.equal(await page.evaluate(mode=>testMatch[mode].id,mode),idA,'sim target stays unchanged');
   await page.evaluate(cooldown=>{testMatch.time+=cooldown+.1;},cooldown);
   await portrait(idB).click();
   await page.waitForFunction(id=>document.querySelector('[data-unit="'+id+'"]').getAttribute('aria-pressed')==='true',idB);
   assert.deepEqual(await selected(group),[idB],'new accepted target moves the outline');
   assert.equal(await page.evaluate(mode=>testMatch[mode].id,mode),idB);
  }
  await page.locator('[data-pause]').click();
  assert(await page.locator('.coop-pause-layer').isVisible());
  await page.locator('[data-resume]').click();
  assert(!await page.locator('.coop-pause-layer').isVisible());
  await page.locator('[data-exit]').click();
  assert(await page.locator('[data-retreat]').isVisible());
  await page.locator('[data-stay]').click();
  assert(!await page.locator('.coop-modal').isVisible());
  assert.deepEqual(errors,[]);
  console.log('PASS: mobile entrypoint, real parry/assist, ordered ally-only cue, no early or expired highlight, no rally/enemy false positive, fullframe HUD at four aspect ratios, rejected focus / cover targets, pause and retreat');
 }finally{await browser.close();}
}
run().catch(error=>{console.error(error);process.exitCode=1;}).finally(()=>server.kill());
