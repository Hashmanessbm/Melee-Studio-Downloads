"""Share one saved roster across the two fighter-aware achievement views."""
from pathlib import Path


def apply(html):
    anchor = 'function boardSummary(s,board,chosen){'
    assert html.count(anchor) == 1
    source = Path(__file__).with_suffix('.js').read_text(encoding='utf-8')
    return html.replace(anchor, source + '\n' + anchor)
