# Mockup Director

A desktop app that turns flat artwork into photorealistic 3D mockups (boxes, disc cases, books, print, devices) and renders images, animations and batches. Tauri v2 (Rust shell in `src-tauri/`) with a TypeScript + three.js interface in `src/`, for Windows, macOS and Linux.

`README.md` is for users. Developer documentation is in `docs/`: `architecture.md` (design, code map, folders, files and data), `first-model.md` (a first model, step by step, for readers new to the code), `models.md` (the model contract), `development.md` (setup and checks), `terms.md` (the one name for each concept), `interface-texts.md` (the rules for the interface's texts), `releasing.md` and `licenses.md`. Keep them current when the code changes.

Code written before these rules is being brought in line with them, stage by stage. Follow the rules in new and changed code, and don't extend what they replace.

<!-- shared-start: the text up to shared-end is the same in every project; change it only where all projects change together. -->
- This file changes only with the owner’s approval. The owner gives it in this session, or in the session that coordinates the projects, which agrees each change with the owner: a brief from that session that quotes the owner’s words approving a change to this file is the owner’s approval. Apply such a change at once, even while the owner is away, and commit it with the brief’s other changes.
<!-- shared-end -->

## Language and naming

<!-- shared-start: the text up to shared-end is the same in every project; change it only where all projects change together. -->
- Code, comments, developer docs, commit messages and CI are in English. Other languages appear only as data the product handles, in the README’s other languages, and in interface texts, kept apart from the code in one catalog per language.
- `README.md` is in English and `README.pl.md` in Polish, with the same sections, each linking to the other. A change to one changes the other in the same commit.
- American spelling: color, center, gray, canceled, behavior, initialize, license (the noun too), millimeter. “Dialogue” stays for spoken lines; “dialog” is a window.
- The interface’s texts follow the rules in `docs/interface-texts.md`.
- Each concept has one name, used in the interface, the code, file names, storage keys, the docs and commit messages: the terms in `docs/terms.md`.
<!-- shared-end -->

- The app is English only, with no translation layer. The deliberate test data includes the UTF-8 paths in `src-tauri/tests/files.rs`.
- The name is **Mockup Director** in prose and the interface, and `MockupDirector-<version>-…` in release file names. Elsewhere:
  - `mockup-director` for the npm package, the binary Cargo builds (shipped under that name everywhere, as `mockup-director.exe` on Windows) and storage keys (`mockup-director.*`), and `mockup_director_lib` for the Rust library;
  - `io.github.infinitinker.mockupdirector` as the app identifier, with `.dev` added for the app run from source (`src-tauri/tauri.dev.conf.json`) and `.e2e` for the end-to-end tests (`src-tauri/tauri.e2e.conf.json`), and `5232673D-A21D-4A04-B4C4-6E8C5ACCFEDE` as the Windows installer's `AppId` (`tools/installer.iss`), which never changes;
  - `Mockup Director` as the name of the app's data folder (`app > appDirectoriesOverride`), with ` Dev` and ` E2E` added for the app run from source and the end-to-end tests;
  - project files: the `.mdproj` extension and only that one, the MIME type `application/x-mockup-director-project`, the type identifier `io.github.infinitinker.mockupdirector.project` on macOS and the file type `MockupDirector.Project` on Windows (`tools/installer.iss`);
  - the files the app writes: the log `mockup-director.log` and its older parts `mockup-director.log.1` and `.log.2`, the looks file `mockup-director-looks.json`, rendered files whose default names start `mockup-director-` (`src/render/fileNames.ts`), and the temporary files of an atomic write, which end `.mockup-director-tmp`; the session's database in the web engine and the `app` value in project files are `mockup-director` too;
  - on Linux, the `.deb` and `.rpm` package `mockup-director`, which installs the icons `mockup-director.png`, the MIME definition `/usr/share/mime/packages/mockup-director.xml`, and the desktop entry `Mockup Director.desktop` and the folder `/usr/lib/Mockup Director`, which Tauri names after the product name.

  The repository is `Infinitinker/Mockup-Director`.

<!-- shared-start: the text up to shared-end is the same in every project; change it only where all projects change together. -->
- Files and folders are named in words joined by hyphens, never underscores: lowercase (`interface-texts.md`), and uppercase for the documents at the root (`THIRD-PARTY-NOTICES.md`). Names that a language, a tool or the forge fixes keep their form, such as GitHub’s `.github/ISSUE_TEMPLATE` and its forms.
<!-- shared-end -->

- File names are camelCase in `src/` and `tests/` (`plasticCard.ts`), kebab-case in `tools/` (`draw-icon.mjs`). A module's name does not repeat its folder (`panels/looks.ts`, not `panels/looksPanel.ts`), as long as the shorter name still says what it is.
- Model, slot and parameter ids and the values of select options are saved in project files: never rename them for style. Before 1.0.0 one is renamed only when its term in `docs/terms.md` changes, in a breaking change; from 1.0.0 on, never.

<!-- shared-start: the text up to shared-end is the same in every project; change it only where all projects change together. -->
- Commits follow Conventional Commits 1.0.0, with a subject of at most 72 characters. `feat`, `fix`, `perf` and `refactor` name the part they change, from the list below, and the other types may. A change that spans several parts names the main one.
- Every commit has a body. It opens with a sentence on what changed and why; when the change has several parts, they follow as bullets. Unrelated changes are separate commits. A breaking change has `!` in its subject and a `BREAKING-CHANGE: <what users must do>` footer.
- Before a commit, read `git status --short` in full and add only the files you changed, by name. Leave a change someone else made alone, and tell them.
- Any branch beside `main` and `dev` is a short-lived `<scope>-<topic>`, deleted once merged.
<!-- shared-end -->

- Commit scopes: `core`, `tabs`, `render`, `models`, `platform`, `project`, `scene`, `styles`, `ui`, `shell`, `release`, as in `feat(models): add a vinyl sleeve`. `shell` is the Rust side in `src-tauri/`.

## Open source

- Mockup Director is under **GPL-3.0-or-later** (`LICENSE`). Every dependency must have a license on the allow lists: `tools/licenses.mjs` for npm, `src-tauri/deny.toml` for Rust, which the notices tool also reads for cargo-about; change them together. Allowed are the licenses compatible with GPL-3.0-or-later: permissive licenses, MPL-2.0, LGPL (2.1 and 3.0), GPL-2.0-or-later and GPL-3.0 (only and or-later), never AGPL or GPL-2.0-only; an npm package that never ships may be accepted by exact name and version in `BUILD_ONLY_EXCEPTIONS` in `tools/licenses.mjs` (see `docs/licenses.md`). Check the license before adding a dependency; keep dependencies few and justified. Each release offers its source code, and that of the shipped libraries under MPL, LGPL or GPL, as `MockupDirector-<version>-sources.zip` (`tools/sources.mjs`).
- No third-party names, templates, artwork or logos in the app or the repository, and no shapes that copy a real product: device models stay generic. Names of formats and standards (CD, DVD, Blu-ray, A4) may name what a model is.

<!-- shared-start: the text up to shared-end is the same in every project; change it only where all projects change together. -->
- Write code, docs and commit history as if strangers will read them: no real names, personal paths, secrets or machine-specific settings anywhere in the repository or its history.
- A secret that reaches a commit, even one not pushed, is replaced at once: cleaning the history alone is never enough.
<!-- shared-end -->

## Principles

The goal is clean code, modularity, portability, and that anyone can make a convincing mockup without help.

### Clean code

<!-- shared-start: the text up to shared-end is the same in every project; change it only where all projects change together. -->
- Small modules with one job each. Every module opens with a doc comment saying what that job is. If a file needs a section comment to separate unrelated parts, split it.
- No dead code, commented-out code or speculative abstractions. Shared code is built from the cases that exist, never for imagined ones.
- A package replaces hand-written code it already does well, and nothing is added for what the language, the framework or a present dependency gives. A package is used as its documentation shows. The owner approves each new dependency, proposed with what it saves.
<!-- shared-end -->

- A module's doc comment is `/** */` in TypeScript and JavaScript, `//!` in Rust and `/* */` in CSS.
- Strict TypeScript. Data and contracts are named types, not loose objects passed around; the contracts between modules live in `src/core/`.
- Errors are explicit and never swallowed. Every error a user sees is a `UserError` whose message says what happened, then what to do, in user terms.
- In the app, diagnostics go to the log (`src/platform/log.ts`, `log.rs` in the shell), never to `console.*` or `eprintln!`; never log artwork or file contents. The command-line tools in `tools/` print to the console.
- Tests live in `tests/` (Vitest) and `src-tauri/tests/` (Rust), mirroring the source folders, together with their fakes; nothing test-only goes in `src/`. They run in Node without WebGL, a browser, IndexedDB or Tauri: code that needs those sits behind a small interface (like `StageAPI`) so it can be faked. Logic that can run in Node comes with its tests. The exception is the end-to-end tests in `tests/e2e/`, which drive the real desktop app with WebdriverIO through the test-only Cargo feature `e2e`, never in a release.

### Modularity
- A model is a `ModelDefinition` in `src/models/`, listed in `src/models/registry.ts`; adding one must not need interface code. See `docs/models.md`.
- A model, panel or subsystem is one module until it needs several files, then a folder. Never put a file next to a folder of the same name. A folder that grows past about a dozen modules is split into subfolders by role. See "How the folders are organized" in `docs/architecture.md`.
- Imports run one way: `core` ← `models` and `scene` ← `render` ← `project` ← `tabs` ← `ui`; `models` and `scene` never import each other. Only `ui` and the entry point `main.ts` use `platform`, except the log (`platform/log.ts`), which every module may use; `platform` itself imports only `core`. `tests/layout.test.ts` checks this.
- Logic lives in TypeScript. The Rust shell only does what the web engine cannot: native dialogs, atomic file writes, a single running app, files the system opens with the app, closing the window, the log, and the web engine's settings that must be made before it starts (its data folder, WebKitGTK's renderer on Linux).

