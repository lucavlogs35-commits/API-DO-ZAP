// Transforma o conteúdo digitado no painel na mensagem que vai para o WhatsApp.
//  - text:  enviado como está
//  - list:  título em negrito + uma linha por item, numerada
//  - table: título + tabela alinhada em fonte monoespaçada (colunas separadas por ; | ou TAB)
//  - poll:  enquete nativa do WhatsApp; título = pergunta, uma opção por linha

export const POST_KINDS = { text: 'Texto', list: 'Lista', table: 'Tabela', poll: 'Enquete' };
export const POLL_MAX_OPTIONS = 12;

const lines = (body) =>
  String(body ?? '')
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

const width = (s) => [...s].length;
const pad = (s, n) => s + ' '.repeat(Math.max(0, n - width(s)));

export function parseTable(body) {
  return lines(body)
    .filter((l) => !/^\|?[\s:|-]+\|?$/.test(l) || !l.includes('-')) // ignora a linha "|---|---|" do formato markdown
    .map((l) => l.replace(/^\||\|$/g, '').split(/\s*(?:;|\||\t)\s*/).map((c) => c.trim()));
}

export function renderTable(rows) {
  if (rows.length === 0) return '';
  const cols = Math.max(...rows.map((r) => r.length));
  const filled = rows.map((r) => Array.from({ length: cols }, (_, i) => r[i] ?? ''));
  const widths = Array.from({ length: cols }, (_, i) => Math.max(...filled.map((r) => width(r[i]))));
  const line = (r) => r.map((c, i) => pad(c, widths[i])).join(' | ').trimEnd();
  const separator = widths.map((w) => '-'.repeat(w)).join('-+-');
  const [header, ...body] = filled;
  return [line(header), separator, ...body.map(line)].join('\n');
}

// Largura da tabela: acima de ~32 caracteres ela quebra linha na tela de muitos celulares
export function tableWidth(body) {
  const rendered = renderTable(parseTable(body));
  return Math.max(0, ...rendered.split('\n').map(width));
}

export function validatePost({ kind, title, body }) {
  const errors = [];
  if (!POST_KINDS[kind]) errors.push('Tipo de postagem inválido.');
  if (!title?.trim()) errors.push('Dê um título para a postagem.');
  const items = lines(body);
  if (kind === 'poll') {
    if (items.length < 2) errors.push('A enquete precisa de pelo menos 2 opções (uma por linha).');
    if (items.length > POLL_MAX_OPTIONS) errors.push(`A enquete aceita no máximo ${POLL_MAX_OPTIONS} opções.`);
    if (new Set(items).size !== items.length) errors.push('A enquete não pode ter opções repetidas.');
  } else if (items.length === 0) {
    errors.push('Escreva o conteúdo da postagem.');
  }
  if (kind === 'table' && parseTable(body).length < 2) errors.push('A tabela precisa de um cabeçalho e pelo menos uma linha.');
  return errors;
}

// Devolve o conteúdo no formato do sendMessage da Baileys
export function renderPost({ kind, title, body }) {
  switch (kind) {
    case 'list':
      return { text: `*${title.trim()}*\n\n${lines(body).map((item, i) => `${i + 1}. ${item}`).join('\n')}` };
    case 'table':
      return { text: `*${title.trim()}*\n\`\`\`\n${renderTable(parseTable(body))}\n\`\`\`` };
    case 'poll':
      return { poll: { name: title.trim(), values: lines(body).slice(0, POLL_MAX_OPTIONS), selectableCount: 1 } };
    default:
      return { text: String(body).trim() };
  }
}

// Texto para pré-visualização no painel
export function previewPost(post) {
  const content = renderPost(post);
  if (content.poll) return `📊 ${content.poll.name}\n${content.poll.values.map((v) => `◯ ${v}`).join('\n')}`;
  return content.text;
}
