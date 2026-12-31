"""Route the old montage entry points to Combo Studio without changing IDs."""


def apply(s):
    def patch(old, new):
        nonlocal s
        assert s.count(old) == 1, (old, s.count(old))
        s = s.replace(old, new)

    # Keep the route, history, presets and standalone build key stable. Place
    # the sequence editor by the clipper in the sidebar and on the home page.
    patch("['clipper','cinema','rhythm','ghost','anatomy','broadcast','themes','vertical','montage']",
          "['clipper','montage','cinema','rhythm','ghost','anatomy','broadcast','themes','vertical']")
    patch("montage:['Montage Factory','Trim, reorder and score a collection of clips.'",
          "montage:['Combo Studio','Make a combo video. Cut clips, mix music and place effects by hand.'")
    patch("montage:'compilation clips'",
          "montage:'montage factory compilation clips manual timeline editor soundtrack sequence projects'")
    patch("montage:'Montage_Factory'", "montage:'Combo_Studio'")
    patch("montage:'Montage Factory'", "montage:'Combo Studio'")
    patch("['montage','Montage Factory']", "['montage','Combo Studio']")
    patch("Next, export one combined MP4 or choose Open in editor for Montage Factory.",
          "Export one combined MP4 or choose Open in editor to continue in Combo Studio.")
    # Sending source footage to a manual project keeps its own canvas,
    # input display and export mix. Direct MP4 actions still use this dialog.
    patch("     let customFrame=false;",
          """     const intoCombo=()=>f('action').value==='edit'&&f('mode').value==='montage';
     let customFrame=false;""")
    patch("       for(const option of f('height').options){",
          """       const manual=intoCombo();
       for(const name of ['frameFormat','layout','artLevel','theme','controllerStyle'])
         f(name).closest('label').hidden=manual;
       find('.ds-checks').hidden=manual;
       f('height').closest('label').hidden=manual&&prepared;
       for(const option of f('height').options){""")
    patch("StudioFormat.size(f('dual9')?.checked?'16:9':f('frameFormat').value,option.value)",
          "StudioFormat.size(manual||f('dual9')?.checked?'16:9':f('frameFormat').value,option.value)")
    patch("f('actionOrder').closest('label').hidden=layout!=='actions';",
          "f('actionOrder').closest('label').hidden=manual||layout!=='actions';")
    patch("find('#ds-hint').textContent=direct&&",
          """find('#ds-hint').textContent=manual?'Combo Studio adds these clips to your timeline and keeps your project settings.':direct&&""")
    patch("localStorage.setItem('desk-preferences',JSON.stringify(prefs))",
          "localStorage.setItem('desk-preferences',JSON.stringify(intoCombo()?{...pref,height:prefs.height}:prefs))")
    # Standalone title substitution must not suggest a nonexistent Combo Studio.exe.
    patch("Reopen Melee Studio.exe.", "Reopen the app from its extracted folder.")

    # Preserve the provenance of existing records. Searching for either
    # product name should find cuts saved on both sides of the upgrade.
    patch("const text=[r.name,label(r),r.app,r.replay?.name",
          """const source = (r.app || '').toLowerCase();
      const alias = source==='montage factory'?'combo studio':source==='combo studio'?'montage factory':'';
      const text=[r.name,label(r),r.app,alias,r.replay?.name""")

    # The same guide is embedded in each executable. Avoid offering routes
    # in standalone tools whose navigation doesn't include the editor.
    patch("Closing clears the working timeline, while saved cuts stay available.",
          "Save your work before closing. Shared clips keeps individual cuts.")
    guide = """ ${Object.hasOwn(tools,'montage')?`<h3>Make a combo video</h3>
 <p>In Combo Studio, add videos or open <b>Shared clips</b> and select <b>Combo Studio</b> under <b>Open in</b>. Arrange your cuts, add music and place effects by hand. Choose <b>Save</b> to keep the project for later. Use <b>Projects</b> to reopen it or <b>Export MP4</b> to make a video.</p>
 <button class="btn" data-go="montage">Open Combo Studio</button>`:''}"""
    anchor = ' <div class="row"><button class="btn primary" data-go="ghost">Ghost Inputs</button><button class="btn" data-go="library">Replay library</button>'
    patch(anchor, guide + '\n' + anchor)
    return s
