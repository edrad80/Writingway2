<p align="center">
  <img src="logo.png" width="420" alt="Writingway logo"/>
</p>

# Writingway 2
AI-assisted creative writing, scene planning, and worldbuilding in a local-first app.

Writingway 2 is a browser-based writing tool built for drafting fiction, organizing scenes, keeping worldbuilding notes close at hand, and working with either cloud AI providers or a local GGUF model.

Discord:
https://discord.gg/HyRmNKe5QA

## What Writingway does

Writingway is organized around projects, chapters, scenes, and compendium entries.
It gives you:

- A scene-first editor for drafting and revising
- Chapter and scene organization with reordering
- A compendium for characters, locations, lore, items, and other story notes
- AI-assisted drafting, rewriting, scene planning, and workshop chat
- Writingway 1 project import
- Local project save/export tools
- Optional backup flows
- Optional local GGUF inference through llama.cpp

## Highlights

- Autosaving drafts
  Your work is saved to the database as you type, and projects can also be downloaded to disk as project files.

- Flexible AI setup
  Use OpenRouter, Anthropic, DeepSeek, Kimi (Moonshot AI), OpenAI, Google, NanoGPT, LM Studio, custom OpenAI-compatible endpoints, or a local GGUF model via llama.cpp. Draft writing, the chapter draft, the scene plan and the workshop chat can each use their own provider and model.

- Interface motion
  Panels, modals, list rows and a step's status line move with short GSAP transitions that follow the system's "reduce motion" setting and stay off when GSAP is unavailable.

- Named controls
  Buttons are labelled with words instead of icon-only glyphs, and the rest of the interface follows: headings, panel titles, placeholders, status lines and messages use words rather than decorative symbols, so nothing depends on guessing what a symbol means.

- One row of actions
  The editor's toolbar keeps the passage tools in one row: the prompt-size line, **Preview Prompt**, and **More actions**, which holds the prose-prompt picker, Special Characters, Prompt History, Scene Options and the Context Panel. The action the writer came for is never crowded off the screen.

- Opening a chapter
  A chapter's name in the sidebar opens the chapter: its scenes in the strip and its own text below them, with no scene open, so the chapter reads as one piece rather than through whichever scene happened to be open. Opening a scene puts that scene's own editor in place of the chapter's text, so the same prose is never in two boxes at once. **Options** beside the chapter's name is where the chapter is linked to the row of the project's outline it is written from.

- Phone layout
  On a phone the sidebar becomes an off-canvas drawer opened from a **Scenes** button, and the editor, the chapter's scene strip and the workshop get the full screen width instead of a squeezed column.

- Compendium CSV
  Compendium characters and worldbuilding (places, items and lore) can be exported to a CSV sheet and imported back, one column per field, so a spreadsheet and the app stay in step. **Characters**, **Worldbuilding** and **Outline** are pages of their own, one Main Menu entry each, and each carries the sheet it writes.

- Four pages of the story
  **Story Bible**, **Characters**, **Worldbuilding** and **Outline** open as pages of their own: each fills the window with the editor behind it, and each has its own address, so it can be linked, reloaded, and left again with Back. The Story Bible is the notes every prompt carries, and nothing else. The cast, the world and the outline are built on the pages that hold them.

