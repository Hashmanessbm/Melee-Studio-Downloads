"""Expandable clip history on each earned badge in Achievement Arcade."""
from pathlib import Path


def apply(s):
    def patch(old, new):
        nonlocal s
        if s.count(old) != 1:
            raise ValueError(("achievement_list", s.count(old), old[:90]))
        s = s.replace(old, new)

    def read(ext):
        return Path(__file__).with_suffix(ext).read_text(encoding="utf-8")

    marker = '<script id="arcade-awards">'
    patch(marker, '<style>\n' + read('.css') + '</style>\n' + marker)
    patch('function tile(b,i){', read('.js') + '\nfunction tile(b,i){')
    patch("""(b.earned?'<div class="aw-date">✓ &nbsp; '+esc(date(b.at.t))+'</div><div class="aw-buttons">""",
          """(b.earned?achievementCountButton(b,i)+'<div class="aw-buttons">""")
    patch('  function updateTiles(){', """  const closeClips=isArcade?watchAchievementClips(root,shell,api,()=>summary.bag):null;
  function updateTiles(){
    closeClips?.();""")
    patch('  draw();\n}\nwindow.Awards={mount};',
          '  draw();\n  return closeClips;\n}\nwindow.Awards={mount};')
    patch('Badges use the games in this selection. A dated unlock',
          'Click an earned card or its count to see each clip. Badges use the games in this selection. A dated unlock')
    return s
