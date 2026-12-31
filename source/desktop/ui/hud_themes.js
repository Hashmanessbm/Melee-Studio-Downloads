// HUD-only presets. These use the normal palette editor and have no image,
// animation, or artwork layer. Saved edits keep their frame independently
// of the id and name assigned to the copy.
window.HudFrames = (() => {
  'use strict';
  // Stable id, title, background, panel, primary, secondary, text.
  const designs = [
    ['hud-frost',    'Frostbite',     '#061421','#102d48','#78ebff','#a3b6ff','#f1fbff'],
    ['hud-ember',    'Afterburn',     '#1c0c09','#431e13','#ff975f','#ffe06c','#fff4dc'],
    ['hud-violet',   'Ultraviolet',   '#130726','#301853','#c294ff','#ff90d8','#fff0ff'],
    ['hud-lagoon',   'Sea Glass',     '#041918','#0c3632','#50feda','#bbfa95','#edfff9'],
    ['hud-pop',      'Candy Rush',    '#230d20','#4b1c39','#ff8cad','#7ce3ff','#fff2fa'],
    ['hud-graphite', 'Graphite',      '#090a0c','#23252a','#ffffff','#adb8c4','#f1f4fa'],
    ['hud-voltage',  'High Voltage',  '#131809','#293217','#dcff45','#b4aaff','#f6ffe1'],
    ['hud-redline',  'Redline',       '#1c080e','#3b1820','#ff7078','#ffe8ec','#fff4ed'],
    ['hud-gold',     'Gold Standard', '#171305','#342811','#ffd568','#fff1bd','#fffbec'],
    ['hud-blue',     'Blue Hour',     '#060d28','#152f64','#82bbff','#ffbf93','#edf4ff'],
    ['hud-sakura',   'Sakura',        '#241126','#482843','#ffc1de','#ffe791','#fff6fc'],
    ['hud-phosphor', 'Phosphor',      '#031007','#0f2e1c','#73ff96','#cbffb3','#efffe7'],
    ['hud-hashmane', 'Hashmane',      '#10121d','#1e2433','#bcf55c','#ff99b2','#fff9f2']
  ];
  const builtins = designs.map(([id, title, ...palette]) => [id, title, 'none', ...palette]);
  const ids = new Set(builtins.map(t => t[0]));

  const secret='hud-hashmane',key='studio.v9.hashmane.unlocked';
  const unlocked=()=>StudioPrefs.getItem(key)==='1';
  function unlock(){
    if(unlocked())return false;
    StudioPrefs.setItem(key,'1');
    window.dispatchEvent(new Event('studio-preferences-loaded'));
    return true;
  }

  function hashMark(c,x,y,size,ink){
    c.save();
    c.translate(x,y);
    c.scale(size,size);
    c.beginPath();
    for(const d of [-.18,.18]){
      c.moveTo(d+.09,-.45);c.lineTo(d-.09,.45);
      c.moveTo(-.45,d);c.lineTo(.45,d);
    }
    c.lineCap='round';
    c.lineWidth=.13;
    c.strokeStyle=ink;
    c.stroke();
    c.restore();
  }

  // All detailing stays inside the original bounds of each input. The
  // pressed/released contrast and the meanings of the input icons are fixed.
  function panel(c,x,y,w,h,t,ink,lit=true) {
    const style = t.hudFrame;
    const unit = Math.min(w,h);
    const line = Math.min(unit*.12, Math.max(1,unit * (lit ? .025 : .016)));
    const d = line / 2, r = unit * .13;
    const edge = lit ? ink : ink + '85';
    const other = ink === t.accent ? t.accent2 : t.accent;
    c.save();
    c.translate(x,y);
    c.lineJoin = 'round';
    c.lineCap = 'butt';
    c.lineWidth = line;
    c.fillStyle = lit ? t.panel : t.bg;
    c.strokeStyle = edge;
    const rounded = (inset, radii) => {
      const fn = c.roundRect ? 'roundRect' : 'rect';
      c[fn](inset,inset,w-2*inset,h-2*inset,radii);
    };
    c.beginPath();
    // Facets can be applied independently to the four corners.
    function cut(a,b,e,f) {
      c.moveTo(d+a,d);
      c.lineTo(w-d-b,d); c.lineTo(w-d,d+b);
      c.lineTo(w-d,h-d-e); c.lineTo(w-d-e,h-d);
      c.lineTo(d+f,h-d); c.lineTo(d,h-d-f);
      c.lineTo(d,d+a); c.closePath();
    }
    switch (style) {
      case 'hud-frost':   cut(r,r,r,r); break;
      case 'hud-ember':   cut(0,0,r,r); break;
      case 'hud-voltage': cut(r*1.4,0,r*1.4,0); break;
      case 'hud-redline': cut(0,r*1.45,0,r*1.45); break;
      case 'hud-gold':    cut(r*1.8,r*1.8,r*1.8,r*1.8); break;
      case 'hud-hashmane':rounded(d,[r*1.7,r*.5,r*1.7,r*.5]); break;
      case 'hud-violet':  rounded(d,r); break;
      case 'hud-lagoon':  rounded(d,r*2.6); break;
      case 'hud-pop':     rounded(d,r*1.7); break;
      case 'hud-sakura':  rounded(d,[2*r,.35*r,2*r,.35*r]); break;
      default:            c.rect(d,d,w-line,h-line);
    }
    // Keep the distinguishing rim, without an opaque panel over gameplay.
    if(t.floatingHUD)c.globalAlpha*=.45;
    else c.fill();
    c.strokeStyle = style==='hud-graphite' ? ink+'45' : edge;
    c.stroke();
    c.fillStyle = edge;
    // Restrict secondary marks to the rim, away from glyphs and frame numbers.
    switch (style) {
      case 'hud-hashmane':
        hashMark(c,unit*.135,unit*.135,unit*.15,edge);
        c.fillStyle=lit?other:edge;
        c.fillRect(w-unit*.45,h-line*1.9,unit*.17,line*1.9);
        break;
      case 'hud-graphite':
        for(const i of [0,1])for(const j of [0,1]){
          c.fillRect(i*w,j*h,(1-2*i)*r*1.55,(1-2*j)*line*1.3);
          c.fillRect(i*w,j*h,(1-2*i)*line*1.3,(1-2*j)*r*1.55);
        }
        break;
      case 'hud-ember':
        c.fillRect(0,0,w,line*2.3);
        c.fillStyle = lit ? other : edge;
        c.fillRect(w*.7,0,w*.3,line*2.3);
        break;
      case 'hud-violet':
      case 'hud-gold':
        c.lineWidth = line*.48;
        c.strokeStyle = lit ? other : edge;
        if(style==='hud-violet'){
          c.beginPath();rounded(2*line,r*.82);c.stroke();
        }else{
          c.beginPath();c.moveTo(.3*w,line*2.2);c.lineTo(.7*w,line*2.2);
          c.moveTo(.3*w,h-line*2.2);c.lineTo(.7*w,h-line*2.2);c.stroke();
        }
        break;
      case 'hud-voltage':
        for(let i=0;i<3;i++)c.fillRect(w-(i+1)*r*.79,0,r*.45,line*2.35);
        break;
      case 'hud-redline':
        c.fillRect(0,0,line*2.3,h*.60);
        c.fillRect(w-line*2.3,h*.4,line*2.3,h*.6);
        break;
      case 'hud-blue':
        c.fillRect(0,0,w,line*1.6);
        c.fillStyle = lit ? other : edge;
        c.fillRect(0,h-line*1.6,w,line*1.6);
        break;
      case 'hud-phosphor':
        for(let i=0;i<3;i++)c.fillRect(0,(i+1)*r*.77,r*.5,line);
        c.fillRect(w-r*1.4,h-line*2.0,r*1.4,line*2.0);
        break;
      case 'hud-pop':
        c.fillStyle = lit ? other : edge;
        c.fillRect(w*.3,0,w*.4,line*1.9);
        c.fillRect(w*.3,h-line*1.9,w*.4,line*1.9);
        break;
    }
    c.restore();
  }
  return Object.freeze({builtins, valid:id=>ids.has(id), panel,secret,unlocked,unlock,hashMark});
})();
