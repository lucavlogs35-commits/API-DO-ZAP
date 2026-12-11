// Configuração padrão de cada grupo. Um grupo novo começa DESLIGADO: o cliente liga pelo painel.
export const DEFAULT_GROUP_SETTINGS = Object.freeze({
  enabled: false,
  antiLink: 'all', // off | whatsapp | all
  allowedDomains: [], // ex.: ["youtube.com", "instagram.com"]
  antiProfanity: true,
  useDefaultWords: true,
  customWords: [],
  ignoreAdmins: true, // administradores do grupo podem mandar link/palavrão
  maxWarnings: 3,
  removeOnMaxWarnings: true,
  warningMessage: '⚠️ {usuario}, advertência {n}/{max}: {motivo}.',
  removeMessage: '🚫 {usuario} atingiu {max} advertências e foi removido(a) do grupo.',
});

export const ANTI_LINK_MODES = ['off', 'whatsapp', 'all'];

export function mergeSettings(stored) {
  return { ...DEFAULT_GROUP_SETTINGS, ...(stored ?? {}) };
}
