import { ANTI_LINK_MODES } from '../moderation/settings.js';
import { POLL_MAX_OPTIONS, POST_KINDS, previewPost, tableWidth } from '../posts/format.js';
import { WEEKDAYS, describeSchedule, epochToLocalInput, formatDateTime } from '../posts/schedule.js';
import { html } from './html.js';

// ---------- utilitários de exibição ----------

export const STATUS = {
  disconnected: ['Desconectado', 'off'],
  connecting: ['Conectando…', 'wait'],
  qr: ['Aguardando você conectar', 'wait'],
  open: ['Conectado', 'on'],
  reconnecting: ['Reconectando…', 'wait'],
  qr_expired: ['O código expirou', 'off'],
  logged_out: ['Desconectado pelo celular', 'off'],
  conflict: ['Aberto em outro servidor', 'err'],
  banned: ['Recusado pelo WhatsApp', 'err'],
};

const statusBadge = (status) => {
  const [label, tone] = STATUS[status] ?? STATUS.disconnected;
  return html`<span class="badge ${tone}">${label}</span>`;
};

export function formatPhone(phone) {
  const d = String(phone ?? '').replace(/\D/g, '');
  if (!d) return '';
  if (d.startsWith('55') && (d.length === 12 || d.length === 13)) {
    const local = d.slice(4);
    return `+55 ${d.slice(2, 4)} ${local.slice(0, -4)}-${local.slice(-4)}`;
  }
  return `+${d}`;
}

// Membros com LID (identificador anônimo do WhatsApp) não têm número visível
export function participantLabel(jid) {
  const [user, server] = String(jid).split('@');
  if (server === 'lid') return `Membro anônimo (…${user.slice(-4)})`;
  return formatPhone(user.split(':')[0]);
}

const groupPath = (connectionId, jid) => `/conexoes/${connectionId}/grupos/${encodeURIComponent(jid)}`;
const csrfField = (csrf) => html`<input type="hidden" name="_csrf" value="${csrf}">`;
const checked = (on) => (on ? html` checked` : '');
const selected = (on) => (on ? html` selected` : '');

const FLASH = {
  saved: 'Configurações salvas.',
  created: 'Criado com sucesso.',
  deleted: 'Excluído.',
  sent: 'Postagem enviada.',
  synced: 'Lista de grupos atualizada.',
  cleared: 'Advertências zeradas.',
  disconnected: 'WhatsApp desconectado.',
  updated: 'Cliente atualizado.',
};

// ---------- layout ----------

export function layout({ appName, title, user, csrf, flash, error, body }) {
  return html`<!doctype html>
<html lang="pt-BR">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta name="robots" content="noindex">
  <title>${title} · ${appName}</title>
  <link rel="stylesheet" href="/static/style.css">
  <script src="/static/app.js" defer></script>
</head>
<body>
  <header class="top">
    <a href="/" class="brand">🤖 ${appName}</a>
    ${user
      ? html`<nav>
          ${user.is_admin ? html`<a href="/admin">Clientes</a>` : ''}
          <form method="post" action="/sair">${csrfField(csrf)}<button class="link">Sair</button></form>
        </nav>`
      : ''}
  </header>
  <main>
    ${FLASH[flash] ? html`<p class="flash ok">${FLASH[flash]}</p>` : ''}
    ${error ? html`<p class="flash err">${error}</p>` : ''}
    ${body}
  </main>
</body>
</html>`;
}

// ---------- login e cadastro ----------

export function loginPage({ csrf, email = '', allowSignup }) {
  return html`
  <section class="card narrow">
    <h1>Entrar</h1>
    <form method="post" action="/login" class="stack">
      ${csrfField(csrf)}
      <label>E-mail <input type="email" name="email" value="${email}" required autocomplete="email"></label>
      <label>Senha <input type="password" name="password" required autocomplete="current-password"></label>
      <button class="primary">Entrar</button>
    </form>
    ${allowSignup ? html`<p class="muted">Ainda não tem conta? <a href="/cadastro">Cadastre-se</a></p>` : ''}
  </section>`;
}

