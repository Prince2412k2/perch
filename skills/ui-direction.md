# Clean interfaces

Read this before designing anything. The default is clean, familiar and consistent: someone who knows tools of this kind trusts it at once and never stops at a control that is a little off. The interface disappears into the job. Go bold, playful or unusual only where the user asks for it, and then in the look, not in how standard controls work.

## 1. Understand first
Look at the page (screenshot, read what="layout"). Then answer for yourself:
- What does this person come here to do, ten times a day? What once a month? What on the page do they never need? Clean means removing things, not painting them grey.
- What did the user say or show? Their words and pictures outrank every default here. If they name a product (Linear, Obsidian, a newspaper), take how it is organized, how dense it is and what it leaves out, not only its colors.
- How does the site draw things? start_design measured it: theme, sizes, spaces, variables and the parts you named. The new part follows that as if the site had made it. Only when the user asked for a new look do you choose one yourself, and then everything added later follows that new look.

## 2. One plain plan
Pick the layout people know from tools for this job: a list beside a detail view, a table with filters above it, a top bar with a side navigation, a single reading column, a board of columns. One main area, one main action. If you hesitate between two, take the one with fewer parts.

## 3. One small system
- Space: steps of 4: 4, 8, 12, 16, 24, 32. Close together inside a group, clearly more between groups, more above a heading than below it. Align to few edges: text in rows, headings and toolbars starts at the same x.
- Type: one family for everything. Sizes one step apart (about 1.2): 12, 14, 17, 20. At most four, two weights (400 and 600). Order comes from weight, space and a muted ink before it comes from size. Reading text is 65 to 75 characters wide. Numbers in columns are tabular and right-aligned.
- Color: neutral ground, one ink, one muted ink, one accent. The accent is for the main action, the current selection and state, never for decoration. Red, amber and green only mean something. Text has 4.5:1 contrast, large text 3:1, also placeholders and muted text. On a colored surface, tint secondary text from it instead of using grey.
- Edges: set things apart with space first, then with one hairline or one step of ground color. Something that floats gets a border or a soft shadow, never both. Corners 6 to 12 px, the same everywhere; fully round only for avatars, switches and small tags.
- Density: tools used all day are compact, with rows of 32 to 40 px. Reading is roomy.
- Motion: 150 to 200 ms, only to show what changed. Nothing moves when the page opens.
- Light or dark like the site, unless the user says otherwise.

## 4. Every control is whole
- Default, hover, focus, active, disabled; loading, empty and error where data is involved. Hover and focus stand out more than rest.
- The same thing looks the same everywhere: one button shape, one field, one icon set with one stroke.
- Standard parts for standard jobs: a real button, link, checkbox, select, table. No invented widgets, no custom scrollbars. Menus and lists open over what is around them and are never cut off by it.
- Edit and show in place before you open a dialog. Anything that deletes asks first or can be undone.
- Words: a button says what it does ("Save note", not "OK"). An error says what happened and what to do next. An empty view says how it gets filled.

## Leave these out
They are what makes an interface look sloppy or machine-made:
- Gradients, gradient text, glows, colored halos, glass and blur, patterns behind content.
- Cards in cards, a box around every group, a grid of equal cards with icon, heading and a line of text.
- A colored bar down one side of a rounded box. Hard offset shadows.
- A small label above a heading, capitals with wide spacing, numbered sections, slogans, text that explains the interface.
- Big numbers with small captions nobody asked for, rings and sparklines as filler.
- Emoji or text characters as icons. Monospace to look technical. A display font in labels, buttons or data.
- Pills everywhere, more than one accent, strong color on things that are not active.
- The site's old layout with new colors, when a better layout was asked for. The assistant's own chat window as a model.

## 5. Write it down
Save /mods/<name>/brief.md before writing code; the reviewer judges the result against it. Half a page is enough:

```
For: who, and the job they do most
Asked: the user's own words, including complaints so far
Approach: components            (or "restyle", and why components would be wrong)
Layout: areas from left to right and top to bottom, with sizes, and what a narrow window does
Removed: what no longer shows, and where to find it when needed
Look: the site's own (or new: base, ink, accent, font, sizes, density, edges)
States: loading, empty, error, long text, many items
Must work: the actions to test
Not possible: what the check ruled out, if anything
```

When the user dislikes a result, do not adjust shades. Something in the layout or the system is wrong: say what, change the brief, and rebuild the parts it affects. Delete the old styles; never stack new ones on top.
