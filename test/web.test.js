import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { loadConfig } from '../src/config.js';
import { createWebApp } from '../src/web/app.js';
import { createTestDb, silentLogger } from './helpers.js';

const { repos } = createTestDb();
const config = { ...loadConfig({}), allowSignup: true, secureCookies: false, trustProxy: false };
const managerCalls = [];
const manager = {
  state: () => ({ status: 'open', qr: null, pairingCode: null, lastError: null }),
  start: async (id, opts) => managerCalls.push(['start', id, opts]),
  stop: async (id) => managerCalls.push(['stop', id]),
  logout: async (id) => managerCalls.push(['logout', id]),
  remove: async (id) => managerCalls.push(['remove', id]),
  syncGroups: async (id) => {
    repos.groups.sync(id, [{ jid: '120363000000000009@g.us', subject: 'Clientes VIP', size: 42, botIsAdmin: true }]);
    return 1;
  },
};
const scheduler = { sendNow: async () => [] };
const app = createWebApp({ config, repos, manager, scheduler, logger: silentLogger });
let server;
let base;

before(async () => {
  server = app.listen(0, '127.0.0.1');
  await new Promise((r) => server.once('listening', r));
  base = `http://127.0.0.1:${server.address().port}`;
});
after(() => server.close());

// Navegador mínimo: guarda cookies e pega o token CSRF das páginas
function browser() {
  const jar = new Map();
  let csrf = null;
  async function request(path, { form, method = form ? 'POST' : 'GET', withCsrf = true } = {}) {
    const headers = { cookie: [...jar].map(([k, v]) => `${k}=${v}`).join('; ') };
    let body;
    if (form) {
      headers['content-type'] = 'application/x-www-form-urlencoded';
      const params = new URLSearchParams();
      for (const [k, v] of Object.entries({ ...(withCsrf && { _csrf: csrf }), ...form })) [].concat(v).forEach((x) => params.append(k, x));
      body = params.toString();
    }
    const res = await fetch(base + path, { method, headers, body, redirect: 'manual' });
    for (const c of res.headers.getSetCookie()) {
      const [pair] = c.split(';');
      const [k, v] = pair.split('=');
      if (/Max-Age=0/.test(c)) jar.delete(k);
      else jar.set(k, v);
    }
    const text = await res.text();
    csrf = text.match(/name="_csrf" value="([^"]+)"/)?.[1] ?? csrf;
    return { status: res.status, location: res.headers.get('location'), text, headers: res.headers };
  }
  return { request };
}

let owner;
let customer;
let ownerConnection;

test('primeira conta vira admin; páginas exigem login', async () => {
  owner = browser();
  assert.equal((await owner.request('/')).location, '/login');
  assert.equal((await owner.request('/login')).location, '/cadastro');
  const page = await owner.request('/cadastro');
  assert.match(page.text, /administradora/);
  assert.match(page.headers.get('content-security-policy'), /default-src 'self'/);
  const res = await owner.request('/cadastro', { form: { name: 'Dono', email: 'Dono@Ex.com', password: 'senhaforte1' } });
  assert.equal(res.location, '/');
  assert.match((await owner.request('/')).text, /Olá, Dono!/);
  assert.equal(repos.users.byEmail('dono@ex.com').is_admin, 1);
});

test('formulário sem token CSRF é recusado', async () => {
  const res = await owner.request('/conexoes', { form: { name: 'x' }, withCsrf: false });
  assert.equal(res.status, 403);
});

test('cadastro valida dados e impede e-mail repetido', async () => {
  const visitor = browser();
  await visitor.request('/cadastro');
  assert.match((await visitor.request('/cadastro', { form: { name: 'A', email: 'ruim', password: 'senhaforte1' } })).text, /E-mail inválido/);
  assert.match((await visitor.request('/cadastro', { form: { name: 'A', email: 'a@b.com', password: '123' } })).text, /8 caracteres/);
  assert.match((await visitor.request('/cadastro', { form: { name: 'A', email: 'dono@ex.com', password: 'senhaforte1' } })).text, /Já existe/);
});

test('login: senha errada, limite de tentativas e sucesso', async () => {
  customer = browser();
  await customer.request('/cadastro');
  await customer.request('/cadastro', { form: { name: 'Cliente Um', email: 'cliente@ex.com', password: 'senhaforte2' } });
  await customer.request('/sair', { form: {} });
  assert.equal((await customer.request('/')).location, '/login');

  await customer.request('/login');
  assert.match((await customer.request('/login', { form: { email: 'cliente@ex.com', password: 'errada' } })).text, /incorretos/);
  const ok = await customer.request('/login', { form: { email: 'cliente@ex.com', password: 'senhaforte2' } });
  assert.equal(ok.location, '/');

  const attacker = browser();
  await attacker.request('/login');
  for (let i = 0; i < 10; i++) await attacker.request('/login', { form: { email: 'alvo@ex.com', password: `x${i}` } });
  assert.match((await attacker.request('/login', { form: { email: 'alvo@ex.com', password: 'y' } })).text, /Muitas tentativas/);
});

