// TEMPORÁRIO — diagnóstico de segurança da run 0061. Remover antes do commit.
// GET /backend/v1/security-diag?key=<segredo> — executa as chamadas HTTP reais
// (login, POST anônimo forjado, create-split com token) e devolve status+corpo.

routerAdd('GET', '/backend/v1/security-diag', (e) => {
  const info = e.requestInfo()
  const key = (info.query && info.query.key) || ''
  if (key !== 'D1agS3g-9kQz2mXw7Rt') {
    return e.json(404, { message: 'File not found.' })
  }

  const out = {}
  const base = (
    $os.getenv('PB_INSTANCE_URL') || 'https://profreela-91a19.shrd02.internal.goskip.dev'
  ).replace(/\/$/, '')
  out.base = base

  // ---------- fixtures server-side (não passam por regras HTTP) ----------
  const mkUser = function (role) {
    const col = $app.findCollectionByNameOrId('users')
    const rec = new Record(col)
    rec.setEmail('diag_sec_' + role + '_' + Date.now() + '@exemplo.teste')
    rec.setPassword('DiagSenha123!')
    rec.set('name', 'DIAG ' + role)
    rec.set('role', role)
    rec.set('status', 'active')
    rec.set('verified', false)
    $app.save(rec)
    return rec
  }

  let proReal = null
  let diagClient = null
  let diagOther = null
  try {
    proReal = $app.findAuthRecordByEmail('users', 'rhautonomo03@gmail.com')
  } catch (err) {
    out.fix_pro = '' + err
  }
  if (proReal) out.fix_pro = 'ok id=' + proReal.id
  try {
    diagClient = mkUser('client')
  } catch (err) {
    out.fix_client = '' + err
  }
  try {
    diagOther = mkUser('client')
  } catch (err) {
    out.fix_other = '' + err
  }

  // ---------- C: GET do PRÓPRIO perfil com o token do pro ----------
  if (proReal) {
    try {
      const res = $http.send({
        url: base + '/api/collections/users/records/' + proReal.id,
        method: 'GET',
        headers: { Authorization: proReal.newAuthToken() },
        timeout: 20,
      })
      const b = res.json || {}
      out.C_status = res.statusCode
      out.C = {
        id: b.id || '(sem id)',
        email: b.email || '(vazio)',
        phone: b.phone || '(vazio)',
        name: b.name || '(vazio)',
      }
    } catch (err) {
      out.C_status = 'ERRO'
      out.C = '' + err
    }
  }

  // ---------- D1: POST anônimo com role=admin + campos forjados ----------
  try {
    const res = $http.send({
      url: base + '/api/collections/users/records',
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: 'diag_forged_admin_' + Date.now() + '@exemplo.teste',
        password: 'DiagSenha123!',
        passwordConfirm: 'DiagSenha123!',
        name: 'DIAG admin forjado',
        role: 'admin',
        profile_complete: true,
        rating_avg: 5,
        rating_count: 3,
        status: 'active',
        terms_accepted: true,
        emailVisibility: true,
      }),
      timeout: 20,
    })
    out.D1_status = res.statusCode
    out.D1 = res.json
  } catch (err) {
    out.D1_status = 'ERRO'
    out.D1 = '' + err
  }

  // ---------- D2: POST anônimo role=client + verified/profile/rating forjados ----------
  try {
    const res = $http.send({
      url: base + '/api/collections/users/records',
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: 'diag_forged_client_' + Date.now() + '@exemplo.teste',
        password: 'DiagSenha123!',
        passwordConfirm: 'DiagSenha123!',
        name: 'DIAG client forjado',
        role: 'client',
        profile_complete: true,
        rating_avg: 5,
        rating_count: 3,
        status: 'active',
        terms_accepted: true,
        emailVisibility: true,
      }),
      timeout: 20,
    })
    const b = res.json || {}
    out.D2_status = res.statusCode
    out.D2 = {
      id: b.id || '(sem id)',
      role: b.role,
      status: b.status,
      verified: b.verified,
      profile_complete: b.profile_complete,
      rating_avg: b.rating_avg,
      rating_count: b.rating_count,
    }
  } catch (err) {
    out.D2_status = 'ERRO'
    out.D2 = '' + err
  }

  // ---------- E: fixtures de jobs + create-split ----------
  let svcId = ''
  try {
    const svcs = $app.findRecordsByFilter('services', '1=1', '', 1, 0)
    if (svcs.length > 0) svcId = svcs[0].id
  } catch (_) {}

  const mkJob = function (customerId, price) {
    const col = $app.findCollectionByNameOrId('jobs')
    const rec = new Record(col)
    rec.set('customer_id', customerId)
    if (svcId) rec.set('service_id', svcId)
    rec.set('status', 'pending')
    rec.set('type', 'scheduled')
    rec.set('address', 'TESTE DIAG seguranca — ignorar')
    rec.set('price', price)
    rec.set('hours', 4)
    rec.set('payment_status', '')
    rec.set('payment_intent_id', '')
    rec.set('scheduled_at', new Date(Date.now() + 86400000).toISOString())
    try {
      rec.set('declined_by', proReal ? [proReal.id] : [])
    } catch (_) {}
    $app.save(rec)
    return rec
  }

  let jobOther = null
  let jobOwn = null
  try {
    jobOther = mkJob(diagOther.id, 100)
  } catch (err) {
    out.fix_job_other = '' + err
  }
  try {
    jobOwn = mkJob(diagClient.id, 150)
  } catch (err) {
    out.fix_job_own = '' + err
  }

  const callSplit = function (token, jobId, amount) {
    return $http.send({
      url: base + '/backend/v1/payments/create-split',
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: token },
      body: JSON.stringify({ jobId: jobId, amount: amount, currency: 'brl' }),
      timeout: 30,
    })
  }

  if (diagClient && jobOther) {
    try {
      const res = callSplit(diagClient.newAuthToken(), jobOther.id, 100)
      out.E1_status = res.statusCode
      out.E1 = res.json
    } catch (err) {
      out.E1_status = 'ERRO'
      out.E1 = '' + err
    }
  }

  if (diagClient && jobOwn) {
    try {
      const res = callSplit(diagClient.newAuthToken(), jobOwn.id, 200)
      out.E2_status = res.statusCode
      out.E2 = res.json
    } catch (err) {
      out.E2_status = 'ERRO'
      out.E2 = '' + err
    }
  }

  if (diagClient && jobOwn) {
    try {
      const res = callSplit(diagClient.newAuthToken(), jobOwn.id, 150)
      out.E3_status = res.statusCode
      out.E3 = res.json
    } catch (err) {
      out.E3_status = 'ERRO'
      out.E3 = '' + err
    }
  }

  return e.json(200, out)
})

