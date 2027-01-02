<p align="center">
  <img src="docs/images/icon.png" alt="Mockup Director icon: a product box whose front is a film clapperboard" width="128">
</p>

<h1 align="center">Mockup Director</h1>

<p align="center">
  <b>Your artwork, as a real product.</b><br>
  Photorealistic 3D mockups of boxes, disc cases, books, print and devices, made on your own computer.
</p>

<p align="center">
  <a href="https://github.com/Infinitinker/Mockup-Director/releases/latest"><img src="https://img.shields.io/github/v/release/Infinitinker/Mockup-Director" alt="Latest release"></a>
  <a href="https://github.com/Infinitinker/Mockup-Director/actions/workflows/checks.yml"><img src="https://img.shields.io/github/actions/workflow/status/Infinitinker/Mockup-Director/checks.yml?branch=main&label=checks" alt="Checks on main"></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-GPL--3.0--or--later-blue" alt="License: GPL-3.0-or-later"></a>
  <img src="https://img.shields.io/badge/platform-Windows%20%7C%20macOS%20%7C%20Linux-555" alt="Platform: Windows, macOS and Linux">
  <img src="https://img.shields.io/badge/works-offline-2ea44f" alt="Works offline">
</p>

English · [Polski](README.pl.md)

Mockup Director turns flat artwork into a picture of the finished product: drop your artwork on a box, a DVD case, a book cover, a business card or a laptop screen, set the light, and render a photorealistic image, a turning animation, or a whole series at once. It is free and open source, runs on Windows, macOS and Linux, and works offline.

<p align="center">
  <a href="https://github.com/Infinitinker/Mockup-Director/releases/latest"><b>⬇️ Download Mockup Director for Windows, macOS and Linux</b></a>
</p>

## What it does

