# Reviewing like the person who has to use it

Applying a change is the middle of the work. Use the review tool: it reloads the page, uses the interface like a person with a real mouse and keyboard, takes screenshots, measures common faults and asks an independent reviewer who sees only the brief, the user's words and the pictures.

## Plan the test drive
Give flows for what the user does here, as steps with what must appear:
- the main job from start to finish, and back again
- search or filter with something that exists, and with nonsense (the empty state)
- everything new: open, move (drag), resize, close, reopen; hover where hovering shows something
- one thing the original site could do and must still do
Aim at controls by name; for drawings use a point like "640,300" taken from a screenshot. Never use steps that send, delete or buy.

## Judge the pictures
Look at each before reading the findings, for five seconds: what do I see first? Is that the most important thing? Then:
1. Does it belong to the page around it: same font, sizes, colors, corners and spacing as the site's own parts next to it, or the new look the user asked for? A part that looks brought in from elsewhere fails.
2. Does it answer what the user asked, in their words? A complaint they made before that is still true fails the review by itself.
3. Would someone who knows tools of this kind trust it at once? Anything strange without a reason fails: invented controls, decoration, two buttons of the same kind that look different. Unusual is right only where the user asked for it.
4. Is there anything to remove? Text, borders, boxes, colors, controls.
5. Is order clear from space, weight and size? Few edges, equal gaps for equal things, tight groups with clear room between them, more room above a heading than below.
6. Is anything broken: patches in a different color, cut text, things covering each other, unreadable contrast, dead controls, empty areas?
7. Real content: long names, many items, few items, none.

## The checklist
Each point that fails is named with its place. What a picture cannot show, judge from the steps and measurements, and leave it out if they say nothing.
- Controls: buttons are buttons and links are links. Icon buttons and fields have names. Hover, focus and selection are visible and stronger than rest; focus is never removed. Targets are easy to hit.
- Forms: a label on every field, the right kind of field, paste works, errors next to their field with what to do about it, the button says what it does.
- Text: an ellipsis is one character, loading ends with one. Headings do not leave a single word on the last line. Numbers in columns line up. Counts are numerals. Active and short; no explanations of the interface.
- Long and empty: long text is cut or wraps on purpose, nothing pushes its neighbours out, an empty list says how it gets filled.
- Layers: one border or one shadow, not both. A menu or dialog is not cut off, scrolls by itself and does not move the page behind it. One scrollbar where one is needed.
- Motion: short, only for what changed, and off for people who ask for less.
- Dark: fields, lists and scrollbars are dark too.
- Safety: what deletes asks first or can be undone.
- Looks: no gradients, glows, side bars on boxes, cards in cards, labels above headings, emoji as icons, second accent, unless the user asked for it.

## Then
Fix the cause, not the symptom. Several faults in one area mean its component is wrong: rewrite it. Apply and review again. Tell the user it is done only after a review of the final version; mention what you could not test.
