// TEMPORÁRIO (diag P3B, FASE 2): continuação dos testes HTTP do Pacote 3 (migration 0063).
// Tudo dentro do callback do cron (código top-level não executa / deploy rejeita scoping).
// Roda 1x (flag globalThis.P3B2_RAN no fim) e loga "P3B <item> HTTP <status> <corpo>".
cronAdd('diag_p3b', '* * * * *', () => {
  if (globalThis.P3B2_RAN) return

  const log = (m) => console.log('P3B ' + m)
  const BASE = 'http://127.0.0.1:8090'
  const PASS = 'Diag3bSenha!123'

  try {
    // localizar usuários/jobs/chat criados na fase 1
    const client = $app.findAuthRecordByEmail('users', 'cliente@diag-test.invalid')
    const pro1 = $app.findAuthRecordByEmail('users', 'pro1@diag-test.invalid')
    const pro2 = $app.findAuthRecordByEmail('users', 'pro2@diag-test.invalid')
    const pendJob = $app.findFirstRecordByFilter('jobs', "address ~ '[DIAG3B]'")
    const accJob = $app.findFirstRecordByFilter('jobs', "address ~ '[DIAG3B-ACC]'")
    const chat = $app.findFirstRecordByFilter('chats', "job_id = '" + accJob.id + "'")
    log('STEP0 fase2: pend=' + pendJob.id + ' acc=' + accJob.id + ' chat=' + chat.id)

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
    log('STEP1 tokens ok')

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

    // ============ ITEM 1-E (retomando do ponto onde a fase 1 parou) ============
    // pro tenta mudar price/address do próprio job → negado ou campos preservados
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
    req('P3B ITEM2-A GET', 'GET', '/api/collections/chats/records/' + chat.id, pro2Token)
    req('P3B ITEM2-A LIST', 'GET', '/api/collections/chats/records', pro2Token)
    req('P3B ITEM2-B GET', 'GET', '/api/collections/chats/records/' + chat.id, pro1Token)
    req('P3B ITEM2-C', 'PATCH', '/api/collections/chats/records/' + chat.id, pro2Token, {
      participant_ids: [pro2.id],
    })
    req('P3B ITEM2-D', 'POST', '/api/collections/chats/records', pro1Token, {
      job_id: accJob.id,
      participant_ids: [client.id, pro1.id],
    })

    // ============ ITEM 3 — job_photos ============
    req('P3B ITEM3-A', 'POST', '/api/collections/job_photos/records', pro2Token, {
      job_id: accJob.id,
      type: 'start',
    })

    const PNG_1PX_B64 =
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=='
    const binStr = atob(PNG_1PX_B64)
    const bytes = new Uint8Array(binStr.length)
    for (let i = 0; i < binStr.length; i++) bytes[i] = binStr.charCodeAt(i)
    const boundary = '----diagp3b'
    const buildMultipart = (jobId, type) => {
      let s =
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
      for (let i = 0; i < bytes.length; i++) s += String.fromCharCode(bytes[i])
      s += '\r\n--' + boundary + '--\r\n'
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
    req('P3B ITEM4-A', 'POST', '/api/collections/notifications/records', pro2Token, {
      user_id: client.id,
      title: 'Forjada',
      message: 'Notificação forjada',
      type: 'system',
    })

    try {
      const notifs = $app.findRecordsByFilter(
        'notifications',
        "user_id = '" + client.id + "'",
        '-created',
        10,
        0,
      )
      log('P3B ITEM4-B notifs_cliente=' + notifs.length)
    } catch (e2) {
      log('P3B ITEM4-B EXC ' + String(e2))
    }

    log('STEP9 fase2 done')
  } catch (e) {
    log('EXC fase2 ' + String(e))
  }

  globalThis.P3B2_RAN = true
})
