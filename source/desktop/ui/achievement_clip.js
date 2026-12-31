// An achievement occurrence refers to the original replay. Loading a row
// does not copy footage or start a separate render for every completion.
function openAchievementClip(api,occurrence,badge,index){
  const g=occurrence?.g;
  const last=Math.round(g?.duration*60)-124;
  if(!g||!Number.isFinite(last)||last< -123||!api.editorGame(g.id)){
    return api.toast('This match is unavailable. Add its replay to the library to open this clip.');
  }
  const bound=f=>Math.max(-123,Math.min(last,Math.round(f)));
  const frame=bound(Number.isFinite(occurrence.frame)?occurrence.frame:last);
  const start=Number.isFinite(occurrence.startFrame)?Math.min(occurrence.startFrame,frame):frame;
  const end=Number.isFinite(occurrence.endFrame)?Math.max(occurrence.endFrame,frame):frame;
  const name=achievementClipTitle(occurrence);
  const range={id:g.id,port:g.me.port,startFrame:bound(start-120),endFrame:bound(end+120),name};
  const achievementClip={title:badge.title,name,frame,index,count:badge.completions.length};
  api.go('ghost',{id:g.id,frame,range,achievementClip});
}
