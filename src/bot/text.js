// Normaliza texto para comparação: sem acentos, minúsculo, sem pontuação, espaços simples.
// "Olá!! Qual o HORÁRIO?" -> "ola qual o horario"
export function normalize(text) {
  return String(text ?? '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

// Verifica se a frase aparece como palavras inteiras ("oi" casa com "oi tudo bem", mas não com "biscoito").
export function containsPhrase(normalizedText, normalizedPhrase) {
  if (!normalizedPhrase) return false;
  return ` ${normalizedText} `.includes(` ${normalizedPhrase} `);
}
