// Hook de DIAGNÓSTICO TEMPORÁRIO — pacote 2 de segurança (jobs).
// Rotas /backend/v1/diag/* usadas pelos testes A–F deste pacote.
// REMOVER ao final da run (junto com a limpeza dos registros de teste).
//
// Rotas:
//  - POST /backend/v1/diag/setup  → cria 3 usuários DIAG (admin, cliente, pro)
//    e devolve tokens de autenticação de cada um.
//  - POST /backend/v1/diag/raw    → executa UMA chamada HTTP crua contra a
//    própria API do PocketBase (fetch interno via $http.send), com o token
//    passado no corpo — os testes exercitam as REGRAS AO VIVO (list/create/
//    view + expand), exatamente como o app faria, e devolvem status + corpo.
//  - POST /backend/v1/diag/cleanup → apaga os usuários DIAG (e jobs órfãos).

routerAdd(
  'POST',
  '/backend/v1/diag/setup',
  (e) => {
    const DIAG_BASE_URL = 'http://127.0.0.1:8090'
    const DIAG_EMAILS_CACHE = (globalThis.DIAG_EMAILS_CACHE = globalThis.DIAG_EMAILS_CACHE || {})
    const suffix = 'diag' + Math.floor(Math.random() * 1000000000)
    const adminEmail = 'diagadmin' + suffix + '@exemplo.teste'
    const clientEmail = 'diagclient' + suffix + '@exemplo.teste'
    const proEmail = 'diagpro' + suffix + '@exemplo.teste'
    const pass = 'DiagSenha123!'

    function findUserByEmail(email) {
      return $app.findFirstRecordByFilter('users', 'email = "' + email + '"')
    }

    function createUser(email, role, extras) {
      const col = $app.findCollectionByNameOrId('users')
      const rec = new Record(col)
      rec.set('email', email)
      rec.set('password', pass)
      rec.set('passwordConfirm', pass)
      rec.set('name', 'DIAG ' + role)
      rec.set('role', role)
      rec.set('status', 'active')
      rec.set('terms_accepted', true)
      rec.set('emailVisibility', false)
      if (extras) {
        for (const k in extras) {
          rec.set(k, extras[k])
        }
      }
      $app.save(rec)
      return findUserByEmail(email)
    }

    function token(email) {
      const res = $http.send({
        url: DIAG_BASE_URL + '/api/collections/users/auth-with-password',
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ identity: email, password: pass }),
        timeout: 20,
      })
      const j = res.json || {}
      return { status: res.statusCode, token: j.token || '', id: (j.record && j.record.id) || '' }
    }

    try {
      const admin = createUser(adminEmail, 'admin', { verified: true })
      const client = createUser(clientEmail, 'client', {
        cpf: '11144477735',
        latitude: -23.55,
        longitude: -46.63,
        phone: '11999990001',
        profile_complete: true,
      })
      const pro = createUser(proEmail, 'pro', {
        cpf: '22233344456',
        latitude: -23.56,
        longitude: -46.64,
        phone: '11999990002',
        profile_complete: true,
        rating_avg: 4.5,
        rating_count: 12,
      })

      DIAG_EMAILS_CACHE[suffix] = [adminEmail, clientEmail, proEmail]

      return e.json(200, {
        ok: true,
        suffix: suffix,
        admin: token(adminEmail),
        client: token(clientEmail),
        pro: token(proEmail),
        adminId: admin.id,
        clientId: client.id,
        proId: pro.id,
      })
    } catch (err) {
      return e.json(500, { ok: false, error: String(err) })
    }
  },
  [],
)

routerAdd(
  'POST',
  '/backend/v1/diag/raw',
  (e) => {
    const body = e.requestInfo().body || {}
    const method = body.method || 'GET'
    const path = body.path || ''
    const token = body.token || ''

    const headers = { 'Content-Type': 'application/json' }
    if (token) {
      headers['Authorization'] = token
    }

    let payload = null
    if (method !== 'GET' && body.body) {
      payload = JSON.stringify(body.body)
    }

    let res
    try {
      res = $http.send({
        url: DIAG_BASE_URL + path,
        method: method,
        headers: headers,
        body: payload,
        timeout: 20,
      })
    } catch (err) {
      return e.json(200, { ok: false, stage: 'send', error: String(err) })
    }

    let resBody = res.json
    if (resBody === null || resBody === undefined) {
      try {
        resBody = JSON.parse(res.raw)
      } catch (_) {
        resBody = res.raw
      }
    }

    return e.json(200, {
      ok: true,
      status: res.statusCode,
      body: resBody,
    })
  },
  [],
)

routerAdd(
  'POST',
  '/backend/v1/diag/cleanup',
  (e) => {
    const DIAG_EMAILS_CACHE = (globalThis.DIAG_EMAILS_CACHE = globalThis.DIAG_EMAILS_CACHE || {})
    const suffix = (e.requestInfo().body || {}).suffix || ''
    const deleted = { users: 0, jobs: 0, errors: [] }
    if (!suffix) {
      return e.json(400, { ok: false, error: 'suffix obrigatório' })
    }

    function findUserByEmail(email) {
      return $app.findFirstRecordByFilter('users', 'email = "' + email + '"')
    }

    try {
      const diagEmails = DIAG_EMAILS_CACHE[suffix] || [
        'diagadmin' + suffix + '@exemplo.teste',
        'diagclient' + suffix + '@exemplo.teste',
        'diagpro' + suffix + '@exemplo.teste',
      ]
      const diagIds = []
      for (let i = 0; i < diagEmails.length; i++) {
        try {
          const u = findUserByEmail(diagEmails[i])
          if (u) diagIds.push(u.id)
        } catch (_) {}
      }
      for (let i = 0; i < diagIds.length; i++) {
        try {
          const jobs = $app.findRecordsByFilter(
            'jobs',
            "customer_id = '" + diagIds[i] + "' || pro_id = '" + diagIds[i] + "'",
            '',
            200,
            0,
          )
          for (let j = 0; j < jobs.length; j++) {
            $app.delete(jobs[j])
            deleted.jobs++
          }
        } catch (je) {
          deleted.errors.push('job ' + diagIds[i] + ': ' + String(je))
        }
      }
      for (let i = 0; i < diagIds.length; i++) {
        try {
          const u = findUserByEmail(diagEmails[i])
          if (u) {
            $app.delete(u)
            deleted.users++
          }
        } catch (ue) {
          deleted.errors.push('user ' + diagIds[i] + ': ' + String(ue))
        }
      }
      delete DIAG_EMAILS_CACHE[suffix]
    } catch (err) {
      deleted.errors.push(String(err))
    }
    return e.json(200, deleted)
  },
  [],
)
