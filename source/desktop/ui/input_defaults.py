"""Keep display names, saved layouts and the Ghost Inputs factory settings in sync."""


def apply(html):
    def patch(old, new, count=1):
        nonlocal html
        if html.count(old) != count:
            raise ValueError(('input_defaults', html.count(old), old[:110]))
        html = html.replace(old, new)

    # Layout keys are shared by the editors, Theme Studio and saved clip looks.
    # Only Ghost and direct capture should change their initial layout.
    buttons = "['classic','Input display'],['actions','Buttons']"
    controllers = "['pad','Controller right'],['split','Controller center'],['solo','Controller only']"
    theme = "['','Use theme layout']"
    patch("['actions','Buttons + sticks']," + controllers + ",['classic','Classic buttons']," + theme,
          buttons + ',' + controllers + ',' + theme)
    patch("['actions','Buttons + sticks']," + theme + ",['classic','Classic buttons']," + controllers,
          buttons + ',' + theme + ',' + controllers)
    patch("['actions','Buttons + sticks'],['pad','Controller right'],['classic','Classic buttons'],['split','Controller center'],['solo','Controller only']",
          buttons + ',' + controllers)
    patch("inputLayout:mode==='ghost'||mode==='montage'?'actions':",
          "inputLayout:mode==='ghost'?'classic':mode==='montage'?'actions':")
    patch("themeId:window.Themes.active().id==='bare'?'bare':'', inputLayout:'',",
          "themeId:window.Themes.active().id==='bare'?'bare':'', inputLayout:id==='ghost'?'classic':'',")
    patch("const presets={inputLayout:'actions',controllerStyle:'pastel'",
          "const presets={inputLayout:'classic',controllerStyle:'pastel'")
    patch("[['sequence','Sequence'],['history','History only'],['current','Current inputs only']]",
          "[['current','Current inputs only'],['sequence','Sequence'],['history','History only']]", 2)
    patch("        if(v==='actions')opts().actionSticks=true;\n", "")
    patch("['same','Same as preview'],['actions','Buttons + sticks']", "['same','Same as preview'],['actions','Buttons']")
    patch("o.hud=true;o.inputLayout='actions';o.actionSticks=true;", "o.hud=true;o.inputLayout='actions';")

    # Ghost used to save the factory settings automatically even without edits.
    # Migrate that combination once. Preserve customized displays, and never
    # apply this migration when loading a saved clip or project.
    patch("      if(!saved&&s.inputLayout==='pad')s.inputLayout='actions';", """
      if(!s||typeof s!=='object')s={};
      if(!saved&&s.inputLayout==='pad')s.inputLayout='classic';
      if(!s.inputDefaultsV4&&(!s.actionOrder||s.actionOrder==='sequence')&&s.actionSticks!==false&&
          (!s.actionSteps||String(s.actionSteps)==='4')&&s.actionStyle!=='line'&&s.actionIcons!=='controller'&&
          !s.actionIPM&&!s.actionFrames&&!s.actionGaps){
        if(s.inputLayout==='actions')s.inputLayout='classic';
        s.actionOrder='current';s.actionSticks=false;
      }""")
    patch("localStorage.setItem('ghost-display-v3',JSON.stringify({...Barrel8.prefs(opts()),",
          "localStorage.setItem('ghost-display-v3',JSON.stringify({inputDefaultsV4:true,...Barrel8.prefs(opts()),")

    # Capture has its own saved fields. Pressing Open in editor or exporting
    # directly must use the same choices, including the optional stick pair.
    patch("pref.layout:'actions')+", "pref.layout:'classic')+")
    patch("pref.actionOrder||'sequence'", "Barrel8.prefs(pref).actionOrder")
    patch("toggle('sticks','Moving controller sticks',pref.sticks!==false)",
          "toggle('actionSticks','Keep both sticks visible',pref.actionSticks===true)+toggle('sticks','Moving controller sticks',pref.sticks!==false)")
    patch("f('actionOrder').closest('label').hidden=manual||layout!=='actions';",
          """f('actionOrder').closest('label').hidden=manual||layout!=='actions';
       f('actionSticks').closest('label').hidden=manual||layout!=='actions';""")
    patch("if(settings.layout==='actions'&&settings.actionOrder)o.actionOrder=Barrel8.prefs(settings).actionOrder;",
          """if(settings.layout==='actions'){
      o.actionOrder=Barrel8.prefs(settings).actionOrder;
      o.actionSticks=settings.actionSticks===true;
    }""")
    patch("actionOrder:Barrel8.prefs(settings).actionOrder,", "actionOrder:Barrel8.prefs(settings).actionOrder,actionSticks:settings.actionSticks===true,", 2)

    # Theme Studio uses a grid rather than a select. The classic style is the
    # editable HUD, not the controller style with an independent Classic name.
    patch("actions:'Buttons + sticks',classic:'Classic'", "classic:'Input display',actions:'Buttons'")
    start = html.index("  ['actions','Buttons + sticks','Live sticks and grouped button presses'")
    stop = html.index("  ['pad','Controller right','Both stick trails", start)
    action, classic = html[start:stop].splitlines(keepends=True)
    patch(action + classic, classic.replace("'Classic'", "'Input display'") +
          action.replace("'Buttons + sticks','Live sticks and grouped button presses'", "'Buttons','Show current inputs as button icons'"))
    patch("Action sequence with live analog sticks", "Current inputs only")
    patch("In Ghost Inputs, select this theme and choose Buttons + sticks. Use the editor to change steps and icons.",
          "Choose Buttons in Ghost Inputs. Use Order to show a sequence or history. Turn on Keep both sticks visible to show them continuously.")
    patch("Pick <b>Buttons + sticks</b> for the Barrel layout with two live sticks. Arcade cards highlight the current step. History only hides future inputs.",
          "Ghost Inputs starts with <b>Input display</b>. Choose <b>Buttons</b> for <b>Current inputs only</b>. Use Order to show a sequence or history. Turn on <b>Keep both sticks visible</b> to show the sticks even at rest.")
    return html
