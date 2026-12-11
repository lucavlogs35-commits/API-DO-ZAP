// Comportamentos do painel. Sem scripts inline (a política de segurança do site bloqueia).

// Pede confirmação antes de ações destrutivas: <form data-confirm="Tem certeza?">
document.addEventListener('submit', (event) => {
  const message = event.target.dataset?.confirm;
  if (message && !window.confirm(message)) event.preventDefault();
});

// Página da conexão: acompanha o status ao vivo e atualiza o QR code sem recarregar
const statusBox = document.querySelector('[data-status-url]');
if (statusBox) {
  const initialStatus = statusBox.dataset.status;
  const initialPairing = statusBox.dataset.pairing || '';
  const qrImage = statusBox.querySelector('img[data-qr]');

  setInterval(async () => {
    try {
      const res = await fetch(statusBox.dataset.statusUrl, { headers: { Accept: 'application/json' } });
      if (!res.ok) return;
      const state = await res.json();
      if (state.status !== initialStatus || (state.pairingCode || '') !== initialPairing) {
        window.location.reload();
        return;
      }
      if (qrImage && state.qr && qrImage.src !== state.qr) qrImage.src = state.qr;
    } catch {
      // sem internet por um instante: tenta de novo na próxima volta
    }
  }, 3000);
}

// Formulário de postagem: mostra só os campos que fazem sentido para o tipo e o agendamento escolhidos
const postForm = document.querySelector('[data-post-form]');
if (postForm) {
  const sync = () => {
    const schedule = postForm.querySelector('input[name="scheduleType"]:checked')?.value;
    postForm.querySelectorAll('[data-schedule]').forEach((el) => {
      el.hidden = el.dataset.schedule !== schedule;
    });
    const kind = postForm.querySelector('select[name="kind"]').value;
    postForm.querySelectorAll('[data-kind-hint]').forEach((el) => {
      el.hidden = el.dataset.kindHint !== kind;
    });
  };
  postForm.addEventListener('change', sync);
  sync();

  const checkAll = postForm.querySelector('[data-check-all]');
  checkAll?.addEventListener('change', () => {
    postForm.querySelectorAll('input[name="groups"]').forEach((box) => {
      box.checked = checkAll.checked;
    });
  });
}
