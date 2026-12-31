# Melee Studio v10.5.1 source

[Download the complete Source.zip](https://raw.githubusercontent.com/Hashmanessbm/Melee-Studio-Downloads/main/source/Source.zip) · [Windows release](https://github.com/Hashmanessbm/Melee-Studio-Downloads/releases/tag/v10.5.1) · [Suggest a fix](../CONTRIBUTING.md)

You can read the code here without installing Studio. The source ZIP is the exact file shipped in `Support Files\About` in both Windows editions. It also contains the vendored Rust dependencies and Cargo configuration omitted from the online file tree. If you want to rebuild offline, start with that ZIP and the tools listed in [BUILD.txt](desktop/BUILD.txt).

## Where to look

| Question | Source |
| --- | --- |
| What starts when I open Studio? | [Desktop entry point](desktop/main.go) and [Windows integration](desktop/platform_windows.go) |
| Where do my replays go? | [Replay database](desktop/replaydb.go) and [folder sync](desktop/sync101.go) |
| How does Studio record and export gameplay? | [Dolphin capture](desktop/dolphin.go), [media processing](desktop/media.go) and [Ghost Inputs](desktop/ui/ghost.js) |
| How are updates checked? | [Release and publisher checks](desktop/update_feed.go), [download flow](desktop/updates.go) and [file checks](desktop/update_stage.go) |
| How do I inspect or change the interface? | [Base page](build/), [interface source](desktop/ui/) and [build script](desktop/build.py) |
| What draws the fighters? | [Renderer](desktop/model/src/) and [component notices](Third%20Party.txt) |
| How do I test a change? | [Manual checks](desktop/QA.txt), [UI tests](desktop/qa/) and the Go tests in [desktop](desktop/) |

## Rebuild the Windows app

On Windows x64, extract `Source.zip` into a new folder. Keep `build` and `desktop` together. Use [Go 1.24.11](https://go.dev/dl/#go1.24.11) and the supplied `app.html` for this comparison. Open a fresh PowerShell window in the extracted folder. These commands build the main executable without launching it.

```powershell
Set-Location .\desktop
$env:GOOS = 'windows'
$env:GOARCH = 'amd64'
$env:CGO_ENABLED = '0'
$env:GOWORK = 'off'
go version
go build -buildvcs=false -trimpath -ldflags="-s -w -H=windowsgui" -o ..\rebuilt.exe .
if ($LASTEXITCODE) { throw 'Build failed' }
Get-FileHash ..\rebuilt.exe -Algorithm SHA256
```

A clean rebuild with those settings produced the same **Melee Studio.exe** as v10.5.1. Compare the full hash below or run `Get-FileHash` on the extracted official executable yourself. Changing the toolchain, embedded page or build flags can change the result. This comparison covers the main executable. FFmpeg is a [separate component](../COMPONENTS.md).

| v10.5.1 file | SHA-256 |
| --- | --- |
| `Melee Studio.exe` | `f90b7cd20b0af9486568687afe1b15a565dd090620b05f2a84c5b145b3b3f767` |
| `Source.zip` | `9126bda9bd15f006db69ee8e107e15d8466215368d789a90305b12490bf1929b` |

## Official downloads

Use the [official releases](https://github.com/Hashmanessbm/Melee-Studio-Downloads/releases) or the in-app updater. The Windows app is unsigned. The updater checks the repository, publisher and file uploader, expected filenames, sizes and SHA-256 hashes. A matching hash shows that files match the reference bytes. It cannot establish that the code is safe. Review changes before running a build from anyone else.

[Third-party notices](Third%20Party.txt) · [GPL v3](GPL-3.txt) · [Go license](Go%20License.txt) · [Imageio license](Imageio%20License.txt)
