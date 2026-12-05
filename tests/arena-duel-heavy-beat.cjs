/* Visual-only 1v1 gladiator specials. Run from the repo with Playwright. */
'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),{spawn}=require('node:child_process'),{once}=require('node:events');
const {chromium}=require('playwright');
const server=spawn('python',['-u','-m','http.server','0','--bind','127.0.0.1','--directory','public'],{stdio:['ignore','pipe','ignore']});
(async()=>{
 const [line]=await once(server.stdout,'data'),port=String(line).match(/port (\d+)/)?.[1];assert(port);
 const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,args:['--no-sandbox']});
 try{
  const capture=async baseline=>{
   const page=await browser.newPage({viewport:{width:1280,height:720}});
   const errors=[];page.on('pageerror',e=>errors.push(e.message));
   if(baseline)await page.route('**/index.html?__arena_qa=1',route=>route.fulfill({contentType:'text/html',body:fs.readFileSync(baseline)}));
   await page.goto('http://127.0.0.1:'+port+'/index.html?__arena_qa=1',{waitUntil:'domcontentloaded'});
   await page.waitForFunction(()=>window.__arenaQA?.assetsReady(),undefined,{timeout:45000});
   await page.evaluate(()=>{window.requestAnimationFrame=()=>0;});
   const result={};
   const specs=['murmillo','thraex','retiarius'].flatMap(cls=>['miss','guard','hit'].map(outcome=>({cls,outcome})));
   specs.push({cls:'murmillo',outcome:'guard',animated:'murmillo_motion_v3'},
    ...['murmillo_champion_red','murmillo_redcrest_new_v1','murmillo_redcrest_alt_v1'].map(variant=>({cls:'murmillo',outcome:'guard',variant})),
    {cls:'retiarius',outcome:'hit',beast:true},{cls:'thraex',outcome:'guard',enemy:true},
    {cls:'murmillo',outcome:'hit',native:true,enemy:true});
   const registered=await page.evaluate(()=>SpartacusGladiators.custom().map(x=>x.visualId));
   specs.push(...registered.map(look=>({cls:'murmillo',outcome:'hit',look})));
   await page.evaluate(async()=>{
    await Promise.all([ChampionMurmillo.loadAssets(),NewMurmillo.loadAssets(),AltMurmillo.loadAssets(),MurmilloMotion.loadAssets()]);
   });
   for(const spec of specs){
    const key=[spec.cls,spec.outcome,spec.animated,spec.variant,spec.look,spec.beast?'beast':null,spec.native?'native':null,spec.enemy?'enemy':null].filter(Boolean).join('/');
    result[key]=await page.evaluate(async ({cls,outcome,animated,variant,look,beast,enemy,native})=>{
     const q=__arenaQA;
     document.querySelector('#classChoice').value=enemy?'murmillo':cls;
     document.querySelector('#opponentChoice').value=enemy?cls:(cls==='retiarius'?'thraex':'retiarius');
     window.CapuaVenue?.select?.('colosseum');
     q.start('new');const s=q.state,[f,e]=enemy?[s.enemy,s.player]:[s.player,s.enemy];
     Object.assign(s,{phase:'fight',paused:false,entrance:null,fx:true,cameraKick:null,cinematic:null});
     if(animated)Object.assign(f,{motionVariant:animated,growthType:'murmillo_a',growthLevel:5});
     if(variant)f.championVariant=variant;
     if(look){f.registeredAppearance=look;await Promise.all(['idle','guard','heavy'].map(action=>SpartacusExtraGladiatorArt.loadAction(look,action)));}
     if(beast||native){await ArenaBeasts.ensure('lion');ArenaBeasts.apply(native?f:e,'lion');}
     const x=enemy?870:410,dir=enemy?-1:1;
     Object.assign(f,{x,dead:false,st:100,cd:0,attackCD:0,stagger:0,face:dir,guard:false});
     Object.assign(e,{x:x+dir*(outcome==='miss'?680:240),hp:100,maxHp:100,st:100,face:-dir,invuln:0,dodge:0,
      dead:false,guard:outcome==='guard',parry:0,stagger:0});
     q.attack(f,e,true,false);
     const live=[f.x,e.x,e.hp,f.st,e.st,f.attackCD,f.cd,e.stagger,e.action,e.specialRecoil?.kind??null,s.score];
     const lunge=f.specialLunge;
     const visualResults={};
     for(const time of [.02,.115,.20,.32,.50]){
      lunge.t=lunge.total-time;f.actionT=f.actionDuration-time;
      q.render();
      const p=q.debugFighter(f);
      visualResults[time]={pose:p.pose,visible:p.count>50,dx:p.renderTransform.dx*dir};
     }
     return {live,visualResults,tag:lunge.duelBeat??null,cinematic:s.cinematic?.kind??null,
      charge:s.sparks.find(x=>x.layer==='back')?.alpha??null,
      guard:s.sparks.find(x=>x.sequence==='guard')?.w??null,notice:s.notice,quietBlock:!!e.hitVisual?.duelBlockBeat,
      missFx:s.sparks.find(x=>x.alpha===.48)?.sequence??null};
    },spec);
    if(process.env.DUEL_QA_SHOTS&&!spec.animated&&!spec.variant&&!spec.look&&!spec.beast&&!spec.enemy){
     await page.locator('#battle').screenshot({path:process.env.DUEL_QA_SHOTS+'/'+(baseline?'before':'after')+'-'+key.replace('/','-')+'.png'});
    }
   }
   assert.deepEqual(errors,[]);await page.close();return result;
  };
  const after=await capture(null);
  const styles={murmillo:['guard','slash'],thraex:['idle','sweep'],retiarius:['guard','thrust']};
  for(const [key,res] of Object.entries(after)){
   const [cls,outcome,extra]=key.split('/');
   if(extra==='native'){assert.equal(res.tag,'hit');assert.equal(res.visualResults[.02].pose,'idle');assert.equal(res.visualResults[.115].pose,'special');continue;}
   assert.equal(res.tag,outcome,key);assert.equal(res.visualResults[.02].pose,styles[cls][0],key);
   assert.equal(res.visualResults[.115].pose,'special',key);
   assert(Object.values(res.visualResults).every(v=>v.visible),'approved sprite never blanks: '+key);
   assert.equal(res.charge,.39,key);
   if(outcome==='guard'){assert.equal(res.guard,510,key);assert.match(res.notice,/^GUARDED/,key);assert(res.quietBlock);}
   if(outcome==='miss')assert.equal(res.missFx,styles[cls][1],key);
   assert.equal(res.cinematic,outcome==='hit'?'special':null,key);
  }
  for(const cls of Object.keys(styles)){
   const hit=after[cls+'/hit'].visualResults[.32].dx;
   assert(after[cls+'/guard'].visualResults[.32].dx<hit-8,'guard recoil: '+cls);
   assert(after[cls+'/miss'].visualResults[.32].dx>hit+6,'miss follow-through: '+cls);
  }
  if(process.env.DUEL_BASELINE_HTML){
   const before=await capture(process.env.DUEL_BASELINE_HTML);
   for(const k of Object.keys(after))assert.deepEqual(after[k].live,before[k].live,'gameplay unchanged for '+k);
   assert.deepEqual(after['retiarius/hit/beast'].live,before['retiarius/hit/beast'].live,'beast encounter rules unchanged');
   for(const cls of ['murmillo','thraex','retiarius'])
    assert.deepEqual(after[cls+'/hit'].visualResults,before[cls+'/hit'].visualResults,'shared renderer retains the prior duel cadence: '+cls);
  }
  console.log('PASS: '+Object.keys(after).length+' duel cases, three classes, animated/custom appearances and the opponent; all gameplay unchanged.');
 }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;}).finally(()=>server.kill());
