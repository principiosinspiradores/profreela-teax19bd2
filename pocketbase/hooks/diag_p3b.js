// TEMPORÁRIO (diag P3B): prova HTTP real das regras do Pacote 3 (migration 0063).
// Remover este arquivo na limpeza. O cron roda a cada 1 min e marca DIAG3B_RAN no fim.
//
// Gera usuários de teste @diag-test.invalid, jobs, um chat — e loga linhas
// "P3B <item> HTTP <status> <corpo>" no log de hooks.
cronAdd('diag_p3b', '* * * * *', () => {
  if (globalThis.DIAG3B_RAN) return

  const log = (m) => console.log('P3B ' + m)
  const BASE = 'http://127.0.0.1:8090'
  const PASS = 'Diag3bSenha!123'

  try {
    log('STEP0 start')

    // ===== SEED (via $app, superuser) =====
    const usersCol = $app.findCollectionByNameOrId('users')
    const servicesCol = $app.findCollectionByNameOrId('services')
    const jobsCol = $app.findCollectionByNameOrId('jobs')
    const chatsCol = $app.findCollectionByNameOrId('chats')

    // limpar restos de runs anteriores
    const oldUsers = $app.findRecordsByFilter('users', "email ~ '@diag-test.invalid'", '', 100, 0)
    for (let i = 0; i < oldUsers.length; i++) {
      try {
        $app.delete(oldUsers[i])
      } catch (_) {}
    }
    const oldJobs = $app.findRecordsByFilter('jobs', "address ~ '[DIAG3B'", '', 100, 0)
    for (let i = 0; i < oldJobs.length; i++) {
      try {
        $app.delete(oldJobs[i])
      } catch (_) {}
    }

    const mkUser = (email, role, name, phone) => {
      const u = new Record(usersCol)
      u.setEmail(email)
      u.setPassword(PASS)
      u.setVerified(true)
      u.set('role', role)
      u.set('name', name)
      u.set('phone', phone)
      u.set('status', 'active')
      u.set('terms_accepted', true)
      $app.save(u)
      return u
    }

    const client = mkUser('cliente@diag-test.invalid', 'client', 'Cliente Diag3b', '11999990001')
    const pro1 = mkUser('pro1@diag-test.invalid', 'pro', 'Pro Um Diag3b', '11999990002')
    const pro2 = mkUser('pro2@diag-test.invalid', 'pro', 'Pro Dois Diag3b', '11999990003')
    log('STEP1 users: ' + client.id + ' ' + pro1.id + ' ' + pro2.id)

    let svc = null
    try {
      svc = $app.findFirstRecordByFilter('services', "name = 'Limpeza'", '', 1, 0)
    } catch (_) {
      svc = null
    }
    if (!svc) {
      const s = new Record(servicesCol)
      s.set('name', 'Limpeza')
      s.set('base_price', 100)
      s.set('description', 'Serviço de teste diag P3B')
      s.set('icon', 'sparkles')
      $app.save(s)
      svc = s
    }
    log('STEP1b service: ' + svc.id)

    const mkJob = (status, proId, addr) => {
      const j = new Record(jobsCol)
      j.set('customer_id', client.id)
      j.set('service_id', svc.id)
      j.set('address', addr)
      j.set('price', 100)
      j.set('type', 'scheduled')
      j.set('hours', 4)
      j.set('status', status)
      j.set('payment_status', 'pending')
      j.set('scheduled_at', new Date(Date.now() + 48 * 3600 * 1000).toISOString())
      if (proId) j.set('pro_id', proId)
      $app.save(j)
      return j
    }

    // job pendente sem pro (para o teste C de aceite) e job já aceito do pro1 (para A/B/D/E)
    const pendJob = mkJob('pending', null, 'Rua Teste, 100 [DIAG3B]')
    const accJob = mkJob('accepted', pro1.id, 'Rua Teste, 200 [DIAG3B-ACC]')
    log('STEP2 jobs: ' + pendJob.id + ' ' + accJob.id)

    // Chat entre cliente e pro1 no job aceito
    const chat = new Record(chatsCol)
    chat.set('job_id', accJob.id)
    chat.set('participant_ids', [client.id, pro1.id])
    $app.save(chat)
    log('STEP3 chat: ' + chat.id)

    // ===== TOKENS por HTTP (prova que login HTTP funciona) =====
    const authReq = (email) => {
      const r = $http.send({
        url: BASE + '/api/collections/users/auth-with-password',
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ identity: email, password: PASS }),
      })
      if (r.statusCode !== 200) {
        throw new Error(
          'auth falhou para ' + email + ': HTTP ' + r.statusCode + ' ' + JSON.stringify(r.json),
        )
      }
      return r.json.token
    }
    const clientToken = authReq('cliente@diag-test.invalid')
    const pro1Token = authReq('pro1@diag-test.invalid')
    const pro2Token = authReq('pro2@diag-test.invalid')
    log('STEP4 tokens ok')

    const req = (label, method, path, token, body) => {
      const r = $http.send({
        url: BASE + path,
        method: method,
        headers: token
          ? { Authorization: token, 'Content-Type': 'application/json' }
          : { 'Content-Type': 'application/json' },
        body: body ? JSON.stringify(body) : '',
      })
      log(label + ' HTTP ' + r.statusCode + ' ' + JSON.stringify(r.json).substring(0, 240))
      return r
    }

    // ============ ITEM 1 — jobs ============
    // A) pro2 PATCH em job alheio (job aceito do pro1; pro2 não é dono, não é cliente) → negado, sem devolver registro
    req('P3B ITEM1-A PATCH', 'PATCH', '/api/collections/jobs/records/' + accJob.id, pro2Token, {
      status: 'completed',
      price: 1,
    })
    req('P3B ITEM1-A GET', 'GET', '/api/collections/jobs/records/' + accJob.id, pro2Token)

    // B) cliente cancela o próprio job → 200
    req('P3B ITEM1-B', 'PATCH', '/api/collections/jobs/records/' + accJob.id, clientToken, {
      status: 'cancelled',
      cancelled_by: client.id,
      cancelled_at: new Date().toISOString(),
    })

    // C) pro1 aceita job pendente sem dono → 200 e job fica com ele
    const jc = req(
      'P3B ITEM1-C',
      'PATCH',
      '/api/collections/jobs/records/' + pendJob.id,
      pro1Token,
      {
        status: 'accepted',
        pro_id: pro1.id,
        accepted_at: new Date().toISOString(),
      },
    )
    if (jc.statusCode === 200) {
      const after = $app.findRecordById('jobs', pendJob.id)
      log(
        'P3B ITEM1-C-confirma pro_id=' +
          after.getString('pro_id') +
          ' status=' +
          after.getString('status'),
      )
    }

    // D) pro dono marca conclusão → 200
    req('P3B ITEM1-D', 'PATCH', '/api/collections/jobs/records/' + pendJob.id, pro1Token, {
      status: 'completed',
      completed_at: new Date().toISOString(),
    })

    // E) pro tenta mudar price/address do próprio job → negado ou campos preservados
    const je = req(
      'P3B ITEM1-E',
      'PATCH',
      '/api/collections/jobs/records/' + pendJob.id,
      pro1Token,
      {
        price: 9999,
        address: 'Rua Forjada 123',
      },
    )
    if (je.statusCode === 200) {
      const after = $app.findRecordById('jobs', pendJob.id)
      log(
        'P3B ITEM1-E-campos price=' +
          after.getFloat('price') +
          ' address=' +
          after.getString('address'),
      )
    }

    // ============ ITEM 2 — chats ============
    // A) pro2 lê chat alheio → negado
    req('P3B ITEM2-A GET', 'GET', '/api/collections/chats/records/' + chat.id, pro2Token)
    // A2) pro2 lista chats → só deve ver nenhum (não é participante de nenhum)
    req('P3B ITEM2-A LIST', 'GET', '/api/collections/chats/records', pro2Token)

    // B) participante lê → 200
    req('P3B ITEM2-B GET', 'GET', '/api/collections/chats/records/' + chat.id, pro1Token)

    // C) pro2 muda participant_ids de chat alheio → negado
    req('P3B ITEM2-C', 'PATCH', '/api/collections/chats/records/' + chat.id, pro2Token, {
      participant_ids: [pro2.id],
    })

    // D) criar chat novo (pro1 participante) → 200
    req('P3B ITEM2-D', 'POST', '/api/collections/chats/records', pro1Token, {
      job_id: accJob.id,
      participant_ids: [client.id, pro1.id],
    })

    // ============ ITEM 3 — job_photos ============
    // A) pro2 anexa foto em job alheio (job do cliente/pro1) → negado
    // Enviar sem arquivo: deve falhar por regra (400/403) ANTES de validar multipart obrigatório.
    // Se voltar 400 "photo_file é obrigatório", a regra foi avaliada depois — registrar também.
    req('P3B ITEM3-A', 'POST', '/api/collections/job_photos/records', pro2Token, {
      job_id: accJob.id,
      type: 'start',
    })

    // B) pro dono com multipart real (arquivo de 1px)
    const PNG_1PX_B64 =
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=='
    const pngBytes = $security.sha256('seed').substring(0, 0) // noop, mantém compat
    const binStr = atob(PNG_1PX_B64)
    const bytes = new Uint8Array(binStr.length)
    for (let i = 0; i < binStr.length; i++) bytes[i] = binStr.charCodeAt(i)
    const boundary = '----diagp3b'
    const buildMultipart = (jobId, type) => {
      const head =
        '--' +
        boundary +
        '\r\n' +
        'Content-Disposition: form-data; name="job_id"\r\n\r\n' +
        jobId +
        '\r\n' +
        '--' +
        boundary +
        '\r\n' +
        'Content-Disposition: form-data; name="type"\r\n\r\n' +
        type +
        '\r\n' +
        '--' +
        boundary +
        '\r\n' +
        'Content-Disposition: form-data; name="photo_file"; filename="p.png"\r\n' +
        'Content-Type: image/png\r\n\r\n'
      const tail = '\r\n--' + boundary + '--\r\n'
      // concatenar string binária é seguro em goja (latin1)
      let s = head
      for (let i = 0; i < bytes.length; i++) s += String.fromCharCode(bytes[i])
      s += tail
      return s
    }

    const mp3b = $http.send({
      url: BASE + '/api/collections/job_photos/records',
      method: 'POST',
      headers: {
        Authorization: pro1Token,
        'Content-Type': 'multipart/form-data; boundary=' + boundary,
      },
      body: buildMultipart(accJob.id, 'start'),
    })
    log(
      'P3B ITEM3-B-start HTTP ' +
        mp3b.statusCode +
        ' ' +
        JSON.stringify(mp3b.json).substring(0, 240),
    )

    const mp3b2 = $http.send({
      url: BASE + '/api/collections/job_photos/records',
      method: 'POST',
      headers: {
        Authorization: pro1Token,
        'Content-Type': 'multipart/form-data; boundary=' + boundary,
      },
      body: buildMultipart(pendJob.id, 'end'),
    })
    log(
      'P3B ITEM3-B-end HTTP ' +
        mp3b2.statusCode +
        ' ' +
        JSON.stringify(mp3b2.json).substring(0, 240),
    )

    // ============ ITEM 4 — notifications ============
    // A) usuário cria notificação para outro → negado
    req('P3B ITEM4-A', 'POST', '/api/collections/notifications/records', pro2Token, {
      user_id: client.id,
      title: 'Forjada',
      message: 'Notificação forjada',
      type: 'system',
    })

    // B) notificações do fluxo continuam chegando (cliente deve ter notif de aceite de C)
    try {
      const clienteRec = $app.findAuthRecordByEmail('users', 'cliente@diag-test.invalid')
      const notifs = $app.findRecordsByFilter(
        'notifications',
        "user_id = '" + clienteRec.id + "'",
        '-created',
        10,
        0,
      )
      log('P3B ITEM4-B notifs_cliente=' + notifs.length)
    } catch (e) {
      log('P3B ITEM4-B EXC ' + String(e))
    }

    log('STEP9 done')
  } catch (e) {
    log('EXC ' + String(e))
  }

  globalThis.DIAG3B_RAN = true
})
