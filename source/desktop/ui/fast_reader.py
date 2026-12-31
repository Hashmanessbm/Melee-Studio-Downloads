"""Avoid collecting playback-only data while building a replay summary."""


def apply(html):
    def patch(old, new):
        nonlocal html
        if html.count(old) != 1:
            raise ValueError(('fast reader', html.count(old), old[:90]))
        html = html.replace(old, new)

    # Only the Dr. Mario ownership checks use rollback events in summaries.
    # Keep the complete stage and follower timeline for the replay viewer.
    patch('if(cmd===55||cmd===58||cmd===63||cmd===64||cmd===65)stageData(cmd,p,size);',
          'if((!forAwards||trackSheet)&&(cmd===55||cmd===58||cmd===63||cmd===64||cmd===65))stageData(cmd,p,size);')
    patch('if(cmd===56&&b[p+6]){', 'if(!forAwards&&cmd===56&&b[p+6]){')
    patch('  return {internal:b[t+7],actionFrame:', '''  if(forAwards)return {internal:b[t+7],state:u(t+8),x:float(t+10),y:float(t+14),percent:float(t+22),
   attack:b[t+30],by:b[t+32],stocks:b[t+33],lc:sizes[56]>51?b[t+51]:0,stun:sizes[56]>41?!!(b[t+41]&2):false};
  return {internal:b[t+7],actionFrame:''')

    # Keep the exact hit predicate, including simultaneous trades, without
    # allocating two arrays and two closures for each frame of the replay.
    start = html.index('  const hit=now.map((p,k)=>')
    predicate = html[start:].split('=>', 1)[1].split(');\n', 1)[0]
    patch('  const hit=now.map((p,k)=>'+predicate+');', '  hit[0]=tookHit(now[0],0);hit[1]=tookHit(now[1],1);')
    patch(' const speed=players.map(()=>speedAccumulator(last)),controls=[null,null];',
          ''' const speed=players.map(()=>speedAccumulator(last)),controls=[null,null];
 const hit=[false,false],now=[null,null];
 function tookHit(p,k){return '''+predicate+'''}''')
    patch('  const now=[post(i,0),post(i,1)],frame=i-123;',
          '  now[0]=post(i,0);now[1]=post(i,1);const frame=i-123;')
    patch('  const changed=now.some((p,k)=>p.stocks!==prev[k].stocks);',
          '  const changed=now[0].stocks!==prev[0].stocks||now[1].stocks!==prev[1].stocks;')
    return html
