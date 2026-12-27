# Graphs, charts and maps of things

A picture must answer a question the user has. Write the question down first ("who do I talk to about what?"). If a sorted list answers it better, build the list.

## Networks
- Nodes are things with an identity: people, notes, projects, places. Not words taken from text. If topics matter, use few and make sure they are real topics: drop the user's own name and address, the names of services, dates, greetings, and words that occur everywhere or once.
- A link needs a meaning you can say in one sentence: "wrote to each other", "this note links to that one", "in the same thread". Weight is how often.
- Merge duplicates (one person with two spellings). Leave out what has no links, or list it apart.
- 15 to 80 nodes read well. Beyond that show the strongest and let the user open the rest.
- Names must be visible without hovering, at least for the important nodes. The kit's Graph does that by weight, so give real weights and short labels ("Ana Ruiz", not an address).
- Clicking a node does something useful: filters the list beside it, opens the item.
- One color for ordinary nodes. A second only for a real second kind, explained by a control that also filters it.
- Too little data on the page? Get more through the site's own search or requests, or say what the graph covers in the title.

## Charts
- Sorted bars before anything round. Label directly instead of a legend. Few grid lines, real units, zero where bars start.
- Use an established library for complex charts, with the kit's variables as colors.
