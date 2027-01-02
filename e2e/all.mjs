// Runs the independent groups of browser tests side by side, each in its own browser.
import { spawn } from 'node:child_process';
const jobs = [...['a', 'b', 'c'].map(group => ['e2e/run.mjs', { GROUP: group }]), ['e2e/pages.mjs', {}], ['e2e/browse.mjs', {}], ['e2e/safety.mjs', {}], ['e2e/look.mjs', {}], ['e2e/cards.mjs', {}], ['e2e/steer.mjs', {}], ['e2e/lesson.mjs', {}], ['e2e/sections.mjs', {}], ['e2e/chats.mjs', {}], ['e2e/menu.mjs', {}], ['e2e/login.mjs', {}], ['e2e/theme.mjs', {}], ['e2e/possible.mjs', {}], ['e2e/selfcheck.mjs', {}]];
const codes = await Promise.all(jobs.map(([file, env]) => new Promise(done => {
  let out = '';
  const child = spawn(process.execPath, [file], { env: { ...process.env, ...env } });
  child.stdout.on('data', data => { out += data; }); child.stderr.on('data', data => { out += data; });
  child.on('close', code => { process.stdout.write(out); done(code); });
})));
process.exit(codes.some(Boolean) ? 1 : 0);
