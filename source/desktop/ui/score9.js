  function setScore9(item){
    if(!item)return '<p>Add a video or replay to set the score.</p>';
    const game=gameOf(item);
    const field=(k,title,placeholder,score=false)=>'<label class="ed-field">'+title+'<input data-team9="'+k+'" '+(score?'type="number" min="0" max="99"':'type="text" maxlength="22"')+' value="'+esc(String(item.set9?.[k]??''))+'" placeholder="'+esc(placeholder||'')+'"></label>';
    return '<details class="ed-extras"><summary>Set score · game '+(index(item)+1)+'</summary><div>'+
      '<p>Enter the score before this game. Use the timeline arrows to change game order.</p>'+
      '<div class="bcast9-row">'+field('tag','Player',game?.me?.tag||'Player 1')+field('wins','Wins','0',true)+'</div>'+
      '<div class="bcast9-row">'+field('opp','Rival',game?.opp?.tag||'Player 2')+field('losses','Wins','0',true)+'</div>'+
      '<div class="ed-row">'+act('suggestset9','Suggest scores')+act('clearset9','Clear score')+'</div><p>Suggestions use earlier linked games against the same rival. Check the result before export.</p></div></details>';
  }
  function suggestSet9(){
    const winByPair=new Map(),used=new Map();
    let filled=0;
    for(const x of project.items){
      const g=gameOf(x);
      if(!g)continue;
      const player=p=>p.code||p.tag||('Port '+p.port);
      const a=player(g.me),b=player(g.opp),key=JSON.stringify([a,b].sort());
      if(!winByPair.has(key))winByPair.set(key,new Map());
      const scores=winByPair.get(key);
      const id=JSON.stringify([g.id,key]);
      const before=used.get(id)||new Map(scores);
      x.set9={...x.set9,wins:before.get(a)||0,losses:before.get(b)||0};
      if(!used.has(id)&&typeof g.win==='boolean'){
        used.set(id,before);
        const who=g.win?a:b;scores.set(who,(scores.get(who)||0)+1);
      }
      filled++;
    }
    api.toast(filled?'Review the scores in timeline order.':'Link replays or enter scores manually.');
  }
