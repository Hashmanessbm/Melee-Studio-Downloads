// null follows the played roster in Fighter combos. An empty set is an
// explicit Clear, which must survive remounts, year changes and restarts.
function fighterSelection(store,demo,player){
  const legacy='studio.fighters.8.'+JSON.stringify([demo,player]);
  const shared=legacy+'.shared';
  function read(key){
    try{
      const value=JSON.parse(store.getItem(key));
      if(value==='auto'&&key===shared)return null;
      if(Array.isArray(value)){
        const fighters=new Set(value.filter(name=>routesByFighter.has(name)));
        if(fighters.size||!value.length)return fighters;
      }
    }catch{}
    return undefined;
  }
  let selected=read(shared);
  if(selected===undefined){
    // On upgrade honor Main list pins first, then an old My fighters filter.
    // Never write just by opening a tab or overwrite either legacy setting.
    selected=read(legacy+'.main')??read(legacy)??null;
  }
  const empty=new Set();
  return {
    get auto(){return selected===null},
    forBoard(board,played){
      if(board==='base')return empty;
      return selected??(board==='fighters'?played:empty);
    },
    save(next){
      selected=next;
      store.setItem(shared,JSON.stringify(next===null?'auto':[...next]));
    }
  };
}
