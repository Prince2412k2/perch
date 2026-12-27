// The page engine for a frame from another site. It is only put there when the agent looks at the page.
import { createPage } from '../lib/page';

export default defineUnlistedScript(() => {
  const mark = globalThis as { anybotFrame?: boolean };
  if (mark.anybotFrame || window === window.top) return;
  mark.anybotFrame = true;
  const page = createPage(() => undefined, true);
  browser.runtime.onMessage.addListener((message, sender, respond) => {
    if (message?.anybot !== 'page' || sender.id !== browser.runtime.id) return;
    page.run(message.command, message.arg).then(value => respond({ value: value ?? null }), error => respond({ error: String(error?.message ?? error) }));
    return true;
  });
});
