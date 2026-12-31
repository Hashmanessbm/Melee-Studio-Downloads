"""Connect Combo Studio's manual audio mix to the player and both exporters."""
from pathlib import Path


def apply(s):
    def patch(old, new):
        nonlocal s
        if s.count(old) != 1:
            raise ValueError(('combo_audio', s.count(old), old[:90]))
        s = s.replace(old, new)

    def source(ext):
        return Path(__file__).with_suffix(ext).read_text(encoding='utf-8')

    marker = '<script id="arcade-editor">'
    patch(marker, '<style>\n' + source('.css') + '</style>\n' + marker)
    patch('  function createAudio() {', source('.js') + '\n  function createAudio() {')
    patch("          note('Listening for beats in '+f.name+'…');",
          """          if(mode==='montage'){
            note('Opening '+f.name+'…');
            const song=await comboDecodeSong(f);
            comboSetSong(song);
          }else{
          note('Listening for beats in '+f.name+'…');""")
    patch("project.track={name:f.name,buffer,start:0,...await analyzeTrack(buffer)};",
          "project.track={name:f.name,buffer,start:0,...await analyzeTrack(buffer)};\n          }")

    # The speaker volume is downstream of the mix. Monitoring and recording
    # share one schedule even when a preview starts midway through the song.
    patch('      musicPlay(t0);',
          """      if(mode==='montage'){
        comboGameMix(bus.gain,timeline,start,t0);
        soundtrack=comboPlaySong(audio,musicBus,timeline.length,start,t0);
      }else musicPlay(t0);""")
    patch('    bus.gain.value=project.game;',
          """    if(mode==='montage')return audio;
    bus.gain.value=project.game;""")
    patch('              if(!item.audioNode) {',
          """              if(mode==='montage')comboConnectVideo(item);
              else if(!item.audioNode) {""")
    patch('if(upcoming?.video && Math.abs(upcoming.video.currentTime-upcoming.from)>.01)',
          'if(upcoming?.video && upcoming.video!==video && Math.abs(upcoming.video.currentTime-upcoming.from)>.01)')

    # Fixed-frame export, including dual-format mix cache invalidation.
    patch('const audioNeeded=(project.game&&',
          "const audioNeeded=mode==='montage'?comboNeedsAudio(seq):(project.game&&")
    patch('    gain.gain.value=project.game;gain.connect(limiter);',
          """    if(mode==='montage')comboGameMix(gain.gain,timeline,0,0);
    else gain.gain.value=project.game;
    gain.connect(limiter);""")
    patch('if(item.file && item.giAudio!==null && project.game){',
          "if(mode==='montage'?comboMaster()&&comboHasGameSound(clip):item.file && item.giAudio!==null && project.game){")
    patch('    if(project.track && project.music){',
          """    if(mode==='montage'){
      const mix=context.createGain();mix.connect(limiter);
      comboPlaySong(context,mix,timeline.length,0,0);
    }else if(project.track && project.music){""")
    patch('      track&&[id(track.buffer),track.start,musicDuration()],',
          """      mode==='montage'?[comboMaster(),track&&id(track.buffer),comboMusicBounds(seq.length),seq.clips.map(comboClipSound)]:
      track&&[id(track.buffer),track.start,musicDuration()],""")
    return s
