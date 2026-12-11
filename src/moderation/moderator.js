import { checkLinks } from './links.js';
import { checkProfanity } from './profanity.js';

// Verifica uma mensagem contra as regras do grupo. Link tem prioridade sobre palavrão.
export function findViolation(text, settings) {
  if (!text) return null;
  return checkLinks(text, settings) ?? checkProfanity(text, settings);
}

export function renderTemplate(template, values) {
  return template.replace(/\{(usuario|n|max|motivo)\}/g, (_, key) => String(values[key] ?? ''));
}

// Aplica a moderação numa mensagem de grupo.
// `ctx` isola o WhatsApp (facilita testar): { connectionId, groupJid, participant, mention, text,
//   senderIsAdmin, botIsAdmin, deleteMessage(), sendText(text, mentions), removeParticipant() }
export function createModerator({ repos, logger }) {
  async function handle(ctx, settings) {
    if (!settings.enabled) return { action: 'none', why: 'disabled' };
    if (settings.ignoreAdmins && ctx.senderIsAdmin) return { action: 'none', why: 'admin' };

    const violation = findViolation(ctx.text, settings);
    if (!violation) return { action: 'none', why: 'clean' };

    const log = { connectionId: ctx.connectionId, group: ctx.groupJid, type: violation.type };

    // Sem ser admin o bot não consegue apagar nem remover: avisar sem apagar só geraria ruído no grupo.
    if (!ctx.botIsAdmin) {
      logger.info('infração ignorada: o bot não é admin do grupo', log);
      return { action: 'none', why: 'bot-not-admin', violation };
    }

    await ctx.deleteMessage();
    repos.modLog.add(ctx.connectionId, ctx.groupJid, ctx.participant, 'deleted', violation.reason, ctx.text);

    const count = repos.warnings.add(ctx.connectionId, ctx.groupJid, ctx.participant, violation.reason);
    const max = Math.max(1, settings.maxWarnings);
    const values = { usuario: ctx.mention, n: Math.min(count, max), max, motivo: violation.reason };

    if (count >= max && settings.removeOnMaxWarnings) {
      await ctx.sendText(renderTemplate(settings.removeMessage, values), [ctx.participant]);
      await ctx.removeParticipant();
      repos.warnings.clear(ctx.connectionId, ctx.groupJid, ctx.participant);
      repos.modLog.add(ctx.connectionId, ctx.groupJid, ctx.participant, 'removed', `${max} advertências`);
      logger.info('participante removido', log);
      return { action: 'removed', violation, count };
    }

    await ctx.sendText(renderTemplate(settings.warningMessage, values), [ctx.participant]);
    repos.modLog.add(ctx.connectionId, ctx.groupJid, ctx.participant, 'warned', `advertência ${values.n}/${max}`);
    logger.info('mensagem apagada e participante advertido', { ...log, count });
    return { action: 'warned', violation, count };
  }

  return { handle };
}
