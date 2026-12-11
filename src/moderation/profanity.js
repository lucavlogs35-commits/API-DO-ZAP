// Filtro de palavrões em português, resistente às burlas mais comuns:
// acentos (pôrra), maiúsculas, letras repetidas (porraaaa), números no lugar de letras (p0rr4),
// pontuação no meio (p.o.r.r.a) e letras separadas por espaço (p o r r a).
// Compara PALAVRAS INTEIRAS: "computador" não é bloqueado por conter "puta".

export const DEFAULT_WORDS = [
  'arrombado', 'arrombada', 'babaca', 'bct', 'boceta', 'buceta', 'bosta', 'cacete', 'caralho', 'caralha', 'corno',
  'crl', 'cu', 'cuzao', 'cuzona', 'desgracado', 'desgracada', 'fdp', 'filho da puta', 'filha da puta', 'foda', 'foda se',
  'fodase', 'foder', 'fodido', 'fodida', 'kct', 'krl', 'merda', 'otario', 'otaria', 'pau no cu', 'piroca', 'pnc',
  'porra', 'pqp', 'puta', 'puto', 'putaria', 'tnc', 'vadia', 'vagabundo', 'vagabunda', 'viado', 'vsf', 'vtnc', 'xereca', 'xoxota',
];

const LEET = { 0: 'o', 1: 'i', 3: 'e', 4: 'a', 5: 's', 7: 't', '@': 'a', $: 's' };

export function normalizeForMatch(text) {
  return String(text ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[013457@$]/g, (c) => LEET[c])
    .replace(/\b([a-z])[.*_-](?=[a-z]\b)/g, '$1') // p.o.r.r.a -> porra (só entre letras soltas)
    .replace(/[^a-z\s]/g, ' ')
    .replace(/(.)\1+/g, '$1') // porraaaa -> pora (as palavras da lista passam pela mesma regra)
    .replace(/\s+/g, ' ')
    .trim();
}

// "p o r r a" -> "porra": junta sequências de 3+ letras soltas
function joinSpacedLetters(normalized) {
  return normalized.replace(/\b(?:[a-z] ){2,}[a-z]\b/g, (m) => m.replace(/ /g, '').replace(/(.)\1+/g, '$1'));
}

export function buildWordList({ useDefaultWords = true, customWords = [] } = {}) {
  const words = [...(useDefaultWords ? DEFAULT_WORDS : []), ...customWords];
  return [...new Set(words.map(normalizeForMatch).filter(Boolean))];
}

export function findProfanity(text, words) {
  const normalized = normalizeForMatch(text);
  if (!normalized) return null;
  const variants = [...new Set([normalized, joinSpacedLetters(normalized)])].map((v) => ` ${v} `);

  for (const word of words) {
    // aceita plural simples: "porras", "merdas"
    const forms = word.includes(' ') ? [word] : [word, `${word}s`];
    if (variants.some((v) => forms.some((f) => v.includes(` ${f} `)))) return word;
  }
  return null;
}

export function checkProfanity(text, settings = {}) {
  if (!settings.antiProfanity) return null;
  const found = findProfanity(text, buildWordList(settings));
  return found ? { type: 'profanity', reason: 'palavrões não são permitidos neste grupo', detail: found } : null;
}
