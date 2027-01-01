# Building interface with components

Do not repaint the site's own elements. Their markup is not yours, it changes, and hidden layers show through. Build your own components from @anybot/kit and put them in place of the one section you redesign. The rest of the page stays the site's. Read /kit/README.md first; it lists everything with an example.

## Files
- brief.md: the plan.
- data.ts: the only file that knows the site. It turns the page or its requests into plain typed items, and has the actions (open, archive, search) that operate the original.
- One file per component, small. App.tsx puts them together. main.tsx only mounts.
- app.css (import it with ?inline): layout, using the kit's variables. No new colors, and no second version of something the kit has.
- The site's look: `theme` as start_design gave it. Where a kit part and the site's own differ to the eye, use the site's: `import button from '/design/parts/button.css?inline'`, `css: button + css`, `<button className="site-button">`. The site's variables (var(--…)) work in your css too, and follow when the site changes them.
- style.css: only to hide or make room for things of the site. A few rules.

## Getting data, best first
0. For text people read (articles, docs, wikis, posts), also from other pages of the site: readPage from the kit. Find the content's selector once; do not write your own extraction.
1. The site's own requests, as a pipeline: network action="map" shows their shape, pipelines/<name>.js chains them, `mod.site.<name>()` gives the result to your UI. Complete and fast. Show loading, and the error with a way to try again.
2. The page's DOM with useSite. Read attributes and text that are meant for people or screen readers (aria-label, title, email, datetime); generated class names break. Expect rows to be reused and to load later.
3. Global state of the page, if it is easy to reach.
Look at real items with run_code or run_script before writing the reader: missing fields, very long names, unread or selected states, dates. Count what your reader finds there and compare it with what the page shows; a selector that matches nothing gives a clean, empty, useless view. Links are often full addresses: compare `a.href` or `a.pathname`, not the attribute.

## Replacing a view
- `section: selector` for the part you redesign: the smallest one that holds what the user means. Yours takes its exact spot in the page's flow, with its size rules. The original stays in the page, hidden; actions press its real controls with operate(). So everything it could do still works, and turning the change off brings it back.
- A strip or card grows with what you put in, and the page below moves down. What scrolled by itself keeps its size, and yours scrolls inside it: give it no second scroll box. `grow` decides it by hand.
- Hidden, a list that loads more on scrolling stops loading. Get the rest from the site's requests, or press its button for more.
- The page's own scrolling is measured before and after. Never touch overflow, height or position of html, body or what is around your section. Dialog, Command, Menu and Window already open over everything without that.
- Several sections make a new layout: do one, review it, then the next. `over: 'page'` only for a page that the user wants replaced as a whole.
- Decide what opens on click. If the original shows a detail view in the same area, your view must step aside or show the detail itself, with a visible way back.
- Everything the user would miss is still reachable: put rare things into a Command palette or Menu.

## Every view has
- loading (a skeleton where the content will be), empty and error states with a next step
- room for very long and very short text: an ellipsis and min-width: 0 in rows, wrapping where people read; numbers and dates aligned, written with Intl
- keyboard use and visible focus; names on icon buttons
- a sensible narrow window
- no text that explains the interface

Floating things start closed, or in a place that covers nothing. Offer them through a button that belongs to the layout.

Save work in steps: get real data on screen, then layout, then detail. Then review.
