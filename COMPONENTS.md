# Melee Studio components

The Main and Full ZIPs include the same Melee Studio application. Full adds 14 optional launchers. The smaller Patch ZIPs omit FFmpeg. The updater verifies your installed encoder against the new release before reusing it. Open **Support Files → About → Source.zip** for the application source and build inputs. Read **desktop → BUILD.txt** inside that archive to build the desktop editions. The Silhouettes view reads fighter data from the player's own game image. Its source and dependency notices are in the archive.

[Browse the released application source](source/) or [read the bundled notices](source/Third%20Party.txt). The [complete archive](https://raw.githubusercontent.com/Hashmanessbm/Melee-Studio-Downloads/main/source/Source.zip) includes the model renderer dependencies and their original license files.

## Video encoder

The unmodified Windows x64 FFmpeg 9.0.2 essentials executable runs as a separate program. Its SHA-256 digest is `3256173f3f8bffd7df12227c68adf68025edb1832273a9530688a7bb1ed8edec`. The distribution includes the GPL v3 text and encoder configuration flags in **Support Files → About**.

- [FFmpeg 9.0.2 source archive](https://ffmpeg.org/releases/ffmpeg-9.0.2.tar.xz) and [tagged source tree](https://github.com/FFmpeg/FFmpeg/tree/n9.0.2)
- [Gyan Windows builds](https://www.gyan.dev/ffmpeg/builds/) and [versioned build archive](https://github.com/GyanD/codexffmpeg/releases/tag/9.0.2)
- [imageio-ffmpeg 0.8.2 distribution](https://pypi.org/project/imageio-ffmpeg/0.8.2/) and [source](https://github.com/imageio/imageio-ffmpeg)

The executable is taken from the 64-bit Windows imageio-ffmpeg wheel, whose SHA-256 digest is `c5d528e1daa9c17c71d7a600c31e1a0983ca739a20dd014159b2b7431b0b1ea7`. The app can also use a compatible encoder selected in Capture setup. Component licenses and notices apply.