- 📦 **Shows your artwork on 28 models**: boxes, disc cases and discs, books and notebooks, print and devices, each sized in real millimeters. See [Models](#models).
- 📐 **Gives you print templates**: a 300 dpi PNG for each slot of a printed model, with the exact size, bleed and guide lines, to design your artwork on.
- 💡 **Lights the scene like a studio**: light presets, a soft shadow, a reflection on the floor, and a transparent, solid or gradient background.
- 🖼️ **Renders images up to 4000 × 4000 px**: PNG with transparency, JPEG or WebP, ready for a shop, a website or a print proof.
- 🎞️ **Makes animations**: the product turning a full 360° or swinging back and forth, as GIF, animated WebP or MP4.
- 🗂️ **Renders in batches**: many artwork files, views or projects in one ZIP file.
- 🔒 **Stays on your computer**: no account, no upload, no tracking. Your projects and artwork never leave your computer.

## Getting started

1. **Download and install** Mockup Director for your system; see [Installing](#installing).
2. **Pick a model** in the gallery on the left.
3. **Add your artwork** in the **Artwork** tab: drop artwork files on a card or on the preview.
4. **Shape the model** in the **Model** tab and **set the scene** in the **Scene** tab.
5. **Render** in the **Render** tab: an image, an animation or a batch.

Drag in the preview to turn the camera, Shift-drag to pan, scroll or pinch to zoom, and double-click to reset the view.

<table>
  <tr>
    <td><img src="docs/images/artwork.png" alt="The Artwork tab: a green tea box with its front, back, sides, top and bottom artwork, and a card for each slot"></td>
    <td><img src="docs/images/scene.png" alt="The Scene tab: a hardcover book with the camera and light settings"></td>
  </tr>
  <tr>
    <td align="center">Artwork in every slot of a box</td>
    <td align="center">Camera and light for a book</td>
  </tr>
  <tr>
    <td><img src="docs/images/model.png" alt="The Model tab: a laptop showing a weather app, with its size, lid angle, color and screen parameters"></td>
    <td><img src="docs/images/render.png" alt="The Render tab: the front and back of a business card, with the image size, format and background"></td>
  </tr>
  <tr>
    <td align="center">A laptop and its parameters</td>
    <td align="center">Rendering a business card, front and back</td>
  </tr>
</table>

## Installing

Every [release](https://github.com/Infinitinker/Mockup-Director/releases/latest) has a file for each system; `x.y.z` below stands for the version.

### Windows

Download `MockupDirector-x.y.z-windows-x64-setup.exe` and run it. It installs Mockup Director for you alone, so it needs no administrator rights; if you are an administrator, you can choose to install it for all users instead. It needs Windows 10 or 11 (64-bit) with Microsoft Edge WebView2, which comes with Windows; if it is missing, the installer downloads it.

Rather not install anything? Download `MockupDirector-x.y.z-windows-x64.zip` instead, unzip it anywhere and start **mockup-director.exe** in the folder. It keeps its data in the same place as the installed app.

Mockup Director is not code-signed, so the first time you run it, Windows warns that it doesn't know the app: see [Windows says “Windows protected your PC”](#questions).

### macOS

Download `MockupDirector-x.y.z-macos-universal.dmg`, open it and drag **Mockup Director** to **Applications**. It runs on Apple Silicon and Intel Macs with macOS 12 (Monterey) or later.

Mockup Director is not signed by Apple, so the first time you open it, macOS asks you to allow it once: see [macOS says "Apple could not verify…"](#questions).

### Linux

Mockup Director needs 64-bit Linux (x86_64) with glibc 2.35 or newer: Ubuntu 22.04+, Debian 12+, Linux Mint 21+, Fedora 36+, openSUSE Tumbleweed / Leap 16 and similar. Download one of these files, then open it from your file manager or run its command in the folder you downloaded it to:

- **AppImage**, for any distribution, without installing:

  ```bash
  chmod +x ./MockupDirector-*-linux-x86_64.AppImage && ./MockupDirector-*-linux-x86_64.AppImage
  ```

  Without a terminal: a downloaded file loses its permission to run as a program, so a double-click does not start it yet. In the file manager, right-click the file, choose **Properties** and turn on **Executable as Program** (on older GNOME and in Linux Mint: the **Permissions** tab, **Allow executing file as program**; in KDE: **Permissions**, **Is executable**). Then double-click it. Started this way it shows no errors: if nothing happens, run the command above in a terminal to see why; often FUSE is missing (see [Questions](#questions)). The AppImage adds no entry to the applications menu and does not open `.mdproj` files when you double-click them.

- **`.deb`**, for Debian, Ubuntu and Mint:

  ```bash
  sudo apt install ./MockupDirector-*-linux-x86_64.deb
  ```

- **`.rpm`**, for Fedora. Skipped for now: the tool that builds the app cannot package a beta version as an `.rpm` yet, so until a release offers it again, use the AppImage. Once it is back:

  ```bash
  sudo dnf install ./MockupDirector-*-linux-x86_64.rpm
  ```

  and for openSUSE (the package is not signed, so zypper would ask about it):

  ```bash
  sudo zypper install --allow-unsigned-rpm ./MockupDirector-*-linux-x86_64.rpm
  ```

Double-clicking a `.deb` or `.rpm` package opens the system's software installer, which asks for your password and installs it. If it refuses the package or fails (for example Ubuntu's App Center with a downloaded `.deb`, or a graphical installer with the unsigned `.rpm`), use the command above, or the AppImage.

The `.deb` and `.rpm` packages install the system's WebKitGTK and add Mockup Director to the applications menu; the AppImage carries its own copy.

The first time you start it, Windows or macOS may warn you about the app, and some Linux systems need FUSE for the AppImage: see [Questions](#questions).

To make sure a download is complete and unchanged, check it as the answer “How do I check a download?” in [Questions](#questions) shows.

## Models

- **Boxes:** a product box of any size in millimeters, a slim box with a lid, a box printed from one dieline, with all its artwork in one file, and a box with a disc.
- **Discs and disc cases:** DVD and Blu-ray keep cases, CD jewel cases, CD / DVD / BD discs, and each case shown with its disc.
- **Books and notebooks:** hardcover (flat or rounded spine), paperback, and spiral-bound notebooks (double loop wire or coil, bound on the side or at the top).
- **Print:** business cards (90 × 50, 85 × 55, 89 × 51 mm or your own size, also as a stack or front and back), flyers (A6–A4, DL), postcards, plastic cards, stapled brochures, tri-fold leaflets (roll or Z-fold), greeting cards and folders.
- **Devices and screens:** phone, tablet, laptop (with an adjustable lid angle), 24–34″ monitors (also curved ultrawide), a flat or curved screenshot, and a browser window. The devices are generic, with no brand logos or shapes.

## Artwork

Each slot of a model has its own card in the **Artwork** tab: drop an artwork file on it or on the preview, or choose one from disk. PNG, JPEG, WebP, GIF, SVG and AVIF are supported. A file can have up to 100 MB and 100 megapixels, enough for an A1 poster at 300 dpi. When the artwork's proportions don't match its slot, the card warns you and the model shows the artwork's center, cropped to fit, never stretched; screens follow their **Artwork fit** parameter.

Print models (boxes, cases, discs, books and print) have a **Template…** button on the card of each slot. It renders a 300 dpi PNG with the exact size, bleed and guide lines. Design your artwork on it and it fits the model exactly. Phones and tablets get a template of the screen without bleed; laptops, monitors, screenshots and browser windows have none.

## The scene and looks

The **Scene** tab sets the camera (perspective or orthographic), a light preset with its direction and color, a soft shadow, a reflection on the floor, and the background: transparent, a solid color or a gradient. The buttons at the bottom of the preview, or the keys 1–6, show the model from the front, 3/4 left, 3/4 right, the side, the top and the back.

The **Looks** tab has a few built-in looks (named scene settings: light, shadow, reflection, background, optionally the camera) and saves your own, to use them again in other projects. **Save to file…** writes your looks to a file, and **Load from file…** adds them on another computer.

## Rendering

The **Render** tab makes:

- **an image:** PNG (with transparency), JPEG or WebP, up to 4000 × 4000 px, square or in another aspect ratio (4:5, 3:2, 16:9, 9:16 or your own), with a margin. PNG and JPEG also store the print resolution (DPI) in the file.
- **an animation:** the product turning a full 360° or swinging back and forth, as a GIF, animated WebP or MP4 (H.264), 1–20 seconds long. It starts from the current view and keeps the light, shadow and reflection, with one fixed framing so nothing is cropped. You can follow the progress and cancel.
- **a batch:** many mockups in one ZIP file: many artwork files in one slot of a model, several views of the current project, or many project files at once.

Some formats depend on your system's web engine: WebP images can be rendered where the engine can encode WebP (Windows), and MP4 needs WebCodecs (Windows, or macOS 13.3 and later; on Linux it depends on the WebKitGTK version). Formats your system cannot make are shown grayed out, with a note explaining why.

## Projects and tabs

- **Projects** are saved as `.mdproj` files, which hold the model, your artwork, the scene and the render settings. **Save** writes the project to its file; a new project asks where to save it the first time. **Save as…** saves it to a new file, which **Save** then writes to. A project can hold up to 400 MB, counting the artwork of every model you used in it (artwork carried over when you switch models counts again); a file that would make it larger is refused, and artwork is not carried over to another model when it would, so remove artwork or use smaller files. Double-click one to open it in Mockup Director (the installer and the Linux packages register the file type; with the AppImage, use the app's **Open…** button).
- **Tabs:** every open project is a tab above the 3D preview, with its own undo history. **New** opens a new tab; **Open…** opens each project in its own tab, taking the place of an untouched new tab. A project you double-click while the app is open arrives as a new tab in the same window (during a render, it opens when the render ends). A • marks a tab with unsaved changes; closing it asks whether to save them. A project file is open in at most one tab: opening it again switches to its tab, and saving over a file that another tab holds is refused.
- **Your open tabs are saved automatically** a moment after each change and when you close the window, unsaved changes included, and come back the next time you start the app. So closing the window does not ask. On macOS, quitting the app (⌘Q, **Quit** in the Dock, logging out) skips that last save, so changes from the last second or two may be missing: close the window first, or save the project.
- **Projects that cannot be reopened are never thrown away.** If a project that was open comes from a newer version of Mockup Director, or its stored copy is damaged, a dialog at the start lists it: save it to a file, delete it, or leave it for the next start. A newer Mockup Director reopens the ones from a newer version by itself. If Mockup Director closed while reopening your projects (for example, because their artwork took more memory than the computer has, or because it was quit or the computer shut down meanwhile), the next start does not try those projects again but lists them in the same dialog: open one again there, or save it to a file.

## Keyboard shortcuts

On macOS use ⌘ instead of Ctrl, except for switching tabs (Ctrl+Tab / Ctrl+Shift+Tab and Ctrl+PageDown / Ctrl+PageUp), which uses Ctrl on every system.

| Shortcut | Command |
| --- | --- |
| Ctrl+N or Ctrl+T | New project, in a new tab |
| Ctrl+O | Open projects, each in its own tab |
| Ctrl+S | Save the project in the active tab to its file (a new project asks where) |
| Ctrl+Shift+S | Save the project in the active tab as a new file |
| Ctrl+W | Close the active tab |
| Ctrl+Tab / Ctrl+Shift+Tab (also Ctrl+PageDown / Ctrl+PageUp) | Next / previous tab (on macOS also ⇧⌘] / ⇧⌘[) |
| Ctrl+E | Render an image |
| Ctrl+Z | Undo |
| Ctrl+Shift+Z (or Ctrl+Y on Windows and Linux) | Redo |
| 1–6 | Camera views (front, 3/4 left, 3/4 right, side, top, back) |

## Questions

<!-- shared-start [unsigned]: the text up to shared-end is the same in every project; change it only where all projects change together. -->

**Why is Mockup Director not signed?**
Mockup Director is free, and the certificates that the system trusts cost money every year, so the system warns you the first time you start it: the answers below say what to do. To make sure a download is the real one, check it as the answer “How do I check a download?” shows.

<!-- shared-end -->
<!-- shared-start [windows, unsigned]: the text up to shared-end is the same in every project; change it only where all projects change together. -->

**Windows says “Windows protected your PC”.**
Windows SmartScreen does not know Mockup Director yet, so it warns you before the first start. Choose **More info**, then **Run anyway**.

**Windows says Smart App Control blocked Mockup Director.**
Smart App Control, which is enabled on some Windows 11 PCs, runs only apps that are signed or that Microsoft knows to be safe. It has no **Run anyway** button and no exception for a single app, so Mockup Director cannot run while it is enabled. You can disable it in the **Windows Security** app: open **App & browser control**, then **Smart App Control settings**. Recent Windows updates let you enable it again later without reinstalling Windows. On an older Windows, or if Windows does not send optional diagnostic data, enabling it again needs Windows to be reset or reinstalled, so update Windows first.

<!-- shared-end -->

**macOS says "Apple could not verify…" and won't open it.**
A Mac blocks apps that are not signed with an Apple Developer ID the first time. Open Mockup Director and close the message, then open **System Settings → Privacy & Security**, scroll down, and next to the message about Mockup Director click **Open Anyway**; confirm with your password or Touch ID. On macOS 15 and later, the old "right-click → Open" trick no longer works. Or run this in Terminal:

```bash
xattr -dr com.apple.quarantine "/Applications/Mockup Director.app"
```

<!-- shared-start [github, release]: the text up to shared-end is the same in every project; change it only where all projects change together. -->

**How do I check a download?**
The notes of every [release](https://github.com/Infinitinker/Mockup-Director/releases) list the SHA-256 checksum of each file. To make sure a download is complete and unchanged, show its checksum and compare it with that list. To show a file’s checksum:

<!-- shared-end -->
<!-- shared-start [windows, release]: the text up to shared-end is the same in every project; change it only where all projects change together. -->
- on Windows, in PowerShell: `Get-FileHash <file>`
<!-- shared-end -->
<!-- shared-start [macos, release]: the text up to shared-end is the same in every project; change it only where all projects change together. -->
- on macOS, in Terminal: `shasum -a 256 <file>`
<!-- shared-end -->
<!-- shared-start [linux, release]: the text up to shared-end is the same in every project; change it only where all projects change together. -->
- on Linux, in a terminal: `sha256sum <file>`
<!-- shared-end -->
<!-- shared-start [github, release]: the text up to shared-end is the same in every project; change it only where all projects change together. -->

With the [GitHub CLI](https://cli.github.com/), `gh attestation verify <file> --repo Infinitinker/Mockup-Director` also shows that the file was built by this repository’s Release workflow.

<!-- shared-end -->

**Linux: the AppImage does not start, or says "No suitable fusermount binary found".**
FUSE is missing: install the `fuse3` package, or start the AppImage with `--appimage-extract-and-run`.

**Linux: the window stays blank or white, or the 3D preview is missing.**
WebKitGTK's DMA-BUF renderer causes this on many systems, most often with NVIDIA graphics and Wayland, so Mockup Director disables it itself. It leaves it enabled only when `WEBKIT_DISABLE_DMABUF_RENDERER` is already set in your environment: if you set it to `0`, remove it. If the window is still blank, update your graphics drivers.

**It says "The 3D preview is not available: WebGL does not work on this computer".**
Update your graphics drivers, then restart Mockup Director; on a virtual machine, enable 3D acceleration.

**WebP or MP4 is grayed out.**
Your system's web engine cannot encode that format; see the note under the format choice and pick another one.

**Does Mockup Director go online?**
No. It makes no network connections: no accounts, no telemetry and no update check, and your projects and artwork never leave your computer.

**Can I use the mockups commercially?**
Yes. The images and animations you render are yours, and the app contains no third-party templates, artwork or logos. If your artwork needs a logo such as the DVD Video, Blu-ray Disc or Apple logos, add it to your own artwork under its owner's terms.

**Where are my settings and open tabs?**
Your looks, the open tabs and a few interface choices are kept in the `webview` folder of the app's data folder, a folder named `Mockup Director`: on Windows in `%LOCALAPPDATA%`, on Linux in `~/.local/share`. On macOS the system keeps them in a folder named after the app's identifier, `~/Library/WebKit/io.github.infinitinker.mockupdirector`. Your projects are wherever you saved the `.mdproj` files.

**Something went wrong. Is there a log?**
Yes: `mockup-director.log`, on Windows in `%LOCALAPPDATA%\Mockup Director\logs`, on macOS in `~/Library/Logs/Mockup Director`, on Linux in `~/.local/state/Mockup Director/log`. It records errors, never your artwork or the contents of your files, but it can name your files and folders: read it before you attach it to a bug report. It keeps about 3 MB and deletes the oldest entries.

**How do I update or remove it?**
To update, install the newer version over the old one: run the new installer on Windows, drag the new app to **Applications** on macOS, or install the new package or replace the AppImage on Linux; with the ZIP, replace its folder. Your looks and open tabs stay. To remove it, uninstall it like any other app (on Windows in Settings → Apps). Uninstalling keeps the data folder and the logs folder above; delete them yourself to remove everything. On Windows, if you installed Mockup Director for you alone, the uninstaller asks whether to delete them too.

**Which version do I have?**
Hold the pointer over **Mockup Director** at the left of the toolbar.

## Contributing

New models, fixes and ideas are welcome: see [CONTRIBUTING.md](CONTRIBUTING.md).

<!-- shared-start [public]: the text up to shared-end is the same in every project; change it only where all projects change together. -->

Found a security problem? Please report it privately, as [SECURITY.md](SECURITY.md) describes.

Further documentation:

<!-- shared-end -->

- [docs/development.md](docs/development.md): building and running from source, checks, branches
- [docs/architecture.md](docs/architecture.md): how the app is built and where the code lives
- [docs/terms.md](docs/terms.md): the one name for each concept
- [docs/interface-texts.md](docs/interface-texts.md): how the interface's texts are written
- [docs/first-model.md](docs/first-model.md): your first model, step by step, with no programming experience needed
- [docs/models.md](docs/models.md): adding a new 3D model, the full reference
- [docs/releasing.md](docs/releasing.md): versions, releases and code signing
- [docs/licenses.md](docs/licenses.md): the dependency license policy and third-party notices

## Support

Mockup Director is free, with no ads and no tracking. If it saves you time, you can buy me a coffee:

<!-- shared-start [public]: the text up to shared-end is the same in every project; change it only where all projects change together. -->

<p>
  <a href="https://ko-fi.com/infinitinker"><img src="https://img.shields.io/badge/Ko--fi-support-FF5E5B?logo=kofi&logoColor=white" alt="Support on Ko-fi"></a>
  <a href="https://buycoffee.to/infinitinker"><img src="https://img.shields.io/badge/buycoffee.to-support-FFB400" alt="Support on buycoffee.to"></a>
</p>

Ko-fi takes cards and PayPal; buycoffee.to suits supporters in Poland, with BLIK and Polish bank transfers.

<!-- shared-end -->

## License

Copyright (c) 2026 Infinitinker. Mockup Director is free software under the GNU General Public License, version 3 or any later version (GPL-3.0-or-later); see [LICENSE](LICENSE). Version 0.1.0-beta.1 and earlier were released under the MIT license, and stay under it. Its dependencies use licenses compatible with it (MIT, Apache-2.0, BSD, ISC, Zlib, Unicode, MPL-2.0, LGPL); their licenses are in [THIRD-PARTY-NOTICES.md](THIRD-PARTY-NOTICES.md), which also comes with the app as `THIRD-PARTY-NOTICES.txt` (see [docs/licenses.md](docs/licenses.md)). Each release offers its source code, and that of the libraries under the MPL, LGPL or GPL, as `MockupDirector-<version>-sources.zip`. The Linux AppImage also contains system libraries under the LGPL (GTK, WebKitGTK and their dependencies).

Mockup Director is not affiliated with the makers of the products and formats its models resemble; all trademarks belong to their owners.
