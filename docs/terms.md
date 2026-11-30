<!-- shared-start: the text up to shared-end is the same in every project; change it only where all projects change together. -->

# Terms

Each concept has one name, used in the interface, the code, file names, storage keys, the docs and commit messages, and never the words in its `Not` column, though one of them may still be the name of another concept.

## Shared terms

| Term | Meaning | Not |
|---|---|---|
| user | The human who uses the app. The interface may address the user as “you”. | person, customer |
| app | The program itself. “Apps” still means programs in general where the system’s own words say so, as in Smart App Control. A project’s own table may give the word a meaning of its own. | |
| instance | One of the app’s three forms, each with its own name and folders: the installed app; Mockup Director Dev, run from source; and Mockup Director E2E, which the end-to-end tests run. | copy, mode, variant |
| the system | What the app runs on: Windows, macOS or Linux. “Platform” is only for the target of a release and for the code that differs by system: the platform module (code.platform) and the README’s platform badge. | OS, operating system |
| quit | Ending the app: **Quit** in the interface. “Close” is for a window. | exit |
| interface | The visible part of the app. In the code, `ui` may still name it. | UI, GUI |
| folder | A folder on the disk. “Directory” only where an API or a tool names it so. | directory |
| data folder | The folder where the app keeps the user’s settings and data, one name even where the system splits it into several folders. | app data, profile folder, config folder, per-user folders |
| settings | What the user chooses, and the Settings window or tab where they choose it. `config` may name a tool’s files, and `options` the command line’s. | preferences, options, configuration |
| cache | Files the app can fetch or make again: clearing it loses nothing. | |
| log, logs folder | The log is what the app writes down as it runs, for the user to read; the logs folder holds its files. | |
| enable, disable | Making a feature, a plugin or a part of the app work, or stopping it: **Enable** and **Disable** in the interface, “enabled” and “disabled” in the docs and the code. | turn on, turn off, activate, switch on |
| command | Something the user or an agent runs, the same way from a menu, a shortcut or the local API. | action, operation |
| shortcut | The keys that run a command. | hotkey, accelerator |
| render | Working out the result’s pixels or sound from the project: on screen while the user works, or into a media file, such as a video, an image or a sound, that the user keeps. | export (for a media file) |
| export, save, import | Export writes the project’s own data in another program’s format, such as OpenTimelineIO or OBJ; save keeps the user’s work in the app’s own file; import brings a file in. | render (for another program’s format) |
| plugin | A part found through a manifest or an entry point, so adding one changes neither the core nor the interface. | extension, add-on |
| built-in plugin | A plugin that ships with the app. | bundled plugin, core plugin |
| third-party plugin | A plugin that does not ship with the app, such as one the user writes or adds. | own plugin, user plugin, external plugin |
| module | A part of the code: a package, or a folder with its build target. Never a plugin. | |
| source, stage, sink | The nodes of a pipeline: a source makes data, a stage changes it on the way, a sink takes the result. | producer, filter, output |
| local API | The app’s versioned HTTP API on 127.0.0.1, with its stream of events. “API server” is only the part that serves it. | server, remote control |
| agent | An AI program that drives the app through its local API. | bot, assistant |
| end-to-end tests | Tests that drive the built app as the user does: `e2e` in identifiers, `E2E` in names. | |
| release, release file, Windows zip | The published version, each file of it, and the zip of the Windows release. | portable |
| checksum | The SHA-256 the user checks a downloaded release file with. | hash |

## This project’s terms

The concepts of this project alone. A shared term means something else here only where this table says so.

<!-- shared-end -->

