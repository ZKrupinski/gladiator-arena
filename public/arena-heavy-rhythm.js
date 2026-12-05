/* Shared painted cadence for human heavy attacks. Never drives the simulation. */
(function(root){'use strict';
 const clamp=(n,a=0,b=1)=>Math.max(a,Math.min(b,n));
 const smooth=v=>v*v*(3-2*v);
 const styles=Object.freeze({
  murmillo:Object.freeze({prep:'guard',ready:.065,missReady:.090,missFx:'slash',rebound:.13,follow:.065}),
  thraex:Object.freeze({prep:'idle',ready:.055,missReady:.080,missFx:'sweep',rebound:.12,follow:.074}),
  retiarius:Object.freeze({prep:'guard',ready:.080,missReady:.105,missFx:'thrust',rebound:.11,follow:.061}),
  beast:Object.freeze({prep:'idle',ready:.07,missReady:.095,missFx:null,rebound:.10,follow:.045})
 });
 const profile=cls=>Object.hasOwn(styles,cls)?styles[cls]:styles.murmillo;
 function recovery(cls,outcome,age){
  if(!Number.isFinite(age)||age<0)return 0;
  const style=profile(cls);
  if(outcome==='guard')return -style.rebound*Math.pow(Math.sin(Math.PI*clamp(age/.23)),1.25);
  if(outcome==='miss')return style.follow*smooth(clamp(age/.07))*(1-smooth(clamp((age-.17)/.15)));
  return 0;
 }
 function aim(normalized,cls){
  const gate=profile(cls).ready/.19,t=clamp(Number(normalized)||0);
  return {quiet:t<gate,progress:smooth(clamp((t-gate)/(1-gate)))};
 }
 function lunge(beat){
  if(!beat?.duelBeat)return null;
  const elapsed=Math.max(0,beat.total-beat.t),end=beat.travel,outcome=beat.duelBeat,style=profile(beat.beatClass);
  const ready=outcome==='miss'?style.missReady:style.ready;
  const progress=smooth(clamp((elapsed-ready)/Math.max(.001,end-ready)))+recovery(beat.beatClass,outcome,elapsed-end);
  return {elapsed,ready,prep:style.prep,progress,quiet:elapsed<ready,
   echoes:elapsed>=ready+.025&&elapsed<end+.08&&outcome!=='guard'};
 }
 const api=Object.freeze({profile,aim,recovery,lunge,BLOCK_FLASH:.48});
 root.ArenaHeavyRhythm=api;
 if(typeof module!=='undefined'&&module.exports)module.exports=api;
})(typeof window==='object'?window:globalThis);
