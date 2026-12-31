# Perch

An AI agent that works on websites from inside the browser. There is no backend, native app or MCP server; the only outside service is the model you choose.

There are two products on one core:

- **Extension:** one always-present chat on every website. One conversation follows you across sites and tabs.
- **Embed:** one script tag a site owner adds so visitors can use that site through the agent.

Nothing in the code knows about particular websites.

## What it does

- **Operates any page.** `read`, `act`, `inspect` and `tabs` find controls by name, act on them, and return only what changed. In Chrome and Edge, clicks and typing are real input, so Chrome shows its "started debugging this browser" notice during a task. Other browsers use scripted events.
- **A whole browser agent, in your tab.** It works inside frames from other sites, answers the page's dialogs (risky ones are left to you), uploads files you sent or it made, saves files and PDFs, reads the console and articles, double- and right-clicks, goes back and forward, and follows "new tab" links in the tab you are in. Dialogs, PDFs, the console and real clicks inside frames need Chrome or Edge.
- **A face with feelings.** With an OpenRouter account, a small decision model (Jev, `lib/feelings.ts`) reads the tone of your message and of the answer, and picks the face. It gets at most 600 characters of each, never the page itself, though an answer can contain what was read there. Without it the face follows simple rules.
- **Runs scripts.** `run_script` executes model-written JavaScript in a QuickJS sandbox with only a `browser` object: no network, no extension access, no page globals.
- **Learns tools.** A job done twice on a site becomes a tool with parameters, stored for that site. See and remove them under **This site**.
- **Reshapes sites.** Ask for a change, or select an element to comment on it or style it. Changes are stored per site and applied on every visit: CSS and HTML, and in the extension also code that runs in the page (new layouts, features, changed behaviour).
- **Shows how it is doing.** The chat is a face whose mood sets its color and shape: thinking, talking, asking, pleased, sorry, asleep. Drag or throw it anywhere; it stays there on every site. Its eyes follow what it is working on.
- **Moves as one body.** The ball, the chat, the toolbar and the large view are one shape on springs (`lib/ui/motion.ts`), and the text grows with the room there is.
- **Talks in short messages.** Each paragraph arrives by itself, and the steps behind an answer are folded into one line. With the chat closed, the answer is said from the corner.
- **Sees what you show it.** Select several things on the page, draw on it, or paste, drop and pick pictures. They are scaled down in the browser and go to the model with your message, if the model can see images.
- **Designs with components.** For redesigns the agent reads design guides (`/skills`), writes a short brief, and builds from its own React components (`@anybot/kit`), which the site's CSS cannot reach. It does not repaint the site's elements.
- **Works in few steps.** One call hands it the guides, the components and the page; it writes, applies and tests everything in one turn, and the guides are never read twice. Components include a reader for any page (`readPage`), `Markdown`, and a graph that grows as links are followed (`useTrail`).
- **Shows where it is working.** Light around the page, a pointer where it acts, and Stop when the chat is closed. None of it is in the pictures it takes.
- **Tests its own work.** `review` reloads the page, uses the change with a real mouse and keyboard, takes screenshots, measures contrast, patches, cut-off text and covered controls, and asks an independent reviewer (a separate model call that sees only your words, the brief and the result). The agent is sent back until it passes, at most a few rounds.
- **Compiles React and TypeScript.** The agent can write `main.tsx` with components and npm libraries. esbuild (WebAssembly) bundles it inside the extension; libraries come from esm.sh once, after you approve them, at a pinned version.
- **Adds functions to sites.** The agent can write functions for a site, such as `findItems({ q })`. They become tools for the agent and are available to page code as `anybot.findItems(...)`.
- **Has a file system per site.** `clone_site` copies the rendered page, styles, scripts, original sources from source maps, images and fonts to `/site`. The agent's own code lives in `/mods`. Both are searched by a Rust shell in WebAssembly (`grep`, `find`, `sed -n`, `pretty`, …).
- **Survives page loads.** The extension's background owns the agent; pages only show it. After the background is killed, the task resumes. An action whose outcome is unknown is never repeated blindly: the agent is told to read the page first.
- **Asks first.** Adding or running code in a page, deleting, sending, paying and similar actions need approval. Change this below the message box.
- **Stays small.** Page output from earlier requests is dropped, and long conversations are summarized.

## Run it

```bash
npm install
npm run build      # then load .output/chrome-mv3 at chrome://extensions
npm run dev        # with reload
npm run dev:logs   # with logs in .anybot-dev/diagnostics.jsonl
```

Building needs Rust and `wasm-pack`. Connect OpenRouter or a ChatGPT plan from the toolbar button; the model itself is chosen in the message box. Alt+Shift+A opens and minimizes the chat. Alt+Shift+O, or the eye button in the chat, switches between a site's original form and your changes.

