import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import { ANTI_LINK_MODES, DEFAULT_GROUP_SETTINGS } from '../moderation/settings.js';
import { POST_KINDS, validatePost } from '../posts/format.js';
import { zonedToEpoch } from '../posts/schedule.js';
import { TtlCache } from '../utils/ttl-cache.js';
import {
  DUMMY_HASH,
  hashPassword,
  parseCookies,
  randomToken,
  safeEqual,
  serializeCookie,
  sha256,
  verifyPassword,
} from './security.js';
import * as views from './views.js';

const SESSION_DAYS = 30;
const PUBLIC_DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), 'public');
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

// ---------- leitura de formulários ----------

const text = (value, max) => String(value ?? '').trim().slice(0, max);
const int = (value, min, max, fallback) => {
  const n = Number.parseInt(value, 10);
  return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : fallback;
};
const list = (value) => [].concat(value ?? []).map(String);
const lines = (value, max) =>
  String(value ?? '')
    .split(/[\n,]/)
    .map((l) => l.trim())
    .filter(Boolean)
    .slice(0, max);

export function parseGroupSettings(body) {
  return {
    enabled: body.enabled === 'on',
    antiLink: ANTI_LINK_MODES.includes(body.antiLink) ? body.antiLink : 'all',
    allowedDomains: lines(body.allowedDomains, 50).map((d) =>
      d.toLowerCase().replace(/^https?:\/\//, '').replace(/^www\./, '').split('/')[0],
    ),
    antiProfanity: body.antiProfanity === 'on',
    useDefaultWords: body.useDefaultWords === 'on',
    customWords: lines(body.customWords, 300).map((w) => w.slice(0, 60)),
    ignoreAdmins: body.ignoreAdmins === 'on',
    maxWarnings: int(body.maxWarnings, 1, 10, 3),
    removeOnMaxWarnings: body.removeOnMaxWarnings === 'on',
    warningMessage: text(body.warningMessage, 500) || DEFAULT_GROUP_SETTINGS.warningMessage,
    removeMessage: text(body.removeMessage, 500) || DEFAULT_GROUP_SETTINGS.removeMessage,
  };
}

export function parsePostForm(body, { groupJids, timeZone }) {
  const scheduleType = ['manual', 'once', 'weekly'].includes(body.scheduleType) ? body.scheduleType : 'manual';
  const post = {
    title: text(body.title, 100),
    kind: POST_KINDS[body.kind] ? body.kind : 'text',
    body: String(body.body ?? '').slice(0, 4000),
    groupJids: list(body.groups).filter((jid) => groupJids.has(jid)),
    scheduleType,
    runAt: scheduleType === 'once' ? zonedToEpoch(body.runAt, timeZone) : null,
    weekdays: [...new Set(list(body.weekdays).map(Number).filter((d) => d >= 0 && d <= 6))].sort(),
    timeOfDay: /^\d{2}:\d{2}$/.test(body.timeOfDay ?? '') ? body.timeOfDay : null,
    active: body.active === 'on',
  };
  const errors = validatePost(post);
  if (post.groupJids.length === 0) errors.push('Escolha pelo menos um grupo.');
  if (scheduleType === 'once' && !post.runAt) errors.push('Informe a data e a hora do envio.');
  if (scheduleType === 'weekly' && (post.weekdays.length === 0 || !post.timeOfDay)) errors.push('Escolha os dias da semana e o horário.');
  return { post, errors };
}

// Converte o formato do formulário para o formato do banco (usado para reexibir o formulário com erro)
const formToRow = (p, id) => ({
  id,
  title: p.title,
  kind: p.kind,
  body: p.body,
  group_jids: p.groupJids,
  schedule_type: p.scheduleType,
  run_at: p.runAt,
  weekdays: p.weekdays,
  time_of_day: p.timeOfDay,
  active: p.active ? 1 : 0,
});

// ---------- aplicação ----------

export function createWebApp({ config, repos, manager, scheduler, logger, appName = 'Zap Bot', now = Date.now }) {
  const app = express();
  app.disable('x-powered-by');
  if (config.trustProxy) app.set('trust proxy', 1);

  const loginFailures = new TtlCache({ ttlMs: 15 * 60 * 1000, maxEntries: 10_000 });

  // Cabeçalhos de segurança
  app.use((_req, res, next) => {
    res.set({
      'Content-Security-Policy': "default-src 'self'; img-src 'self' data:; style-src 'self'; script-src 'self'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'",
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'same-origin',
      'X-Frame-Options': 'DENY',
    });
    next();
  });

  app.use('/static', express.static(PUBLIC_DIR, { maxAge: '1h' }));
  app.get('/health', (_req, res) => res.json({ status: 'ok' }));
  app.use(express.urlencoded({ extended: false, limit: '100kb' }));

  // Sessão + proteção CSRF (token num cookie HttpOnly repetido em cada formulário)
  app.use((req, res, next) => {
    const cookies = parseCookies(req.headers.cookie);
    req.csrf = cookies.csrf;
    if (!req.csrf || req.csrf.length < 20) {
      req.csrf = randomToken(24);
      res.append('Set-Cookie', serializeCookie('csrf', req.csrf, { secure: config.secureCookies, sameSite: 'Strict' }));
    }

    req.user = null;
    if (cookies.sid) {
      const row = repos.sessions.find(sha256(cookies.sid));
      if (row?.active) req.user = row;
    }

    if (req.method === 'POST' && !(req.body?._csrf && cookies.csrf && safeEqual(req.body._csrf, cookies.csrf))) {
      return res.status(403).send(page(req, 'Sessão expirada', views.messagePage({ title: 'Sessão expirada', message: 'Recarregue a página e tente de novo.' })));
    }
    next();
  });

  function page(req, title, body, extra = {}) {
    return views.layout({ appName, title, user: req.user, csrf: req.csrf, flash: req.query?.ok, body, ...extra }).toString();
  }

  const render = (title, view) => (req, res) => res.send(page(req, title, view(req)));
  const notFound = (req, res) =>
    res.status(404).send(page(req, 'Não encontrado', views.messagePage({ title: 'Não encontrado', message: 'Esta página não existe ou você não tem acesso a ela.' })));

  function requireUser(req, res, next) {
    if (!req.user) return res.redirect('/login');
    next();
  }

  function requireAdmin(req, res, next) {
    if (!req.user?.is_admin) return notFound(req, res);
    next();
  }

  async function startSession(res, userId) {
    const token = randomToken(32);
    repos.sessions.create(sha256(token), userId, now() + SESSION_DAYS * 86_400_000);
    res.append('Set-Cookie', serializeCookie('sid', token, { maxAgeSeconds: SESSION_DAYS * 86_400, secure: config.secureCookies }));
  }

  const signupAllowed = () => config.allowSignup || repos.users.count() === 0;

  // Carrega a conexão garantindo que pertence ao cliente logado (o admin acessa todas)
  function loadConnection(req, res, next) {
    const connection = repos.connections.byId(Number(req.params.id));
    if (!connection || (connection.user_id !== req.user.id && !req.user.is_admin)) return notFound(req, res);
    req.connection = connection;
    next();
  }

  function loadGroup(req, res, next) {
    const group = repos.groups.get(req.connection.id, req.params.jid);
    if (!group) return notFound(req, res);
    req.group = group;
    next();
  }

  // ---------- login, cadastro, sair ----------

  app.get('/login', (req, res) => {
    if (req.user) return res.redirect('/');
    if (repos.users.count() === 0) return res.redirect('/cadastro');
    res.send(page(req, 'Entrar', views.loginPage({ csrf: req.csrf, allowSignup: signupAllowed() })));
  });

  app.post('/login', async (req, res) => {
    const email = text(req.body.email, 200).toLowerCase();
    const key = `${req.ip}|${email}`;
    const failures = loginFailures.get(key) ?? 0;
    const fail = (error) =>
      res.status(401).send(page(req, 'Entrar', views.loginPage({ csrf: req.csrf, email, allowSignup: signupAllowed() }), { error }));

    if (failures >= 10) return fail('Muitas tentativas. Aguarde 15 minutos e tente de novo.');

    const user = repos.users.byEmail(email);
    const ok = await verifyPassword(String(req.body.password ?? ''), user?.password_hash ?? DUMMY_HASH);
    if (!user || !ok) {
      loginFailures.set(key, failures + 1);
      return fail('E-mail ou senha incorretos.');
    }
    if (!user.active) return fail('Sua conta está bloqueada. Fale com o suporte.');

    loginFailures.delete(key);
    await startSession(res, user.id);
    res.redirect('/');
  });

  app.get('/cadastro', (req, res) => {
    if (req.user) return res.redirect('/');
    if (!signupAllowed()) return res.redirect('/login');
    res.send(page(req, 'Criar conta', views.signupPage({ csrf: req.csrf, firstUser: repos.users.count() === 0 })));
  });

  app.post('/cadastro', async (req, res) => {
    if (!signupAllowed()) return res.redirect('/login');
    const values = { name: text(req.body.name, 80), email: text(req.body.email, 200).toLowerCase() };
    const password = String(req.body.password ?? '');
    const firstUser = repos.users.count() === 0;

    let error = null;
    if (!values.name) error = 'Informe seu nome.';
    else if (!EMAIL_RE.test(values.email)) error = 'E-mail inválido.';
    else if (password.length < 8) error = 'A senha precisa ter pelo menos 8 caracteres.';
    else if (repos.users.byEmail(values.email)) error = 'Já existe uma conta com esse e-mail.';
    if (error) return res.status(400).send(page(req, 'Criar conta', views.signupPage({ csrf: req.csrf, values, firstUser }), { error }));

    const userId = repos.users.create({
      ...values,
      passwordHash: await hashPassword(password),
      isAdmin: firstUser,
      maxConnections: firstUser ? 100 : config.defaultMaxConnections,
    });
    logger.info('nova conta criada', { userId, admin: firstUser });
    await startSession(res, userId);
    res.redirect('/');
  });

  app.post('/sair', (req, res) => {
    const sid = parseCookies(req.headers.cookie).sid;
    if (sid) repos.sessions.delete(sha256(sid));
    res.append('Set-Cookie', serializeCookie('sid', '', { maxAgeSeconds: 0, secure: config.secureCookies }));
    res.redirect('/login');
  });

  // ---------- painel do cliente ----------

  app.get('/', requireUser, (req, res) => {
    const connections = repos.connections.forUser(req.user.id).map((c) => ({ ...c, state: manager.state(c.id) }));
    const canCreate = connections.length < req.user.max_connections;
    res.send(page(req, 'Painel', views.dashboardPage({ csrf: req.csrf, user: req.user, connections, canCreate })));
  });

  app.post('/conexoes', requireUser, (req, res) => {
    if (repos.connections.countForUser(req.user.id) >= req.user.max_connections) return res.redirect('/');
    const id = repos.connections.create(req.user.id, text(req.body.name, 60) || 'Meu bot');
    res.redirect(`/conexoes/${id}`);
  });

  app.get('/conexoes/:id', requireUser, loadConnection, (req, res) => {
    const c = req.connection;
    res.send(
      page(
        req,
        c.name,
        views.connectionPage({
          csrf: req.csrf,
          connection: c,
          state: manager.state(c.id),
          groups: repos.groups.forConnection(c.id),
          postsCount: repos.posts.forConnection(c.id).length,
        }),
      ),
    );
  });

  // Consultado pelo navegador a cada 3s enquanto a página de conexão está aberta
  app.get('/conexoes/:id/status', requireUser, loadConnection, (req, res) => {
    res.set('Cache-Control', 'no-store').json(manager.state(req.connection.id));
  });

  app.post('/conexoes/:id/conectar', requireUser, loadConnection, async (req, res) => {
    await manager.start(req.connection.id);
    res.redirect(`/conexoes/${req.connection.id}`);
  });

  app.post('/conexoes/:id/parear', requireUser, loadConnection, async (req, res) => {
    const phone = String(req.body.phone ?? '').replace(/\D/g, '');
    if (phone.length < 10 || phone.length > 15) {
      return res.redirect(`/conexoes/${req.connection.id}`);
    }
    await manager.start(req.connection.id, { pairingPhone: phone });
    res.redirect(`/conexoes/${req.connection.id}`);
  });

  app.post('/conexoes/:id/desconectar', requireUser, loadConnection, async (req, res) => {
    await manager.logout(req.connection.id);
    res.redirect(`/conexoes/${req.connection.id}?ok=disconnected`);
  });

  app.post('/conexoes/:id/sincronizar', requireUser, loadConnection, async (req, res) => {
    try {
      await manager.syncGroups(req.connection.id);
      res.redirect(`/conexoes/${req.connection.id}?ok=synced`);
    } catch (err) {
      logger.warn('falha ao sincronizar grupos', { connectionId: req.connection.id, err });
      res.redirect(`/conexoes/${req.connection.id}`);
    }
  });

  app.post('/conexoes/:id/excluir', requireUser, loadConnection, async (req, res) => {
    await manager.remove(req.connection.id);
    repos.connections.delete(req.connection.id);
    res.redirect('/?ok=deleted');
  });

  // ---------- grupos ----------

  app.get('/conexoes/:id/grupos/:jid', requireUser, loadConnection, loadGroup, (req, res) => {
    const { connection, group } = req;
    res.send(
      page(
        req,
        group.subject,
        views.groupPage({
          csrf: req.csrf,
          connection,
          group,
          warnings: repos.warnings.summary(connection.id, group.jid),
          logs: repos.modLog.recent(connection.id, group.jid),
          timeZone: config.timezone,
        }),
      ),
    );
  });

  app.post('/conexoes/:id/grupos/:jid', requireUser, loadConnection, loadGroup, (req, res) => {
    repos.groups.saveSettings(req.connection.id, req.group.jid, parseGroupSettings(req.body));
    res.redirect(`/conexoes/${req.connection.id}/grupos/${encodeURIComponent(req.group.jid)}?ok=saved`);
  });

  app.post('/conexoes/:id/grupos/:jid/zerar', requireUser, loadConnection, loadGroup, (req, res) => {
    repos.warnings.clear(req.connection.id, req.group.jid, text(req.body.participant, 200));
    res.redirect(`/conexoes/${req.connection.id}/grupos/${encodeURIComponent(req.group.jid)}?ok=cleared`);
  });

  // ---------- postagens ----------

  const postsBase = (c) => `/conexoes/${c.id}/postagens`;
  const groupJidSet = (c) => new Set(repos.groups.forConnection(c.id).map((g) => g.jid));

  function renderPostForm(req, res, post, errors = [], status = 200) {
    res.status(status).send(
      page(
        req,
        post.id ? 'Editar postagem' : 'Nova postagem',
        views.postFormPage({
          csrf: req.csrf,
          connection: req.connection,
          post,
          groups: repos.groups.forConnection(req.connection.id),
          errors,
          timeZone: config.timezone,
        }),
      ),
    );
  }

  function loadPost(req, res, next) {
    const post = repos.posts.get(req.connection.id, Number(req.params.pid));
    if (!post) return notFound(req, res);
    req.post = post;
    next();
  }

  app.get('/conexoes/:id/postagens', requireUser, loadConnection, (req, res) => {
    res.send(
      page(
        req,
        'Postagens',
        views.postsPage({
          csrf: req.csrf,
          connection: req.connection,
          posts: repos.posts.forConnection(req.connection.id),
          timeZone: config.timezone,
          online: manager.state(req.connection.id).status === 'open',
        }),
      ),
    );
  });

  app.get('/conexoes/:id/postagens/nova', requireUser, loadConnection, (req, res) => {
    renderPostForm(req, res, {
      title: '',
      kind: 'text',
      body: '',
      group_jids: [],
      schedule_type: 'manual',
      run_at: null,
      weekdays: [1, 2, 3, 4, 5],
      time_of_day: '09:00',
      active: 1,
    });
  });

  app.post('/conexoes/:id/postagens', requireUser, loadConnection, (req, res) => {
    const { post, errors } = parsePostForm(req.body, { groupJids: groupJidSet(req.connection), timeZone: config.timezone });
    if (errors.length) return renderPostForm(req, res, formToRow(post), errors, 400);
    const id = repos.posts.create(req.connection.id, post);
    res.redirect(`${postsBase(req.connection)}/${id}?ok=created`);
  });

  app.get('/conexoes/:id/postagens/:pid', requireUser, loadConnection, loadPost, (req, res) => {
    renderPostForm(req, res, req.post);
  });

  app.post('/conexoes/:id/postagens/:pid', requireUser, loadConnection, loadPost, (req, res) => {
    const { post, errors } = parsePostForm(req.body, { groupJids: groupJidSet(req.connection), timeZone: config.timezone });
    if (errors.length) return renderPostForm(req, res, formToRow(post, req.post.id), errors, 400);
    repos.posts.update(req.post.id, post);
    res.redirect(`${postsBase(req.connection)}/${req.post.id}?ok=saved`);
  });

  app.post('/conexoes/:id/postagens/:pid/enviar', requireUser, loadConnection, loadPost, async (req, res) => {
    try {
      await scheduler.sendNow(req.post);
      res.redirect(`${postsBase(req.connection)}?ok=sent`);
    } catch {
      res.redirect(postsBase(req.connection)); // o erro fica registrado na postagem
    }
  });

  app.post('/conexoes/:id/postagens/:pid/excluir', requireUser, loadConnection, loadPost, (req, res) => {
    repos.posts.delete(req.connection.id, req.post.id);
    res.redirect(`${postsBase(req.connection)}?ok=deleted`);
  });

  // ---------- administração ----------

  app.get('/admin', requireUser, requireAdmin, render('Clientes', (req) => views.adminPage({ csrf: req.csrf, users: repos.users.list(), allowSignup: config.allowSignup })));

  app.post('/admin/usuarios', requireUser, requireAdmin, async (req, res) => {
    const name = text(req.body.name, 80);
    const email = text(req.body.email, 200).toLowerCase();
    const password = String(req.body.password ?? '');
    let error = null;
    if (!name || !EMAIL_RE.test(email)) error = 'Informe nome e e-mail válidos.';
    else if (password.length < 8) error = 'A senha inicial precisa ter pelo menos 8 caracteres.';
    else if (repos.users.byEmail(email)) error = 'Já existe uma conta com esse e-mail.';
    if (error) {
      return res.status(400).send(page(req, 'Clientes', views.adminPage({ csrf: req.csrf, users: repos.users.list(), allowSignup: config.allowSignup }), { error }));
    }
    repos.users.create({ name, email, passwordHash: await hashPassword(password), maxConnections: int(req.body.maxConnections, 0, 100, 1) });
    res.redirect('/admin?ok=created');
  });

  app.post('/admin/usuarios/:uid', requireUser, requireAdmin, async (req, res) => {
    const user = repos.users.byId(Number(req.params.uid));
    if (!user) return notFound(req, res);
    const active = user.is_admin ? true : req.body.active === 'on';
    repos.users.update(user.id, { active, maxConnections: int(req.body.maxConnections, 0, 100, user.max_connections) });

    // Bloquear desliga os bots do cliente e encerra as sessões dele; desbloquear religa
    const connections = repos.connections.forUser(user.id);
    if (!active && user.active) {
      repos.sessions.deleteForUser(user.id);
      await Promise.all(connections.map((c) => manager.stop(c.id)));
    } else if (active && !user.active) {
      const paired = new Set(repos.connections.paired().map((c) => c.id));
      await Promise.all(connections.filter((c) => paired.has(c.id)).map((c) => manager.start(c.id)));
    }
    res.redirect('/admin?ok=updated');
  });

  app.use(notFound);

  app.use((err, req, res, _next) => {
    logger.error('erro no painel', { path: req.path, err });
    const status = err.status ?? err.statusCode ?? 500;
    res
      .status(status)
      .send(page(req, 'Erro', views.messagePage({ title: 'Algo deu errado', message: 'Tente de novo em instantes.' })));
  });

  return app;
}

