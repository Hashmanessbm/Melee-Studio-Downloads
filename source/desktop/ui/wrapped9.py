"""Season analysis chapters and highlight selection in the Wrapped closure."""
from pathlib import Path

def apply(s):
    def read(file):
        return Path(__file__).with_name(file).read_text(encoding='utf-8')
    def patch(a,b):
        nonlocal s
        assert s.count(a)==1,(a[:142],s.count(a))
        s=s.replace(a,b,1)
    patch('<script id="arcade-awards">','<style>\n'+read('wrapped9.css')+'\n</style>\n<script id="arcade-awards">')
    patch('function wrapSummary(rows){',read('wrapped9.js')+'\n'+read('wrapped9_movie.js')+'\nfunction wrapSummary(rows){')
    patch('return {pressure,punish,movement,habits};','return {pressure,punish,movement,habits,rows9:rows};')
    patch("  if(key==='overview')return null;", """  if(key==='overview')return null;
  if(Object.hasOwn(seasonFields,key))return seasonChapter(s,key);""")
    patch("    (a.moments.length?'<section class=\"aw-block\">'", """    (a.more||'')+
    (a.moments.length?'<section class="aw-block">'""")
    patch("  function chapterData(){","""  let seasonStep='',seasonMetric;
  if(!isArcade){
    root.capture9=()=>({seasonStep,seasonMetric});
    root.restore9=state=>{
      if(!state)return;
      seasonStep=state.seasonStep||'';seasonMetric=state.seasonMetric;
      const body=shell.querySelector('[data-wr-body]');
      if(body&&recap==='evolution'){chapterData();body.innerHTML=renderWrapped(summary,periodName)}
    };
  }
  function chapterData(){""")
    patch("    summary={...summary,story:wrapChapter(summary,recap)};", """    summary={...summary,seasonStep,seasonMetric};
    summary={...summary,story:wrapChapter(summary,recap)};""")
    patch('title="Export the animated recap • 6 seconds">Export MP4</button>',"""title="Export the animated recap • 6 seconds">Recap MP4</button><button type="button" class="btn" data-w9-auto '+(summary.sample?'disabled title="Import real replays to record a movie"':'title="Choose highlights and make one gameplay MP4"')+'>Season movie</button>""")
    patch("    if(t.matches('[data-wrap-fighter]'))", """    if(t.matches('[data-season-step],[data-season-metric]')){
      const control=t.matches('[data-season-step]')?'[data-season-step]':'[data-season-metric]';
      if(control==='[data-season-step]')seasonStep=t.value;else seasonMetric=Number(t.value);
      chapterData();
      shell.querySelector('[data-wr-body]').innerHTML=renderWrapped(summary,periodName);
      shell.querySelector(control)?.focus({preventScroll:true});return;
    }
    if(t.matches('[data-wrap-fighter]'))""")
    patch('PNG and MP4 use the selected page.','Recap exports use this page. Season movie uses the selected replays.')
    patch("    if('wrapPage' in d){" , """    if('w9Auto' in d){
      const title=shell.querySelector('[data-report-name]')?.value.trim()||[summary.player,scope,periodName,'Highlights'].filter(Boolean).join(' - ');
      return seasonMovie(api,selected,title);
    }
    if('w9Open' in d){
      const a=summary.story?.links?.[Number(d.w9Open)];
      if(a?.g)api.openGame(a.g.id,a.frame);
      return;
    }
    if('wrapPage' in d){""")
    # Use the existing capture pipeline and background job lifecycle, preserving
    # the 'edit' option and prepared media when no new capture is needed.
    patch("     if(Array.from(f('artLevel').options)", """     if(ranges[0]?.seasonMovie){
       f('action').value=ranges.length>1?'combine':'each';
       find('[data-ds-combined] input').value=ranges[0].seasonMovie;
       if(ranges.length===1)find('[data-ds-title]').value=ranges[0].seasonMovie;
     }
     if(Array.from(f('artLevel').options)""")
    return s
