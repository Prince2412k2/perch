// Where a visitor puts in a key of their own. It lives inside the chat's closed shadow root, but the
// key itself is kept in this site's storage, which every script on the site can read: it says so.

export type KeyPanel = {
  /** A key of the visitor's is in use now. */
  has: boolean;
  save(key: string, remember: boolean): Promise<void>;
  signIn(): void;
  remove(): Promise<void>;
};

export const warning = 'Scripts on this site can read a key you enter or sign in with here. Go on only if you trust this site, and use a key with a low spending limit.';

const style = `
.own{position:fixed;inset:0;margin:auto;height:fit-content;max-height:calc(100vh - 32px);overflow:auto;width:min(340px,calc(100vw - 32px));padding:18px;border:0;border-radius:18px;background:#fffdf8;color:#1b1a19;font:14px/1.45 system-ui,sans-serif;box-shadow:0 18px 60px #0005;box-sizing:border-box}
.own::backdrop{background:#0006}
.own *{box-sizing:border-box;font:inherit}
.own h2{margin:0 0 8px;font-size:17px;font-weight:700}
.own p{margin:0 0 12px}
.own .warn{padding:10px 12px;border-radius:12px;background:#fdebc8}
.own label{display:block;margin:0 0 10px}
.own input[type=password]{display:block;width:100%;margin-top:4px;padding:9px 11px;border:1px solid #1b1a1933;border-radius:11px;background:#fff;color:inherit}
.own button{display:block;width:100%;margin-top:7px;padding:9px;border:0;border-radius:11px;background:#1b1a1914;color:inherit;cursor:pointer}
.own button.main{background:#1b1a19;color:#fffdf8}
`;

export function keyPanel(options: KeyPanel) {
  const box = document.createElement('dialog');
  box.className = 'own';
  box.setAttribute('aria-label', 'Use your own key');
  box.innerHTML = `<style>${style}</style><form autocomplete="off">
<h2>Use your own key</h2><p class="warn">${warning}</p>
<label>OpenRouter key<input type="password" name="key" autocomplete="off" spellcheck="false" placeholder="sk-or-…"></label>
<label><input type="checkbox" name="remember"> Remember on this device</label>
<button class="main" type="submit">Use this key</button>
<button type="button" data-do="signIn">Sign in with OpenRouter</button>
${options.has ? '<button type="button" data-do="remove">Remove my key</button>' : ''}
<button type="button" data-do="close">Cancel</button></form>`;
  const close = () => { box.close(); box.remove(); };
  const field = box.querySelector<HTMLInputElement>('[name=key]')!;
  box.querySelector('form')!.addEventListener('submit', event => {
    event.preventDefault();
    const key = field.value.trim();
    if (!key) return field.focus();
    void options.save(key, box.querySelector<HTMLInputElement>('[name=remember]')!.checked).then(close);
  });
  box.addEventListener('click', event => {
    const what = (event.target as HTMLElement).dataset.do;
    if (what === 'close') close();
    else if (what === 'remove') void options.remove().then(close);
    else if (what === 'signIn') options.signIn();
  });
  box.addEventListener('close', () => box.remove());
  return { node: box, open() { box.showModal(); field.focus(); } };
}
