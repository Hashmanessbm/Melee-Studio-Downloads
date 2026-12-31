"""Wire the update panel into the shared desktop bridge before program selection."""
from pathlib import Path
import re


def apply(html):
    def insert(old, new):
        nonlocal html
        assert html.count(old) == 1, old
        html = html.replace(old, new)

    def source(ext):
        return Path(__file__).with_suffix(ext).read_text(encoding='utf-8')

    # core9 can be omitted in a partial feature build.
    footer = re.search(r'<div class="version">STUDIO &nbsp; / &nbsp; DESKTOP &nbsp; • &nbsp; [89]\.0</div>', html)
    assert footer, 'Missing desktop version footer'
    insert(footer[0], '''<button type="button" class="nav-btn" id="updates10" aria-haspopup="dialog">
<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
<path d="M12 3v12m-5-5 5 5 5-5M4 15v4a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-4"/></svg>
Updates <small>v__STUDIO_DISPLAY_VERSION__</small></button>
<a class="nav-btn up10-bug" href="https://github.com/Hashmanessbm/Melee-Studio-Downloads/issues/new/choose" target="_blank" rel="noopener noreferrer">
<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
<path d="M12 17H5l-3 4V4h20v13H12zM12 7v4m0 3h.01"/></svg>Report a bug ↗</a>''')
    insert('</head>', '<style>\n'+source('.css')+'\n</style></head>')
    bridge = ' function connect(a){\n   api=a;refreshPerformance();'
    insert(bridge, source('.js')+'\n'+bridge+'connectUpdates();')
    guide = "modal('Quick guide',`"
    insert(guide, guide+'''<p class="up10-help">Check for a new version under <b>Updates</b>. Found a bug? <a href="https://github.com/Hashmanessbm/Melee-Studio-Downloads/issues" target="_blank" rel="noopener noreferrer">Browse existing reports ↗</a> or select <b>Report a bug</b> in the sidebar. Reports are public, so leave out private details.</p>''')
    return html
