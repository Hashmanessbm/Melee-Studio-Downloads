// Same input edges as the Ghost Inputs meter. The builder takes the button
// table and direction function directly from Barrel to keep the two in sync.
function speedAccumulator(last){
  /* barrel constants */
  const mask=buttons.reduce((m,b)=>m|b[0],0);
  const totals=new Uint32Array(last+2),missing=new Uint32Array(last+2);
  let prev=0,d=-1,c=-1,known=true;
  // Reuse the last direction only for an identical stick sample. Missing
  // input invalidates both directions, even if play resumes at the same tilt.
  let x=0,y=0,cx=0,cy=0;
  function add(i,input){
    const held=input?(input.buttons|(input.l>=.30?64:0)|(input.r>=.30?32:0))&mask:0;
    const main=!input?-1:known&&input.x===x&&input.y===y?d:direction(input.x,input.y,.36);
    const sub=!input?-1:known&&input.cx===cx&&input.cy===cy?c:direction(input.cx,input.cy,.55);
    if(input){x=input.x;y=input.y;cx=input.cx;cy=input.cy}
    let presses=Number(main>=0&&main!==d)+Number(sub>=0&&sub!==c);
    for(let bits=held&~prev;bits;bits&=bits-1)presses++;
    // A missing pre-frame also obscures transitions on the following frame.
    totals[i+1]=totals[i]+(known&&input?presses:0);
    missing[i+1]=missing[i]+Number(!known||!input);
    prev=held;d=main;c=sub;known=!!input;
  }
  return {totals,missing,add};
}
function speedIndex(src,k){
  const a=speedAccumulator(src.last);
  for(let i=0;i<=src.last;i++)a.add(i,src.hasInput&&!src.hasInput(i,k)?null:src.input(i,k));
  return a;
}
function speedCount({totals,missing},start,end){
  const a=start+123,b=end+124;
  if(!Number.isInteger(a)||!Number.isInteger(b)||start<0||end<=start||b>=totals.length||missing[b]!==missing[a])return null;
  return totals[b]-totals[a];
}
// Index 123 is the first playable frame. A transition with no preceding
// sample is unknown and excluded from both the count and the denominator.
function speedTotals({totals,missing}){
  const end=totals.length-1,start=Math.min(123,end);
  return {inputVersion:2,inputs:totals[end]-totals[start],inputFrames:end-start-(missing[end]-missing[start])};
}