export function signupPage({ csrf, values = {}, firstUser }) {
  return html`
  <section class="card narrow">
    <h1>Criar conta</h1>
    ${firstUser ? html`<p class="muted">Esta é a primeira conta: ela será a <b>administradora</b> do sistema.</p>` : ''}
    <form method="post" action="/cadastro" class="stack">
      ${csrfField(csrf)}
      <label>Nome <input name="name" value="${values.name ?? ''}" required maxlength="80" autocomplete="name"></label>
      <label>E-mail <input type="email" name="email" value="${values.email ?? ''}" required autocomplete="email"></label>
      <label>Senha (mínimo 8 caracteres) <input type="password" name="password" required minlength="8" autocomplete="new-password"></label>
      <button class="primary">Criar conta</button>
    </form>
    <p class="muted">Já tem conta? <a href="/login">Entrar</a></p>
  </section>`;
}

// ---------- painel ----------

export function dashboardPage({ csrf, user, connections, canCreate }) {
  return html`
  <h1>Olá, ${user.name.split(' ')[0]}!</h1>
  <section class="card">
    <h2>Seus números de WhatsApp</h2>
    ${connections.length === 0
      ? html`<p class="muted">Nenhum número conectado ainda. Crie uma conexão abaixo para começar.</p>`
      : html`<ul class="list">
          ${connections.map(
            (c) => html`<li>
              <a href="/conexoes/${c.id}" class="row">
                <span><b>${c.name}</b><br><small class="muted">${c.phone ? formatPhone(c.phone) : 'sem número'}</small></span>
                ${statusBadge(c.state.status)}
              </a>
            </li>`,
          )}
        </ul>`}
    ${canCreate
      ? html`<form method="post" action="/conexoes" class="inline">
          ${csrfField(csrf)}
          <input name="name" placeholder="Nome (ex.: Bot da loja)" required maxlength="60">
          <button class="primary">+ Nova conexão</button>
        </form>`
      : html`<p class="muted">Você atingiu o limite de ${user.max_connections} número(s) do seu plano.</p>`}
  </section>
  <section class="card tips">
    <h2>Como funciona</h2>
    <ol>
      <li>Crie uma conexão e conecte um número de WhatsApp <b>dedicado ao bot</b> (não use seu número pessoal).</li>
      <li>Adicione esse número nos seus grupos e torne-o <b>administrador</b>.</li>
      <li>Aqui no painel, ligue a moderação de cada grupo e escolha as regras.</li>
      <li>Em <b>Postagens</b>, agende textos, listas, tabelas e enquetes.</li>
    </ol>
  </section>`;
}

function connectBlock({ csrf, connection, state }) {
  const id = connection.id;
  const pairingForm = html`
    <form method="post" action="/conexoes/${id}/parear" class="stack">
      ${csrfField(csrf)}
      <label>Número do bot com DDI e DDD
        <input name="phone" inputmode="tel" placeholder="55 11 98765-4321" required>
      </label>
      <button class="primary">Gerar código de conexão</button>
    </form>`;

  if (state.pairingCode) {
    return html`
      <p>No celular do bot, abra o WhatsApp e vá em <b>Configurações → Aparelhos conectados → Conectar aparelho → Conectar com número de telefone</b>. Digite o código:</p>
      <p class="code">${state.pairingCode}</p>
      <p class="muted">O código vale por pouco tempo. Esta página atualiza sozinha quando conectar.</p>`;
  }

  return html`
    <div class="split">
      <div>
        <h3>📱 Pelo celular (recomendado)</h3>
        <p class="muted">Gera um código de 8 dígitos para digitar no WhatsApp do bot. Não precisa de outra tela.</p>
        ${pairingForm}
      </div>
      <div>
        <h3>💻 Por QR code</h3>
        ${state.qr
          ? html`<img data-qr src="${state.qr}" alt="QR code para conectar" class="qr">
              <p class="muted">WhatsApp do bot → Aparelhos conectados → Conectar aparelho → aponte para o código.</p>`
          : html`<form method="post" action="/conexoes/${id}/conectar">${csrfField(csrf)}<button>Mostrar QR code</button></form>`}
      </div>
    </div>`;
}