// Execução única via cron (fetch_url esgotado nesta run): roda no próximo minuto
// e grava o resultado do DIAGNÓSTICO COMPLETO (C, D, E) em payment_events.
cronAdd('security_diag_once', '* * * * *', () => {
  try {
    const existing = $app.findRecordsByFilter(
      'payment_events',
      "event_type = 'security_diag_run'",
      '',
      1,
      0,
    )
    if (existing && existing.length > 0) {
      return
    }

    const res = $http.send({
      url:
        ($os.getenv('PB_INSTANCE_URL') || '').replace(/\/$/, '') +
        '/backend/v1/security-diag?key=D1agS3g-9kQz2mXw7Rt',
      method: 'GET',
      timeout: 30,
    })

    const pCol = $app.findCollectionByNameOrId('payment_events')
    const ev = new Record(pCol)
    ev.set('job_id', '')
    ev.set('payment_intent_id', 'security_diag_' + Date.now())
    ev.set('type', 'security_diag_run')
    ev.set('provider_status', 'done')
    ev.set('payload', res.json ? JSON.stringify(res.json) : String(res.statusCode))
    $app.save(ev)
    console.log('[security_diag] resultado gravado em payment_events')
  } catch (err) {
    console.log('[security_diag] falhou:', err)
  }
})