### Portability
- The interface runs on three engines: WebView2, WKWebView (Safari 15+) and WebKitGTK 4.1. Use only what all of them support, or detect the feature at run time and explain in the interface when it is missing.
- Platform-specific code lives in `src/platform/` or in the Rust shell, never in models, the scene or rendering.
- Follow the 3D conventions in `src/core/types/model.ts`: millimeters, floor at y = 0, front facing +Z, shared textures never modified.

### Ease of use
- A new user gets from download to a rendered mockup without reading docs: sensible defaults for every model, its camera and its look.
- A project is one `.mdproj` file and is open in at most one tab: opening a file that is already open switches to its tab, and saving to a file that another tab holds is refused.
- Projects, the looks file and the session carry a `version`. From 1.0.0, the first release, a change that an older app would lose on re-save raises it and adds a migration. Until then there is no backwards-compatibility code: such a change is a breaking change (`!` and a `BREAKING-CHANGE:` footer) that the release notes describe. A file from a newer version is refused with a message to update Mockup Director.
- The README and its screenshots are updated together with the features they show.

## Tooling

- Node.js 22+ with npm, and for the desktop app Rust at the release `rust-toolchain.toml` names; on Windows MSYS2's MINGW64 packages at the versions `tools/msys2-packages.txt` lists, with Rust's GNU toolchain. Both are refreshed in a `build:` commit of their own before each release. See `docs/development.md`.

