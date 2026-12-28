// Guard do CREATE de `users` (nível HTTP).
//
// BREACH corrigida: a createRule de `users` é `role != 'admin'` — necessária
// para o auto-cadastro público do app (AuthDialog cria a conta e só depois
// autentica). Só que nada impedia o CORPO de escolher os campos de controle:
// um POST em /api/collections/users/records podia nascer com
//   status = 'active', profile_complete = true, verified = true,
//   rating_avg = 5, rating_count = 100
// e o KYC, o gate de perfil completo, a punição e a nota deixavam de existir
// no primeiro request. O hook users_self_guard só cobre UPDATE.
//
// COMO FUNCIONA:
//   Em create vindo da API HTTP, se quem cria NÃO é admin nem superusuário,
//   estes campos são forçados ANTES do save:
//     role              -> 'pro' ou 'client' (nunca 'admin')
//     status            -> 'pending' para pro, 'active' para client
//                          (é exatamente o que o AuthDialog envia hoje)
//     profile_complete  -> false  (recalculado por pro_profile_complete.js)
//     verified          -> false
//     rating_avg        -> 0
//     rating_count      -> 0
//     penalty_balance   -> 0
//     suspended         -> false
//     blocked_until     -> vazio
//   Nome, e-mail, telefone, avatar, cpf e termos continuam vindo do corpo:
//   são dados do próprio cadastro. profile_complete/rating são recalculados no
//   servidor por $app.save() (pro_profile_complete.js, on_review_create.js),
//   que NÃO passa por hook de requisição.
//
// Hook type: onRecordCreateRequest em `users`.

onRecordCreateRequest((e) => {
  const rec = e.record
  if (!rec) {
    e.next()
    return
  }

  let isSuperuser = false
  try {
    if (typeof e.hasSuperuserAuth === 'function' && e.hasSuperuserAuth()) isSuperuser = true
  } catch (_) {
    isSuperuser = false
  }
  if (isSuperuser) {
    e.next()
    return
  }

  let auth = null
  try {
    const info = e.requestInfo()
    if (info && info.auth && typeof info.auth.getString === 'function') auth = info.auth
  } catch (_) {
    auth = null
  }

  let authRole = ''
  if (auth) {
    try {
      authRole = auth.getString('role') || ''
    } catch (_) {
      authRole = ''
    }
  }

  // Admin cria conta de qualquer jeito (equipe, testes, correção manual).
  if (authRole === 'admin') {
    e.next()
    return
  }

  let role = 'client'
  try {
    if (rec.getString('role') === 'pro') role = 'pro'
  } catch (_) {
    role = 'client'
  }

  const forced = []
  const force = function (field, value) {
    try {
      rec.set(field, value)
      forced.push(field)
    } catch (_) {
      // campo ausente na coleção: segue o fluxo
    }
  }

  force('role', role)
  force('status', role === 'pro' ? 'pending' : 'active')
  force('profile_complete', false)
  force('verified', false)
  force('rating_avg', 0)
  force('rating_count', 0)
  force('penalty_balance', 0)
  force('suspended', false)
  force('blocked_until', '')

  console.log(
    '[users_create_guard] cadastro de ' +
      role +
      ' com ' +
      forced.length +
      ' campos de controle forçados',
  )

  e.next()
}, 'users')
