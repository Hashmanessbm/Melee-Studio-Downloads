// A move belongs to a fighter as well as an attack slot. Check the active
// Zelda / Sheik form, and only credit named moves that the data identifies.
const signatureSpecs={
 'Captain Falcon':['Show Me Your Moves','Finish a stock with Falcon Dive.','Up Special','ko'],
 'Donkey Kong':['Kongo Cannon','Take a stock with Giant Punch.','Neutral Special','ko'],
 'Fox':['Off the Grid','Get a KO with Reflector (shine).','Down Special','ko'],
 'Mr. Game & Watch':['Perfect Nine','Connect with a 9 on Judgment.','Side Special','nine'],
 'Kirby':['Rock Bottom','Take a stock with Stone.','Down Special','ko'],
 'Bowser':['Fortress on Wheels','Finish a stock with Whirling Fortress.','Up Special','ko'],
 'Link':['Hyrule Cyclone','Get a KO with Spin Attack.','Up Special','ko'],
 'Luigi':['Jump Scare','Land a Super Jump Punch hit worth 18% or more.','Up Special','heavy'],
 'Mario':['Tornado Alley','Finish a stock with Mario Tornado.','Down Special','ko'],
 'Marth':['Break Point','Take a stock with Shield Breaker.','Neutral Special','ko'],
 'Mewtwo':['Dark Matter','Finish a stock with Shadow Ball.','Neutral Special','ko'],
 'Ness':['Human Missile','Hit an opponent with PK Thunder 2.','Up Special','thunder'],
 'Peach':['Royal Escort','Take a stock with Peach Parasol.','Up Special','ko'],
 'Pikachu':['Storm Warning','Get a KO with Thunder.','Down Special','ko'],
 'Ice Climbers':['Cold Front','Land Ice Shot in three separate punishes in one game.','Neutral Special','three'],
 'Jigglypuff':['Rest Assured','Take a stock with Rest.','Down Special','ko'],
 'Samus':['Fully Armed','Finish a stock with Charge Shot.','Neutral Special','ko'],
 'Yoshi':['Ground Pound','Get a KO with Yoshi Bomb.','Down Special','ko'],
 'Zelda':['Flash Kick','Land a forward or back air worth 12% or more in one hit.','Forward Air','kick'],
 'Sheik':['Thread the Needle','Land Needle Storm in three separate punishes in one game.','Neutral Special','three'],
 'Falco':['Fire in the Sky','Get a KO with Fire Bird.','Up Special','ko'],
 'Young Link':['Fire Starter','Land Fire Bow in three separate punishes in one game.','Neutral Special','three'],
 'Dr. Mario':['Return Prescription','Reflect an opposing projectile with Super Sheet (cape).',null,'cape'],
 'Roy':['Burning Edge','Finish a stock with Flare Blade.','Neutral Special','ko'],
 'Pichu':['Tiny Torpedo','Get a KO with Skull Bash.','Side Special','ko'],
 'Ganondorf':['Warlock’s Fist','Take a stock with Warlock Punch.','Neutral Special','ko']
};
const signatureBadges=new Map(Object.entries(signatureSpecs).map(([fighter,[title,desc,move,kind]])=>[
 fighter,{fighter,id:'signature/'+fighter,title,desc,move,kind,goal:kind==='three'?3:1,
   unit:kind==='three'?'punishes':kind==='ko'?'KO':kind==='cape'?'reflection':'hit',
   tier:'Platinum',icon:kind==='cape'?'shield':kind==='ko'?'flame':'star',signatureMove:true}
]));
function checkSignature(p,event,peak){
  if(!signatureBadges.has(p.character))return;
  if(p.character==='Dr. Mario'){
    if(Number.isInteger(p.sheetFrame))event('signature/Dr. Mario',1,p.sheetFrame);
    return;
  }
  let count=0;
  for(const c of p.combos||[]){
    const moves=c.moves||[];
    for(let i=0;i<moves.length;i++){
      const ev=c.events?.[i],badge=signatureBadges.get(ev?.fighter||p.character);
      if(!badge)continue;
      const {move,kind,id}=badge;
      if(move!==moves[i]&&!(kind==='kick'&&moves[i]==='Back Air'))continue;
      const frame=ev?.frame??c.startFrame;
      if(kind==='three'){peak(id,++count,frame);break}
      if(kind==='ko'&&c.killed&&i===moves.length-1||
         kind==='heavy'&&ev?.damage>=18||
         kind==='kick'&&ev?.damage>=12||
         kind==='nine'&&[363,372].includes(ev?.attackState)||
         kind==='thunder'&&[361,365].includes(ev?.attackState)){
        event(id,1,frame);break;
      }
    }
  }
}