export function connectionPage({ csrf, connection, state, groups, postsCount }) {
  const id = connection.id;
  const present = groups.filter((g) => g.present);
  return html`
  <p><a href="/">← Voltar</a></p>
  <h1>${connection.name}</h1>

  <section class="card" data-status-url="/conexoes/${id}/status" data-status="${state.status}" data-pairing="${state.pairingCode ?? ''}">
    <div class="row"><h2>Conexão</h2>${statusBadge(state.status)}</div>
    ${state.lastError ? html`<p class="flash err">${state.lastError}</p>` : ''}
    ${state.status === 'open'
      ? html`<p>Conectado como <b>${formatPhone(connection.phone)}</b>.</p>
          <div class="actions">
            <form method="post" action="/conexoes/${id}/sincronizar">${csrfField(csrf)}<button>Atualizar grupos</button></form>
            <form method="post" action="/conexoes/${id}/desconectar" data-confirm="Desconectar este número? Será preciso conectar de novo.">${csrfField(csrf)}<button class="danger">Desconectar</button></form>
          </div>`
      : ['connecting', 'reconnecting'].includes(state.status)
        ? html`<p class="muted">Aguarde alguns segundos…</p>`
        : connectBlock({ csrf, connection, state })}
  </section>

  <section class="card">
    <div class="row"><h2>Grupos (${present.length})</h2><a class="button" href="/conexoes/${id}/postagens">📢 Postagens (${postsCount})</a></div>
    ${present.length === 0
      ? html`<p class="muted">Nenhum grupo encontrado. Adicione o número do bot em um grupo e toque em <b>Atualizar grupos</b>.</p>`
      : html`<ul class="list">
          ${present.map(
            (g) => html`<li>
              <a href="${groupPath(id, g.jid)}" class="row">
                <span><b>${g.subject || 'Grupo sem nome'}</b><br>
                  <small class="muted">${g.size} membros · ${g.bot_is_admin ? '✅ bot é admin' : '⚠️ bot não é admin'}</small></span>
                <span class="badge ${g.settings.enabled ? 'on' : 'off'}">${g.settings.enabled ? 'Moderando' : 'Desligado'}</span>
              </a>
            </li>`,
          )}
        </ul>`}
  </section>

  <section class="card">
    <h2>Zona de perigo</h2>
    <form method="post" action="/conexoes/${id}/excluir" data-confirm="Excluir esta conexão, as configurações dos grupos e as postagens? Não dá para desfazer.">
      ${csrfField(csrf)}<button class="danger">Excluir conexão</button>
    </form>
  </section>`;
}

// ---------- configuração do grupo ----------

const ANTI_LINK_LABELS = {
  off: 'Permitir links',
  whatsapp: 'Bloquear só links do WhatsApp (convites de grupo, canais, wa.me)',
  all: 'Bloquear todos os links',
};

