function exportView(ids,ports=new Map()){
 const pinned=new Map();
 for(const id of new Set(ids)){
   let game=editorLookup.get(id);const entry=pool.get(id);
   if(!game||!entry)throw Error('This replay is no longer available.');
   const side=entry.raw.players.findIndex(p=>p.port===ports.get(id));
   if(side>=0&&game.me.port!==ports.get(id)){
     game={...game,me:entry.raw.players[side],opp:entry.raw.players[1-side],win:entry.raw.winner<0?null:entry.raw.winner===side};
   }
   pinned.set(id,{game,entry,src:cache.get(id)||entry.src});
 }
 const view={
   editorGame(id,port){
     const game=pinned.get(id)?.game;
     if(!game||port==null||port===game.me.port)return game;
     const i=game.players.findIndex(p=>p.port===port);
     return i<0?game:{...game,me:game.players[i],opp:game.players[1-i],win:game.winner<0?null:game.winner===i};
   },
   getReplayFile:id=>pinned.get(id)?.entry?.file||pinned.get(id)?.entry?.source,
   info(id,sec,card){const row=pinned.get(id);return row&&Replays.info(row.src,card||row.game,sec)},
   async ready(){
     for(const [id,row] of pinned){
       if(!row.src){
         const file=row.entry.file||await ClipShelf.load(row.entry.source);
         row.src=Replays.index(await file.arrayBuffer(),row.game.name);
       }
     }
   },toast
 };
 return view;
}
