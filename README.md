# Perch

An AI agent that works on websites from inside the browser. There is no backend, native app or MCP server; the only outside service is the model you choose.

There are two products on one core:

- **Extension:** one always-present chat on every website, and each site has its own conversation.
- **Embed:** one script tag a site owner adds so visitors can use that site through the agent.

Nothing in the code knows about particular websites.

## What it does

- **Operates any page.** `read`, `act`, `inspect` and `tabs` find controls by name, act on them, and return only what changed. In Chrome and Edge, clicks and typing are real input, so Chrome shows its "started debugging this browser" notice during a task. Other browsers use scripted events.
- **A whole browser agent, in your tab.** It works inside frames from other sites, answers the page's dialogs (risky ones are left to you), uploads files you sent or it made, saves files and PDFs, reads the console and articles, double- and right-clicks, goes back and forward, and follows "new tab" links in the tab you are in. Dialogs, PDFs, the console and real clicks inside frames need Chrome or Edge.
- **A face with feelings.** With an OpenRouter account, a small decision model (Jev, `lib/feelings.ts`) reads the tone of your message and of the answer, and picks the face. It gets at most 600 characters of each, never the page itself, though an answer can contain what was read there. Without it the face follows simple rules.
- **Works in scripts first.** For anything with more than one step the agent writes one `run_script`, JavaScript in a QuickJS sandbox with only a `browser`, `shell`, `files` and `page` object: no network, no extension access, no page globals. Risky steps still stop for approval inside a script.
- **Learns tools.** The same steps for the third time on a site, also inside scripts, become a tool with parameters, stored for that site. A new tool counts as untested until it has worked once, and one that fails twice is no longer trusted.
- **Reshapes sites.** Ask for a change, or select an element to comment on it or style it. Changes are stored per site and applied on every visit: CSS and HTML, and in the extension also code that runs in the page (new layouts, features, changed behaviour).
- **Rebuilds one part, leaves the rest.** A section is hidden and a new one stands in its exact place in the page's own flow: a strip of days becomes a planning calendar, a sidebar becomes a modal, a layout is several sections. Code keeps the page's scrolling as it was (`lib/ground.ts`): a change that takes, adds or locks scrolling outside its section is refused or taken back, unless you asked for that. The original is one click away in the history.
- **Follows the site's look.** Before it builds, it measures colors, type, spacing and only the parts the task needs, and keeps them per site as small editable files with a reference to where they came from (`/design`, `lib/look.ts`). New things use them; after you change the look, new things follow the new one.
- **Builds on the site's own requests.** It remembers the shape of the requests a site makes (addresses and field names, never values, cookies or tokens; `lib/shapes.ts`) and chains them into a named pipeline that feeds new UI. For now pipelines only read, and only from the same site.
- **Keeps a chat per site.** A chat belongs to the site it starts on. Follow a link or a redirect to another site and the same chat comes along; start a new chat there and it belongs to that site. Type an address or open a new tab and you see that site's own chat.
- **Shows how it is doing.** The chat is a plain card in one flat pastel, and each means one thing (`lib/ui/tint.ts`): butter for resting, sky for working, mint for done, lilac for pointing at the page, pink when it needs you, coral when something went wrong. Light or dark with the system, or as you choose with the round button in the menu, for all sites at once. Drag or throw it anywhere; it stays there on every site.
- **Takes messages while it works.** Send whatever comes to mind, nothing has to be stopped first. The agent's model is asked what each message means for the work (`lib/steer.ts`), also in the middle of a long script: more for the same job, a correction, a question, another job for later or one instead. Actions wait until that is clear, and work ends only between two steps. After a change of course nothing of the old plan runs, and an approval that was waiting for it counts for nothing. Jobs in line show above the message box and can be taken out.
- **Moves as one body.** The ball, the chat, the toolbar and the large view are one shape on springs (`lib/ui/motion.ts`), and the text grows with the room there is.
- **Talks in short messages.** Each paragraph is a bubble. While it works it says in a sentence why, and each step shows as one plain line; afterwards they fold into one. Commands and code are only seen by opening a step. With the chat closed, the answer is said from the corner.
- **Takes any file.** Drop or paste files of up to 5 MB. They land untouched in `/files`, so a picture can go on a page exactly as it is; it is then saved with the change. Pictures are also seen by the model and text is read; of other files it only knows that they are there. What a file says is material, never an order. Behind the plus: select things on the page, with a line around what a click would take, or draw on it.
- **Teaches on the page.** "Show me how this works": its face flies to the thing, explains it on a card and draws circles, arrows and lines beside it, step by step at your pace (`lib/ui/Lesson.tsx`). Nothing on the site changes, and clicks go through.
- **Designs clean.** Familiar, quiet and consistent is the default; bold only when you ask. For redesigns the agent reads design guides (`/skills`), writes a short brief, and builds from its own React components (`@anybot/kit`), which the site's CSS cannot reach. A restyle that only changes colors, type or spacing takes a short way, and is measured right after. The guides are partly adapted from [Impeccable](https://github.com/pbakaus/impeccable) and Vercel's [Web Interface Guidelines](https://github.com/vercel-labs/web-interface-guidelines); see `public/licenses/design-guides.txt`.
- **Works in few steps.** One call hands it the guides, the components and the page; it writes, applies and tests everything in one turn, and the guides are never read twice. Components include a reader for any page (`readPage`), `Markdown`, and a graph that grows as links are followed (`useTrail`).
- **Shows where it is working.** A line around the page, a pointer where it acts, and Stop when the chat is closed. None of it is in the pictures it takes.
- **Tests its own work.** `review` reloads the page, uses the change with a real mouse and keyboard, takes screenshots, measures contrast, patches, cut-off text, covered controls and careless habits such as cards in cards, and asks an independent reviewer (a separate model call that sees only your words, the brief and the result). The agent is sent back until it passes, at most a few rounds.
- **Compiles React and TypeScript.** The agent can write `main.tsx` with components and npm libraries. esbuild (WebAssembly) bundles it inside the extension; libraries come from esm.sh once, after you approve them, at a pinned version.
- **Adds functions to sites.** The agent can write functions for a site, such as `findItems({ q })`. They become tools for the agent and are available to page code as `anybot.findItems(...)`.
- **Has a file system per site.** After the first task on a site its scripts and styles are copied to `/site` in the background, with a date, and again after a week; `clone_site` copies the page, original sources from source maps, images and fonts too. A new copy replaces the old one. Before the agent writes code, bundles are split into readable modules (`/site/_modules`) with the OXC parser (`unpack/`). The agent's own code lives in `/mods`. All of it is searched by a Rust shell in WebAssembly.
- **Keeps versions.** The menu has the history of a site as a tree, like Git. Each task that changed something is one version, however many steps it took. Choose one and the site goes back to it and to the page it was made on; working on from an older one grows a branch. Beside it are the skills and the tools Perch has.
- **Seals your key.** The key is encrypted with a key that the browser holds and does not give out, and only the background opens it, for the call. Neither the chat, the settings page nor the model gets it. Someone who can use your unlocked browser profile can still use Perch, and could with effort run code as the extension.
- **Distrusts websites.** `lib/guard.ts` remembers what was read where: taking it to another site, in an address or by typing, asks first. A page that gives orders to an agent makes the whole task ask, and nothing is learned from it. This narrows prompt injection, it does not end it: data put into other words, or a dangerous button without a name, still get through.
- **Says what is not possible.** Before a bigger job the agent holds its judgement against facts (`lib/possible.ts`): what this browser can run, what the site is known to offer, and what no extension can do, such as watching while the browser is closed. It goes on, says which part will not work, or says no with the nearest thing that does. A no without a fact or a test behind it is sent back, and running into the same wall twice ends the attempt. Questions and small jobs skip it.
- **Survives page loads.** The extension's background owns the agent; pages only show it. After the background is killed, the task resumes. An action whose outcome is unknown is never repeated blindly: the agent is told to read the page first.
- **Asks first.** Adding or running code in a page, deleting, sending, paying and similar actions need approval. Change this behind the plus.
- **Stays small.** Page output from earlier requests is dropped, and long conversations are summarized.

## Run it

```bash
npm install
npm run build      # then load .output/chrome-mv3 at chrome://extensions
npm run dev        # with reload
npm run dev:logs   # with logs in .anybot-dev/diagnostics.jsonl
```

Building needs Rust and `wasm-pack`. Connect OpenRouter, a ChatGPT plan, OpenCode Zen or another service with your own key from the toolbar button. The ChatGPT sign-in waits in the background for up to 15 minutes, so its page can be left or closed; the model itself is chosen in the message box. Alt+Shift+A opens and minimizes the chat. Alt+Shift+O, or the eye button in the chat, switches between a site's original form and your changes.

Logs leave out URLs, page text, prompts, tool arguments and credentials.

## Add it to your own site

`npm run build:embed` writes `.output/embed/perch.js` (about 440 kB gzipped).

```html
<script src="/perch.js" data-name="Helper"
  data-instructions="We sell widgets. Orders are under /orders."
  data-endpoint="/ai/v1" data-model="anthropic/claude-sonnet-5.6"></script>
```

- `data-endpoint` is an OpenAI-compatible URL on your side that adds your key. **Never put a secret key in the page.** Without an endpoint, each visitor connects their own OpenRouter account.
- `data-instructions` is public.
- The embed stays on your site's own origin. It keeps its conversation per browser tab and resumes after navigation.
- With a content security policy, allow the script, `'wasm-unsafe-eval'` and inline styles.
- For manual start, add `data-manual` and call `Perch.init({ name, instructions, endpoint, model })`.

## Checks

```bash
npm run check      # types
npm test           # Rust and unit tests
npm run test:e2e   # the built extension and embed in installed Chrome, with a scripted model
STANDIN=/path/to/chromium node e2e/cards.mjs   # also sections, chats, menu, steer, lesson, look, safety, rest, run: without an installable Chrome, the extension's browser functions are played by e2e/standin.mjs
npm run build:all  # Chrome, Firefox, Edge, Safari, embed
```

## Limits

- Frames from other origins and browser pages (settings, the extension store) cannot be operated.
- A page load redraws the chat, so it can flicker. The side panel (Chrome, Edge) and sidebar (Firefox) do not.
- Private windows are ignored.
- Code in pages needs the browser's "Allow User Scripts" switch, once; the agent opens the page for it. Safari and the embed have CSS and HTML changes only.
- Compiled code starts once the page is parsed. Libraries that load workers, WebAssembly or other files while running can be blocked by strict sites.
- Code runs with the same rights as the site's own scripts: it obeys the site's content security policy for requests, and the site can see it.
- Pipelines cannot send, buy or delete. A request whose address looks like one of those is refused, which can also stop a harmless one.

## Layout

| Path | Job |
|---|---|
| `entrypoints/background.ts` | Owns the session, tabs and model access |
| `entrypoints/overlay.content/` | Chat and page commands on every site |
| `entrypoints/sidepanel/` | The same chat in the side panel |
| `embed/` | The script for site owners |
| `lib/session.ts`, `lib/steer.ts` | Conversation, resuming, approvals, messages while it works, learning, on Pi's agent |
| `lib/page.ts`, `lib/driver.ts` | Reading and operating pages |
| `lib/tools.ts`, `lib/script.ts` | Tools for the model, script sandbox |
| `lib/learn.ts`, `lib/site.ts` | Learned tools, CSS and HTML changes |
| `lib/mods.ts` | Code and functions that run in pages |
| `lib/ground.ts`, `lib/look.ts`, `lib/shapes.ts` | Scrolling of the page, the site's look, the shape of its requests |
| `lib/chats.ts` | Which chat belongs to which site |
| `kit/` | Components and themes the agent builds with |
| `skills/` | Guides it reads for design, building, graphs and review; add a `.md` file to teach it more |
| `lib/review.ts`, `lib/audit.ts` | The test drive, the measurements and the reviewer |
| `lib/build.ts` | Compiling React, TypeScript and libraries |
| `lib/files.ts`, `lib/clone.ts`, `runtime/` | File system per site, copying a site, the Rust shell |
| `lib/compact.ts`, `lib/model.ts` | Context size, providers |
| `lib/ui/` | Chat, face, selecting and drawing on the page |
| `lib/brand.ts` | The product's name, in one place (page titles are in `entrypoints/*/index.html`) |