export function groupPage({ csrf, connection, group, warnings, logs, timeZone }) {
  const s = group.settings;
  const base = groupPath(connection.id, group.jid);
  return html`
  <p><a href="/conexoes/${connection.id}">← ${connection.name}</a></p>
  <h1>${group.subject || 'Grupo sem nome'}</h1>
  ${group.bot_is_admin
    ? ''
    : html`<p class="flash err">O bot não é administrador deste grupo. Sem isso ele não consegue apagar mensagens nem remover pessoas. Torne o número do bot admin e toque em <b>Atualizar grupos</b>.</p>`}

  <form method="post" action="${base}" class="card stack">
    ${csrfField(csrf)}
    <label class="switch"><input type="checkbox" name="enabled"${checked(s.enabled)}> <b>Moderação ligada neste grupo</b></label>

    <h2>Links</h2>
    <label>Regra
      <select name="antiLink">
        ${ANTI_LINK_MODES.map((m) => html`<option value="${m}"${selected(s.antiLink === m)}>${ANTI_LINK_LABELS[m]}</option>`)}
      </select>
    </label>
    <label>Sites liberados (um por linha)
      <textarea name="allowedDomains" rows="3" placeholder="youtube.com&#10;instagram.com">${s.allowedDomains.join('\n')}</textarea>
    </label>

    <h2>Palavrões</h2>
    <label class="switch"><input type="checkbox" name="antiProfanity"${checked(s.antiProfanity)}> Bloquear palavrões</label>
    <label class="switch"><input type="checkbox" name="useDefaultWords"${checked(s.useDefaultWords)}> Usar a lista padrão (cerca de 50 palavrões comuns)</label>
    <label>Palavras extras proibidas (uma por linha)
      <textarea name="customWords" rows="3" placeholder="palavra1&#10;palavra2">${s.customWords.join('\n')}</textarea>
    </label>

    <h2>Advertências</h2>
    <label>Advertências até a punição <input type="number" name="maxWarnings" min="1" max="10" value="${s.maxWarnings}"></label>
    <label class="switch"><input type="checkbox" name="removeOnMaxWarnings"${checked(s.removeOnMaxWarnings)}> Remover do grupo ao atingir o limite</label>
    <label class="switch"><input type="checkbox" name="ignoreAdmins"${checked(s.ignoreAdmins)}> Administradores do grupo não são moderados</label>
    <label>Mensagem de advertência
      <textarea name="warningMessage" rows="2" maxlength="500">${s.warningMessage}</textarea>
    </label>
    <label>Mensagem de remoção
      <textarea name="removeMessage" rows="3" maxlength="500">${s.removeMessage}</textarea>
    </label>
    <p class="muted">Use {usuario} (marca a pessoa), {n} (nº da advertência), {max} (limite) e {motivo}.</p>

    <button class="primary">Salvar</button>
  </form>

  <section class="card">
    <h2>Advertências ativas</h2>
    ${warnings.length === 0
      ? html`<p class="muted">Ninguém advertido.</p>`
      : html`<ul class="list">
          ${warnings.map(
            (w) => html`<li class="row">
              <span>${participantLabel(w.participant)}<br><small class="muted">${w.total} advertência(s) · última em ${formatDateTime(w.last_at, timeZone)}</small></span>
              <form method="post" action="${base}/zerar">
                ${csrfField(csrf)}<input type="hidden" name="participant" value="${w.participant}">
                <button>Zerar</button>
              </form>
            </li>`,
          )}
        </ul>`}
  </section>

  <section class="card">
    <h2>Histórico recente</h2>
    ${logs.length === 0
      ? html`<p class="muted">Nada por aqui ainda.</p>`
      : html`<ul class="log">
          ${logs.map(
            (l) => html`<li><small class="muted">${formatDateTime(l.created_at, timeZone)}</small>
              ${{ deleted: '🗑️ Apagou mensagem de', warned: '⚠️ Advertiu', removed: '🚫 Removeu' }[l.action] ?? l.action}
              <b>${participantLabel(l.participant)}</b> — ${l.reason}
              ${l.excerpt ? html`<br><q>${l.excerpt}</q>` : ''}</li>`,
          )}
        </ul>`}
  </section>`;
}

// ---------- postagens ----------