Logs leave out URLs, page text, prompts, tool arguments and credentials.

## Add it to your own site

`npm run build:embed` writes `.output/embed/perch.js` (about 440 kB gzipped).

```html
<script src="/perch.js" data-name="Helper"
  data-instructions="We sell widgets. Orders are under /orders."
  data-endpoint="/ai/v1" data-model="anthropic/claude-sonnet-5.6"></script>
```

- `data-endpoint` is an OpenAI-compatible URL on your side that adds your key. **Never put a secret key in the page.** `server/ai-proxy.mjs` is such a server (below).
- Visitors can use their own OpenRouter key instead: the key button under "+" (or **Connect**, when there is no endpoint) takes a key or signs them in. It goes straight to OpenRouter, never to your server. It is kept in your site's storage, so any script on your site can read it, and the chat says so before they enter it.
- `data-instructions` is public.
- The embed stays on your site's own origin. It keeps its conversation per browser tab and resumes after navigation.
- With a content security policy, allow the script, `'wasm-unsafe-eval'` and inline styles.
- For manual start, add `data-manual` and call `Perch.init({ name, instructions, endpoint, model })`.

### Keeping your key on your server

`server/ai-proxy.mjs` needs Node 20 or later and no packages. Each request from the chat is one model call with your key added.

```bash
AI_KEY=your-key AI_MODEL=anthropic/claude-sonnet-5.6 \
ALLOWED_ORIGINS=https://your.site node server/ai-proxy.mjs
```

It listens on `127.0.0.1:8787`; send `/ai/v1/` on your site to it with your web server, and use `data-endpoint="/ai/v1"`.

| Setting | Default | |
| --- | --- | --- |
| `AI_UPSTREAM` | OpenRouter | Any OpenAI-compatible base URL |
| `PER_MINUTE` | 30 | Requests per visitor address |
| `PER_DAY` | 2000 | Requests from everyone |
| `MAX_TOKENS` | 4000 | Longest answer |
| `TRUST_PROXY` | off | `1` when your web server sets `X-Forwarded-For` |

One task takes several requests. The model and answer length are yours whatever the page asks for, and web search and file plugins are removed.

The origin check stops other websites from using it in a browser, not a script that fakes the header. So set a spending limit on the key itself, and if only your members should use it, mount the handler in your own app with a login check:

```js
import { createProxy } from './ai-proxy.mjs';
const agent = createProxy({ key, model, origins: ['https://your.site'], allow: request => isSignedIn(request) });
```

## Checks

```bash
npm run check      # types
npm test           # Rust and unit tests
npm run test:e2e   # the built extension and embed in installed Chrome, with a scripted model
npm run build:all  # Chrome, Firefox, Edge, Safari, embed
```

## Limits

- Frames from other origins and browser pages (settings, the extension store) cannot be operated.
- A page load redraws the chat, so it can flicker. The side panel (Chrome, Edge) and sidebar (Firefox) do not.
- Private windows are ignored.
- Code in pages needs the browser's "Allow User Scripts" switch, once; the agent opens the page for it. Safari and the embed have CSS and HTML changes only.
- Compiled code starts once the page is parsed. Libraries that load workers, WebAssembly or other files while running can be blocked by strict sites.
- Code runs with the same rights as the site's own scripts: it obeys the site's content security policy for requests, and the site can see it.

## Layout

| Path | Job |
|---|---|
| `entrypoints/background.ts` | Owns the session, tabs and model access |
| `entrypoints/overlay.content/` | Chat and page commands on every site |
| `entrypoints/sidepanel/` | The same chat in the side panel |
| `embed/` | The script for site owners |
| `lib/session.ts` | Conversation, resuming, approvals, learning, on Pi's agent |
| `lib/page.ts`, `lib/driver.ts` | Reading and operating pages |
| `lib/tools.ts`, `lib/script.ts` | Tools for the model, script sandbox |
| `lib/learn.ts`, `lib/site.ts` | Learned tools, CSS and HTML changes |
| `lib/mods.ts` | Code and functions that run in pages |
| `kit/` | Components and themes the agent builds with |
| `skills/` | Guides it reads for design, building, graphs and review; add a `.md` file to teach it more |
| `lib/review.ts`, `lib/audit.ts` | The test drive, the measurements and the reviewer |
| `lib/build.ts` | Compiling React, TypeScript and libraries |
| `lib/files.ts`, `lib/clone.ts`, `runtime/` | File system per site, copying a site, the Rust shell |
| `lib/compact.ts`, `lib/model.ts` | Context size, providers |
| `lib/ui/` | Chat, face, selecting and drawing on the page |
| `lib/brand.ts` | The product's name, in one place (page titles are in `entrypoints/*/index.html`) |