- Chapter outline sheet
  A Sudowrite-style outline imports as chapters and scenes: every beat in the sheet becomes a scene, the outline block becomes named chapter fields, and the same sheet exports again. A chapter also carries its own outline: its beats and scene titles are editable in the Chapter outline panel, **Generate scenes** plans the chapter's scenes from the story bible, and the scenes sit above the editor as rows that edit and save each scene's title and beat. Under them, **Generate Chapter** writes the chapter's prose from its scenes in order, one scene at a time. The outline's rows are kept on the project, so a chapter can be linked to the row it was written from and the next import of that sheet updates it by the link rather than by its title (see [Linking a chapter to a row of the outline](#linking-a-chapter-to-a-row-of-the-outline)). A sheet can also be loaded into the outline alone, its rows kept for that linking and no chapter added, from **Load an outline sheet** in the same dialog.

- Story details
  A project's braindump, synopsis, genre, style, style examples and banned words sit under one heading on the Story Bible page and go out with every prose and workshop prompt, so the model knows what the story is and how it should read. Style examples are passages to write like: the style describes the voice, the examples show it. The banned words are the other half of that, per project: what this story never sounds like.

- Rewrite styles
  Select a passage in the editor and **Rewrite** asks for it again in a named style — **Tighter**, **More descriptive**, or **Show, don't tell** — in the writer's own words through a custom instruction, or with one of the saved rewrite prompts. The modal shows exactly which prompt it will send, gives a selection as long as a page the room to come back whole, and marks what changed word by word before you accept it. Accepting replaces the passage, saves the scene and leaves the new words selected.

- Find and replace
  **Find** (or Ctrl+F over the editor) opens a bar over the open scene, with **Match case** and **Whole word** and a count that follows both. **Prev** and **Next** walk the matches, **Replace** takes the one the editor is on, **Replace all** takes every one the options allow, and each replacement is saved to the scene like any other edit.

- Prompt size and the context budget
  The size of the prompt the chapter draft would send for the scene on screen — words and an estimated token count — is shown in the editor toolbar and broken down part by part before it is sent, with a budget that follows the selected model's context window and an option to give up reference material rather than the request.

- Suggested for this beat
  The Context Panel reads the beat and the scene it belongs to, and offers the compendium entries and scene summaries the prompt probably wants but nobody named, one click each to include.

- Feedback on a draft
  A panel that reads the scene on screen, or its whole chapter, against a checklist of eight things — pacing, point of view, continuity, voice, dialogue, clarity, the opening and the tension — and streams back notes that quote the prose they are about. A pass takes a set of them in one click, an optional note says what the writer was trying for, and nothing is rewritten.

- Story bible generation
  Each part of the story can be built from the part above it: the braindump and genre make the synopsis, the synopsis makes the cast and the world, and all of it makes the outline. Generated characters and worldbuilding arrive as Compendium entries, the outline as chapters with one scene per beat, and nothing already written is deleted. The bible then rides with the writing: the cast, the world and the chapter's own plan go out with every passage — in the block the app sends, or through the prompt's own `{{ }}` names — with every set of scenes a chapter is planned into, every rewrite and every read of a draft, and the cast and the world go with every workshop chat message.

- One set of numbers per chapter
  A chapter draft reads the times, days, counts and distances its prose has already given back out of each scene as it lands, keeps them on the chapter, and sends them with every scene written after it — and with a rewrite of a passage and a read of a draft — so the chapter keeps one set of numbers instead of inventing a new one every scene. **Settled facts** in the chapter panel shows the list and takes corrections.

- Built-in local GGUF setup flow
  If Writingway detects a `.gguf` file in `models/` but no llama.cpp server, it can offer an in-app setup wizard to install llama.cpp for you.

- Backups
  GitHub Gist backup is supported, and local versioned backups are supported through the app server. OneDrive and Google Drive are listed in the UI but are not implemented yet.

- In-app update staging
  Writingway can detect newer builds, download an update, stage it locally, and apply it the next time you restart from the launcher.

## Hosted deployment (Vercel + Postgres)

Writingway can also run as a hosted web app. In this mode the browser talks to
serverless API routes instead of IndexedDB, projects live in Postgres, and a
single password protects the whole app.

### What changes when hosted

- Data is stored in Postgres (schema in `api/_lib/store.js`), not IndexedDB.
- Saving a scene, deleting a project, and restoring a project snapshot run as
  atomic server transactions (`/api/scene-save`, `/api/project-delete`,
  `/api/project-restore`).
- A project is read in a few requests whatever its size: its chapters, their
  scenes, and the prose of every scene arrive together (`ProjectData.tree` in
  `src/modules/project-data.js`) instead of one request per chapter and per
  scene. Each of those reads filters on the indexed `project_id` column rather
  than the copy of the project in the row's JSON. Data that predates those
  columns, or that was imported from the old local database, is repaired once on
  the server, recorded in the `ww_meta` table, rather than scanned in the
  browser on every start.
- Anthropic, DeepSeek and Kimi calls go through `/api/ai`, so their API keys stay on
  the server and never reach the browser. To serve another provider from that
  proxy, add its entry in `api/ai.js`, set its key variable in Vercel, and add
  its id to `HOSTED_PROVIDERS` in `src/modules/ai-settings.js`; the note at the
  top of `api/ai.js` lists the three steps.
- Local GGUF/llama.cpp, the in-app updater, and local versioned backups are not
  available. Get a project JSON backup from **Main Menu → Download Backup
  (.json)** and re-import it later.
- A long answer has a clock of its own. `/api/ai` streams Anthropic's, DeepSeek's
  and Kimi's answers, and Vercel ends a function that runs longer than its
  `maxDuration` — 300 seconds in `vercel.json`, the ceiling on the Hobby plan.
  That is why a chapter of long scenes is written rather than cut. An answer that
  stops before its own end is noticed rather than filed as finished: see
  [A scene that stopped short of its end](#a-scene-that-stopped-short-of-its-end).
- The hosted page ships only what it uses. JSZip (ZIP/EPUB export and ZIP
  import) is fetched the first time one of those runs instead of loading with
  the page, and the browser-test helpers and the desktop updater are left out on
  a non-loopback host, so the hosted app never carries `window.__test`'s seed
  helpers.

### Deploy steps

1. Create a Postgres database (for example, Neon through the Vercel dashboard).
2. Set these environment variables in Vercel:

   ```text
   DATABASE_URL      Postgres connection string
   APP_PASSWORD      password for the app
   SESSION_SECRET    optional signing secret (defaults to APP_PASSWORD)
   ANTHROPIC_API_KEY optional, enables Anthropic
   DEEPSEEK_API_KEY  optional, enables DeepSeek
   KIMI_API_KEY      optional, enables Kimi (Moonshot AI)
   ```

3. Deploy the repository. Vercel serves the static app and the `api/` functions.
4. Create the tables once by running `npm run db:migrate` with `DATABASE_URL`
   set, or deploy first and hit the app; the schema is created on first request.

### Run the hosted stack locally

```bash
npm install
cp .env.example .env   # fill in DATABASE_URL and APP_PASSWORD
npm run db:migrate     # optional; only needed with a real DATABASE_URL
npm run dev            # serves http://127.0.0.1:8000
```

`.env` is ignored by git and is the only place a real value belongs: `.env.example`
is the template the repository keeps, so never commit `.env` and never put a live
key in the example. `npm run dev` and `npm run db:migrate` read it, one `KEY=value`
a line with `#` for a comment, and read `.env.local` before it if you keep one; a
variable already exported in the shell wins over the file. Nothing else reads it:
the hosted app takes its variables from Vercel, and the browser tests spawn the
server directly, so a test run keeps to the embedded database whatever the file
says.

Without `DATABASE_URL`, `npm run dev` uses an embedded PGlite database, which is
also what the browser tests use. Set `APP_PASSWORD` to exercise the sign-in gate.

## Requirements

### All platforms

- Python 3
- A modern browser

### Optional for local GGUF mode

- A `.gguf` model placed in `models/`
- llama.cpp server files in `llama/`
  Or let the app install them through the setup wizard when supported.

## Quick start

### Windows

1. Download and extract the project.
2. Double-click `start.bat`.
3. Open Writingway in the browser window it launches.

### macOS / Linux

1. Download and extract the project.
2. Run:

```bash
chmod +x start.sh
./start.sh
```

3. Open Writingway in the browser window it launches.

## First-run local AI flow

If you already placed a `.gguf` model in `models/`:

- Writingway checks whether llama.cpp is installed
- If it is missing, Writingway can show a setup wizard
- The wizard can install a supported llama.cpp build
- After installation, restart Writingway from `start.sh` or `start.bat`

If you do not want local AI, just skip the wizard and use an API provider instead.

## AI modes

### API / Local API

Use this for:

- OpenRouter
- Anthropic
- DeepSeek
- Kimi (Moonshot AI)
- OpenAI
- Google AI
- NanoGPT
- LM Studio
- Custom OpenAI-compatible endpoints
- Ollama if exposed through a compatible API layer

This is the best choice if you want the simplest setup.

### Choosing a model per feature

Features can each use their own provider and model instead of the default:

- **Draft writing** — rewrites of a selected passage
- **Chapter draft** — writing a whole chapter from its scenes
- **Scene planning** — planning the scenes a chapter is written as
- **Workshop chat** — replies in the workshop chat
- **Draft feedback** — notes on a scene or chapter against a checklist
- **Summaries** — scene and chapter summaries, and the reading of what a chapter has settled as it is
  drafted

Each feature also asks at the temperature it recommends, and one of them asks for something more:
**Scene planning** is asked for the answer without the model's thinking first, because its answer is a
short piece of JSON that shares one request with that thinking. See **Planning a chapter's scenes**, and
**What a provider is sent** for the settings that belong to the provider rather than to the step.

Set them in **AI Configuration → Model per feature**, or pick them inline: the
writing picker sits in the scene options panel under Generation Settings, and the
workshop picker sits in the workshop chat header. Leaving a feature on "Default"
makes it follow the provider and model chosen above, which is what every other AI
feature (scene and chapter summaries, chat naming) uses.

Each provider remembers its own API key and endpoint, so switching the default
provider, or pointing one feature at another provider, keeps the keys you already
entered. A feature that needs a key it does not have says so in the settings row
instead of quietly borrowing another provider's key, and a generation attempt
fails with a message naming the feature and the provider.

Each picker lists the models its provider serves today. When a provider retires or
deprecates a model it comes out of the list, and a saved choice naming it is read as
the model that replaced it the next time the settings load, so a project set up
months ago keeps generating instead of failing on a model that is gone. The
OpenRouter and OpenAI lists are fetched from the provider when you have a key, and
OpenAI's own list skips any model past its shutdown date.

The prompt budget follows the model the feature runs on rather than one number for
every model, so a feature pointed at a million-token model is not measured against a
small model's limit. See [Prompt size and the context budget](#prompt-size-and-the-context-budget).

Local GGUF mode has one global backend, so per-feature choices apply to API mode
only.

### The stylesheet, and Bootstrap

The interface is drawn by the app's own `src/styles.css`, which carries the app's tokens at
the top — the background, text, accent, border, success and warning colours, with a light
theme setting the same names again. Bootstrap 5.3.3 sits beside the other vendored files
(`src/vendor/bootstrap.min.css`, with its version, hash and licence recorded in
`src/vendor/bootstrap.LICENSE.md`) and is loaded **before** that stylesheet, which is the
order the two have to be in for the bridge at the top of `src/styles.css` to have the last
word.

The bridge is small and does four things. Bootstrap 5 draws its components from `--bs-*`
custom properties, so the app's tokens are fed into them: a Bootstrap component arrives in
the app's colours, in both themes, with no override rule per component. Four of those
variables are an rgb triplet rather than a colour, because the utility classes paint
through an opacity — `.bg-body` is `rgba(var(--bs-body-bg-rgb), 1)` — and a triplet cannot
be a reference to a token, so each is written out for the dark theme and again for the
light. The reboot's type layer is rolled back, because it would land Bootstrap's paragraph
and heading margins and
its viewport-scaled heading sizes on top of the app's own `* { margin: 0; padding: 0 }`
reset, and a type selector outranks `*`. The two names the app already owned are kept:
`.btn` and its variants keep the app's colours, fed through Bootstrap's own button
variables so the pressed, focused and disabled states come out in the accent rather than
Bootstrap's blue, while `.modal` stays the app's dialog box inside `.modal-overlay` rather
than Bootstrap's fixed full-screen shell — adopting that shell would set `display: none` on
every dialog, which an `x-show` binding cannot undo. And the one utility Bootstrap has no
word for is the bridge's own: Bootstrap 5.3.3 has no cursor utilities, and this app makes a
div, a span and a label clickable, so it says so with a `.cursor-pointer` beside Bootstrap's
own classes.

Loading the stylesheet on its own therefore changes nothing on screen. The build was
compared against the app without it, screen by screen at desk and phone width in both
themes, and everything came out identical apart from a button's label now being set in the
app's own font rather than the browser's control font.

The buttons came next, as the first part of the interface taken over rather than re-skinned.
The app's `.btn` is Bootstrap's button, with the app's own values — 10px by 20px, 14px at
weight 600, no border, and the 6px corner the rest of the app uses — set as Bootstrap's
variables in the bridge, and each variant (primary, secondary, danger) is a set of colour
variables rather than a second copy of the same declarations, so the pressed, focused,
active and disabled states are drawn from the app's palette instead of Bootstrap's blue.
Sizes are Bootstrap's size classes: `.btn-sm` for a small button, `.btn-lg` for the three
entry buttons of the project library, which no longer carry a size in their own markup, and
a button that is smaller in one panel takes its values from that panel's rule instead of an
`!important` fighting an inline style. A disabled button behaves exactly as it did: dimmed
to half, still hoverable, with the not-allowed cursor and the tooltip that says why it is
out.

Taking the button over turned up something the file had been hiding. Six rules that set a
button's padding and text size sat **above** the base `.btn` rule, so the base rule always
won and all six were dead: the size each of them asked for never reached its button. Once
the base rule stopped setting padding as a property, they came alive. That is why the
buttons in the chapter strip (**Generate scenes again**, **Generate Chapter**), the story
bible's generate button and the feedback panel's small buttons are now the size their own
rules had always asked for — 11px or 12px text sitting in a row of 11px text, instead of a
36px button that made the strip's head 48px tall. `tests/unit-bootstrap-bridge.js` holds
the line: no rule outside the bridge may size a `.btn`, by class or by `.btn`, as a
property rather than through the variables.

The fields came next. The box the app has drawn for a text field all along — a 1px
border, a 6px corner, the app's own ground and text colour — is Bootstrap's
`.form-control`, with the app's values in the component's variables. Those are
`--field-padding-y`, `--field-padding-x` and `--field-font-size`, which Bootstrap fixes
inside its own rule and offers no `--bs-*` for, beside `--field-bg`, `--field-color`,
`--field-border-color`, `--field-radius` and `--field-line-height`; a panel that wants
different ones sets a variable instead of repeating the whole box. Three sizes: the
default, `.form-control-sm` for the chapter strip's dense rows, and `.form-control-lg`
for the roomy boxes a paragraph is typed into. Bootstrap's block display and its 100%
width are undone, because a field here is usually one item of a flex row and how wide it
is, is the panel's business, and its focus ring is replaced by the border the app has
always marked focus on. The app's heights travel as `--field-min-height`, since Bootstrap
gives its small and large sizes, and every textarea, a min-height worked out from their
padding.

Eighty of the app's eighty-one text controls went through this: each lost the box it
repeated in its own rule and in its inline style, and each panel kept only the layout
that places it. The eighty-first is the editor's textarea, which is the writing surface
rather than a field and keeps its own serif box; the tick-boxes, sliders, radios and file
pickers are Bootstrap's other components and keep the raised box a dialog draws for them.
Two of the eighty had been asking for `background: var(--input-bg)`, a token that exists
nowhere in the stylesheet, so their fill was the browser's fallback — transparent, with
the panel showing through (the Backup panel's provider select and the GitHub token field
beside it). The light theme's own box for the chapter's text now sets the same variables
rather than painting over the component. `tests/unit-bootstrap-bridge.js` holds this line
too: every text field in the markup must carry `.form-control`, and no rule outside the
bridge may set a padding, a border, a ground, a text colour, a type size or a height on a
field class.

A smaller thing came with the buttons. The app's pop-up menus — the project card's
Options, the Main Menu, and the menus on a prompt, a compendium entry and a workshop
session — styled their items as `.action-menu button`, so every button inside a menu was a
menu item whether it was one or not, and the two destructive items carried their red in
their own markup: `color:#ff6b6b` on one and `var(--danger, #ef4444)` on the other, each
with a light-theme rule that had to find it again by its inline text. Every item names
`menu-item` now, the two destructive ones `menu-item-danger`, and the red is a variable
the item reads, so the theme sets it by name as it does for every other component. The 34
buttons that had no class at all are the ones that changed, and the only difference on
screen is the project menu's **Delete**, which was the app's softer `#ff6b6b` and is now
the `#ef4444` the rest of the app uses for a deletion. The guard fails if a rule outside
the bridge styles the button element, or if a button in the markup has no class.

The last of it was the eighteen buttons that decided their own size in their markup: the
project library's **Settings**, the card's **Options**, **Save** and **Main Menu**, the
backup reminder's **Export Now** and **Dismiss**, **Restore**, the two **Refresh** buttons
in AI Settings, **New Prompt**, **New Entry**, **Reuse Beat**, **Advanced AI Settings**,
the workshop's **Stop Using** in both its views, the two icon buttons, and the project's
name in the sidebar. A size in a `style` attribute is invisible: the stylesheet cannot be
searched for it, no rule can answer for it without fighting the attribute, and the button
it belongs to cannot be found by reading the rules. Each is named by a class now, in one
block of `src/styles.css` that says what each button is, and every number is the number
the attribute held — checked button by button against the markup in the commit before the
change, so the sizes are provably unmoved. Two of the declarations that moved were dead
and stayed dead: the project's name asked for `font-size: 18px` under a rule that said
`1rem !important`, and both icon buttons asked for 12px under a rule that said 18px. The
rules won, and now they say what the app has always drawn.

Measuring the app afterwards, button by button through nine states at desk width, is how
the sizes are known to be unmoved: 1,215 buttons compared with the app as it was pushed,
and the only difference in the whole app is that **Main Menu** now shares **Save**'s
`min-width: 44px`. Its label is wider than that, so its box is the same and nothing on
screen moved. The guard grew the two rules that hold this: no button in `main.html` may
state its own padding or type size, and every class in the named-sizes block must belong
to a button in the markup. Reading those rules properly also closed a hole in the older
two, which walked the stylesheet line by line: a rule written on one line that set a
`.btn`'s padding was never seen by them.

The arrangement came next, and it is the largest part of this: 490 declarations, across 306
of the markup's style attributes, were the layout rather than the look, and each is one of
Bootstrap's utility classes now. `display:flex` is `d-flex`, `align-items:center` is
`align-items-center`, `justify-content:space-between` is `justify-content-between`,
`flex-direction:column` is `flex-column`, `position:relative` is `position-relative`,
`overflow-y:auto` is `overflow-y-auto`, `width:100%` is `w-100`, `height:100%` is `h-100`,
`text-align:center` is `text-center`, `text-transform:uppercase` is `text-uppercase`,
`white-space:nowrap` is `text-nowrap`, `border-radius:8px` is `rounded-3` — the bridge
points Bootstrap's three radii at the app's 4px, 6px and 8px — and `cursor:pointer` is the
bridge's own `.cursor-pointer`. Thirty classes in all, and forty-one of those style
attributes held nothing else, so they are gone from the markup entirely.

Two values that come close to a Bootstrap word are deliberately not moved, because neither
means the same thing. `align-items:start` is not `align-items-start`, which says
flex-start. And `gap:8px` is not `gap-2`, because Bootstrap's spacing scale is in rem and
the app's is in px: a reader whose default font size is not 16px would see every gap grow
while the rest of the panel stayed put. The spacing and the type sizes are what is left,
and both want a scale of the app's own rather than Bootstrap's steps.

What a utility replaces is an attribute, and an attribute beats a rule: an arrangement in a
`style` attribute can be neither found by searching the stylesheet nor answered by a panel's
rule. The exception is an element Alpine shows and hides, which hides it by writing
`display: none` to that same attribute — a Bootstrap display utility carries `!important`
and would beat it, leaving the element on screen for good. Eleven elements are shown and
hidden that way and keep their `display` in the attribute, as does the loading screen, which
JavaScript hides the same way. The same reasoning applies to the thirteen elements whose
style attribute Alpine binds outright: those are left alone, since the binding writes the
whole attribute at run time. `tests/unit-bootstrap-bridge.js` holds all of it: a declaration
that moved may not still be in a style attribute, a class that looks like one of Bootstrap's
utilities has to be one, and no `d-*` may sit on an element that is shown and hidden.

Verified element by element rather than screen by screen: every visible element's box and
its thirteen arrangement properties, through twelve screens at desk and again at phone
width, in the app as it was committed and the app after the change. About 5,100 elements on
each side at each width, and not one difference. The 24 screenshots taken for it, two themes
at two widths, are identical pixel for pixel.

The colours went the same way, and there is a trap in it. 212 declarations, across 196 of
the attributes that were left, are ten classes: the app's four text tokens are `text-muted`,
`text-body`, `text-body-tertiary` and `text-primary`, its three grounds `bg-body`,
`bg-body-secondary` and `bg-body-tertiary`, and `border: 1px solid var(--border)` is
`border`, with `border-top` and `border-bottom` for the two rules that draw a single edge.
Each reads the variable the bridge already fed the app's token into, so each comes out in
the app's colour in both themes.

The trap is that four of them do not read a colour, they read an rgb triplet: `.bg-body` is
`rgba(var(--bs-body-bg-rgb), 1)`, because it paints through an opacity. The bridge had never
needed those triplets, since nothing used them, so the classes would have painted
Bootstrap's own palette — a white panel on a white page, in both themes, saying nothing
about it. The four are written out in the bridge for the dark theme and again for the light
one, which is the shape the accent's triplet already had, and a guard now fails if one is
set in a theme and not the other.

One thing did move on screen, and it was broken already. Two search dropdowns in the
workshop chat asked for `border: 1px solid var(--border-primary)`, and the app has no
`--border-primary` — the token is `--border`. A `var()` of a name that is not there is not a
colour: the declaration is dropped when the value is computed, and because the border was
written as the shorthand, the whole thing went — those two boxes drew no border at all. They
draw the app's 1px `--border` now, which is what the app's other popups draw. It is the same
mistake as the two fields that once asked for `background: var(--input-bg)`, so a guard now
reads every `var()` in the markup and fails if the stylesheets do not define the name.

One element keeps its colour in its attribute: the Light Mode row in AI Settings turns its
ground from `--bg-tertiary` to `--bg-primary` under the pointer by writing to its own style
attribute, and a class's `!important` would beat that. It joins the thirteen elements whose
style attribute Alpine binds, which keep everything for the same reason.

Verified the same way and more strictly: every element in the document, the hidden ones
included, since a computed colour resolves whether or not the element is painted. About
13,500 elements across twelve screens at desk width and again at phone width, twenty-four
computed properties each — the colour, the ground, the four borders, and the arrangement's
own — and the only difference anywhere is those two borders, which is the fix. The 24
screenshots are identical pixel for pixel, since neither dropdown was on them.

The colours the markup spelled out itself are classes now, and that is where the palette
became visible as one thing. 115 declarations, on the 75 elements that still painted
themselves, are 50 surfaces: the deep blue of the accent and its three quiet relatives,
the green of a saved note and the amber of a warning, the rose of a deletion, the ground
under a code block or a file input, the shadow under a dropdown, the veils over a screen.
Each had been written out by hand at every element that wanted it, in the values the
author happened to have in mind at the time. Each is one rule in a new palette section at
the end of `src/styles.css` now, with every value copied exactly — the same `#`, the same
alpha, the same two stops of the same gradient. The section comes after every media
query, since a rule of ordinary weight after it could take back what the palette set, and
a guard fails if the order slips.

Every declaration in it carries `!important`, which looks like a habit and is arithmetic.
What a palette class replaces is an inline declaration, and an inline declaration beats
every rule of ordinary weight, whatever the selector. One app rule was losing to the
markup and had to go on losing: `.modal p` mutes a paragraph to `--text-secondary`, and
without the weight it would have taken the Writingway 1 import's amber heading —
`#ffcc66`, a deliberate warning colour — and turned it grey. The rules that beat the
inline declaration on purpose are `!important` themselves, and a class at the same weight
still loses to a more specific selector, so the light-mode rules below go on winning.
That is only safe while no name of the app's own is one Bootstrap also defines, since its
utilities are `!important` too and the winner would come down to nothing a reader could
see; the guard checks all 50 against the vendored build.

The light-mode rules are the other half of this, and they held the surprise. Nineteen of
them found the colour they were fixing by the text of the style attribute it had been
written in — `[style*="color:#ffcc66"]`, `[style*="rgba(0,0,0,0.3)"]` — which only works
while the colour is still in that attribute, and never works at all on an element whose
attribute Alpine writes. Alpine hides an element by writing `display: none` to its style
attribute, and the browser re-serialises the whole attribute when it does: the author's
`box-shadow:0 4px 12px rgba(0,0,0,0.4)` comes back as
`box-shadow: rgba(0, 0, 0, 0.4) 0px 4px 12px`. The text-contrast rules were written twice
over, once for the spacing the author typed and once for the spacing the browser writes,
so they go on working; the two shadow rules had no second copy, and they had stopped
matching. Three dropdowns were relying on them — the editor's format menu, the summary
prompt list and the workshop's session list — and they now get the white ground and the
blue-tinted edge the rules were written to give them. That is the only thing this stage
moved on screen, and only in light mode, on three dropdowns that are closed until you
open them. All nineteen name the classes now; the twentieth `[style*=…]`, for the Georgia
font family, is about type rather than colour and stays where it is.

Verified as strictly as the token colours were, and more so: every element in the
document, hidden ones included, in the app as committed against the app after the change,
through sixteen screens at desk width and again at phone width, in both themes. Dark is
identical, element for element and property for property; light differs on those three
dropdowns and nothing else. The 24 screenshots are identical but for one pixel on the top
edge of one of them. The guards this stage adds were checked by breaking them seven ways
— a palette class no element carries, a dropped `!important`, a name Bootstrap also
defines, a rule declared twice, a media query moved after the palette, a literal colour
back in an attribute, and a colour rule finding its colour by attribute text again — and
each break was caught by the assertion meant to catch it.

The spacing came next, and it needed a scale the app could point at. The markup carried 507
spacing declarations across 565 style attributes — `margin-bottom` 132, `margin` 105,
`padding` 93, `gap` 87, `margin-top` 69, and the rest single-side paddings and left
margins. Bootstrap's spacing utilities could not take them over. Its scale moves in rem
steps — `mt-3` is 1rem, a different number on a reader whose default font size is not 16px
— and each of its rules compiles to a literal value, `.mb-2 { margin-bottom: .5rem
!important }`, with nothing inside to point at a px scale. Nor was a name free to borrow: a
class Bootstrap already defines would be a second meaning for the same word. So the app
keeps its own scale, in px, at the end of `src/styles.css` behind the palette, and a class
names the property and the value — `.mb-12px`, `.p-12px`, `.gap-6px`. The scale is written
down twice, as the `--space-*` tokens in `:root` and as the class each declaration reads,
because the tokens are the scale: 19 steps from 0 to 60px, every value the markup had been
setting by hand, so a later pass that wants fewer steps edits one and every class that
reads it follows.

483 declarations moved, over 412 elements — 216 elements emptied of their spacing
altogether, 192 keeping some. That is 85 classes over those 19 values. Every one carries
`!important`, for the same reason the palette's do: what a class replaces is an inline
declaration, and an inline declaration beats every rule of ordinary weight; the app rules
that beat it on purpose are `!important` themselves. The pass was safe to make because the
markup held no `!important`, no `auto` and no negative spacing, no element set one side
twice, and no Bootstrap `m-*`/`p-*`/`gap-*` class was fighting an inline spacing
declaration anywhere — so which of the two won was never a question.

Two declarations stayed where they were. `.projects-actions` keeps `margin-top:40px` and
`gap:16px` in its attribute because the phone media query answers both with `56px` and
`12px !important`, and a class of the same weight, later in the sheet, would take the
phone's answer and beat it. Four `clamp()` paddings are not spacing on the scale but a
responsive size, and they stay too: one pads a block and one margins a heading, both from
20px to 40px off a 5vw slope, one pads a panel from 18px to 40px off 6vw, and one is a
block padded by two clamps at once. The 18 declarations Alpine binds, and the 29 `:style`
bindings beside them, keep everything for the reason the colours did.

The pass turned up a button the guard had never been able to see, and the guard was the
reason it mattered. Nineteen buttons state their size in their own tag — that is how the
button stage counted them — but the regex that found them, `<button\b[^>]*>`, stopped at
the first `>` and this one's `@click` holds a `>` inside `availableLocalModels.length >0`,
so the walk ended mid-tag and this button's `padding:12px` was never seen to be a size. It
is the AI Mode / Local GGUF pair, and both now take their 12px through
`--bs-btn-padding-*` in a rule named `.ai-mode-button` rather than in their tag. The guard
no longer walks a tag with a first-`>` cut — it finds the enclosing element properly — so
the hole cannot reopen.

Verified the way the token colours were, and by measurement rather than reading. Every
element in the document, hidden ones included, was computed before and after the change
through sixteen screens, at desk width and again at phone width, in both themes, for its
margin, padding and gap on every side: 19,901 element slots for each of the four
combinations, no difference in any of them. The 24 screenshots are identical pixel for
pixel. The guards this stage adds — a class no element carries, a token that disagrees
with its name, a class setting the other property, a dropped `!important`, a spacing
declaration back in an attribute, a third declaration a phone rule answers, a button
stating its size in a tag the old walk stopped short of, and the sized button's rule
renamed — were broken eight ways and each was caught by the assertion meant to catch it.

The type came last, and it wanted the same thing the spacing did. The markup set 279 type
declarations by hand across 349 style attributes — `font-size` 188, `font-weight` 52,
`line-height` 31, and eight more that set a family, an italic, a line struck through a
word, a letter spacing or a white space. Bootstrap's type utilities could not take them
over for the reason its spacing ones could not: `fs-3` is `calc(1.3rem + .6vw)`, a
different number on a reader whose default font size is not 16px, and `fw-semibold` is a
literal with nothing inside to point at a scale. Two of them are also words Bootstrap owns
— `fw-bold` and `fst-italic` — and a rule of the app's own beside one of those, at the
same weight, would come down to nothing a reader could see. So the app's type scale sits
after the spacing scale, and a class names the property and the value: `.fs-12px`,
`.fw-600`, `.lh-1-5`, `.ls-0-12em`. A value's dot is a dash, since a dot cannot be in a
class name. The scale is ten sizes from 10px to 32px, three weights, six leadings, two
letter-spacings, two families and three single declarations — 26 classes reading the 26
tokens named for them, because the tokens are the scale.

270 of the 279 declarations moved, over 210 elements, 185 of them emptied of their type
altogether. Every class carries `!important` for the reason the palette's and the spacing
scale's do. Nine stayed behind. Six sit on the thirteen elements whose style attribute
Alpine binds, for the reason the colours did. Two are `clamp()` sizes, a decision about a
viewport rather than one size. The last is a single declaration, and it is the only one
the app's own stylesheet was beating the markup over: the phone media query sets
`font-size: 16px !important` on `input`, `select` and `textarea` so iOS Safari does not
zoom the page when a control smaller than 16px takes focus, and exactly one form control
set a size of its own — the workshop's session search field, at 12px. The inline
declaration already lost that fight; a class of the app's own is at the same weight as the
rule and later in the stylesheet, so it would win it instead and undo the fix. The field
keeps its 12px where it is, and the guard names it, so a second one cannot appear quietly.

Two declarations are written differently from how the markup wrote them, and both are
arithmetic rather than taste. `font-weight: bold` is the number 700 — the keyword is
defined as that weight — so it is one class setting `font-weight: 700`, which is also why
no class is named `fw-bold`: that is Bootstrap's own name for the same declaration. The one
italic is `text-italic` rather than `fst-italic` for the same reason. Nothing else in the
pass renamed a value.

The type scale also closed the last hole the colour stage left open. One light-mode rule
was still finding its element by the text of a style attribute — the Georgia passage, which
asks for a font family rather than a colour — and the family is a class now
(`.ff-georgia`), so the rule names the class. No rule anywhere finds its element by
attribute text any more, and the guard that watched for it now allows none at all rather
than only none that name a colour.

Verified as strictly as the spacing was, and over more of every element: the whole
document, hidden parts included, the app as committed against the app after the change,
through sixteen screens at desk width and again at phone width, in both themes — 19,901
element slots for each of the four combinations, each element compared on its size, weight,
leading, family, style, letter spacing and decoration, and on the arrangement and colours
the earlier stages moved. No difference anywhere, and the 24 screenshots are identical
pixel for pixel. The guards this stage adds were broken nine ways — a class no element
carries, a token that disagrees with its name, a class setting the other property, a
dropped `!important`, a class reading a token the scale does not define, a type declaration
back in an attribute, the phone rule removed, a weight named the way Bootstrap names it,
and the Georgia rule finding its element by attribute text again — and each was caught by
the assertion meant to catch it.

One declaration of paint was still in an attribute when the colour stages were done, and it
was the only one that repeated: the 2px rule in the app's border colour that the AI Settings
panel draws above each of its two sections. It read a token rather than a literal, which is
why the palette stage had left it — a class copies a value across, and there was no value to
copy — so it is one class in the palette section now, `.settings-section`, and the two
wrappers name it. Four token-valued paint declarations stay where they are, and each has a
reason. The Accessibility row of AI Settings writes its own ground from its `@mouseenter`
and `@mouseleave`, and a class of the app's own, carrying `!important`, would quietly stop
that. The System and User badges are one element each, so a class for either would be a name
carrying no scale. The guard names all four, so a fifth cannot appear without it failing.

Verified the way the type pass was, and with nothing left to explain: every element in the
document, hidden parts included, computed before and after through sixteen screens at desk
width and again at phone width, in both themes — 19,901 element slots for each of the four
combinations, no difference in any of them. Twenty-three of the 24 screenshots are identical
to the pixel; the twenty-fourth differs by one part in 255 along the right edge of the light
desk dialog, which is where the AI Settings panel's edge is still travelling as it closes,
and capturing that same screen twice from the same build reproduces the difference exactly.
The guards this stage adds were broken six ways — a literal colour back in an attribute, a
fifth token-valued paint declaration, the row that writes its own ground losing it, the
class renamed, one wrapper losing the class, and the border back in a wrapper's attribute —
and each was caught by the assertion meant to catch it.

What is left in an attribute after that is the numbers. The layout went to Bootstrap's own
utilities, which say `display: flex`, `justify-content: space-between` and `align-items: center`
in the same words, but its sizes are rem steps — `w-25` is a quarter, `rounded-3` is 0.3rem —
and the app measures in px, so a measure or a place the markup repeats is a class of the app's
own: `.w-16px` is `width: 16px`, `.max-h-200px` is `max-height: 200px`, `.rounded-3px` is
`border-radius: 3px`, `.grid-cols-1fr-1fr` is `grid-template-columns: 1fr 1fr`. A value's
spaces and its dot are dashes, since neither can be in a class name, and a length the markup
wrote as a bare `0` is written with its unit, as the spacing scale writes it. Each class reads
a token named for the class itself, and every rule carries `!important` for the same reason
the other scales' do.

Only a value two or more elements wrote the same way earned a name: 34 classes over 139
declarations, and `flex: 1` alone is thirty of them. A number one element chose is a decision
about that element rather than a step of a scale, so 38 of them stay in their own attributes.
So do the values no class name can be spelled out of — a percentage, and `min(760px, 100%)` —
and `align-items: start`, which Bootstrap spells `flex-start` for a different meaning than the
app's.

`display` is the one arrangement the app writes at runtime. Alpine shows and hides eleven of
these elements by writing `display` to the attribute, and the loading screen is hidden the same
way from JavaScript. A class of the app's own carries `!important` and would beat that write,
so all twelve stay where they are. The eight hidden file inputs, which the app only ever
clicks, gave theirs up to Bootstrap's own `.d-none`, which says `display: none` in the same
words.

Verified the way the type pass was: the whole document, hidden parts included, computed before
and after through sixteen screens at desk width and again at phone width, in both themes —
19,901 element slots for each of the four combinations, each element compared on its measures,
its places, its dimming, its corners, its grid and its transition as well as on the
arrangement, type and colours the earlier stages moved. No difference anywhere, and all 24
screenshots are identical to the pixel. Two checks ran before the pass was applied. One walked
every element carrying a Bootstrap utility for a property its attribute also set — Bootstrap's
utilities are `!important`, so the attribute already lost to one, and a class of the app's own,
at the same weight and later in the stylesheet, would win instead and change the element's
size — and found none. The other read every element's value out of the attribute it used to
carry and out of the classes it carries now, over all 237 declarations: no difference, and no
class in the scale belongs to no element. The guards this stage adds were broken twelve ways —
a class no element carries, a token that disagrees with its name, a class setting the other
property, a dropped `!important`, a class reading a token the scale does not define, a token
removed, a length whose unit was dropped, a hidden file input losing `.d-none`,
`display: none` back in an attribute, a class in the markup that no stylesheet defines, a
declaration still written in an attribute changed, and a class a second element stopped
carrying — and each was caught by the assertion meant to catch it.

### Interface motion

Side panels slide, modals fade in, list rows arrive in a short stagger, a step's status line
eases in, and the highlight over prose the chapter just wrote fades out. These transitions run on GSAP, vendored in
`src/vendor/gsap.min.js` so the app keeps working offline. `src/motion.js` drives them and
watches the Alpine bindings (`x-show`, `x-if`, `:class`) instead of wrapping each component.

The layer is optional. It stays off when GSAP is missing, when the operating system asks for
reduced motion, and when it is switched off at runtime with `window.Motion.setEnabled(false)`.
In all of those cases the app falls back to its own CSS transitions. Rows that already exist
are never re-animated, so filtering or reordering a list does not replay the entrance.

### Phone layout

Below 768px the sidebar becomes an off-canvas drawer. The editor header grows a **Scenes**
button, the drawer slides in over the writing area with a tap-out backdrop, and choosing a scene
closes it. The writing area also takes the full screen width instead of being squeezed beside a
300px column, the editor and the chapter's scene strip use phone-sized padding, and the strip takes a
taller share of the screen (52vh) and scrolls the scenes it holds, so its rows and the button that
writes the chapter stay in reach. The embedded workshop and the workshop chat modal
fill the screen (sessions above the chat), the project library stacks with its carousel arrows
under the card, and form controls render at 16px so iOS Safari does not zoom the page when one
takes focus. Nothing outside that breakpoint changes; `tests/ui-mobile.js` covers the phone
layout, the drawer, and that the desktop layout is untouched.

### Local GGUF Model

Use this only when both are true:

- You have at least one `.gguf` file in `models/`
- llama.cpp server files are installed in `llama/`

Writingway hides this option when the local backend is not actually available, so users are less likely to end up in a broken configuration.

## Launchers and local services

The launchers do a few important things for you:

- Start the Writingway app server on `http://127.0.0.1:8000`
- Start the updater service on `http://127.0.0.1:8001`
- Start llama.cpp on `http://127.0.0.1:8080` when local GGUF mode is available
- Apply staged updates on the next start

Use the launcher scripts instead of opening `main.html` directly.

> Note: the current app stores data through the API (`/api/db`, `/api/scene-save`,
> ...). For local development use `npm run dev`, which serves the same API with an
> embedded PGlite database. The Python launcher (`start.sh` / `start.bat` and
> `tools/writingway-server.py`) predates the hosted rewrite and is kept for
> reference only; it does not implement the new API.

## Saving and backups

### Saving a scene

Edits save themselves: two seconds after you stop typing, the scene text, word
count and POV/tense settings are written to the database, and the editor header
shows `Saved`, `Saving...`, `Unsaved` or `Save failed`. The **Save** button in the
sidebar writes the current scene immediately, which is useful before closing the
tab or after a `Save failed` message.

### JSON project backup

The JSON backup downloads a project snapshot (`.json`) from the browser. Re-import
it from the project library with the "Import project" action. It stays in the main
menu as **Download Backup (.json)**. On the hosted app there is no writable server
filesystem, so this download replaces the old server-side write to the `projects/`
folder.

### Local versioning backup

Writingway can create timestamped JSON backups in:

```text
project-backups/
```

This gives you local restore points without needing a cloud account.

### GitHub Gist backup

Writingway can back up a project to a private GitHub Gist if you provide a GitHub token with `gist` scope.

### Not implemented yet

These appear in the backup provider selector, but are not functional yet:

- OneDrive
- Google Drive

## The story pages: the notes, the characters, the world and the outline

The story opens as pages of its own: each fills the window, with the editor still behind it, and each
has its own address. There are four, one Main Menu entry each:

- **📖 Story Bible** is the notes every prompt carries: the braindump, the synopsis, the genre and the
  style. It holds no list and no step.
- **🧑 Characters** holds `characters`.
- **🌍 Worldbuilding** holds `places`, `items` and `lore`.
- **🗺️ Outline** holds the outline's rows, each one editable as the text an outline sheet writes for
  it, and the import and export of that sheet.

The address says which page is open — `#story-bible`, `#characters`, `#worldbuilding` or `#outline` — so a
link or a reload comes back to that page, and Back leaves it for the editor. Because the page covers
the window, the way back is Back, the **Back to the editor** button in the page header, or the project
name at the top of the sidebar, which toggles the page that was open last. Moving between pages
changes the page already in the address rather than adding a second one, so Back always leaves for the
editor.

The pages that list entries — the characters and the worldbuilding — list, search and create only their own
categories, so a place is never listed beside a character, and **Options → Move to** only offers the
categories of the page that is open. Asking for another page, or closing the open one, while an entry
has unsaved edits asks first, the same as leaving an entry.

The free-text category used to be called `notes`; it is now `synopsis`, and entries filed under the
old name move over the first time a project's page opens. A sheet that still says `notes` in its
`Category` column imports into `synopsis` too. Those entries are the writer's own notes, so the Story
Bible lists them under the notes field — and only when the project holds one, so a project that never
imported them shows the notes and nothing else.

### Story details

The Story Bible page is the **Story details** heading and holds what the AI should know about the
story as a whole:

| Field | What it holds | Example |
| --- | --- | --- |
| `Braindump` | the raw notes the story starts from | *A betting scandal in a city that never sleeps.* |
| `Synopsis` | what the story is about | *A sports reporter and a disgraced accountant chase the money behind a fixed match.* |
| `Genre` | what kind of story it is | *near-future thriller* |
| `Style` | how it should read | *close third, dry and spare* |
| `Style examples` | passages to write like | *Rain on the window. Nobody spoke for a while.* |
| `Avoid these words` | words and phrases this story never uses | *very, suddenly, a shiver ran down her spine* |

Each field saves itself when it loses focus, onto the project's own record, so the details travel
with a backup or an export and come back when the project is opened again. A field left empty is
dropped from the record and left out of every prompt, and another project keeps its own.

The synopsis, genre, style, style examples and banned words are sent with every prompt. The style
describes the voice; the style examples show it, as one or two passages the model can copy the rhythm
and diction of; the banned words are the other half of that, saying what this story never sounds
like. Prose generation adds

```text
STORY DETAILS:
Synopsis: A sports reporter and a disgraced accountant chase the money behind a fixed match.
Genre: near-future thriller
Style: close third, dry and spare
Style examples: Rain on the window. Nobody spoke for a while.
Avoid these words: very, suddenly
```

to the message before the beat, and the workshop chat puts the same block at the top of the project
context it sends, with the story bible's cast and world following it. The banned words come last in
the block: they are the one line to read after everything the model is allowed to use. The braindump
is notes rather than prose, so it is sent only while the synopsis is still empty, at the head of the
same block, and drops out as soon as there is a synopsis to read instead. A project with no story
details adds nothing, so the prompts of an older project are unchanged.

### Building the story from the notes

Every part of the story can be built from the notes, the way a Story Bible is worked through, and
taken back in from a spreadsheet. Each part is built on the page that holds it, from a step at the
top of that page:

- **Generate**, beside `Synopsis` on the Story Bible page, reads the braindump, genre and style and
  writes the synopsis back into its own field. It asks first when it would replace a synopsis that is
  already there.
- **Generate characters** on the Characters page, and **Generate worldbuilding** on the Worldbuilding page,
  read everything above them and add what comes back: the cast and the world as Compendium entries.
  **Generate outline** on the Outline page adds the outline as chapters with their outline fields and
  one scene per beat. Every scene carries the beat it plays, so such a chapter opens with the outline
  it was built from, **Generate scenes** plans its scenes from the story bible after the beats are
  edited, and **Generate Chapter** writes the chapter from those scenes.
- **Import characters** sits beside **Generate characters**, and **Import Worldbuilding** in the
  worldbuilding page header (that page has no steps), and both read the sheet that page writes (see
  [Compendium CSV](#compendium-csv)). The outline sheet is imported and exported from the Outline
  page, which is where the outline is edited. A sheet handed to a step that does not write it is
  handed straight back with a word about where it belongs, rather than filed under the wrong
  categories.

A step only runs once the notes it reads are written. Until then its button is disabled and says
what is missing (`Write a braindump or a synopsis first`). A step that has already run can be run
again: the cast and the world are sent with the prompt, and an answer that names an entry already on
file in the same category updates that entry instead of adding a second one. Worldbuilding is filed
by the `Role` it is given, so a place, an item and a piece of lore land in the right page.

Nothing is deleted, and every step asks before it adds anything. **Cancel** stops a generation that
is still running, and the line under the step says what is happening: what was added, that nothing
was added, or why the answer could not be read. The line is on whichever page the step is on.

### The story bible with the writing

A bible is only worth building if the prose keeps to it, so once a project has one it goes out with the
writing rather than waiting to be mentioned:

- **Every scene the app writes from a beat** carries it: `THE STORY BIBLE (what this story has already
  settled: keep these names and facts, and do not contradict them)`, then `CAST:` with one line per
  character, then `WORLD:` with one line per place, item or piece of lore, each naming the half it
  belongs to. The line is the entry's own words rather than only its name: an entry that keeps its text
  in its sheet fields, which is how the Compendium editor writes one, carries the whole sheet under its
  name, so a model is given the character rather than the character's name. A project with no cast, no
  world and no outline adds nothing, and a scene generator
  prompt that asks for the cast and the world by `{{ }}` name carries them itself, so what is left in
  the block is the parts that prompt did not name (see [How the prose steps are
  asked](#how-the-prose-steps-are-asked)).
- **The scenes a chapter is planned into** are asked for against it as well, so a plan names this
  story's people and places and puts the chapter's beats to work rather than inventing new ones.
- **The chapter the scene is in** comes with it, as `THE CHAPTER BEING WRITTEN ("1 - Twelve
  Accounts"), whose plan this passage serves`: the outline's own sections, which are the goal and
  obstacle (with its constraint), the beats, the information released, what the POV character believes
  at the end, the closing image or hook, and the length and POV reminder. A chapter whose beats live on
  its scenes, as a generated outline's do, has them read from those scenes in order. The plan travels
  in the same block as the cast and the world, so a scene generator prompt that takes both of those
  takes the plan with them.
- **A chapter draft** builds each scene's prompt the way a single scene's is built, from the prose the
  scenes before it hold, so the fourth scene keeps the thread the first three made.
- **A rewrite** of a passage is sent with the bible ahead of the instruction, so a passage rewritten
  to be tighter, or to show rather than tell, still keeps the names and facts the story has settled
  and still serves the plan of the chapter it sits in.
- **A read of a draft** carries it as context before the prose, so a note on continuity or point of
  view is about this story's people and places rather than about what the draft alone implies.
- **The workshop chat** carries the cast and the world with every message, as the story details
  already did. The chapter's plan is left out here: a plan is there to be written to, and a chat is a
  conversation rather than a passage.
- **The facts a chapter has already settled** — its times, days, counts and distances — ride with
  every scene written after them, and with a rewrite of a passage and a read of a draft. They are not
  part of the bible, and they are its own block rather than one of these: they are read out of the
  chapter's own prose as it is written. See [The facts a chapter has already
  settled](#the-facts-a-chapter-has-already-settled).

The lines are the entries' own words rather than only their names. An entry with a summary or a body is
carried by that description, cut at 240 characters so one long summary cannot swallow the block. An
entry whose text lives in its sheet fields instead — which is what the Compendium editor writes, and
what a generated or imported character leaves behind once it is edited — has no summary to read, so the
whole sheet goes in under the entry's name, one field per line and not cut at all: a character's voice,
its arc and what it must never do are the reason the entry is in the block, and half a rule is worse
than none. The block itself is not reference material the
app gives up to fit a budget — previous scenes, compendium references and the chapter so far are
dropped first.

`tests/unit-story-bible.js` covers the block: the cast, the world, a chapter's plan, a caller that
wants the settled facts without a plan, an entry with nothing but a name, an entry the editor wrote and
whose whole sheet goes with the passage, and a project with no bible
at all. `tests/gen-buildPrompt.js` covers where it sits in a prompt and that a prompt over its budget
gives up everything else first, `tests/ui-story-bible.js` covers the steps on the pages that hold
them, the outline page's rows and their saving, the cast and the world a scene prompt carries by name,
the plan a read of a draft carries, and a workshop message, `tests/ui-chapter-draft.js` covers every scene of a chapter
draft, `tests/ui-rewrite.js` covers the rewrite, `tests/ui-draft-feedback.js` covers the notes, and
`tests/unit-scene-planner.js` covers the prompt that plans a chapter's scenes.

### Compendium CSV

The Compendium exchanges entries with spreadsheets. Each page offers:

- **Export Characters** on the Characters page downloads every entry of the `characters` category as
  `<project> characters.csv`.
- **Export Worldbuilding** on the worldbuilding page downloads every `places`, `items` and `lore`
  entry as `<project> worldbuilding.csv`, in one table.
- **Import characters** takes that character sheet in again at the Characters step on the Characters page.
  The worldbuilding page imports with **Import Worldbuilding** in its own header, since it has no
  step. A step that is handed the other sheet says so and imports nothing.

Both sheets have the same shape: one row per entry, one column per field. Each column is its own text
field on the entry, so a sheet round trips instead of being flattened into one block of prose.

| Column | Stored as |
| --- | --- |
| `Name` | the entry title |
| `Category` | the category, matched against the app's list (`characters`, `places`, `items`, `lore`, `synopsis`; `notes` still reads as `synopsis`) |
| `Tags` | the tag list, separated by `;` or `|`, capped at 10 |
| `Summary` | the short summary |
| `Notes` | the entry body |
| every other column | one text field per column, edited in the entry under **Entry details** |

The character sheet's columns are `Role`, `Pronouns`, `Groups`, `Other Names`, `Personality`,
`Motivations`, `Internal Conflict`, `Strengths`, `Weaknesses`, `Character Arc`,
`Physical Description`, `Dialogue Style`, `Methods`, `Power & Resources`,
`Relationship to Protagonist`, `Skills or Resources`, `Role in Story`, `Description`,
`Function in Story` and `Notable Detail`. A character sheet with no `Category` column imports as
characters, and its `Role` (a story role such as *Protagonist*) is just another field.

The worldbuilding sheet keeps places, items and lore in one table, and its `Role` column says which
is which. Its columns are `Role`, `Other Names`, `Goals`, `History`, `Headquarters`,
`Physical Description`, `Who owns this item`, `When it happened`, `What happened`, `Implications`,
`Sensory Description`, `Location`, `Description`, `History of Technology` and `Effect on Society`.
Each role fills a few of them:

| `Role` | Category | Columns the entry shows |
| --- | --- | --- |
| `setting` | places | Role, Other Names, Sensory Description, Location |
| `item` | items | Role, Other Names, Physical Description, Who owns this item |
| `technology` | items | Role, Description, History of Technology, Effect on Society |
| `organization` | lore | Role, Other Names, Goals, History, Headquarters |
| `key_event` | lore | Role, When it happened, What happened, Implications |
| `lore` | lore | Role, Description |

A new place, item or lore entry starts with the role its panel uses (`setting`, `item`, `lore`), and
the editor shows that role's columns plus any other field the entry holds, so nothing stored is
hidden. Changing `Role` changes the columns on screen, not the panel the entry is in; use
**Options → Move to** for that. `synopsis` entries have no sheet and keep the free-text body alone.

A worldbuilding row is filed by its `Role`. A role the app does not know falls back to the columns
the row fills (`Location` or `Sensory Description` means places, `Who owns this item` means items,
`What happened` means lore, and lore is the catch-all). The app's own `Category` column wins where a
file has one, so an entry moved to another category in the app is not moved back by re-importing a
sheet that still carries the old role, and the import reports how many rows disagreed.

On import, a row whose `Name` already exists in the same category updates that entry and every other
row creates a new one. The app asks first and says how many entries it will create and replace, and
an entry of another category is never touched even when the name matches. Files are standard
RFC 4180 CSV, so quoted commas, escaped quotes, embedded newlines and CRLF line ends all parse, and
the app writes CRLF too. A column outside the sheet's own list is kept as a field, exported after the
standard columns and offered in the editor, so extra columns survive a round trip.

`tests/unit-compendium-csv.js` covers both formats and the mapping,
`tests/ui-compendium-csv.js` covers the buttons, the field editor, the step imports (a sheet for the
wrong step included) and the import merge, and
`tests/ui-compendium-panels.js` covers the four Main Menu entries and the pages: their addresses,
Back, the categories each page shows, the step each page carries, the outline's own rows, and the
guard when the address names another page with an edit still open.

## Chapter outline sheet

The chapter outline is imported and exported on the **Outline** page, which is also where the outline
itself is edited:

- **📤 Export Outline** downloads every chapter of the project as `<project> outline.csv`.
- **📥 Import Outline** reads that sheet back, one row per chapter.

Above the buttons the page lists the rows the project's outline holds: one row per chapter, under the
row's own name, with the text an outline sheet writes for it in a box of its own. **Save** reads that
text back with the same parser an outline sheet goes through, so the row's columns and its beats are
edited where the sheet is edited. A row keeps its name, because the name is what a chapter links to
and is edited as the row's heading rather than as text. The rows the page lists are also the rows a
chapter is linked to from its own **Options** dialog.

The sheet has the shape Sudowrite's outline export uses, so a Sudowrite outline imports as it is and
this app's export opens as one.

| Column | Meaning |
| --- | --- |
| `Name` | the chapter title, and the name an import matches on |
| `Summary` | the whole outline block, described below |
| `Goal and obstacle` | the chapter's goal, with the constraint taken out |
| `Constraint` | the `(Constraint: …)` the goal carried |
| `Opening line` | the chapter's opening line, the hook |
| `Beats` | the beats, one per line |
| `Leo thread` | the thread the sheet tracks alongside the chapter |
| `Information released` | what the chapter reveals |
| `Belief` | what the point-of-view character believes at the end |
| `Closing image or hook` | the closing image |
| `Style guardrails` | the rules the chapter's prose is written to |
| `Length and POV` | the length and POV reminder |
| `POV Character` | the character the chapter follows |
| `Scenes` | the chapter's scene titles, one per line |

### The outline block

`Summary` holds the block Sudowrite writes, one piece per paragraph:

```text
Goal and obstacle: What the chapter is after, and what stands in the way. (Constraint: How the chapter must be written.)

Opening line: The hook the chapter opens on.

Beats: First beat; second beat; third beat

Leo thread: The thread that runs beside the chapter.

Information released: What the reader learns

What Clara believes at the end: Where the chapter leaves her

Closing image or hook: The last image

Style guardrails: The rules this chapter's prose is written to.

Length and POV reminder: ~3,500 words, close third, past tense, only scenes Clara is in.
```

Every piece of the block is also its own column, and each import reads both. The `(Constraint: …)`
inside the goal becomes the `Constraint` column, and the character named in
`What … believes at the end` becomes `POV Character`. A row's own columns win where the two disagree,
and a sheet with only `Name` and `Summary` — what Sudowrite exports, and what most writers bring — 
imports the same way. A writer's own block is read too, whether its pieces are separated by blank lines
or written one after the other, and its own labels are recognised: `Opening line (the hook, in line one):`
is the opening line, `Leo thread:` and `Style guardrails:` are fields of the chapter rather than beats.

### Beats, scenes and POV

Every beat becomes one scene of its chapter. The beats are read one per line when the sheet writes them
that way, and a `Beats` piece written as a single run of clauses — the way a writer's own sheet often
writes it — gives one beat per clause, split on `;`, so a chapter still gets a scene for each of them.
That splitting is the sheet's own reading of a plan, for the import that makes scenes out of it: what a
prose step is handed is the writer's text as it stands, never the beats pulled apart (see [Drafting the
chapter from its scenes](#drafting-the-chapter-from-its-scenes)).
The beat's own words become the scene's summary, and the
scene title comes from the beat: the lead before its colon when that reads like a short label,
otherwise the first words, cut at 60 characters with an ellipsis. A row's `Scenes` column supplies
the titles instead when it lists as many titles as there are beats.

New scenes take their point of view and tense from the `Length and POV` reminder: "close third"
becomes *3rd person limited*, "first person" becomes *1st person* and "omniscient" stays as it is,
with past or present tense read the same way. The POV character comes from the belief label or the
`POV Character` column, and the character named in "only scenes X is in" counts as well.

### Importing an outline

The app asks first and says what it will do. Nothing is ever deleted:

- A row whose `Name` matches a chapter (ignoring case) updates that chapter's fields.
- A beat whose scene title, or whose own words as a summary, already belong to a scene in that chapter
  updates that scene; every other beat is added as a new scene at the end of the chapter. A scene is
  claimed by one beat only, so a scene that was renamed in the app is still updated rather than copied.
- A row with a new name becomes a new chapter, after the chapters the project already has.

The result is shown above the editor, as `Imported 2 chapters (2 new, 0 updated) and 9 new scenes` or
`Exported 3 chapters (11 scenes)`, with a **Dismiss** button to clear it.

An import and a generated outline both leave the outline's rows on the project, one per row of the
sheet, so a chapter can be linked to the row it was written from rather than being matched by its
name. Those rows are what the **Outline** page lists, each one editable as the text an outline sheet
writes for it.

### Linking a chapter to a row of the outline

An import and a generated outline both leave their rows on the project. **Options** beside a chapter's
name opens the Chapter Actions dialog, under **Link to the outline**: **Link to this chapter's outline**
links the chapter to the row its name or its place among the chapters makes its own, and **Link to the
preceding chapter's outline** links it to the row before that one, for a chapter that belongs to the
outline's previous row. Each button names the row it would link to, and the second says why it cannot be
pressed when the chapter is the outline's first. Below them, **or pick any row of the outline** lists
every row, so any row can be chosen and **Link** pressed instead.

The list is the whole book's outline as the project holds it, and only as the project holds it: the rows
an outline sheet or a generated outline left there, never a row read off a chapter, so a chapter can
never be linked to a copy of itself. A project that holds no rows has nothing to pick from: the dialog
says so, the two buttons that name a row are disabled and say why, and the picker is not shown at all.
The rows are kept on the project like the rows an import leaves, so the chapters can be linked and
re-imported against the same outline.

**Load an outline sheet** sits under the picker and takes the writer's own sheet straight into the
outline: its rows are kept for the chapters to be linked to, and nothing else is written — no chapter
and no scene — so a manuscript that is already under way is not given a second copy of every chapter by
the import that fills the list. Use **Import Outline** on the Outline page when the chapters themselves
are wanted from the sheet: that path makes one chapter per row and one scene per beat.

The row gives the chapter its plan — the sheet's fields, its beats and the scene titles the sheet names —
and the link is kept on the chapter. A chapter that holds no scenes of its own takes the row's beats as
its scenes; a chapter that already has scenes keeps them, and the row supplies the plan alone. The line
under the picker says what the chapter is linked to, how many beats that row holds, or that it is not
linked to the outline at all. Choosing **Not linked to the outline** takes the link off and leaves the
chapter's scenes where they are.

That link is what the next import follows: a chapter linked to a row is that row's chapter however it
has been renamed, so importing the same sheet again updates this chapter instead of adding a second one
under the row's name. A row's id is made from its name, so the same row keeps the same id every time the
sheet arrives, and a chapter whose row the project no longer holds says which row it was linked to.

### A chapter's own outline

A chapter carries the outline it was written from: its beats and its scene titles are stored on the
chapter itself and are editable in the Chapter Summary panel under **Chapter outline**, saving with the
summary. A chapter that has no beats yet starts with the beats and titles of the scenes it already
holds, so the panel opens on what the chapter is made of. `Beats` and `Scenes` are always shown; the
sheet's other columns appear only when the chapter has them.

The `Beats` field is what a chapter's scenes are read from where the scenes have no words of their own,
and an imported outline still makes one scene per beat (see [Importing an
outline](#importing-an-outline)). Planning the scenes themselves is the chapter workspace's first step,
below.

### The scenes above the editor

A chapter's name in the sidebar opens the chapter: it comes into the workspace with no scene open, so
the strip and the chapter's own text below it are what the page shows. The same name clicked again
hides the chapter's scenes and leaves the chapter's own text at full height, so the strip is put away
and brought back from the name rather than from a button somewhere else; a name's tooltip says which of
the two it will do — *Open "Harbour": its scenes and its own text* for a chapter that is not on screen,
*Show "Harbour"'s scenes* or *Hide "Harbour"'s scenes* for the one that is. A chapter that is open with a scene in the editor is
opened rather than toggled, since the click there is about getting to the chapter. The chapter's scenes
are listed in that strip above the prose editor. Each row edits the title of the scene and the beat it plays, and
both are saved onto the scene, with the strip showing *Saving*, *Saved* or *Save failed*, and a scene the
draft stopped short of saying *stopped short* beside its length until the writer finishes it. Editing a
beat
there updates the matching line of the chapter's outline, and the prose already written in a scene is
never touched.

The strip takes a share of the window (46vh, 52vh on a phone) and holds the chapter's scenes. When more
of them are named than fit, the part holding the rows scrolls: the rows keep their height instead of
being squeezed to a sliver, and the chapter's name, its count and the buttons at the head and the foot
of the strip keep their place, so the way to write the chapter from its scenes never scrolls out of
reach.

### The outline, the scenes, then the draft

The panel is laid out in the order the work is done, as three numbered steps. **1** is **Generate
scenes**: the AI reads the story bible, the chapter's own plan and the chapter before it, and decides
how many scenes the chapter needs rather than making one per beat. The button says what it will do
(*Generate scenes*, or *Generate scenes again* when the chapter already holds some) and asks before it
replaces them, in the same words; **Stop** ends a plan that is still running, and the line under the
button says what it is doing. **2** lists what that plan made, under **The chapter's scenes**, each with
an editable title and an editable line for what happens in it, saved onto the scene as soon as it is
changed, with a **Delete** for a scene the plan should not have made. **3** holds the chapter draft and
its **Cancel**: the button is **Generate Chapter**, and the line beside it says why when the button
cannot run. A chapter with no scenes yet explains what the first step is waiting for instead of leaving
a dead button.

The chapter's own text sits below the strip, in the place a scene's own editor takes when a scene is
open: while no scene is open the chapter is what the page shows, and opening a scene puts that scene's
prose there instead, so the chapter's words and a scene's words are never in two boxes at once. It holds
the prose a draft made of the scenes, and it is the writer's to edit from there on. A draft fills it as
it goes, scene by scene, so the chapter comes together in that one box as it is written rather than
arriving whole at the end.

### Drafting the chapter from its scenes

The chapter draft, in the third step, writes the prose of a chapter from
its scenes, one scene at a time. Each scene supplies the beat it plays — its own summary, or its title
when it has none — so the scenes stay the source of the prose and the outline stays what it was.

The button says **Generate Chapter** and nothing else: how many of the chapter's scenes it will write,
and how long they come to, are the plan's business rather than a label to read before pressing it. The
line beside the button appears only when it cannot run, and says why: no project open, no scenes to
write from, every scene already written, or no AI configured. A scene is drafted to a scene's worth of
prose, and a `Length and POV` reminder
of "~3,500 words" is shared out between the chapter's scenes, so a chapter of seven scenes asks for 500
words each. Scenes that already hold prose are left exactly as they are: the draft fills in the empty
ones around them, and a second press with nothing left to write says so rather than rewriting anything.

Each scene is written with the chapter so far ahead of it, so scene two knows what scene one did. The
cast and the world on file go into the prompt's own `{{ }}` names, the way they do with the scenes a
chapter is planned into (see [The story bible with the
writing](#the-story-bible-with-the-writing)), and the chapter's own plan from the outline goes out with
every scene of it, through the prompt's `{{ plan }}` name or, for a prompt that leaves the cast or the
world to the app, in the block the app sends.
The plan is the writer's own text as they wrote it: the outline the chapter carries comes first — beats
listed one to a line, or a braindump in their own words, or, for a chapter whose plan lives on its scenes
rather than in its outline, the beats those scenes carry — and the sheet's other boxes follow it, each
under its own name. Nothing is split on a separator, re-joined or relabelled: a plan that is prose
reaches the model as prose rather than being searched for beats it has not got, and the boxes are read as
the writer wrote them.
Prompts change as the chapter grows, and it is the tail of the chapter that rides along, so a long
chapter does not send itself whole. The prose lands in the scene itself, the way a scene written by
hand does, and the strip above the editor marks the scene being written and shows each scene's new
length as it is written. The chapter's own text box takes the chapter as it stands once each scene has
landed, so the chapter fills in one place, in order, as it is written. A draft can be
stopped with **Cancel** at any point: the scenes already written stay, the chapter text keeps what it
had reached, and the scene in flight is left empty rather than half-written. The chapter draft has its
own provider and model, under **Chapter draft** in **AI Configuration → Model per feature**.

A number is what a draft gets wrong most easily, because the model has to invent it and then do
arithmetic with its own invention: the hour a meeting ran, the count of the accounts, the length of a
walk to the harbour. So what a chapter has already settled is read back out of each scene as the draft
lands it — one fact a line, with the times, days, counts, distances and durations the prose has given —
and kept on the chapter, and every scene written after it is sent them under `WHAT THIS CHAPTER HAS
ALREADY SETTLED (these are on the page, so a second number beside them would contradict it)`. A scene
written into a chapter that was part-written by hand reads what is already on its page first, so it
keeps to the prose that was there before the draft started. The reading goes out with the provider and
model set for **Summaries**, since it is the same kind of pass over prose, and the same list rides with
a rewrite of a passage and with a read of a draft. The writer reads and corrects it from **Settled
facts** in the chapter panel, beside the Draft button: what a model read out of a passage is a
proposal, and the writer's own list is what the next scene is written to. See [The facts a chapter has
already settled](#the-facts-a-chapter-has-already-settled).

An answer the model stopped short of its own end is kept rather than thrown away, and the scene it
landed in is marked: the strip shows *stopped short* beside that scene's length, the line under the
button names the scenes that stopped short, and **Generate Chapter** writes them again rather than
counting them as written — so a scene that breaks off mid-word is the writer's to finish rather than a
finished scene they have to find. Writing in a marked scene yourself takes the mark off it. Why a scene
stopped is kept with the mark, because only one of the two reasons is the writer's to fix: the strip
reads *stopped short: out of room* when the answer ran into the room the scene was given, and plain
*stopped short* when the answer was cut off from outside instead. A scene that runs out of its room is
written again right there with twice the room, because the room is the app's to give: the ladder is the
dial's room, then twice it, then twice that again, and it stops at the app's own ceiling on a single
answer. The line under the button says when a scene was written again that way, since that draft took
longer and cost more than a scene's worth of the writer's tokens. A scene the model spends the whole of
its room thinking in, and so never starts writing at all, is written again the same way: how long a model
thinks for is not something the app can know, so the room above the answer is the app's own guess at it
(see **Room for the model's thinking**), and the reason the answer held no prose says whether that was
what happened. A scene that runs out of the largest
room the app can ask for in one answer is the writer's, and the line says what is left to do — give the
chapter a longer length, or finish the scene by hand — rather than sending them to a dial with nothing
left to give. See [A scene that stopped short of its end](#a-scene-that-stopped-short-of-its-end).

Each scene is asked for the share of the chapter's own length reminder that belongs to it — a `Length
and POV` reminder of "~3,500 words" over seven scenes is 500 words each — and the app says so in the
prompt, in one line of its own under the writer's: *Length: about 500 words, this scene's share of the
3,500 the chapter is planned for.* That is the one place the app states a word count, and it belongs to
the app because the share is its own number rather than the writer's: a model that is not told writes a
scene of whatever length it likes, which is how a chapter planned at 3,500 words comes back at eleven
thousand. **Room per scene** under the Draft button (and in the panel's third step) then gives the whole
draft more room to write that share in: 1.5×, 2× or 3× the share, with the words each choice is worth
written beside it, *1,000 words (2× the outline's share)*. The room is what the answer may run to, not
the length it is asked for, so raising the dial changes nothing about what the chapter comes to: the
reminder still says what the chapter is meant to be, and the prompt's own budget follows from the room
the dial gives. Since a scene that runs out of room is written again with twice as much, raising the dial
raises that whole ladder: it is worth raising when scenes keep running out. The dial is kept in the
browser rather than with the project, so it is there for the next draft and is never part of a backup.

`tests/unit-outline-csv.js` covers the block in both directions, the plan as the writer wrote it, the
scene titles and the POV reading,
and `tests/unit-outline-manager.js` covers the scene plan and the id a row's name makes.
`tests/ui-outline-csv.js` covers the Outline page's export and import, the beat-to-scene import, the
update in place and the chapter outline fields; `tests/ui-chapter-outline-link.js` covers linking a chapter to a
kept row of the outline, the plan that row gives it, the beats that become a chapter's scenes, and the
import that finds a chapter by its link after it is renamed.
`tests/ui-chapter-scenes.js` covers planning the scenes from the bible, the editable rows, the chapter's
own text that takes the page while no scene is open, a row that drops its scene, and a chapter of six
scenes the strip shows whole, and `tests/unit-chapter-draft.js` and `tests/ui-chapter-draft.js` cover the
plan of a chapter draft, the prompts it sends, the length each scene of it is asked for, the scene-by-scene
write, the chapter's own text
filling as each scene lands, the room each scene is given at each setting of the dial and the rooms a
scene that runs out of it is written in again, the scene a stopped-short answer is kept in, the mark
that goes with it and the way it is written again from, why the strip says a scene stopped short, and
the facts each scene settles as it lands, the scene written to the facts of the one before it, and the
writer correcting the list.

## The facts a chapter has already settled

A chapter is written one scene at a time, and a model has no memory of the scene before it beyond the
prose it is shown. So a time, a day, a count or a distance in a late scene is invented rather than
looked up, and the invention is usually a second number beside one the chapter has already given: a
deadline that has passed, a bell that rings twice in one night, a walk that took four minutes and then
twenty. The prose that has been written is the only place that says which number is true, so the app
reads those numbers back out of it as the chapter is drafted and keeps them with the chapter.

**What is kept.** Times of day, days and dates, counts, quantities, distances, durations, ages, and any
name or label a number hangs off, one fact to a line, in the passage's own words: `23:44 the bell rang`,
`twelve accounts counted`, `the walk to the harbour takes twenty minutes`. Only what a passage gives is
kept, and only the numbers it gives: an hour the prose left open is left open, and the reading is asked
for no commentary on the writing. A fact already on the list is not kept twice, and the list has a
ceiling, since it rides with every later scene. The list lives on the chapter's own record, so it
belongs to the chapter rather than to the browser, travels with a project backup, and is there when the
chapter is opened again.

**How it is read.** Each scene the draft writes is read back through the **Summaries** feature — the
same kind of pass over prose as a summary, with its own provider and model under **Summaries** in **AI
Configuration → Model per feature** — and what it settles is added to what the chapter already knew. A
chapter that was part-written by hand has its prose read once before the draft starts, so the first
scene the draft writes already keeps to what is on that chapter's page. Themes, character and imagery
are not read: what a chapter settled in those is in the bible, and this list is the numbers.

**Where it goes.** Every scene the draft writes after it carries the block `WHAT THIS CHAPTER HAS
ALREADY SETTLED (these are on the page, so a second number beside them would contradict it)`, with the
facts under it, as the last reference material before the prompt's own request to write. It is not given
up to fit a prompt budget, the way the previous scenes, the compendium references and the chapter so far
can be: it is small, and it is what stops the chapter contradicting itself. A rewrite of a passage is
sent it too, after the story bible and ahead of the instruction, and a read of a draft carries it as
context before the prose, so a note about continuity is about the numbers the chapter really has rather
than about what the scene in front of it alone implies.

**What the writer can do with it.** **Settled facts** in the chapter panel — beside **Generate Chapter**,
with the count of what the chapter holds on the button — opens the list, one fact a line, ready to be
corrected. The writer's own list is what the next scene is written to, and an entirely empty list sends
nothing at all. A reading that fails, or that comes back with no facts in it, leaves the list as it was:
nothing is lost by a model that will not answer.

`tests/unit-settled-facts.js` covers the reading, the facts read back out of an answer, what a chapter
keeps and the block the later scenes carry; `tests/ui-chapter-draft.js` covers a draft whose scenes
settle facts as they land, the scene written to the facts of the one before it, and the writer
correcting the list; `tests/gen-buildPrompt.js` covers where the block goes in a prompt and that it is
not given up to fit a budget; and `tests/ui-rewrite.js` and `tests/ui-draft-feedback.js` cover a rewrite
and a read of a draft being sent the chapter's facts.

## Rewriting a selection

Selecting text in the editor raises a **Rewrite** button beside the format controls. The modal shows
the passage being rewritten, a choice of style, and the answer as it streams back.

| Style | What it asks the model for |
| --- | --- |
| `Tighter` | cut clutter and filler, sharpen the verbs, same meaning and events, in fewer words |
| `More descriptive` | more concrete sensory detail and specific nouns, without new events, close to the original length |
| `Show, don't tell` | turn stated feelings and conclusions into action, gesture and detail, at about the same length |
| `Custom instruction` | the writer's own sentence |

Each style says how long its answer should run as well: a rewrite that keeps its length when it was
asked to tighten is one the writer has to do again. The custom instruction an empty box falls back to
names the work it wants — say what each sentence means in the fewest words, sharpen the verbs, replace
anything general with the concrete thing it stands for, keep the voice — rather than asking for
something "vivid and polished".

A saved prompt, if the project has one under the Rewrite category, is offered below the style and
replaces it when chosen. **Prompt** opens the exact instruction and passage that will be sent. The
selection is sent whole, and a passage longer than the app's per-answer setting is given room for its
own length, so a page-long selection comes back complete rather than cut off.

A rewrite goes out with the story bible ahead of the instruction: the cast, the world and the plan of
the chapter the passage sits in. A passage cut down or shown rather than told then keeps the names and
facts the story has settled, and still serves the plan the chapter was given. The facts the chapter's
own prose has already settled follow the bible, so a passage rewritten to be tighter keeps the hours,
days and counts that are already on the page (see [The facts a chapter has already
settled](#the-facts-a-chapter-has-already-settled)). A project with no cast,
no world and no chapter plan sends the instruction alone.

The answer is offered before it is accepted. **Show what changed** marks the words the model dropped
and the words it wrote, the line beside the answer says how long the passage was and how long it is
now, and **Retry** asks again with the same instruction. **Accept** replaces the selection in the
scene, saves it, and leaves the new words selected; **Discard** closes the modal and leaves the scene
untouched. If the scene changed while the modal was open, the app says so and keeps the writer's own
edit rather than overwriting it.

The modal is not only opened from the toolbar. A note in the draft feedback panel opens it on the words
the note quoted, with the note itself as the instruction, so the same prompt preview, diff, Retry and
Accept stand between a note and the draft. That instruction holds for the one rewrite: the style and
custom instruction the writer had chosen are theirs again once the modal closes.

`tests/unit-editor.js` covers the styles, the instruction each one asks for, the room a passage is
given the bible leading the prompt and the word diff, and `tests/ui-rewrite.js` covers the modal, a
rewrite over a real selection, the bible and the facts the chapter has settled going out with it, the marked changes, accepting the answer,
retrying it and the guard against a scene that changed.

## Find and replace in the open scene

**Find**, beside the format controls, or Ctrl+F while the editor has focus, opens a bar over the
scene. The search is literal, so what is typed is what is looked for, and two options narrow it:
**Match case** and **Whole word**. The bar says how many matches the search and its options leave,
counting as the writer types.

**Prev** and **Next** walk the matches and select each one in the scene, wrapping round at the ends;
Enter steps forward and Shift+Enter back. **Replace** takes the match the editor is on, **Replace
all** takes every match the options allow, and the bar reports what it did. Every replacement is
saved to the scene like any other edit, and the search only ever covers the open scene: switching
scenes searches the one that is open and leaves the rest of the project alone.

`tests/unit-find-replace.js` covers the literal search, its two options, replacing one match and
replacing every match, and `tests/ui-find-replace.js` covers the bar, the counts, stepping through
the matches, replacing, and the scene that is saved against the scene that is not searched.

## How the prose steps are asked

The scene generator is a prompt of the writer's own, and it is the request: the app sends it word for
word, with the material it asks for dropped into its `{{ }}` names. Its system half is one line — *you
are a helpful writing assistant that will follow the directions of the user* — and under it goes the
point of view, which is the part that changes with the scene:

- **The point of view is written out, not just named.** `close third` becomes *stay inside Clara: the
  scene holds only what Clara can see, hear, feel, think and remember, and never another character's
  thoughts*; `1st person` becomes *Clara tells it in their own voice*; `3rd person omniscient` opens any
  character's thoughts, and `2nd person` addresses the reader as the character. The label the writer
  chose still rides along, so both are in the prompt.
- **Seven names the app fills from the story on file**, so the prompt carries the material rather than
  pointing at it: `{{ highlighted_text }}` is the beat being written, `{{ preceding_text }}` the prose
  already in the scene, `{{ synopsis }}` the project's story details (synopsis, genre, style, style
  examples and banned words), `{{ characters }}` and `{{ worldbuilding }}` the cast and the world from
  the story bible, `{{ plan }}` the plan the outline gave the chapter the scene belongs to, and
  `{{ style }}` the half of the story details that says how the story should read: the style and the
  style examples. A part the prompt names is not also sent as a block of its own, so nothing arrives
  twice — a prompt that names `{{ style }}` is sent the project's style where it asks for it and not
  again inside the story details block — and a name the app does not know is left in the text as the
  writer wrote it.

**The app's own prompt asks for prose that keeps its numbers straight**: a clock time, day, date, count
or measurement agrees with the plan, the story notes and the prose above it; a time the story has
already given is used rather than a second one invented beside it; and any interval it states adds up
against the times already on the page. Numbers are where a draft contradicts itself most easily, since
the model invents the number and then does arithmetic on its own invention — `23:44` beside *fourteen
minutes* — and nothing else in the app can put that right. A writer who saves a prompt of their own
takes their own wording instead.

The app writes no line of its own under the prompt: no restated rules, no word count, and nothing
saying where the scene sits in its chapter — with one exception, which is the length a chapter draft
asks a scene for, since that share of the chapter's length is the app's number rather than the writer's.
What it adds is reference material, which is the writer's to choose: the scenes the beat mentions with
`#`, the compendium entries it names with `@`, and, for a
chapter draft, the chapter written so far. That material is the first thing given up when a prompt is
over its budget. Everything else about the prompt is the writer's, so the passage runs to whatever
their prompt asks for.

A prompt that carries the cast and the world — `{{ characters }}` and `{{ worldbuilding }}` — has the
story's settled facts in it already, so the story bible is not also sent as a block of its own: it goes
that way only for a prompt that leaves the cast or the world out, and then it holds just the parts the
prompt did not name. The chapter's own plan, when an outline gave the chapter one, travels in that block
unless the prompt asks for it by `{{ plan }}`, which the app's own scene generator prompt does — so a
plan the outline wrote reaches the passage as the beat's own context, and the app sends no block of its
own beside the prompt. The plan still rides with a read of the draft and a rewrite either way.

A writer who wants different instructions saves a prompt of their own and picks it for the scene: its
text takes the place of the scene generator prompt and its system message takes the place of the one
line above, and the `{{ }}` names are filled in it the same way.

Scene and chapter summaries work the same way. A saved summary prompt is the instruction when the
writer picks one (or has only one), and the app has an instruction of its own for a project that has
no summary prompt at all: two or three sentences of plain fact in the present tense, and for a chapter
one paragraph built from its scene summaries. A summary that comes back this way is fed to the prose
steps as context, so it says what happens rather than how it is said. With no AI to call, or when the
call fails, the summary box falls back to the scene's own first two sentences and a chapter to its
scene summaries.

**The order the parts go in is also the caching order.** A provider can read the beginning of a request
out of what it cached for the one before it, which matters where requests repeat, and a chapter drafted
scene by scene is one request per scene with the same head on each. So the parts are ordered with what a
request shares with the next first — the app's system line and the point of view above the prompt, then
the story details and the story bible as the app sends them — and what changes with the scene last: the
compendium entries and previous scenes the beat pulls in, the scene's own context, the chapter written so
far, and the scene generator prompt itself, which closes the request. Anthropic is told where that head
ends: the last part that is the same request to request carries `cache_control: {type: 'ephemeral'}`, or
the system prompt when every part after it changes with the scene, so the provider writes the head to its
cache and reads it back for the next scene rather than being sent it again. The parts go as pieces of one
message in the order they are joined in, so the model receives exactly the text it received before there
was any of this, and a request handed over as a plain messages array — a summary, a workshop message — is
sent just as it was.

What a request can reuse is what it carries as a block: with a prose prompt of the writer's own that
leaves the cast and the world to the app, the story details and the bible open every scene's request, and
that is the most of it. The app's own prose prompt asks for that material by name, so it travels inside
the prompt itself, in the scene's own part at the end, and the head a provider can reuse there is the
system prompt alone.

`tests/gen-buildPrompt.js` covers the scene generator prompt and the names the app fills in it — the
chapter's plan and the story's style among them — the
system half and the point of view, the order the parts go in and which of them are marked as shared, the
trim order and the summary instructions, `tests/ui-summary.js` covers the built-in summary instruction, a saved
prompt, the fallback and saving, and `tests/ui-chapter-draft.js` covers what each drafted scene is
asked for.

## The app's own wording, in one place

Every step the app asks the model for has a default instruction, and they all live in one module,
`src/modules/instructions.js`: the scene generator prompt and the line its system half opens with, the
point-of-view
mechanisms, the scene and chapter summaries, the reading of what a chapter has settled, the scene
plan, the workshop chat prompt, the draft feedback prompt, the story bible's standing rule, and
the rewrite styles. A feature keeps what is its own — which parts a prompt carries, the order they go
in, how an answer is read back — and takes the words from there. The point is that the app's own voice
can be read in one sitting and changed without hunting through five modules for the sentence that
caused something.

Every instruction follows the same rule: name the thing to do rather than the quality to reach for.
"End on a concrete action or image" is something a model can act on; "write vividly" is not, and a list
of bans ("no clichés", "avoid purple prose") mostly teaches the model the banned shape, which is why the
app asks for what it wants rather than for what it does not.

**Reading them in the app.** **Manage Prompts** in the main menu has a **The app's own prompts** button
that lists every step's own wording — its system message and the prompt or rule under it — in the order
the steps run, each with a line saying what it is for. A step whose wording a saved prompt can replace
(the prose prompt, the summaries, the workshop, the rewrite instruction and its styles) carries
**Copy into my prompts**: the wording is added to the writer's own prompts, opened and ready to edit, and
the step sends that prompt from then on. The steps the app keeps for itself — planning a chapter's
scenes, reading a draft, reading the facts a chapter has settled, the story bible, naming a
conversation — are there to read, with **Copy** putting
one on the clipboard for a writer who wants a prompt of their own in that shape. Nothing shown is a
second copy of the wording: `src/modules/app-prompts.js` names what each step uses and reads the words
out of `src/modules/instructions.js`, so what is listed is what is sent.
`tests/unit-app-prompts.js` holds every entry against the instruction it comes from, and
`tests/ui-app-prompts.js` covers the panel: the list, the two kinds of copy, and the prompt a copy
makes.

**Workshop chat.** The default prompt is no longer one line asking for a helpful assistant. It is a
story consultant sitting with the author: two or three paragraphs of talk rather than a list or an
essay; quote the line, the beat or the note you are answering; say the thing you would change and what
you would change it to, because "raise the stakes" gives the writer nothing to use; if the request is
unclear or turns on something the notes do not say, say so and ask rather than inventing it; write
story prose only when the author asks for prose; disagree when you think they are wrong; and no praise
of the question, no summary of your own answer, no offer to help further. The block of story material a
message pulls in with `@[Title]` and `#[Title]` is introduced as reference the author may not have read
back, so the model does not answer the notes as if they were the question. Naming a session is its own
small task: three to five words, no quotes, no trailing period — and the app strips a period the model
adds anyway.

**Story bible steps.** The system prompt now says why the format is the format: the app reads the answer
line by line, so a sentence of the model's own becomes a stray field in the notes. Each step that writes
blocks is also told to keep the names and details the notes already give, and to invent only what the
story needs on the page.

**Draft feedback.** What the panel looks for is a checklist of eight things — the six it had, plus two
reader lenses: whether the opening gives the reader a question to hold, and where the scene is
comfortable. **Pass** buttons take a set of them in one click (a line pass, a dialogue pass, a copy pass,
a reader lens, and Everything), and each one can still be ticked on or off afterwards. An optional note
says what the writer was trying for, and the read is told to judge the draft against it rather than
flagging what the note makes deliberate.

**Settled facts.** The reading that keeps a chapter's numbers straight is asked for as a list rather
than as an answer to write: one fact a line, holding the times, days, counts, distances and durations
the passage gives and nothing else, with no note on the writing, and nothing at all from a passage that
settles none of them. A writer's saved summary prompt does not stand in for it, since what comes back
is a list the app reads as facts rather than prose: it goes out with the provider and model set for
Summaries, and the wording is listed with the app's own prompts.

**Rewrite styles.** Each named style says how long its answer should run, since a rewrite that keeps its
length when it was asked to tighten is one the writer has to do again: Tighter comes in shorter, More
descriptive stays close to the original length, Show, don't tell keeps about the same length. The
default custom instruction no longer asks for something "vivid and polished"; it names the work — say
what each sentence means in the fewest words, sharpen the verbs, replace anything general with the
concrete thing it stands for, and keep the voice.

**Scene planning.** How many scenes a chapter needs is the model's to decide, so the ask names no count
and no range to aim at the middle of: it says to work the number out from what the chapter has to do,
using the story bible and the chapter's
own plan — a chapter that turns twice needs a scene for each turn, a chapter that is one conversation is
one scene — and not to pad the count or crush the chapter to fit a smaller one. The plan the chapter
holds is guidance that shapes the scenes rather than a scene list or a count, and the ask says so in the
writer's terms: the plan may take any shape — beats listed one to a line, or a braindump in their own
words — and is to be read as it stands rather than looked through for a shape. One thing it names may
take several scenes, several things may be one scene, a scene the chapter needs that the plan does not
mention is still a scene, a thing the scenes have no room for is the writer's to drop, and how many
scenes the chapter takes is the model's to decide rather than the number of things the plan lists. A
scene is one place and
one stretch of time carrying one thing that changes: a decision, a discovery, a reversal or a cost. Each
gets a title of three to six words that names the moment rather than the subject ("The bell rings", not
"Tension"), and a beat of one or two sentences saying who is in it, what they want and what changes by
the end. The answer is JSON alone, in a shape the app reads entry by entry, so a sentence of the model's
own becomes a scene that is not one.

**One temperature per step.** Prose wants room to surprise; a read of the draft wants the same answer
twice. Each feature in AI Settings names the temperature it is asked at — 0.9 for draft writing and a
chapter draft, 0.8 for the workshop chat, 0.4 for the scene plan, 0.3 for draft feedback, 0.2 for
summaries — and the slider on
its row gives that feature a value of its own. The app-wide slider remains, and moving it sets every
step, which is what a writer reaching for it means. Nothing is sent at all when "Use model's default
settings" is on.

**What a provider is sent.** Some of it is the provider's business rather than each step's, so one table
in `src/generation.js` says what each provider is sent for each shape of answer: prose, or an answer the
app reads back rather than showing as prose — JSON, or a fixed shape of blocks (the scene plan, draft
feedback and summaries). The Claude 5 line is asked at an effort level, `output_config: { effort:
'medium' }`, instead of a temperature, which it refuses, and its thinking is left adaptive because it
cannot be turned off at all: the effort steers the thinking and the answer together. DeepSeek's prose is
asked for with its thinking off and at a temperature of 1.3, while an answer of its own the app reads back
keeps its thinking on at a low effort — `reasoning_effort: 'low'` — and is sent no temperature, which that
mode ignores. Kimi's K3 line always thinks and has no switch that stops it, so `reasoning_effort` is what
says how hard it works there — the lowest of its three levels, `'low'` — and no temperature is sent
either. A provider the table says nothing about is asked the way the app always asked it.

Where the table names a temperature for a shape of answer, that is the one sent, and a temperature the
writer set for the feature themselves outranks it. A model that has stopped taking one is asked without
it: sending it anyway is a refused request rather than a nudge — Anthropic's Claude 5 line answers
`` `temperature` is deprecated for this model. `` The app reads that refusal, asks again without the
temperature, and leaves it out for the rest of the session. It answers a refused effort level the same
way, whether the level rides on a field of its own — Anthropic's `output_config` — or on the reasoning
switch — DeepSeek's and Kimi's `reasoning_effort` — so a step runs at the provider's own default instead
of failing on a parameter the model has moved past.

**Room for the model's thinking.** A step that thinks before it answers has to hold room for the
thinking as well as for the answer, because both share one request's output budget: the Anthropic API
counts thinking inside `max_tokens`. A step given only the answer's worth can spend the whole of it
reasoning and come back with a `stop_reason` of `max_tokens` and nothing written at all. So what a
caller asks for is the answer — the writer's **Max Length** for the next paragraph, or the words a scene
or a rewrite is worth — and the steps that think are given 6,000 tokens above it, in
`src/generation.js`. Whether a step thinks is what its provider's profile says for that shape of answer,
so a step asked for its answer without the thinking — the scene plan, see above — and one whose provider
writes prose with the thinking off are sent the answer's room alone. A provider that cannot be asked to
stop thinking is the exception, and gets the room as well: the least its thinking can be turned down to
is what such a step is given, since the answer's room alone would be spent on the reasoning and come
back with nothing written. Kimi's K3 line is the one — a step that asked for no thinking is sent
`reasoning_effort: 'low'` — and the 6,000 tokens come with it. An answer with no prose at all says
which way it went wrong: the thinking was all that came back, the answer ran into the room it was given,
the model sent nothing, or the model refused the request rather than writing it. Which of the four it was
rides on the failure as its `reason`, so a caller can tell the two a bigger room would have answered — an
answer that ran into its room, and one spent on thinking — from the two it would not, a silent answer and a
refusal. The chapter draft reads that word, and writes a scene again in the next room only for the first
two, since the room it gave the scene was the app's own guess rather than anything the story said.

`tests/unit-workshop.js` covers the chat prompt, the labelled context block and session naming; the other
unit suites cover their own step's wording, `tests/unit-stream.js` covers what each provider's profile
sends, the room a thinking step is given, what the head of a prompt is marked with for the cache, every
way an answer can hold no prose, and how a finished answer is told apart from one that stopped without
its own end, and
`tests/ui-model-budget.js` covers the per-step
temperatures and the app-wide slider setting them all.

## Prompt size and the context budget

A prompt is assembled from the system prompt, the scene, the story details, the story bible, the
references the beat pulls in and the beat itself — and, for a chapter draft, the length the scene is
asked for — and the app says how big it is before it goes out. A
moment after the scene's own beat or the Context Panel changes, a line in the editor toolbar gives the
size of the prompt the chapter draft would send for the scene on screen — `≈8,400 tokens · 7,100
words` — and **Preview Prompt** opens the same prompt in full.

The preview panel shows the size against the budget, a row per part of the prompt with what it costs
in words, its estimated tokens and its share of the whole, which prose prompt was resolved, and the
text exactly as the model receives it, system prompt first. **Copy** takes the whole prompt.

The parts are split into the request — the system prompt, the scene being written, the story details,
the story bible, the scene generator prompt, and the length a chapter draft asks the scene for, which
closes it, none of which the app will ever give up — and the reference material: previous scenes,
compendium references, and the chapter written so far.
**Scene Options → Generation Settings** holds a **Prompt budget** and **Trim context to fit the
budget**. With trimming
on, reference material is given up in that order — previous scenes first, then compendium references,
then the chapter so far — and the preview names what was dropped. Both settings save with the rest of
the AI settings and are never sent to the provider.

**Follow the model's context window** is on by default, so the budget is half the window of the model
that will receive the prompt: 500,000 tokens for Claude Sonnet 5.5, 525,000 for GPT-6.2 Sol, 524,288
for Gemini and for Kimi's K3 models, and 8,192 for the original gpt-4, which takes far less than any of
them. Half leaves room
for the answer the model is asked to write and slack for the size estimate being rough, and it is what
makes the number mean the same thing on a small model and on a million-token one. Each feature's own
model sizes its prompts — the drafting feature's model a chapter draft, the scene planning feature's
model the plan, the writing feature's model a rewrite — so a feature pointed at its own provider is
measured for it, and the size line in the editor toolbar follows the chapter draft. The line under the
switch names the model in
charge and what half its window comes to, and the prompt preview repeats it beside the size.

The windows are the ones the providers publish for the models the app offers, matched on the model id,
OpenRouter ids included since they carry the vendor's model name. A model with no window in that table
— a local GGUF file, a NanoGPT name, a custom endpoint, anything released after the table was written
— is not guessed at: the **Prompt budget** field is used instead and the line says so. Turning the
switch off puts that field in charge for every model, which is what the app did before the budget
followed anything.

The count is an estimate at four characters to the token, which is why it is written as `≈`. It is
there so a prompt that is growing gets noticed: it never stops a generation. A prompt still over the
budget after trimming is reported as over, and the writer decides what to do about that.

`tests/unit-context-budget.js` covers the estimate, the per-part report and the trim order,
`tests/unit-model-budgets.js` covers the windows, the share of one a prompt may use and the fallback
for a model with no known window, `tests/gen-buildPrompt.js` covers the parts of a built prompt, how
trimming changes it and the budget it is sized against, `tests/ui-context-budget.js` covers the size
line in the editor toolbar and the preview panel, and `tests/ui-model-budget.js` covers the switch, each
feature's own model, the prompt preview's budget line and the fallback. `tests/unit-ai-tasks.js`
covers the provider lists: that no picker offers a model its provider has retired, that every model a
picker offers has a window here, and that a saved retired model is read as the one that replaced it.

## Suggested context for a beat

Context reaches a prompt in three ways the writer sets up by hand: ticking it in the **Context Panel**,
writing `@name` or `#scene` in a scene's beat, or marking a compendium entry as always sent. The panel's
**Suggested for this beat** list adds a fourth way that only ever offers. It reads the beat and the
scene the beat belongs to, and puts the entries and scene summaries that look like they belong in the
prompt at the top of the panel, one click each to include.

A suggestion is made from one of three signals, strongest first:

- **The point of view character** — the scene's POV character matching a compendium entry's title.
- **A name written in the beat** — an entry, or a scene that has a summary, whose title the writer
  typed out in the beat. Whole words only, so "Sable" does not answer for "The Sables".
- **A shared tag** — an entry or a scene carrying a tag the scene on screen is tagged with.

Each row gives the kind of thing it is, its name, and the signal that found it: `the point of view
character`, `named in the beat`, or `tagged "harbour"`. **Include all** takes every suggestion at
once. Nothing is added without a click, and nothing already in the prompt is offered: an entry the
panel holds, a scene already included on its own or through its chapter, a selected tag, a mention in
the beat, and an entry marked always in context are all left out. The list stops at six suggestions and
is worked out only while the panel is open.

The cast and the world are in every prompt already ([see above](#the-story-bible-with-the-writing)), so
a suggestion is not what tells the model that an entry exists: including one adds the entry's whole
sheet — every field the Compendium holds — where the bible carries its name and summary alone.

`tests/unit-beat-suggestions.js` covers the signals, the exclusions and including a suggestion, and
`tests/ui-beat-suggestions.js` covers the panel section, one-click include, Include all, and a beat
with nothing to suggest.

## Feedback on a draft

**Feedback** in the editor header opens a panel that reads the prose on the page and comes back with
notes, each one quoting the words it is about. Nothing is rewritten and nothing is written over: the
panel is a second pair of eyes, and the writer decides what to do with what it says. With no scene open
there is no prose on the page to read, so the button is greyed out and its tooltip says why — *Feedback
reads the prose of the scene you are in: open a scene first* — rather than a click that does nothing.
Any button the app disables looks disabled too: it is drawn faint and its cursor says it will not
answer.

What is read is either the scene on screen or its whole chapter, scene by scene in order, and the panel
says how much prose that is before it starts. The checklist decides what is looked for, and anything
can be switched off:

- **Pacing** — where the draft hurries past something that matters, or lingers where nothing happens
- **Point of view** — where the point of view slips, or the narration knows something the viewpoint
  character cannot
- **Continuity** — where a fact, a name, an object, a place or a time contradicts something else
- **Voice and tense** — where the tense changes, or the narration stops sounding like the same voice
- **Dialogue** — where a line of speech does not sound like the person saying it
- **Clarity** — where a sentence is hard to follow, or a pronoun could point at two people
- **Opening** — whether the first sentences give the reader a question to hold, or only set the scene
- **Tension** — where the scene is comfortable, and what it would cost the character to make it not so

The last two are read the way a reader reads rather than the way an editor checks. **Pass** takes a set
of them in one click: **Line pass** (pacing, clarity, voice), **Dialogue pass** (dialogue, voice), **Copy
pass** (continuity, clarity), **Reader lens** (opening, tension) and **Everything**. A pass sets the
checklist; a single check can still be ticked on or off afterwards, and the pass button lights up while
the checklist matches it exactly.

The scene on screen is read from the editor, with the writer's last sentence included; the rest of a
chapter is read from the database. A read sends the scene's title, its point of view and tense, its
summary, the story synopsis, the story bible — the cast, the world and the plan of the chapter the
draft belongs to — and the facts that chapter's own prose has already settled, with the draft, so a
continuity note has something to lean on beyond the scene in front of it. An optional note,
**What you were trying for here**, goes with it: the read is told the note is the writer's own words
rather than part of the draft, and to judge the draft against it, so a deliberate choice is not flagged
as a mistake. A draft longer than 30,000 characters is read up to that limit, and the panel says so
rather than quietly reading half of it.

Notes arrive as they are written, each with the check it came from, the words it quotes and the
comment. **Copy notes** takes all of them as one piece of text. **Cancel** stops a read, and so does
closing the panel. The checklist and the scope save with the rest of the AI settings, and a read uses
the **Draft feedback** provider and model, which can be pointed somewhere of its own.

A note can be answered where it stands. **Fix it** sits under every note and opens the rewrite the app
already has: the words the note quoted are the passage, and the note itself is the instruction, which
says the passage below is the place the note points at, to change as little as possible, and to change
nothing outside it — a contradiction a note found is often between this passage and another, and the
other one is not this rewrite's to touch. The writer reads the prompt that will be sent, and the
word-level diff of the answer, before anything lands on the page. The note's instruction is a one-off:
whatever they had chosen to rewrite with is theirs again once the modal closes. A note that came back
without words to point at takes the whole scene as the passage. If the words a note quotes are no longer
in the draft as it stands, since the passage was rewritten after the read, the panel says so rather than
opening a rewrite on nothing at all; a note from a chapter read opens the scene that holds the words,
which is not always the one on screen.

`tests/unit-draft-feedback.js` covers the prompt, the passes and what the writer's note does to a read,
the story bible going with a read, the notes read out of a half-written answer, the prose each scope
reads and stopping a read, and `tests/ui-draft-feedback.js` covers the panel, the streamed notes, Copy,
the checklist, a pass setting it, the writer's note, the bible and the facts the chapter has settled
going out with the read, the two
ways a read is stopped, the button greyed out with its reason while no scene is open, and a note
answered with the rewrite.

## Planning a chapter's scenes

**Generate scenes**, the first step of the chapter panel, asks the model to break a chapter into the
scenes it is written as, and the count is the model's to decide: the ask names no number and no range to
aim at the middle of, and says to work it out from what the chapter has to do, judging from the story
bible and the chapter's own plan. A chapter that turns twice gets a scene for each turn; a chapter that
is one conversation is one scene. No count is hard coded in the app: all it caps is the runaway answer,
at 24 scenes. The plan the outline gives the chapter is guidance rather than a scene list — the ask says
it may take any shape, beats listed one to a line or a braindump in the writer's words, to be read as it
stands rather than looked through for a shape: one thing it names may take several scenes, several things
may be one scene, a scene the chapter needs that the plan does not mention is still a scene, a thing the
scenes have no room for is the writer's to drop, and how many scenes the chapter takes is the model's to
decide rather than the number of things the plan lists — so the plan a chapter already holds shapes the
scenes without dictating how many there are.
Once the chapter holds scenes the button reads **Generate scenes again**, and it asks before it replaces
them, in the same words, naming what the chapter holds and the prose written in it. **Stop** ends a plan
that is still running, and the line under the button says what it is doing, then what it planned.

A run reads the story bible — the cast, the world and this chapter's own plan — and the chapter before
it, whose summary and closing prose go in, so the first scene of a sequel chapter starts where the last
one left off. The plan goes in as the writer wrote it, the same text the chapter draft sends: the
chapter's own outline first, then the sheet's other boxes under their own names. The outline text alone
is left out when a plan is written again: on a regeneration that text is the previous run's own answer,
and handing it back would return the same scenes. The answer is read as
JSON, promised as `{"scenes": [{"title": ..., "beat": ...}]}` and read loosely: a model that answers with
the list alone, with a list of titles, with a scene written as `text` or a `description`, or with prose
around the JSON is still read for the scenes it has. An answer cut off mid-list — the model's room
running out, a connection closing — still yields every scene object it finished, and one answer may make
at most 24. The shape is asked for twice, once in the rules and once after the question, because the last
thing a model reads is what its answer tends to look like.

When an answer holds no scenes at all, the line under the button names which way it failed — the model
found nothing in the chapter to plan, ran out of room before it named the scenes, or answered with notes
rather than scenes — and the answer itself is kept in the browser console, since that is the one thing a
report of this needs.

Each scene then sits in the chapter panel's list and in the strip above the editor as a row with an
editable title and an editable beat, saved onto the scene, and a **Delete** for a scene the plan should
not have made. The scenes use the **Scene planning** provider and model, and the step asks at 0.4: a plan
wants less surprise than prose. Where the provider's profile asks for something else, or for no
temperature at all, the profile is what decides (see **What a provider is sent**). The scene plan is also
asked for without the model's thinking first, because the plan is a short piece of JSON sharing one
request with the model's reasoning: a model that thinks first spends that request thinking and the JSON
arrives half-written or not at all. That is the step's own
setting, and it outranks what the provider's profile would otherwise ask for (see `PROFILES` in
`src/generation.js`).

`tests/unit-scene-planner.js` covers the prompt, the shape asked for after the question, the scenes read
out of an answer in any of its shapes, the scenes salvaged from an answer cut short, the cap on how many
one answer may make, the message for each way an answer holds none, what a regeneration leaves out, and
the replace that asks first; `tests/unit-ai-tasks.js` covers the scene plan's own temperature and its
request asking for the answer without the thinking, and the temperature and the thinking DeepSeek's
profile puts on a step that writes prose; `tests/ui-chapter-scenes.js` covers the button, the
plan landing on the chapter, the editable rows, the chapter's own text, a row that drops its scene, and
the geometry of a six-scene strip at a window where its rows used to be squeezed to a sliver.

## Updates

Writingway checks the latest commit on GitHub's `main` branch. If an update is available, download it from the app and restart with `start.bat` or `start.sh`. The launcher validates the staged archive and can restore the previous app files if installation fails or is interrupted. Project files, backup folders, and models are outside the update's install paths.

If you are upgrading from the previous Windows launcher, use the new `start.bat` once. The previous launcher skipped replacing itself. If you install into a new folder, bring over your `projects/`, `project-backups/`, `models/`, and `llama/` folders. Keep using the same browser profile and `http://localhost:8000` for your existing browser projects.

See [the maintenance changelog](MAINTENANCE-CHANGELOG.md) and [author patch notes](DISCORD-PATCH-NOTES.md).

## Writingway 1 import

Writingway includes a Writingway 1 importer for older projects.
It can bring over project structure and content so you can continue working in Writingway 2.

## Project structure

A few important folders:

```text
models/           Optional GGUF model files
llama/            Optional llama.cpp server files
projects/         Manual project saves written by the app server
project-backups/  Local versioned backups
tools/            Local Python services
src/              App source
```

## Development notes

This repo includes a small test setup in `package.json`.
Available scripts:

```bash
npm run dev         # local server (Node + PGlite, or Postgres from .env), also the hosted API
npm run db:migrate  # create the Postgres schema (DATABASE_URL from .env or the environment)
npm run smoke
npm run unit
npm run test:api    # API/auth/atomic-endpoint tests
npm run ui
npm run test
```

## Current status

What is working now:

- Writing and scene management
- Compendium/worldbuilding, opened as pages of its own from the Main Menu: **Story Bible** (the notes every prompt carries), **Characters**, **Worldbuilding** and **Outline**, each with an address that Back leaves
- Character and worldbuilding CSV import and export, imported at the step that writes each sheet
- Chapter outline CSV import and export from the Outline page, where the outline's rows are also listed and edited as the text an outline sheet writes for them
- A chapter's own outline: its beats and scene titles, **Generate scenes** planning the chapter's scenes from the story bible, the scenes listed in the panel with an editable title and beat, and the editable scene rows above the editor
- A chapter linked to a row of the project's kept outline: **Link to this chapter's outline** and **Link to the preceding chapter's outline** beside the full list of rows in the chapter's Options dialog, where the list is the rows the project really holds and never a row read off a chapter, the row's fields and beats giving the chapter its plan, a chapter with no scenes taking the row's beats as its scenes, **Load an outline sheet** keeping a sheet's rows alone for that linking, and an outline import that finds the chapter by its link after it has been renamed
- Opening a chapter from its name in the sidebar: the chapter's scenes and its own text with no scene open, the open scene's editor in place of the chapter's text, so the same prose is never in two boxes at once, and the same name clicked again folding the strip of scenes away and leaving the chapter's text at full height
- A chapter draft: the chapter's prose written from its scenes, one scene at a time, sized by the outline's length reminder, told in the prompt what share of that length each scene is for, and gathered into the chapter's own text as each scene lands, with **Room per scene** raising the room each scene of the next draft is given rather than the length it is asked for, a scene that runs out of its room written again with twice as much before the draft moves on, and a scene the app has nothing more to give marked with why it stopped short (*out of room* or plain *stopped short*)
- The facts a chapter has already settled: the times, days, counts, distances and durations its prose has given, read out of each scene as the draft lands it, kept on the chapter, sent with every scene written after it and with a rewrite of a passage and a read of the draft, and shown on **Settled facts** in the chapter panel, where the writer reads and corrects the list
- Actions that say what they are doing: each step's button names what it will do before it is pressed, its line names the key that is missing, and a click that cannot start says why in the panel rather than doing nothing
- The scene generator is a prompt of the writer's own: it goes out word for word, with the beat, the scene so far, the synopsis, the cast, the world, the plan of the chapter it belongs to and how the story should read dropped into its `{{ }}` names, and the point of view written out as its rule above it
- The app's own wording for every step in one module (`src/modules/instructions.js`), so the prose prompt, the summaries, the reading of what a chapter has settled, the scene plan, the workshop chat, the draft feedback and the rewrite styles can be read and changed in one place
- The same wording read inside the app: **Manage Prompts → The app's own prompts** lists every step's system message and prompt in the order the steps run, with **Copy into my prompts** where a prompt of the writer's can replace it and **Copy** to the clipboard where the app keeps the step
- A prompt built in the order a provider can cache it: what every request of a step shares first, the scene's own material last, and the end of that shared head marked for Anthropic's cache, with a request of a chapter drafted scene by scene reading its head back rather than being sent it again
- Buttons that cannot run look it: a step's button is greyed out while the click would do nothing, and its tooltip says what is missing rather than leaving the click silent
- A workshop chat prompt that talks like a story consultant rather than a supportive assistant, and a labelled block of story material that is reference rather than a request
- A story bible system prompt that says why the format is the format, and block steps told to keep the notes' names and details and invent only what the story needs
- One temperature per step: 0.9 for prose, 0.8 for the chat, 0.4 for the scene plan, 0.3 for draft feedback and 0.2 for summaries, each with a slider of its own, and the app-wide slider setting them all
- What each provider is sent, by shape of answer: an effort level and no temperature for the Claude 5 line, thinking off at 1.3 for DeepSeek's prose, the lowest reasoning effort and no temperature for Kimi's always-thinking K3 line, and a low effort with no temperature for an answer the app reads back, all of it dropped for a model that refuses a parameter
- Summaries with an instruction of their own when the project has no summary prompt, and the scene's own first sentences when there is no AI to call
- Prompt size and the context budget: the size line in the editor toolbar, the part-by-part preview, and trimming the reference material to fit
- Prompt budgets that follow the model: half the context window of the model each feature runs on, with the writer's own number for a model with no known window
- Model lists that keep up with the providers: each picker offers only models its provider still serves, and a saved model that has been retired moves on to the model that replaced it
- Suggested context for a beat: the entries and scene summaries a scene's beat probably needs, offered in the Context Panel with a reason and one click to include
- Feedback on a draft: notes on the scene or its chapter against a checklist of eight things, each one quoting the prose, with passes (line, dialogue, copy, reader lens), a note saying what the writer was trying for, Copy and Cancel
- Scene planning for a chapter: the AI decides how many scenes a chapter needs from the story bible, the chapter's own plan and the chapter before it, and lands them as editable rows
- Project loading that holds up as a project grows: the chapters, scenes and prose of a project are read in a few requests rather than one per row, and startup no longer reads every scene
- Braindump, story synopsis, genre, style, style examples and banned words, and their place in the prompt context
- Rewrite with named styles: Tighter, More descriptive and Show, don't tell, each saying how long its answer should run, a custom instruction, the saved prompts, the prompt the modal will send, the marked changes before accepting, and Retry
- Find and replace in the open scene: match case, whole word, Prev and Next, Replace and Replace all, each one saved
- Story bible generation: synopsis, characters, worldbuilding and outline built from the notes above them, and the bible riding with the writing afterwards: the cast, the world and the chapter's own plan in every passage, in the block the app sends or through the prompt's own `{{ }}` names, every set of scenes a chapter is planned into, every rewrite and every read of a draft, and the cast and the world in every workshop chat message
- The names a scene generator prompt can ask for: `{{ plan }}` for the plan the outline gave the chapter, and `{{ style }}` for how the story should read, sent where the prompt asks and not again inside the block the app would send
- A vendored Bootstrap 5.3.3 stylesheet loaded under the app's own, with a bridge that feeds the app's tokens into Bootstrap's variables and keeps the app's own meaning for `.btn` and `.modal`, so its components and utilities can be adopted one part of the interface at a time
- The button as Bootstrap's own component, with the app's padding, type and corner set as Bootstrap's variables and `.btn-sm`/`.btn-lg` for its sizes, and a rule in `tests/unit-bootstrap-bridge.js` that fails if a `.btn` is sized as a property outside the bridge instead of through its variables
- A class on every button in `main.html`, including the 34 menu items that had none: the app's menus are styled by `.menu-item` rather than by the button element, a destructive item takes its red from a variable (`menu-item-danger`), and no rule outside the bridge styles the button element or leaves a button unclassed
- The field as Bootstrap's own component too: every text field, select and textarea in the app is `.form-control`, the box the app has always drawn for one set as the component's variables (`--field-padding-y`, `--field-padding-x`, `--field-font-size`, `--field-line-height`, `--field-min-height`, `--field-bg`, `--field-color`, `--field-border-color`, `--field-radius`), `.form-control-sm` in the chapter strip and `.form-control-lg` for the boxes a paragraph is typed into, the editor's own textarea the one field kept for itself, the two fields that asked for a `var(--input-bg)` that never existed now filled by the app's ground, and rules in `tests/unit-bootstrap-bridge.js` that fail if a text field in the markup is not the component or if a rule outside the bridge boxes one as a property
- The size of every button named by a class rather than the markup: the eighteen buttons that set their own padding and type size in a `style` attribute are in one block of `src/styles.css`, each carrying the number the attribute held, and a rule in `tests/unit-bootstrap-bridge.js` that fails if a button in `main.html` states its own padding or type size
- The arrangement as Bootstrap's utility classes: 490 declarations that were the layout rather than the look, in 306 of the markup's style attributes, are `d-flex`, `align-items-center`, `justify-content-*`, `flex-column`/`flex-row`, `flex-wrap`, `position-relative`/`-absolute`/`-fixed`, `overflow-auto`/`-hidden`/`-y-auto`, `w-100`/`h-100`, `text-center`/`-start`/`-uppercase`/`-capitalize`/`-nowrap`, `rounded-1`/`-2`/`-3` and the bridge's own `cursor-pointer`, with the elements Alpine shows and hides, and the loading screen, keeping their `display` in the attribute where a utility's `!important` would beat the hide, and rules in `tests/unit-bootstrap-bridge.js` that fail if a declaration that moved is still in a style attribute, if a class that looks like a utility is not one, or if a `d-*` sits on an element that is shown and hidden
- The app's colours as Bootstrap's classes too: the four text tokens are `text-muted`, `text-body`, `text-body-tertiary` and `text-primary`, the three grounds `bg-body`, `bg-body-secondary` and `bg-body-tertiary`, and `border`/`border-top`/`border-bottom`, with the rgb triplets those classes paint through written out in the bridge for both themes, the two search dropdowns that asked for a `--border-primary` existing nowhere now drawing the app's `--border`, and rules in `tests/unit-bootstrap-bridge.js` that fail if a declaration that moved is still in a style attribute, if a triplet is set in one theme and not the other, or if the markup asks for a token the stylesheets do not define
- AI provider configuration
- LM Studio integration
- Local GGUF mode through llama.cpp
- In-app llama.cpp setup flow on supported platforms
- Manual project save to disk
- Local versioned backups
- GitHub Gist backup
- Update detection and staged update download

What is intentionally incomplete:

- OneDrive backup
- Google Drive backup
- Fully automatic restart/apply after update download
- Broader local installer coverage for every llama.cpp release variant

## Troubleshooting

### Writingway opens but local GGUF mode is unavailable

Check that:

- A `.gguf` file exists in `models/`
- llama.cpp is installed in `llama/`
- You restarted the launcher after installation

### The browser says it cannot connect on startup

Use the launcher scripts, not `main.html` directly.
The launchers wait for the local app server before opening the browser.

### Update downloaded but nothing changed

Restart Writingway using `start.sh` or `start.bat`.
The staged update is applied by the launcher on startup.

### Backups are enabled but cloud providers are missing

Only GitHub Gist and Local Versioning are currently implemented.
OneDrive and Google Drive are placeholders in the UI for future work.

### A generation is refused

The line under the box leads with what the provider said, in its own words: no credit on the account,
a key it will not take, a rate limit, a model it does not have. The app adds the part the provider
cannot know — which key is missing on the server, or that the key it was given was refused. Anthropic
and OpenAI nest that sentence inside an error object, so it is read out of the object and shown as the
sentence it is.

### A scene that stopped short of its end

The app tells a finished answer apart from a cut-off one: the provider ending its turn — `[DONE]`,
Anthropic's `message_stop` — or naming a finish reason is a finished answer, and a stream that simply
stops is not one. An answer that ran into the room it was given, stopped with `max_tokens` or `length`,
is reported the same way, because raising the room for that step is the writer's to do: **Max Length**
in the step's own settings, or, for a chapter draft, **Room per scene** beside the Draft button, which
raises the room each scene of the chapter is written in rather than the length it is asked for, since
that length is the share the chapter's own reminder gives it and is said in the prompt. A chapter draft
does not wait for the writer on the first of those: a scene that runs out of the room the dial gives it
is written again right there with twice as much, twice over
at most, since the room is the app's to give and the writer asked for the chapter rather than for one
scene of it. The ladder is the dial's room, then twice it, then twice that again, and a room already at
the app's ceiling on a single answer — `MAX_TOKENS`, eight thousand tokens — is written in as it stands
rather than written again for nothing. Only the room is written again for: an answer cut off from
outside would only be cut off again, so it is kept and marked. Which of the two stopped a scene is kept
with the scene rather than only said at the time: *stopped short: out of room* is a scene the app has
given every room it has for it, and plain *stopped short* is one that wants Generate Chapter again.

A scene written from an answer that stopped short is kept rather than thrown away, and marked: the strip
above the editor shows *stopped short* beside that scene's length, the line under **Generate Chapter**
names the scenes that did it, and the next press writes them again rather than counting them as
finished. Writing in a marked scene yourself takes the mark off it. On the hosted app a cut to a
chapter's scene usually comes from the function's own clock — `/api/ai` streams Anthropic's, DeepSeek's
and Kimi's answers, and `vercel.json` gives that function 300 seconds, the ceiling on Vercel's Hobby
plan; a 60-second setting there is what used to cut a long scene mid-word.

A step whose answer holds no prose at all says which way it failed instead: the model was still thinking
when it stopped, the answer ran into the room it was given, the model sent nothing back, or it refused
the request rather than writing it. The first two are the app's room to answer for, so the chapter draft
gives the scene a bigger one of them; the last two would only happen again, so it stops and says so.
