// Decides which actions stop for the user. The model can also ask for approval itself (`confirm`),
// which covers icon-only buttons and languages these words miss.
export type ApprovalMode = 'risky' | 'all' | 'off';

const strong = /\b(delete|remove|erase|trash|destroy|wipe|discard|unsubscribe|deactivate|terminate|revoke|pay|buy|purchase|check ?out|place (the |your |my )?order|order now|transfer|withdraw|deposit|donate|send|post|publish|submit|confirm|approve|merge|deploy|invite|book now|reserve|subscribe|sign (the|this)|empty)\b/i;
/** The same acts in other languages. Whole words cannot be told apart by \b outside of English letters. */
const abroad = /(?<![\p{L}])(eliminar|borrar|enviar|comprar|pagar|publicar|confirmar|supprimer|envoyer|acheter|payer|publier|confirmer|löschen|entfernen|senden|abschicken|absenden|kaufen|bezahlen|veröffentlichen|bestätigen|excluir|apagar|elimina|invia|acquista|paga|pubblica|conferma|verwijderen|verzenden|kopen|betalen|usuń|wyślij|kup|zapłać|удалить|отправить|купить|оплатить|опубликовать|подтвердить|sil|gönder|satın al|öde|हटाएं|हटाएँ|मिटाएं|भेजें|खरीदें|भुगतान|पुष्टि|حذف|إرسال|شراء|دفع|মুছুন|পাঠান|நீக்கு|அனுப்பு)(?![\p{L}])|删除|刪除|发送|發送|购买|購買|支付|付款|提交|发布|確認|确认|削除|送信|購入|支払|注文|삭제|보내기|전송|구매|결제/iu;
const money = /[$€£¥₹]\s?\d|\d\s?[$€£¥₹]/;
/** A question the page itself asks before it does something. */
export const riskyQuestion = (text: string) => strong.test(text) || abroad.test(text) || money.test(text);
/** "Post 12" and "Empty column" are names of things. Everywhere else the word is the act. */
const things = /\bposts?\s+(#|no\.?\s*)?\d+|\b(view|read|open|see|next|previous|latest|pinned|edit|hide|show|go to|back to) (this |that |the )?post\b|\bempty (state|column|cell|day|slot|row|list|card|field)s?\b/gi;
const acts = (name: string) => { const rest = name.replace(things, ' '); return strong.test(rest) || abroad.test(rest); };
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
  return name.length <= 80 && acts(name) || money.test(name) && name.length <= 40;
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
