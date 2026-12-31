"""Record qualifying moments while running the existing achievement rules."""
from pathlib import Path


def apply(s):
    def patch(old, new):
        nonlocal s
        if s.count(old) != 1:
            raise ValueError(('achievement_counts', s.count(old), old[:100]))
        s = s.replace(old, new)

    js = Path(__file__).with_suffix('.js').read_text(encoding='utf-8')
    patch('function summarize(rows,includeFighters=true) {', js + """
function summarize(rows,includeFighters=true,collect=true) {
  const history=collect?achievementHistory():null;
  if(collect){
    const ids=new Set();
    rows=rows.filter(({g})=>{
      const key=g.id||g;
      if(ids.has(key))return false;
      ids.add(key);return true;
    });
  }""")
    patch('}else summary=summarize(selected,false);', '}else summary=summarize(selected,false,false);')
    patch('  for(const b of bag){if(!byId.has(b.id))', '  for(const b of bag){b.completions=collect&&rows.length>1000?new CompletionLog(rows):[];if(!byId.has(b.id))')
    patch('  let streak=0;\n  for(const row of rows) {', '  let streak=0,gameIndex=-1;\n  for(const row of rows) {\n    gameIndex++;')
    patch('    const event = (id,n=1,frame,peak=false)=>{', """    const record=history?.(g,t,gameIndex);
    const event = (id,n=1,frame,peak=false,c,value)=>{""")
    patch("""          b.close9={g,t,frame,score:b.n/b.goal,hint};
        }""", """          b.close9={g,t,frame,score:b.n/b.goal,hint};
        }
        record?.(b,n,frame,peak,was,c,value);""")
    patch('const peak=(id,n,frame)=>event(id,n,frame,true);',
          'const peak=(id,n,frame,c,value)=>event(id,n,frame,true,c,value);')

    # The historical record remains the largest result. Reset only completed
    # collections so another full set can qualify under the same rule.
    patch('stages.add(home);tour.left=', 'stages.add(home);if(!tour.earned)tour.left=')
    patch("peak('tour',stages.size,final?.frame);",
          "peak('tour',stages.size,final?.frame);if(stages.size===tour.goal)stages.clear();")
    patch("peak('gauntlet',rivals.length,final?.frame);",
          "peak('gauntlet',rivals.length,final?.frame);if(rivals.length===3)rivals.length=0;")
    patch("peak('pair',previous!=null&&k.frame>previous&&k.frame-previous<=720?2:1,k.frame);",
          """const paired=previous!=null&&k.frame>previous&&k.frame-previous<=720;
      peak('pair',paired?2:1,k.frame,paired?{startFrame:previous,endFrame:k.frame}:null);""")
    patch("peak('mix',variety.get(p.character).size,k.frame);",
          "peak('mix',variety.get(p.character).size,k.frame,null,title);")
    patch("if(seen.size>=games||seen.has(match))continue;", "if(seen.has(match))continue;")
    patch("event(id,1,run[from].frame);", "event(id,1,run[from].frame,false,c);")
    for call in ("peak('airset',[...known].filter(m=>aerialSet.has(m)).length,c.startFrame)",
                 "peak('freestyle',known.size,c.startFrame)", "peak('twin',++fromZero,c.startFrame)",
                 "peak('falcon3',n,c.startFrame)", "peak('chain',hits,c.startFrame)",
                 "peak('big',dmg,c.startFrame)", "peak('unique',longest,c.startFrame)"):
        patch(call,call[:-1]+',c)')
    for key in ('double','ztd'):
        patch(f"event('{key}',1,c.startFrame)",f"event('{key}',1,c.startFrame,false,c)")
    patch("        if(isFalcon(p)&&air(m))event('air',1,c.startFrame);", '')
    patch('      let start=0,longest=0;', """      if(isFalcon(p))for(let i=0;i<seq.length;i++){
        if(air(seq[i]))event('air',1,c.events?.[i]?.frame??c.startFrame,false,c);
      }
      let start=0,longest=0;""")

    # Signature hits can occur several times in a single punish. Three-punish
    # badges still count only one occurrence of their move in each punish.
    patch("  let count=0;\n  for(const c of p.combos||[]){", """  let count=0;
  for(const c of p.combos||[]){
    let contributed=false;""")
    patch("if(kind==='three'){peak(id,++count,frame);break}", """if(kind==='three'){
        if(!contributed)peak(id,++count,frame,c);
        contributed=true;continue;
      }""")
    patch("        event(id,1,frame);break;", "        event(id,1,frame,false,c);continue;")

    # Dr. Mario's older summary retains just the first detected transfer. Keep
    # it readable. A rescan updates only first-only records with a reflection.
    patch("||doc.sheetFrame!=null||before.owner", "||before.owner")
    patch("doc.sheetFrame=frame;break", """doc.sheetFrame??=frame;
         const frames=doc.sheetFrames??=[];
         if(frames.at(-1)!==frame)frames.push(frame);
         break""")
    patch("    if(Number.isInteger(p.sheetFrame))event('signature/Dr. Mario',1,p.sheetFrame);",
          """    for(const f of p.sheetFrames??[p.sheetFrame])if(Number.isInteger(f))event('signature/Dr. Mario',1,f);""")
    patch("!g.demo&&!g.signatureVersion&&", """!g.demo&&(!g.signatureVersion||
    (Number.isInteger(g.me.sheetFrame)&&!Array.isArray(g.me.sheetFrames)))&&""")
    patch('async function restoreCatalog(since=', """function currentAwardData(raw){
  return !!raw.signatureVersion&&!raw.players.some(p=>Number.isInteger(p.sheetFrame)&&!Array.isArray(p.sheetFrames));
}
async function restoreCatalog(since=""")
    patch('if(!old.raw.signatureVersion&&e.raw.signatureVersion)old.raw=e.raw',
          'if(!currentAwardData(old.raw)&&currentAwardData(e.raw))old.raw=e.raw')
    patch('old.raw.signatureVersion===1){','currentAwardData(old.raw)){')
    patch('e.raw.signatureVersion===1)known.push(id);','currentAwardData(e.raw))known.push(id);')
    patch('existing&&!existing.raw.signatureVersion&&raw.signatureVersion;',
          'existing&&!currentAwardData(existing.raw)&&currentAwardData(raw);')
    return s
