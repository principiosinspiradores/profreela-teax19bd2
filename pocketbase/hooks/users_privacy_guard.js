// Privacidade de `users` — mascaramento por hook de REQUISIÇÃO.
//
// O QUE ESTAVA ERRADO (auditoria 28/12/2026, medido em produção e reproduzido
// no PocketBase 0.36 real):
//   1. O guard antigo usava `onRecordEnrich`. Nesta versão, dentro dele `e.auth`
//      é undefined e `e.requestInfo()` LANÇA
//      `TypeError: Not a function: [object Object]`. Era esse o erro que
//      aparecia no log de produção a cada leitura de `users`.
//   2. O `catch` só logava e a requisição seguia com o registro INTACTO:
//      nenhum campo era mascarado, nunca, para ninguém.
//   3. A listRule/viewRule liberavam `role = 'pro'` sem exigir login, então um
//      GET sem token devolvia e-mail e telefone (a porta na REGRA é fechada
//      pela migration 0061; este hook é a segunda camada, para os campos).
//
// COMO FUNCIONA AGORA (onde o auth EXISTE: hooks de requisição de `users`):
//   - `onRecordsListRequest`  -> lista/busca de profissionais, painel admin;
//   - `onRecordViewRequest`  -> leitura de um registro.
//   Só escapa da máscara quem é admin/superusuário ou o DONO do registro
//   (Configurações do pro). Terceiro recebe vazio em cpf, latitude, longitude
//   e email; telefone só com vínculo de job; penalty_balance e blocked_until
//   (pacote 3, 29/12/2026) só para o dono/admin. `name`, `avatar` e `rating_*`
//   nunca são tocados — é o que o cliente vê no histórico e na busca.
//
// ESCOPO CONHECIDO (medido, não é bug): o `expand` de uma relação
// (`jobs -> pro_id`) é serializado pelo PocketBase sem passar por estes hooks.
// Quem recebe esse expand já é parte do job (a viewRule de `jobs` só libera
// cliente do job, pro do job e admin). Risco residual documentado no relatório.
//
// Hook types: onRecordsListRequest e onRecordViewRequest em `users`.

// ---------------------------------------------------------------------------
// Lista (busca de profissionais, painel admin, etc.)
// ---------------------------------------------------------------------------
onRecordsListRequest((e) => {
  try {
    const records = e.records || []
    if (records.length === 0) {
      e.next()
      return
    }

    let isSuperuser = false
    try {
      if (typeof e.hasSuperuserAuth === 'function' && e.hasSuperuserAuth()) isSuperuser = true
    } catch (_) {
      isSuperuser = false
    }

    let auth = null
    try {
      const info = e.requestInfo()
      if (info && info.auth && typeof info.auth.getString === 'function') auth = info.auth
    } catch (_) {
      auth = null
    }

    let authId = ''
    let authRole = ''
    if (auth) {
      try {
        authId = auth.getString('id') || ''
      } catch (_) {
        authId = ''
      }
      try {
        authRole = auth.getString('role') || ''
      } catch (_) {
        authRole = ''
      }
    }

    if (isSuperuser || authRole === 'admin') {
      e.next()
      return
    }

    const wipe = function (rec, field, value) {
      try {
        rec.set(field, value)
      } catch (_) {}
    }

    for (let i = 0; i < records.length; i++) {
      const rec = records[i]
      if (!rec || typeof rec.set !== 'function') continue
      let recId = ''
      try {
        recId = rec.getString('id') || ''
      } catch (_) {
        recId = ''
      }
      // Dono do registro: vê o próprio perfil inteiro.
      if (authId && recId && authId === recId) continue

      wipe(rec, 'cpf', '')
      wipe(rec, 'latitude', 0)
      wipe(rec, 'longitude', 0)
      wipe(rec, 'email', '')
      wipe(rec, 'emailVisibility', false)
      wipe(rec, 'phone', '')
      wipe(rec, 'penalty_balance', 0)
      wipe(rec, 'blocked_until', '')
    }
  } catch (err) {
    try {
      console.log('[users_privacy_guard] erro na lista:', err)
    } catch (_) {}
  }
  e.next()
}, 'users')

// ---------------------------------------------------------------------------
// Leitura de um registro
// ---------------------------------------------------------------------------
onRecordViewRequest((e) => {
  try {
    const rec = e.record
    if (!rec || typeof rec.set !== 'function') {
      e.next()
      return
    }

    let isSuperuser = false
    try {
      if (typeof e.hasSuperuserAuth === 'function' && e.hasSuperuserAuth()) isSuperuser = true
    } catch (_) {
      isSuperuser = false
    }

    let auth = null
    try {
      const info = e.requestInfo()
      if (info && info.auth && typeof info.auth.getString === 'function') auth = info.auth
    } catch (_) {
      auth = null
    }

    let authId = ''
    let authRole = ''
    if (auth) {
      try {
        authId = auth.getString('id') || ''
      } catch (_) {
        authId = ''
      }
      try {
        authRole = auth.getString('role') || ''
      } catch (_) {
        authRole = ''
      }
    }

    if (isSuperuser || authRole === 'admin') {
      e.next()
      return
    }

    let recId = ''
    let recRole = ''
    try {
      recId = rec.getString('id') || ''
    } catch (_) {
      recId = ''
    }
    try {
      recRole = rec.getString('role') || ''
    } catch (_) {
      recRole = ''
    }

    // Dono do registro: Configurações do pro continua vendo tudo.
    if (authId && recId && authId === recId) {
      e.next()
      return
    }

    const wipe = function (field, value) {
      try {
        rec.set(field, value)
      } catch (_) {}
    }

    wipe('cpf', '')
    wipe('latitude', 0)
    wipe('longitude', 0)
    wipe('email', '')
    wipe('emailVisibility', false)
    wipe('penalty_balance', 0)
    wipe('blocked_until', '')

    // Telefone só para quem tem vínculo de job com o profissional.
    let keepPhone = false
    if (authId && recId && recRole === 'pro') {
      try {
        const filter =
          '(customer_id = "' +
          recId +
          '" && pro_id = "' +
          authId +
          '") || ' +
          '(customer_id = "' +
          authId +
          '" && pro_id = "' +
          recId +
          '")'
        const linked = $app.findRecordsByFilter('jobs', filter, '', 1, 0)
        keepPhone = linked && linked.length > 0
      } catch (_) {
        keepPhone = false
      }
    }
    if (!keepPhone) {
      wipe('phone', '')
    }
  } catch (err) {
    try {
      console.log('[users_privacy_guard] erro na leitura:', err)
    } catch (_) {}
  }
  e.next()
}, 'users')
