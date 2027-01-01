// Sites as people meet them: a page that scrolls, an app with its own scrolling boxes, and one that changes pages by itself.
const html = (title, body, head = '') => `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>${title}</title>${head}</head><body>${body}</body></html>`;
const look = `<style>:root{--brand:#0f766e;--ink:#1c2430;--line:#d9dee6;--space:12px}*{box-sizing:border-box}body{margin:0;font:15px/1.5 Georgia,serif;color:var(--ink);background:#fbfaf7}
button{font:inherit;padding:8px 14px;border:1px solid var(--line);border-radius:4px;background:#fff;color:var(--ink);cursor:pointer}button:hover{background:#eef4f3}button.main{background:var(--brand);border-color:var(--brand);color:#fff}button.main:hover{background:#0b5a54}
.card{background:#fff;border:1px solid var(--line);border-radius:6px;padding:16px;margin-bottom:12px}a{color:var(--brand)}input{font:inherit;padding:8px 10px;border:1px solid var(--line);border-radius:4px}
@media (prefers-color-scheme: dark){:root{--ink:#e7eaee;--line:#39414c;--brand:#2dd4bf}body{background:#14181d}.card,button,input{background:#1d232b}button.main{color:#08201d}}</style>`;
const days = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const feed = html('Town hall', `${look}<style>header{position:sticky;top:0;z-index:5;display:flex;gap:16px;align-items:center;height:56px;padding:0 24px;background:#fff;border-bottom:1px solid var(--line)}@media (prefers-color-scheme: dark){header{background:#1d232b}}
.page{display:grid;grid-template-columns:220px minmax(0,1fr);gap:24px;max-width:1040px;margin:24px auto;padding:0 24px}.side{position:sticky;top:80px;align-self:start;max-height:calc(100vh - 100px);overflow:auto}.side a{display:block;padding:6px 8px}
.week{display:flex;gap:8px;margin-bottom:24px;height:64px}.week button{flex:1}</style>
<header><b>Town hall</b><a href="/feed">Home</a><button class="main">New post</button></header>
<div class="page"><nav class="side" aria-label="Topics">${Array.from({ length: 12 }, (_, i) => `<a href="#t${i}" onclick="picked.textContent=this.textContent">Topic ${i + 1}</a>`).join('')}</nav>
<main><p id="picked">All topics</p><div class="week" aria-label="This week">${days.map((day, i) => `<button>${day} ${4 + i}</button>`).join('')}</div><div class="posts"></div><div id="more" style="height:10px"></div></main></div>
<script>let n=0;const list=document.querySelector('.posts');const add=()=>{for(let i=0;i<12;i++){const d=document.createElement('article');d.className='card';d.innerHTML='<h3>Post '+(++n)+'</h3><p>Something happened in town, and people want to talk about it.</p>';list.append(d)}};add();
new IntersectionObserver(e=>{if(e.some(x=>x.isIntersecting)&&n<120)add()},{rootMargin:'200px'}).observe(more)</script>`);
const shell = html('Desk', `${look}<style>html,body{height:100%;overflow:hidden}.app{display:flex;height:100vh}.rail{width:230px;flex:none;border-right:1px solid var(--line);display:flex;flex-direction:column}.rail .tree{flex:1;overflow:auto;min-height:0}.rail a{display:block;padding:10px 16px}
.work{flex:1;min-width:0;display:flex;flex-direction:column}.top{height:52px;flex:none;border-bottom:1px solid var(--line);padding:10px 16px}.tickets{flex:1;overflow-y:auto;min-height:0;padding:16px}.top h2{position:sticky;top:0;margin:0;font-size:18px}</style>
<div class="app"><aside class="rail"><b style="padding:16px">Desk</b><div class="tree">${Array.from({ length: 40 }, (_, i) => `<a href="#f${i}">Folder ${i + 1}</a>`).join('')}</div></aside><section class="work"><div class="top"><h2>Tickets</h2></div><div class="tickets">${Array.from({ length: 50 }, (_, i) => `<div class="card ticket" data-id="${i + 1}"><b>Ticket ${i + 1}</b><p>Printer on floor ${i % 7}</p></div>`).join('')}</div></section></div>`);
const spa = html('Notes app', `${look}<div id="root"></div><script>const view=()=>{const at=location.pathname.split('/')[2]||'list';root.innerHTML='<nav><button data-to="list">List</button><button data-to="about">About</button></nav>'+(at==='list'?'<section class="notes" style="width:60%;margin:0 auto"><h2>Notes</h2><p>First note</p></section>':'<p>About this app</p>')+'<footer>Foot</footer>'};
document.addEventListener('click',e=>{const to=e.target.dataset?.to;if(to){history.pushState({},'','/spa/'+to);view()}});onpopstate=view;view();window.again=view</script>`);
const events = [{ id: 1, day: 4, title: 'Budget vote', place: 7 }, { id: 2, day: 6, title: 'Market', place: 8 }, { id: 3, day: 6, title: 'Choir', place: 7 }, { id: 4, day: 9, title: 'Clean-up', place: 9 }];
export const booked = [];

export function sample(url, req, res) {
  const json = (body, status = 200) => { res.writeHead(status, { 'content-type': 'application/json' }); res.end(JSON.stringify(body)); return true; };
  const page = body => { res.writeHead(200, { 'content-type': 'text/html' }); res.end(body); return true; };
  if (url.pathname === '/feed') return page(feed);
  if (url.pathname === '/shell') return page(shell);
  if (url.pathname.startsWith('/spa')) return page(spa);
  if (url.pathname === '/api/events') { const at = Number(url.searchParams.get('page') ?? 1), size = 2; return json({ items: events.slice((at - 1) * size, at * size), total: events.length, token: 'tok_9f8e7d6c5b4a' }); }
  if (/^\/api\/places\/\d+$/.test(url.pathname)) return json({ id: Number(url.pathname.split('/')[3]), name: `Hall ${url.pathname.split('/')[3]}`, owner: { email: 'ann@town.test' } });
  if (url.pathname === '/api/book') { let body = ''; req.on('data', part => { body += part; }); req.on('end', () => { booked.push(body); json({ ok: true }); }); return true; }
  return false;
}