| Term | Meaning | Not |
|---|---|---|
| mockup | A product shown in 3D with the user's artwork in it: what the preview shows and a render keeps. One project makes one mockup; a batch makes many. |  |
| model | One kind of product the user can pick in the gallery, such as a DVD case, a paperback or a phone, with its slots and parameters: a `ModelDefinition` in the code. | mockup (a mockup is the product with its artwork), object (for a model), product type |
| category | A group of models in the gallery: Boxes, Discs & disc cases, Books & notebooks, Print, Devices & screens. | group (a group is a heading of parameters in the Model tab) |
| composite model | A model made of another model, its base model, and a disc, such as "DVD case with disc". It keeps the base model's slot and parameter ids, so artwork and parameters carry over. | combined model |
| gallery | The list of models on the left, under the category headings. Screen readers announce it as "Models". | model list, catalog, library |
| slot | One place on a model that takes artwork, such as a cover, a spine, a disc label or a screen. Each slot has a card in the Artwork tab. | side, face, surface, image slot |
| artwork | The user's image in a slot, kept in the project as the original file. The file the user drops or chooses is an artwork file. | image (an image is a render), design, texture (a texture is what a model is drawn with) |
| placeholder | The neutral image with the slot's name, or the name of each of its panels, that a slot shows while it has no artwork. | dummy, empty image |
| parameter | One setting of a model, such as its size, material or pose, in the Model tab, grouped under headings such as Dimensions and Material. The interface says parameter: "This model has no parameters." | model setting, property, option (an option is one choice of a select parameter) |
| arrangement | How a flat print model lies on the floor: lying flat, standing and leaning, in a small stack, or two showing the front and the back; the brochure lies flat or stands. A parameter of the flat print models, under the heading Arrangement. | layout |
| pose | How a folded print model stands or lies, with its open angle: a parameter of the folded print models. | arrangement (for a folded model) |
| print template | A 300 dpi PNG of a slot's artwork area with its trim, bleed and fold guides, to design the artwork on, rendered with the **Template…** button on the slot's card, whose tooltip is **Render print template…**. | dieline (the dieline is a box model), download |
| dieline | The box model whose artwork is one file, the box's cross-shaped net with its six faces: "Box – dieline (one artwork file)", with the slot **Dieline**. | box net, net, die-cut net |
| preview | The active project shown in 3D in the middle of the window, which the stage renders: "the 3D preview" or "the preview" in the interface. | 3D view, viewport (the viewport holds the preview) |
| viewport | The middle of the window: the preview, its view bar and the drop target for artwork and projects. |  |
| stage | In this project, not a pipeline's stage: the part of the app that holds the 3D scene and renders it, for the preview and for every render. | renderer (three.js's), engine |
| scene | The camera, light, shadow, reflection and preview background of a project, set in the Scene tab. |  |
| view | A preset camera direction from the view bar or the keys 1–6: Front, 3/4 left, 3/4 right, Side, Top, Back. | camera preset, angle |
| light preset | A built-in lighting setup picked in the Scene tab, such as Studio, Soft light or Dramatic. It sets the light and may change the shadow and reflection. | lighting preset |
| look | Named scene settings without the artwork or the model: the light, shadow, reflection, background and, if saved with it, the camera. Built-in looks ship with the app; the user saves their own in the Looks tab. | style, preset (a preset is a light preset or a size preset), theme |
| looks file | `mockup-director-looks.json`: the user's own looks in a file, written with **Save to file…** and read with **Load from file…** in the Looks tab, so that looks move to another computer. | export, import (for a looks file) |
| composition | The model with its shadow and reflection: what the camera frames and an image is trimmed to. | object (for the composition), subject |
| framing | Where the camera puts the composition so that it fits the view. An animation keeps one fixed framing for all its frames. |  |
| sizing | How an image fills its size: **Fit to canvas** (exactly the size, with the composition centered) or **Trim to composition** (cropped to the composition and the margin). The interface's label is **Sizing**. | framing (for the sizing) |
| inspector | The tabbed panel on the right, with the Artwork, Model, Scene, Render and Looks tabs. | sidebar, properties panel |
| project | Everything one mockup is made of: its model, the artwork and parameters of every model used in it, the scene and the render settings. Saved as a project file; open in a tab. | document |
| project file | A `.mdproj` file: a project as JSON, the only file the app saves and opens. It is open in at most one tab: opening it again switches to its tab, and saving over a file that another tab holds is refused. | document |
| tab | One open project, in the tab strip above the viewport ("Open projects"), with its undo history. A tab is dirty while it has unsaved changes. The Artwork, Model, Scene, Render and Looks tabs are the inspector's. | document, document tab |
| session | The open tabs, kept between starts with their unsaved changes. The interface does not name it; it speaks of "the projects that were open". | workspace |
| reopen | Opening the session's tabs again at start-up. | restore (Restore defaults puts a model's parameters back) |
| stored copy | The project of one tab as the session keeps it, unsaved changes included. | snapshot, backup |
| kept copy | A stored copy the app did not reopen: it comes from a newer version, it is damaged, or the app closed while reopening it at the last start. It is kept until the user saves it to a file or deletes it in the recovery dialog, or opens it there when the app closed while reopening it. | unopened entry, unopened tab, held copy, interrupted copy |
| recovery dialog | The dialog at start-up that lists the kept copies. |  |
| data folder | As in the shared terms: `Mockup Director`, `Mockup Director Dev` or `Mockup Director E2E`, with the web engine's storage in its `webview` subfolder. On macOS the web engine keeps that storage in a store of its own, named after the app identifier. | user profile, settings folder |
| render | As in the shared terms: the stage working out the preview, and an image, an animation or a batch made into files with the Render tab, the toolbar's **Render…** button or Ctrl+E. | export (for an image, an animation or a batch) |
| render type | What the Render tab makes: **Image** or **Animation**. | render mode, export type, export mode |
| image | A render of one view: PNG, JPEG or WebP, up to 4000 × 4000 px, with the print resolution in PNG and JPEG. The Render tab's button is **Render image…**. | still, still image, snapshot |
| animation | A render of the model turning a full 360° or swinging back and forth, as GIF, animated WebP or MP4. The Render tab's button is **Render animation…**. | turntable animation, turntable, video, movie |
| batch | Many images rendered at once into one ZIP file, in one of three batch modes: **Many artwork files** (each into one slot), **Many views**, **Many projects**. The button is **Batch render…**, and the dialog's button **Render**. | batch export |
| render settings | What a project keeps of how it is rendered: the size, margin, sizing, format, quality, background, and the animation's settings. | export settings, output settings |
| size preset | One of the sizes offered as chips in the Render tab, for the longer side: it keeps the aspect ratio. A model's paper sizes (A5, A6 …) are options of its Size parameter, not size presets. |  |
| aspect ratio preset | One of the aspect ratios (1:1, 4:5, 3:2, 16:9, 9:16) offered as chips in the Render tab: it keeps the longer side. |  |
