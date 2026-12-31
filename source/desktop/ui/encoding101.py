"""Optimise offline rendering after the desktop editor patches have run."""
from pathlib import Path


def apply(html):
    def patch(old, replacement):
        nonlocal html
        if html.count(old) != 1:
            raise ValueError(('encoding101', html.count(old), old[:90]))
        html = html.replace(old, replacement)

    marker = "window.ClipMP4=(()=>{\n 'use strict';"
    patch(marker, marker + '\n' + Path(__file__).with_name('encoding101.js').read_text(encoding='utf-8'))
    patch("const cfg=await config(width,height,preference);check();",
          """const cfg=await config(width,height,preference);check();
  const responsive=fastCodec101();""")
    patch("while(encoder.encodeQueueSize>2){await tick();verify()}",
          """if(encoder.encodeQueueSize>2)await waitQueue101(encoder,responsive,verify);""")
    patch("if(i%6===0||i===frames-1){update(i+1,frames);await tick()}",
          """if(i%6===0||i===frames-1){update(i+1,frames);await yieldCodec101(responsive)}""")
    patch("if(j%131072===0)await tick();",
          """if(j%131072===0)await yieldCodec101(fastCodec101());""")
    patch('await encoder.flush();verify();',
          'await flushCodec101(encoder,responsive,verify);verify();')
    # Partial internal development builds may omit the dual format editor.
    if 'function renderFormats9(' in html:
        patch('const mix=audioNeeded?await audioMix(frames,check,seq,batch?.audio):null;',
              'const mix=audioNeeded?await exportMix101(frames,check,seq,batch?.audio):null;')
    return html