test('cliente respeita o limite de conexões do plano', async () => {
  await customer.request('/');
  const first = await customer.request('/conexoes', { form: { name: 'Bot 1' } });
  assert.match(first.location, /^\/conexoes\/\d+$/);
  await customer.request('/');
  await customer.request('/conexoes', { form: { name: 'Bot 2' } });
  assert.equal(repos.connections.countForUser(repos.users.byEmail('cliente@ex.com').id), 1);
  assert.match((await customer.request('/')).text, /atingiu o limite/);
});

test('um cliente não acessa a conexão de outro', async () => {
  await owner.request('/');
  ownerConnection = (await owner.request('/conexoes', { form: { name: 'Bot do dono' } })).location;
  assert.equal((await customer.request(ownerConnection)).status, 404);
  assert.equal((await customer.request(`${ownerConnection}/status`)).status, 404);
  await customer.request('/');
  assert.equal((await customer.request(`${ownerConnection}/excluir`, { form: {} })).status, 404);
  assert.equal((await customer.request('/admin')).status, 404);
});

test('código de pareamento pelo celular', async () => {
  await owner.request(ownerConnection);
  await owner.request(`${ownerConnection}/parear`, { form: { phone: '+55 (11) 98765-4321' } });
  assert.deepEqual(managerCalls.at(-1), ['start', Number(ownerConnection.split('/').pop()), { pairingPhone: '5511987654321' }]);
});

test('configura a moderação de um grupo', async () => {
  await owner.request(ownerConnection);
  await owner.request(`${ownerConnection}/sincronizar`, { form: {} });
  const page = await owner.request(ownerConnection);
  assert.match(page.text, /Clientes VIP/);

  const groupUrl = `${ownerConnection}/grupos/${encodeURIComponent('120363000000000009@g.us')}`;
  await owner.request(groupUrl);
  const res = await owner.request(groupUrl, {
    form: {
      enabled: 'on', antiLink: 'whatsapp', allowedDomains: 'https://www.YouTube.com/canal\ninstagram.com',
      antiProfanity: 'on', customWords: 'golpe, pix', maxWarnings: '50', warningMessage: '<b>{usuario}</b>',
    },
  });
  assert.match(res.location, /ok=saved/);
  const id = Number(ownerConnection.split('/').pop());
  const { settings } = repos.groups.get(id, '120363000000000009@g.us');
  assert.equal(settings.enabled, true);
  assert.equal(settings.antiLink, 'whatsapp');
  assert.deepEqual(settings.allowedDomains, ['youtube.com', 'instagram.com']);
  assert.deepEqual(settings.customWords, ['golpe', 'pix']);
  assert.equal(settings.maxWarnings, 10);
  assert.equal(settings.useDefaultWords, false);
  // o que o cliente digita aparece escapado no painel (sem XSS)
  assert.match((await owner.request(groupUrl)).text, /&lt;b&gt;\{usuario\}&lt;\/b&gt;/);
});

test('cria postagem com validação e prévia', async () => {
  const posts = `${ownerConnection}/postagens`;
  await owner.request(`${posts}/nova`);
  const bad = await owner.request(posts, { form: { kind: 'poll', title: 'Enquete', body: 'só uma', scheduleType: 'weekly' } });
  assert.equal(bad.status, 400);
  assert.match(bad.text, /pelo menos 2 opções/);
  assert.match(bad.text, /pelo menos um grupo/);
  assert.match(bad.text, /dias da semana/);

  const ok = await owner.request(posts, {
    form: {
      kind: 'table', title: 'Ranking', body: 'Nome;Pts\nAna;30', groups: ['120363000000000009@g.us', 'grupo-de-outro@g.us'],
      scheduleType: 'weekly', weekdays: ['1', '5', '9'], timeOfDay: '18:30', active: 'on',
    },
  });
  assert.match(ok.location, /postagens\/\d+\?ok=created/);
  const editPage = await owner.request(ok.location);
  assert.match(editPage.text, /Ana  \| 30/);
  const id = Number(ownerConnection.split('/').pop());
  const [post] = repos.posts.forConnection(id);
  assert.deepEqual(post.group_jids, ['120363000000000009@g.us']); // grupo que não é da conexão é descartado
  assert.deepEqual(post.weekdays, [1, 5]);
});

test('admin bloqueia cliente: sessões caem e bots param', async () => {
  const user = repos.users.byEmail('cliente@ex.com');
  const [conn] = repos.connections.forUser(user.id);
  await owner.request('/admin');
  await owner.request(`/admin/usuarios/${user.id}`, { form: { maxConnections: '3' } });
  assert.equal(repos.users.byId(user.id).active, 0);
  assert.equal(repos.users.byId(user.id).max_connections, 3);
  assert.deepEqual(managerCalls.at(-1), ['stop', conn.id]);
  assert.equal((await customer.request('/')).location, '/login');
  await customer.request('/login');
  assert.match((await customer.request('/login', { form: { email: 'cliente@ex.com', password: 'senhaforte2' } })).text, /bloqueada/);
});
