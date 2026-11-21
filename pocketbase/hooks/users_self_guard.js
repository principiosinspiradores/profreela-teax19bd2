// Guard do UPDATE de `users` (nível HTTP) — devolve sentido à punição e ao KYC.
//
// BREACH corrigida: a updateRule de `users` deixa o dono editar o próprio
// registro inteiro (necessário para nome/foto/telefone). Não havia guard, então
// um pro punido zerava penalty_balance, saía de suspended/blocked_until, forjava
// rating_avg/rating_count e fechava profile_complete com um PATCH — anulando por
// request toda a punição do produto e o gate de KYC.
//
// COMO FUNCIONA (mesmo padrão de jobs_payment_guard.js): em update vindo da API
// HTTP, se quem escreve NÃO é admin, estes campos voltam ao valor original
// antes do save:
//
//   role, status, suspended, blocked_until, penalty_balance,
//   profile_complete, verified, rating_avg, rating_count
//
// Nenhum fluxo legítimo é afetado porque:
//   - profile_complete é calculado no servidor por pro_profile_complete.js com
//     $app.save(), que NÃO dispara hook HTTP;
//   - rating_avg/rating_count são escritos por on_review_create.js com $app.save();
//   - forgive_penalty.js zera penalty_balance com $app.save();
//   - mudança de role, suspensão, bloqueio e KYC são ações de admin (passa
//     direto aqui porque auth.role === 'admin');
//   - o dono continua editando name, phone, avatar, latitude, longitude, cpf.
//
// Hook type: onRecordUpdateRequest em `users`.

onRecordUpdateRequest((e) => {
  const auth = e.requestInfo().auth

  // Sem auth o PocketBase já barrou pela updateRule; segue o fluxo normal.
  if (!auth) {
    e.next()
    return
  }

  // Admin passa direto (muda role, bloqueia, aprova documento, perdoa multa).
  if (auth.getString && auth.getString('role') === 'admin') {
    e.next()
    return
  }

  const original = e.record.original()
  if (!original) {
    e.next()
    return
  }

  const PROTECTED = [
    'role',
    'status',
    'suspended',
    'blocked_until',
    'penalty_balance',
    'profile_complete',
    'verified',
    'rating_avg',
    'rating_count',
  ]

  const restored = []
  for (let i = 0; i < PROTECTED.length; i++) {
    const field = PROTECTED[i]
    const before = original.get(field)
    const after = e.record.get(field)
    let changed = false
    try {
      changed = JSON.stringify(before) !== JSON.stringify(after)
    } catch (_) {
      changed = String(before) !== String(after)
    }
    if (changed) {
      e.record.set(field, before)
      restored.push(field)
    }
  }

  if (restored.length > 0) {
    console.log(
      '[users_self_guard] campos de controle restaurados (user #' +
        e.record.getString('id') +
        '): ' +
        restored.join(', '),
    )
  }

  e.next()
}, 'users')
