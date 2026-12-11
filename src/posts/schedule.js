// Cálculo de horários no fuso do cliente (padrão America/Sao_Paulo), sem dependências.

export const WEEKDAYS = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'];
const WEEKDAY_INDEX = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };

export function zonedParts(epochMs, timeZone) {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en-US', {
      timeZone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      weekday: 'short',
      hourCycle: 'h23',
    })
      .formatToParts(new Date(epochMs))
      .map((p) => [p.type, p.value]),
  );
  return {
    date: `${parts.year}-${parts.month}-${parts.day}`,
    time: `${parts.hour}:${parts.minute}`,
    minutes: Number(parts.hour) * 60 + Number(parts.minute),
    weekday: WEEKDAY_INDEX[parts.weekday],
  };
}

// "2026-12-25T09:30" no fuso informado -> epoch ms
export function zonedToEpoch(localDateTime, timeZone) {
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/.exec(localDateTime ?? '');
  if (!m) return null;
  const asUtc = Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5]);
  // diferença entre o relógio local e UTC naquele instante (2 passadas cobrem mudança de horário de verão)
  let guess = asUtc;
  for (let i = 0; i < 2; i++) {
    const p = zonedParts(guess, timeZone);
    const shown = Date.UTC(+p.date.slice(0, 4), +p.date.slice(5, 7) - 1, +p.date.slice(8, 10), Math.floor(p.minutes / 60), p.minutes % 60);
    guess += asUtc - shown;
  }
  return guess;
}

// epoch ms -> "2026-12-25T09:30" (valor do campo datetime-local)
export function epochToLocalInput(epochMs, timeZone) {
  if (!epochMs) return '';
  const p = zonedParts(epochMs, timeZone);
  return `${p.date}T${p.time}`;
}

export function formatDateTime(epochMs, timeZone) {
  if (!epochMs) return '—';
  const p = zonedParts(epochMs, timeZone);
  const [y, mo, d] = p.date.split('-');
  return `${d}/${mo}/${y} ${p.time}`;
}

const toMinutes = (hhmm) => {
  const m = /^(\d{2}):(\d{2})$/.exec(hhmm ?? '');
  return m ? Number(m[1]) * 60 + Number(m[2]) : null;
};

// Diz se a postagem deve sair agora. Devolve uma chave única da execução (para não repetir) ou null.
// graceMinutes: se o servidor estava fora no horário exato, ainda posta até X minutos depois.
export function dueRunKey(post, nowMs, timeZone, graceMinutes = 30) {
  if (!post.active) return null;

  if (post.schedule_type === 'once') {
    return post.run_at && post.run_at <= nowMs && !post.last_run_key ? 'once' : null;
  }

  if (post.schedule_type === 'weekly') {
    const target = toMinutes(post.time_of_day);
    if (target === null) return null;
    const now = zonedParts(nowMs, timeZone);
    if (!post.weekdays.includes(now.weekday)) return null;
    if (now.minutes < target || now.minutes > target + graceMinutes) return null;
    const key = `${now.date} ${post.time_of_day}`;
    return post.last_run_key === key ? null : key;
  }

  return null; // manual: só pelo botão "Enviar agora"
}

export function describeSchedule(post, timeZone) {
  if (post.schedule_type === 'once') return `Uma vez: ${formatDateTime(post.run_at, timeZone)}`;
  if (post.schedule_type === 'weekly') {
    const days = post.weekdays.length === 7 ? 'Todo dia' : post.weekdays.map((d) => WEEKDAYS[d]).join(', ');
    return `${days} às ${post.time_of_day}`;
  }
  return 'Manual (botão Enviar agora)';
}
