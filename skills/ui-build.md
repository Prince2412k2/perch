# Building interface with components

Do not repaint the site's own elements. Their markup is not yours, it changes, and hidden layers show through. Build your own components from @anybot/kit and let them sit over or in place of the part you redesign. Read /kit/README.md first; it lists everything with an example.

## Files
- brief.md: the plan.
- data.ts: the only file that knows the site. It turns the page or its requests into plain typed items, and has the actions (open, archive, search) that operate the original.
- One file per component, small. App.tsx puts them together. main.tsx only mounts.
- app.css (import it with ?inline): layout, using the kit's variables. No new colors, and no second version of something the kit has.
- style.css: only to hide or make room for things of the site. A few rules.

## Getting data, best first
0. For text people read (articles, docs, wikis, posts), also from other pages of the site: readPage from the kit. Find the content's selector once; do not write your own extraction.
1. The site's own requests (network tool), wrapped in functions/. Complete and fast.
2. The page's DOM with useSite. Read attributes and text that are meant for people or screen readers (aria-label, title, email, datetime); generated class names break. Expect rows to be reused and to load later.
3. Global state of the page, if it is easy to reach.
Look at real items with run_code or run_script before writing the reader: missing fields, very long names, unread or selected states, dates. Count what your reader finds there and compare it with what the page shows; a selector that matches nothing gives a clean, empty, useless view. Links are often full addresses: compare `a.href` or `a.pathname`, not the attribute.

## Replacing a view
- `over: selector` for the area you redesign. The original stays underneath; actions press its real controls with operate(). So everything it could do still works, and turning the change off brings it back.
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
