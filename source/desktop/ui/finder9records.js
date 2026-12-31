    let recordsFor,recordsOpen=!!old?.recordsOpen,previewPanel=null,returnFilter=old?.returnFilter||null;
    ctrl('backFilters').hidden=!returnFilter;
    function refreshRecords(){
      ctrl('records').setAttribute('aria-expanded',String(recordsOpen));
      const panel=$('.f9-records');
      panel.hidden=!recordsOpen;
      if(!recordsOpen||recordsFor===filter.mine)return;
      recordsFor=filter.mine;
      const stats=personalRecords(items,filter.mine);
      panel.innerHTML='<div class="f9-record-head"><b>Personal records · '+escape(filter.mine||'All characters')+'</b><span>All imported games for this player · Select a record to watch it</span></div>'+
        '<div class="f9-record-grid">'+stats.map(({label,best,ties,value})=>{
          const when=best?.stamp?new Date(best.stamp).toLocaleDateString():'Undated';
          const opponent=best&&(best.game.opp.tag||best.game.opp.character);
          const title=best?best.game.me.character+' vs '+opponent+' · '+best.game.stage+' · '+when+' · '+timecode(best.c.startFrame):'';
          return '<button type="button" '+(best?'data-dc="reveal" data-index="'+best.rank+'" title="'+escape(title)+'"':'disabled')+'><span>'+escape(label)+'</span><strong>'+escape(value)+'</strong><span>'+escape(best?(ties>1?many(ties,'tie')+' · latest':best.game.me.character+' vs '+opponent):'Keep playing')+'</span></button>';
        }).join('')+'</div>';
    }
    function reveal(index){
      const h=items[index];if(!h)return;
      if(!results.includes(h)){
        if(!returnFilter)returnFilter={filter:{...filter},ready:onlyReady,key:current?.key};
        loadSearch({mine:filter.mine===h.game.me.character?filter.mine:''},false,h);
      }
      const at=results.indexOf(h);
      if(at<0)return;
      const pageOfHit=Math.floor(at/PAGE);
      if(current!==h||page!==pageOfHit){page=pageOfHit;select(h);list()}
      $('.dc-result[aria-pressed=true]')?.scrollIntoView({block:'nearest'});
      $('.dc-detail').scrollIntoView({block:'nearest'});
      ctrl('backFilters').hidden=!returnFilter;
    }
    function restoreFilter(){
      if(!returnFilter)return;
      const back=returnFilter;returnFilter=null;
      ctrl('backFilters').hidden=true;
      loadSearch(back.filter,back.filter.more,byKey.get(back.key));
      if(back.ready&&!$('[data-fq-ready]').disabled)$('[data-fq-ready]').click();
      const h=byKey.get(back.key);
      if(h&&current!==h&&results.includes(h)){page=Math.floor(results.indexOf(h)/PAGE);select(h);list()}
    }