export function postsPage({ csrf, connection, posts, timeZone, online }) {
  const id = connection.id;
  return html`
  <p><a href="/conexoes/${id}">← ${connection.name}</a></p>
  <div class="row"><h1>Postagens</h1><a class="button primary" href="/conexoes/${id}/postagens/nova">+ Nova</a></div>
  ${online ? '' : html`<p class="flash err">O WhatsApp desta conexão está desconectado: as postagens ficam esperando até reconectar.</p>`}
  ${posts.length === 0
    ? html`<p class="card muted">Nenhuma postagem. Crie textos, listas, tabelas ou enquetes para enviar nos grupos, na hora ou agendadas.</p>`
    : posts.map(
        (p) => html`<section class="card">
          <div class="row"><h2>${p.title}</h2><span class="badge ${p.active ? 'on' : 'off'}">${p.active ? 'Ativa' : 'Pausada'}</span></div>
          <p class="muted">${POST_KINDS[p.kind]} · ${p.group_jids.length} grupo(s) · ${describeSchedule(p, timeZone)}</p>
          ${p.last_run_at ? html`<p class="muted">Último envio: ${formatDateTime(p.last_run_at, timeZone)}</p>` : ''}
          ${p.last_error ? html`<p class="flash err">${p.last_error}</p>` : ''}
          <div class="actions">
            <a class="button" href="/conexoes/${id}/postagens/${p.id}">Editar</a>
            <form method="post" action="/conexoes/${id}/postagens/${p.id}/enviar" data-confirm="Enviar agora para ${p.group_jids.length} grupo(s)?">${csrfField(csrf)}<button>Enviar agora</button></form>
            <form method="post" action="/conexoes/${id}/postagens/${p.id}/excluir" data-confirm="Excluir esta postagem?">${csrfField(csrf)}<button class="danger">Excluir</button></form>
          </div>
        </section>`,
      )}`;
}

const KIND_HINTS = {
  text: 'Escreva o texto como ele vai aparecer. Formatação do WhatsApp: *negrito*, _itálico_, ~riscado~.',
  list: 'Um item por linha. O título vai em negrito no topo e os itens saem numerados.',
  table: 'Uma linha por linha da tabela, colunas separadas por ponto e vírgula. A primeira linha é o cabeçalho. Ex.:\nNome; Pontos\nAna; 30\nBruno; 25',
  poll: `O título vira a pergunta. Uma opção por linha (de 2 a ${POLL_MAX_OPTIONS}).`,
};

