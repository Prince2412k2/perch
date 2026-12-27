# Finding a design direction

Read this before designing anything new. Good interfaces come from a point of view about one product and one person, not from decoration. The aim is that the user says "this is mine", not "this is dark mode".

## 1. Understand first
Look at the page (screenshot, read what="layout"). Then answer for yourself:
- What does this person come here to do, ten times a day? What do they do once a month?
- What on the page do they never need? Minimal means removing things, not painting them grey.
- What did the user say or show? Their words and pictures outrank your taste. If they name a product (Obsidian, Linear, a newspaper), take its ideas: how it is organized, how dense it is, what it leaves out. Not just its colors.

## 2. Three directions that differ in structure
Write three, one or two sentences each. They must differ in how the page is organized and used, not in palette. Useful sources of difference:
- One thing at a time (a focus queue) / everything at a glance (a dense ledger) / by person / by time / by task / a canvas / keyboard first / reading first.
- Borrow from outside software: a train departure board, a card index, an editor's desk, a ship's log, a film contact sheet, sheet music, a lab notebook.
Cross out the one you would have built without thinking. Choose the one that makes the user's main job clearly better, and dare to follow it all the way.

## 3. Commit to a system
- Color: one ground with a slight character, one ink, one accent that appears in few places and always means the same thing. Take them from the idea, not from habit.
- Type: one family for text, perhaps one with character for headings or numbers. At most four sizes with clear steps. Weight and space create order before color does.
- Space: one unit and its multiples. Related things close, unrelated things far apart. Align to few edges.
- Density: decide it on purpose. Tools used all day are usually denser than you think.
- One signature: a single detail someone would remember, tied to the idea. Everything else stays quiet.
- Motion: only to explain where something came from. 120 to 200 ms.

## Signs of a design nobody made
Avoid these unless the idea calls for them:
- Purple or blue gradients, glows, glass, a violet accent on near-black, cream paper with a terracotta accent.
- Everything in rounded cards, cards in cards, a border around every group, pills everywhere.
- Tiny capitals with wide letter spacing above every section, numbered sections, emoji as icons.
- Large empty headers, slogans, text that explains the interface. A label such as "Mention graph: connections between senders" says what the eye should already see.
- Three equal columns because there were three things. A statistic nobody asked for.
- The site's old layout with new colors on top.
- The assistant's own chat window as a model: its colors, bubbles, round shell or floating panel. The user asked for a better version of this site, not for more of the assistant.

## 4. Write it down
Save /mods/<name>/brief.md before writing code; the reviewer judges the result against it. Keep it under a page:

```
For: who, and the job they do most
Asked: the user's own words, including complaints so far
Approach: components            (or "restyle", and why components would be wrong)
Directions: 1 … 2 … 3 … ; chosen: … because …
Layout: areas from left to right and top to bottom, with sizes, and what a narrow window does
Removed: what no longer shows, and where to find it when needed
Look: base, ink, accent, fonts, sizes, density, edges
Signature: the one memorable detail
States: loading, empty, error, long text, many items
Must work: the actions to test
```

When the user dislikes a result, do not adjust shades. Something in the direction or the layout is wrong: say what, change the brief, and rebuild the parts it affects. Delete the old styles; never stack new ones on top.