<!-- shared-start: the text up to shared-end is the same in every project; change it only where all projects change together. -->
- Mockup Director’s own code builds with free compilers and tools, never MSVC or Visual Studio: build files, CI and docs offer no MSVC route, not even as an alternative. Prebuilt dependencies and tools, such as Inno Setup, may be built with any compiler, with the runtime they need. Where a free tool does the job, the docs suggest it rather than a proprietary one.
<!-- shared-end -->

- Before committing: `npm run lint`, `npm run build` and `npm test` (`npm run format` fixes formatting); for Rust changes `cargo fmt --check`, `cargo clippy --all-targets -- -D warnings` and `cargo test` (in `src-tauri/`); `npm run licenses` and `npm run notices` after changing dependencies (commit the regenerated `THIRD-PARTY-NOTICES.md`). Of the tests, run only those of what the change touches: CI runs the full set for every push. When some fail, fix them all first, then repeat only those. The end-to-end tests (`npm run e2e:build`, then `npm run e2e`) are not needed before each commit: CI runs them.
- Before pushing a change that touches Linux (platform-specific code: `src/platform/` and the `cfg(target_os)` branches in `src-tauri/`; the data folder, packaging, the Linux CI jobs), run the Linux checks in WSL as "Linux checks on Windows (WSL)" in `docs/development.md` lists them. Other changes leave them to CI.
- The Windows installer is made by Inno Setup 7 from `tools/installer.iss` (`npm run installer`, after `npm run tauri build`).

<!-- shared-start: the text up to shared-end is the same in every project; change it only where all projects change together. -->
- Branches: `main` is stable, work happens on `dev`, changes reach `main` through pull requests.
<!-- shared-end -->