export function postFormPage({ csrf, connection, post, groups, errors = [], timeZone }) {
  const id = connection.id;
  const action = post.id ? `/conexoes/${id}/postagens/${post.id}` : `/conexoes/${id}/postagens`;
  const preview = post.id && errors.length === 0 ? previewPost(post) : null;
  const wide = post.kind === 'table' && tableWidth(post.body) > 32;
  const available = groups.filter((g) => g.present || post.group_jids.includes(g.jid));

  return html`
  <p><a href="/conexoes/${id}/postagens">← Postagens</a></p>
  <h1>${post.id ? 'Editar postagem' : 'Nova postagem'}</h1>
  ${errors.length ? html`<div class="flash err"><ul>${errors.map((e) => html`<li>${e}</li>`)}</ul></div>` : ''}

  <form method="post" action="${action}" class="card stack" data-post-form>
    ${csrfField(csrf)}
    <label>Tipo
      <select name="kind">
        ${Object.entries(POST_KINDS).map(([k, label]) => html`<option value="${k}"${selected(post.kind === k)}>${label}</option>`)}
      </select>
    </label>
    <label>Título <input name="title" value="${post.title}" required maxlength="100"></label>
    <label>Conteúdo
      <textarea name="body" rows="8" maxlength="4000">${post.body}</textarea>
    </label>
    ${Object.entries(KIND_HINTS).map(([k, hint]) => html`<p class="muted hint" data-kind-hint="${k}">${hint}</p>`)}

    <fieldset>
      <legend>Enviar nos grupos</legend>
      ${available.length === 0
        ? html`<p class="muted">Nenhum grupo disponível. Conecte o WhatsApp e atualize os grupos.</p>`
        : html`<label class="switch"><input type="checkbox" data-check-all> <i>Marcar todos</i></label>
            ${available.map(
              (g) => html`<label class="switch"><input type="checkbox" name="groups" value="${g.jid}"${checked(post.group_jids.includes(g.jid))}> ${g.subject || g.jid}</label>`,
            )}`}
    </fieldset>

    <fieldset>
      <legend>Quando</legend>
      <label class="switch"><input type="radio" name="scheduleType" value="manual"${checked(post.schedule_type === 'manual')}> Só quando eu tocar em "Enviar agora"</label>
      <label class="switch"><input type="radio" name="scheduleType" value="once"${checked(post.schedule_type === 'once')}> Uma vez, em data e hora marcadas</label>
      <label class="switch"><input type="radio" name="scheduleType" value="weekly"${checked(post.schedule_type === 'weekly')}> Toda semana, nos dias escolhidos</label>

      <div data-schedule="once">
        <label>Data e hora <input type="datetime-local" name="runAt" value="${epochToLocalInput(post.run_at, timeZone)}"></label>
      </div>
      <div data-schedule="weekly">
        <div class="days">
          ${WEEKDAYS.map((d, i) => html`<label><input type="checkbox" name="weekdays" value="${i}"${checked(post.weekdays.includes(i))}> ${d}</label>`)}
        </div>
        <label>Horário <input type="time" name="timeOfDay" value="${post.time_of_day ?? '09:00'}"></label>
      </div>
      <p class="muted">Horário de ${timeZone === 'America/Sao_Paulo' ? 'Brasília' : timeZone}.</p>
    </fieldset>

    <label class="switch"><input type="checkbox" name="active"${checked(post.active)}> Postagem ativa</label>
    <button class="primary">Salvar</button>
  </form>

  ${preview
    ? html`<section class="card">
        <h2>Prévia</h2>
        <p class="muted">É assim que a mensagem sai; no WhatsApp os asteriscos viram negrito e as crases deixam a tabela alinhada.</p>
        ${wide ? html`<p class="flash err">Esta tabela é larga e pode quebrar linha na tela do celular. Tente colunas mais curtas.</p>` : ''}
        <pre class="preview">${preview}</pre>
      </section>`
    : ''}`;
}

// ---------- administração (dono do sistema) ----------

export function adminPage({ csrf, users, allowSignup }) {
  return html`
  <h1>Clientes</h1>
  <p class="muted">Cadastro aberto ao público: <b>${allowSignup ? 'sim' : 'não'}</b> (variável ALLOW_SIGNUP).</p>
  ${users.map(
    (u) => html`<section class="card">
      <div class="row"><h2>${u.name}${u.is_admin ? ' (admin)' : ''}</h2><span class="badge ${u.active ? 'on' : 'err'}">${u.active ? 'Ativo' : 'Bloqueado'}</span></div>
      <p class="muted">${u.email} · ${u.connection_count} conexão(ões)</p>
      <form method="post" action="/admin/usuarios/${u.id}" class="inline">
        ${csrfField(csrf)}
        <label>Limite de números <input type="number" name="maxConnections" min="0" max="100" value="${u.max_connections}"></label>
        <label class="switch"><input type="checkbox" name="active"${checked(u.active)}${u.is_admin ? html` disabled` : ''}> Ativo</label>
        ${u.is_admin ? html`<input type="hidden" name="active" value="on">` : ''}
        <button>Salvar</button>
      </form>
    </section>`,
  )}
  <section class="card">
    <h2>Cadastrar cliente</h2>
    <form method="post" action="/admin/usuarios" class="stack">
      ${csrfField(csrf)}
      <label>Nome <input name="name" required maxlength="80"></label>
      <label>E-mail <input type="email" name="email" required></label>
      <label>Senha inicial (mínimo 8) <input name="password" required minlength="8"></label>
      <label>Limite de números <input type="number" name="maxConnections" min="0" max="100" value="1"></label>
      <button class="primary">Cadastrar</button>
    </form>
  </section>`;
}

export function messagePage({ title, message }) {
  return html`<section class="card narrow"><h1>${title}</h1><p>${message}</p><p><a href="/">Voltar ao início</a></p></section>`;
}
