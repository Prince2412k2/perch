// Decides which actions stop for the user. The model can also ask for approval itself (`confirm`),
// which covers icon-only buttons and languages these words miss.
export type ApprovalMode = 'risky' | 'all' | 'off';

const strong = /\b(delete|remove|erase|trash|destroy|wipe|discard|unsubscribe|deactivate|terminate|revoke|pay|buy|purchase|check ?out|place (the |your |my )?order|order now|transfer|withdraw|deposit|donate|send|post|publish|submit|confirm|approve|merge|deploy|invite|book now|reserve|subscribe|sign (the|this)|empty)\b/i;
const money = /[$€£¥₹]\s?\d|\d\s?[$€£¥₹]/;
/** A question the page itself asks before it does something. */
export const riskyQuestion = (text: string) => strong.test(text) || money.test(text);
const movement = /^(enter|escape|tab|space|arrow\w+|page(up|down)|home|end)$/i;

/** An address on another site with a long query, fragment or path piece could carry off what was just read. */
export function carriesData(from: string, to: string) {
  const here = new URL(from), there = new URL(to, from);
  if (here.hostname === there.hostname) return false;
  return (there.search + there.hash).length > 80 || there.pathname.split('/').some(piece => piece.length > 100) || there.hostname.length > 60 || !!there.username;
}

export function riskyClick(control: { name: string; kind: string }) {
  const name = control.name.trim();
  // A link that merely mentions a word ("How to delete a file") navigates; one that starts with it acts.
  if (control.kind === 'link') { const hit = strong.exec(name); return !!hit && hit.index === 0 && name.split(' ').length <= 4; }
  if (/^(checkbox|radio|switch|option|tab|combobox|textbox|searchbox)$/.test(control.kind)) return false;
  return name.length <= 80 && strong.test(name) || money.test(name) && name.length <= 40;
}

export function riskyPress(combo: string, focus: { kind: string; form: string; editable: boolean; multiline: boolean }) {
  const parts = combo.length > 1 ? combo.split('+') : [combo];
  const key = parts.at(-1)!;
  if (/^enter$/i.test(key)) {
    if (parts.length > 1 || focus.multiline) return true;
    return focus.editable ? strong.test(focus.form) : riskyClick({ name: focus.form, kind: focus.kind });
  }
  if (movement.test(key) || focus.editable) return false;
  // A bare letter or Delete outside a field is a keyboard shortcut whose effect is unknown.
  return true;
}
