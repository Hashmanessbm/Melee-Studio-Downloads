<img align="left" src="Studio.svg" alt="" width="76" />

# Melee Studio

Review Slippi replays, see your inputs frame by frame, and turn your best plays into highlight movies. Runs on Windows x64.

**[Browse the v10.5.1 source](source/)** · [Download Source.zip](https://raw.githubusercontent.com/Hashmanessbm/Melee-Studio-Downloads/main/source/Source.zip) · [Rebuild and verify the Windows app](source/README.md#rebuild-the-windows-app)

## Download v10.5.1 for Windows

**[Download Melee Studio (Main)](https://github.com/Hashmanessbm/Melee-Studio-Downloads/releases/latest/download/Melee_Studio_Main.zip)** · All 15 tools in one app

[Full package with separate launchers](https://github.com/Hashmanessbm/Melee-Studio-Downloads/releases/latest/download/Melee_Studio_Full.zip) · [All releases](https://github.com/Hashmanessbm/Melee-Studio-Downloads/releases) · [SHA-256 checksums](https://github.com/Hashmanessbm/Melee-Studio-Downloads/releases/latest/download/SHA256SUMS.txt)

Choose **Main** above for the full set of tools in one window. No GitHub account needed. The **Patch** ZIPs are for the in-app updater only. For the application code, use **Browse the v10.5.1 source** above. The automatic source links on older release pages contain the project page as it looked at the time.

**Already using v10?** Open **Updates** → **Check now** → **Small update** → **Download**. Finish any jobs, then click **Launch Studio**. Use the new folder next time.

**Upgrading from v9 or earlier?** Download the app once using one of the links above. Finish active jobs, then extract to a new folder. Use the same Windows account to keep your library.

**Ghost Inputs in v10.5.1** brings Combo Finder gameplay, inputs and audio into closer sync in previews and MP4s. To fix an older combo linked to a replay, choose **View → Dolphin · resync combo** and export again. The original stays intact. **Background opacity** changes the panel behind the inputs and keeps the controls visible.

## Start in three steps

1. Right-click the downloaded ZIP and choose **Extract All**. Pick a new folder.
2. Open **Melee Studio.exe** from the extracted folder. Keep **Support Files** beside it.
3. Click **Add replays**, select your singles `.slp` files and choose your player. Press **Ctrl + K** to find any tool.

The app uses a local Edge or Chrome window. The Windows build is unsigned. Only download from this official release page. If you want to verify a download, compare its SHA-256 digest with the checksums linked above.

## Sync your replays

For a whole library, select your Slippi folder in **Capture setup**, then choose **Replay library → Scan Slippi folder → All → Import**. For individual games, click **Add replays**. You can use other tools while Studio saves each match. Keep the app open until **Activity** finishes.

Open **Activity** to see the current replay task, the file count and an estimated time remaining when available. If you select files during a library refresh, Studio imports them when the refresh finishes. Choose **Search all** in large menus to find a player, opponent or replay.

Before a large import, check the space estimate. In **Activity**, choose **Pause after batch** to let the current batch finish, then **Resume queue** when you’re ready. To retry skipped files, open **Replay library → Sync history** in the same window.

Use **Recent results** to return to a search. In **Ghost Inputs**, open **Drafts** to resume an edit. Keep the original media files available.

Leave **Performance** on **Balanced** for faster imports. Choose **Eco** if you need to reduce CPU use. To use the previous sync method, select **Balanced** and check **Keep v10 behavior**.

## If your replay list looks empty

1. Open **Replay library → Check library** to count saved replay copies and check your settings.
2. Keep **Remember replays on this PC** on. Click **Recover replays** to rebuild missing or damaged entries from saved copies.
3. For games still missing, choose **Scan Slippi folder → All → Import** or use **Choose folder** to select your original .slp folder. Studio skips duplicates.

If a folder sync stops early, select **Resume folder sync** when offered and confirm the range. If a save fails, choose **Retry saving** before closing Studio.

## Change the homepage

Open **Overview** and use **Show art** in the top right. The homepage starts without artwork and remembers your choice separately from video themes.

## Watch a replay without recording it

Open **Capture setup** and choose your own uncompressed US NTSC 1.02 Melee ISO or GCM. Unrendered replays use **Silhouettes** by default. Fighter data loads once per session. Without a compatible image, Studio uses **Dots**. Switch views above the player at any time.

For movement review, choose **Fixed** and step through a roll or turnaround. **Dots** shows the position recorded by Slippi. In **Silhouettes**, a fighter can lean past that point. Some poses are estimates when a replay lacks animation details. Use **Dolphin** to check the original motion.

The six tournament stages use plain collision lines. Moving platforms can be approximate and some surfaces are hidden when replay data is missing. Choose **Dolphin** for the original gameplay and camera.

## Open combos in Ghost Inputs

Click **Browse combos** above the player to search your Combo Finder results. Choose **Selected in Finder** to see your checked clips. Filters, selections, names and custom trims carry over in the same session.

Click **Auto-rendered** to edit finished gameplay with its inputs already synced. Finished clips stay available after a restart. To prepare clips in the background, enable **Auto-render** in Combo Finder.

## Render just a combo

In **Combo Finder**, select a result and click **Open in Ghost Inputs**. Choose **Load combo gameplay** or **View → Dolphin · combo**. You get up to two extra seconds on each side to adjust the green handles. **Export MP4** saves only the selection.

For more room, choose **View → Dolphin · full match**. Opening a replay directly from your library still prepares the whole game when you choose Dolphin.

## Make a combo video

Open **Combo Studio**. Add videos or choose **Shared clips → Open in → Combo Studio**. Drag clips into order, trim their edges and press **S** to split at the playhead.

Add a song and tap **M** as you listen to mark moments. You choose the timing, camera moves, titles and fades. Press **Ctrl+S** to save a project on your PC. Choose **Projects** to reopen it or **Export MP4** to finish.

Combo Studio replaces Montage Factory. In the Full download, the separate launcher keeps the filename **Montage Factory.exe** so older installations can update.

## What to try first

| I want to… | Open |
| --- | --- |
| See button presses and analog sticks at a specific hit | **Ghost Inputs** |
| Show only held inputs | **Ghost Inputs** → **Input display** → **Buttons** |
| Find an achievement clip by matchup and date | **Achievement Arcade** → click an earned card, title, icon or count → choose a clip |
| Put inputs over the full picture | **Ghost Inputs** → **Input display** → **Overlay inputs on gameplay** → **Keep original video size** |
| Pick a HUD without artwork | **Theme Studio** → choose one of 13 HUDs → **Apply** |
| Find my fastest stretches of play | **Speed Lab** → pick a window from 1 to 60 seconds → **Find moments** |
| Rank combos by inputs per minute | **Combo Finder** → **Highest IPM** or **Lowest IPM** |
| Pick the fighters shown in both achievement views | **Achievement Arcade** → **Main list** → click **+** beside a fighter |
| Find unusual combos or close calls | **Combo Finder** |
| Export one cut for desktop and phone | **Melee Clipper** → **Dual export** |
| Review my season or build a highlight movie | **Melee Wrapped** |
| Practice missed techs or L-cancels | **Melee DNA** |

**Ghost Inputs** starts with **Input display**. Choose **Buttons** to show only the inputs you’re pressing. Turn on **Keep both sticks visible** if you want them displayed at rest. To keep the video at its original size without a background behind the inputs, turn on **Overlay inputs on gameplay** and set **Background opacity** to 0%.

**HUD Only** is the default. **Show art** starts off and stays off as you change themes. Turn it on under the preview for scene palettes. To use an applied design in Ghost Inputs, set **Theme** to **Theme Studio**. To include its artwork, set **Pixel art** to **Theme default**.

To capture gameplay from a replay, open **Capture setup**, choose [Slippi Playback Dolphin](https://slippi.gg/downloads) and your own US NTSC 1.02 Melee game file, then run **Test capture**. Neither the game nor the emulator is included. You can also use an existing recording. For details, open **Support Files → User Guide.txt**.

Choose **Performance** → **Fast Dolphin** for faster 528p60 recordings with audio. For full matches, you can also try OpenGL in the current window. A silent preview may appear while recording. Wait for the finished video to check sound and step through frames.

Full-match capture defaults to 1080p60. Open **Performance** → **Balanced** and check **Keep v10 behavior** for the previous settings. For automatic imports, choose your Slippi folder in **Capture setup** and turn on **Auto-sync new games** in **Replay library**.

## Privacy, updates and support

Replays, saved cuts, projects, preferences and exports stay on your computer. Use v10.2.0 or newer for storage cleanup so it recognizes saved project media. Studio tools on the same Windows account share a local library. Use separate Windows accounts for separate libraries on a shared PC.

Only **Hashmanessbm** publishes official releases here. Open **Updates** below Activity to check for new versions. You can turn off daily checks. Downloads start when you choose one.

When available, **Small update** reuses your video encoder. **Full download** includes everything for your edition. Both create a new folder beside your current one. Launch the new copy when your jobs finish, then update any shortcuts.

[Most requested bug fixes](https://github.com/Hashmanessbm/Melee-Studio-Downloads/issues?q=is%3Aissue%20is%3Aopen%20label%3Abug%20sort%3Areactions-%2B1-desc) · [Most requested improvements](https://github.com/Hashmanessbm/Melee-Studio-Downloads/issues?q=is%3Aissue%20is%3Aopen%20label%3Aenhancement%20sort%3Areactions-%2B1-desc)

[Search existing reports](https://github.com/Hashmanessbm/Melee-Studio-Downloads/issues?q=is%3Aissue) and add a 👍 to a matching report. You can also [report a bug](https://github.com/Hashmanessbm/Melee-Studio-Downloads/issues/new?template=bug.yml), [suggest an improvement](https://github.com/Hashmanessbm/Melee-Studio-Downloads/issues/new?template=idea.yml) or [propose a fix](CONTRIBUTING.md). Issues are public. Leave out replays, game files and private details.

## Source and notices

Review [how Studio stores replays](source/desktop/replaydb.go), [how Dolphin capture works](source/desktop/dolphin.go) and [which updates Studio accepts](source/desktop/update_feed.go) directly on GitHub. The [source guide](source/) includes the steps and checksums for comparing a local build with the release.

Both complete ZIPs include the matching application source, build instructions and third-party license notices under **Support Files → About**. See [component details](COMPONENTS.md) for the separate video encoder. Melee Studio is an independent tool.
