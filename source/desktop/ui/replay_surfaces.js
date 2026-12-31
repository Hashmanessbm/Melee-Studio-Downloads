/* Replay coordinates, +Y up. Only contact lines belong in this layer.
   No stage art, blast zones, sensor boxes, extra ledge points or filled shapes.
   Measurements and timing:
   https://github.com/altf4/libmelee/blob/master/melee/stages.py
   https://ikneedata.com/calculator.html
   https://github.com/project-slippi/slippi-wiki/blob/master/SPEC.md
   Battlefield wall dimensions cross-checked against the warm-up measurements:
   https://github.com/nachoverdon/SlippiWarmupMod
   Wall, underside and floor-line measurements:
   https://github.com/blasphemetheus/libmelee_ex/blob/HEAD/lib/melee/stages.ex
   https://github.com/costasford/slippi-doubles-stats/blob/HEAD/src/data/stage-floors.json
   https://github.com/blasphemetheus/exphil/tree/HEAD/priv/stage_collision
   Replay frames record player positions, not a complete physics mesh. */
((root)=>{
  'use strict';
  const num=Number.isFinite;
  const aliases={
    fountainofdreams:2,fod:2,pokemonstadium:3,stadium:3,ps:3,yoshisstory:8,yoshis:8,
    dreamland:28,dreamlandn64:28,dreamland64:28,battlefield:31,bf:31,finaldestination:32,fd:32
  };
  const stages={
    0:{name:'Unknown stage',edge:90,span:145,cy:20,floor:[],platforms:[],walls:[]},
    2:{name:'Fountain of Dreams',edge:63.34755,span:121,cy:18,
      floor:[[-63.34755,.623775],[-53.58439,.623775],[-51.26078,.002775],[51.26078,.002775],[53.58439,.623775],[63.34755,.623775]],
      platforms:[[-14.25,14.25,42.75]],
      side:[[63.2594,-4.3963],[59.4831,-14.6642],[56.8724,-19.5532],[54.9274,-26.1178],[51.9071,-32.2057],
            [47.6036,-37.4821],[41.1793,-41.9117],[30.5579,-45.1609],[18.9079,-48.668],[12.9621,-54.2805],[10.1676,-61.9674],[8.6837,-71.83],[8.4404,-247.432]]},
    3:{name:'Pokémon Stadium',edge:87.75,span:111,cy:15,
      platforms:[[-55,-25,25],[25,55,25]],
      side:[[87.75,-4],[73.75,-15],[73.75,-17.5],[60,-17.5],[60,-38],[15,-60],[15,-135]],ceiling:true},
    8:{name:'Yoshi’s Story',edge:56,span:122,cy:18,
      floor:[[-56,-3.5],[-39.2,0],[39.2,0],[56,-3.5]],
      platforms:[[-59.5,-28,23.45],[28,59.5,23.45],[-15.75,15.75,42]],
      side:[[56,-6.65],[54.95,-7.7],[53.725,-10.5],[52.675,-12.25],[52.675,-26.95],[53.725,-28],[53.725,-29.75],
            [52.675,-30.8],[52.675,-46.2],[53.725,-47.25],[53.725,-136.5]],
      leftTail:[[-52.675,-45.325],[-54.6,-47.25],[-54.6,-136.5]]},
    28:{name:'Dream Land',edge:77.2713,span:130,cy:21,
      floor:[[-77.2713,.0088],[77.2713,.0088]],
      platforms:[[-61.3929,-31.7254,30.1421],[31.7036,63.0745,30.2425],[-19.0181,19.0171,51.4253]],
      side:[[76.3389,-11.0417],[65.7626,-35.7562]],ceiling:true},
    31:{name:'Battlefield',edge:68.4,span:135,cy:22,
      platforms:[[-57.6,-20,27.2],[20,57.6,27.2],[-18.8,18.8,54.4]],
      side:[[64.98,-6],[35.6,-18],[38,-21.2],[32.8,-24.8],[30.4,-28.8],[29.2,-34.8],[10.4,-40],[10.315,-31.2574]],ceiling:true},
    32:{name:'Final Destination',edge:85.5657,span:109,cy:13,
      platforms:[],side:[[85.5657,-10.5],[65.7993,-20.4538],[65.8374,-31.3443],[61.4195,-47.3663],[53.7736,-54.2584],[47.456,-55.3882]],ceiling:true}
  };
  for(const stage of Object.values(stages)){
    if(!stage.side)continue;
    stage.floor??=[[-stage.edge,0],[stage.edge,0]];
    const right=[stage.floor.at(-1),...stage.side];
    const left=right.map(([x,y])=>[-x,y]);
    // The lower walls on Yoshi’s Story are asymmetric.
    if(stage.leftTail)left.splice(-stage.leftTail.length,stage.leftTail.length,...stage.leftTail);
    // Join the two sides only when a measured underside connects them.
    stage.walls=stage.ceiling?[right.concat(left.reverse())]:[right,left];
  }
  // World-space runs for completed Stadium transformations. Sloped and
  // connected surfaces are paths. Detached horizontal platforms are triples.
  // The outer ledge strips stay fixed while the center recedes or rises.
  const stadium={
    3:{
      paths:[
        [[-70.0081,0],[-65.0081,2.5],[-48,2.5],[-45,5.5],[-45,8.5],[-46.5,11.5],[-49.5,14.5],
         [-57,19],[-60,23.5],[-62.25,37.75],[-54.25,37.75],[-52.5,29.5],[-49.5,26.5],[-40.5,23.5],
         [-37.5,20.5],[-36,20.5],[-33,26.5],[-33,50],[-24,50],[-24,5.5],[-21,2.5],[-20,2.5],
         [-10,-4],[5,-4],[12.25,4.5],[54.25,4.5],[56.75,2.5],[67.375,2.5],[74,-.75]],
        [[7.75,26.002],[53.75,26.0041]]
      ],
      platforms:[[-78,-62.25,37.75],[-54.25,-48,37.75]]
    },
    4:{
      paths:[
        [[-76.5313,-.75],[-70.0625,2.5],[-25,2.5],[-20,-1],[-10,-1],[-7.5,0],[20,0],[25,5],[70,5],[76.5,-1.5]],
        [[32.75,26],[34.75,30],[42,31],[49.25,30],[51.25,26]]
      ],
      platforms:[[-33.75,-3.75,53],[-15.75,14.25,29.25]]
    },
    6:{
      paths:[
        [[-74.5,-2],[-77.25,18],[-74.75,24],[-74.75,69],[-67.75,69],[-67.75,75],[-56,75],
         [-46.75,72],[-42,69],[-32.75,48],[-32.75,28.5],[-28,16.5],[-28,1.5],[-25.25,0],[-5,0],
         [-3.75,12.75],[-3.75,27.75],[-1.25,27.75],[-1.25,21.5],[19.25,0],[56,0],[77.25,-2.25]],
        [[-4,42.75],[21.25,49.5]]
      ],
      platforms:[[-35.5,-19.75,52.5],[-31.5,-15,21],[-1.25,22.5,27.75]]
    },
    9:{
      paths:[
        [[-70,0],[-67.5,0],[-52.75,5],[-21.75,5],[-5.5,-4.5],[16.75,-4.5],[17.75,-3.5],[22.25,-3.5],
         [23.25,-4.5],[51.75,-4.5],[52.75,-3.5],[57.25,-3.5],[58.25,-4.5],[65,-4.5],[70,0]]
      ],
      platforms:[[7.5,32.5,20],[42.5,67.5,35]],
      note:'Water · moving wheel not recorded'
    }
  };
  function stageId(info){
    const id=Number(info.stageId||info.stage);
    if(id)return stages[id]?id:0;
    const label=String(info.stage||'').normalize('NFD').toLowerCase().replace(/[^a-z0-9]/g,'');
    return Object.hasOwn(aliases,label)?aliases[label]:0;
  }
  // The moving cloud follows a 1,200-frame loop with short eased corners.
  // Sampled endpoints are the left edge of its 11.9-unit standing surface.
  const path=[[0,-57.495,-33.2489],[415,89.764,-33.2489],[416,89.753,-33.1845],
    [419,90.731,-32.7652],[420,90.925,-32.4926],[423,91.344,-31.5139],
    [424,91.35,-31.1602],[468,91.35,-15.5473],[469,91.3371,-15.1949],
    [472,90.9178,-14.2165],[473,90.7104,-13.9671],[476,89.6868,-13.6747],
    [477,89.3354,-13.64989],[1015,-101.5685,-13.64989],[1016,-101.9197,-13.6798],
    [1019,-102.8981,-14.0991],[1020,-103.1476,-14.3201],[1022,-103.465,-14.9549],
    [1023,-103.6,-15.27787],[1068,-103.6,-31.2456],[1069,-103.555,-31.59],
    [1072,-103.0789,-32.5422],[1073,-102.7744,-32.7217],[1075,-102.1581,-33.0738],
    [1076,-101.85,-33.2489],[1199,-58.205,-33.2489]];
  function cloud(frame){
    const t=Math.max(0,Math.floor(num(frame)?frame:0))%1200;
    if(t===1199)return [-58.205,-46.305,-33.2489,'cloud'];
    const k=path.findIndex(p=>p[0]>t);
    const [a,x,y]=path[k-1],[b,x2,y2]=path[k],f=(t-a)/(b-a);
    const left=x+(x2-x)*f;
    return [left,left+11.9,y+(y2-y)*f,'cloud'];
  }
  function fountain(info,s,platforms){
    let missing=false;
    for(const [side,a,b,initial] of [['left',-49.5,-21,20],['right',21,49.5,28]]){
      if(num(s[side])||s.fodRecorded){
        // Raw joint translations are in local coordinates. Until the first
        // change on that side, the stage remains in its initial position.
        const y=(num(s[side])?s[side]:initial)*.75+1.125;
        if(y>.002775)platforms.push([a,b,y,'lift']);
      }else{
        // Without platform events, show a height only if a player is
        // grounded on that platform. Never invent a static starting height.
        const on=[info,info.opponent].find(p=>p&&p.x>=a&&p.x<=b&&p.y>.01&&p.y<35&&
          (p.grounded===true||p.airborne===false||p.air===false));
        if(on)platforms.push([a,b,on.y,'estimate']);
        missing=true;
      }
    }
    return missing?'Side platforms shown only at observed heights':'';
  }
  root.replaySurfaces=function geometry(info={}){
    const id=stageId(info),stage=stages[id],s=info.platforms||{};
    const {edge,span,cy}=stage, name=id?stage.name:info.stage||stage.name;
    let {floor,platforms,walls}=stage,note=id?'':'Stage geometry unavailable';
    if(id===8)platforms=platforms.concat([cloud(info.frame)]);
    if(id===2){
      platforms=platforms.slice();
      note=fountain(info,s,platforms);
    }
    if(id===3){
      const moving=s.stadiumEvent===4||s.stadiumEvent===5;
      const selected=stadium[Number(s.stadium)];
      if(moving||selected){
        // Keep both ledges through the transition. Do not guess at the
        // center's changing height or the rotating wheel's angle.
        const active=moving?null:selected;
        floor=[[-edge,0],[-70,0]];
        walls=walls.concat([[[70,0],[edge,0]]],active?.paths||[]);
        platforms=active?.platforms||[];
        note=moving?'Stadium changing · fixed surfaces only':active.note||'';
      }
    }
    return {id,name,edge,span,cy,floor,platforms,walls,note};
  };
})(window);
