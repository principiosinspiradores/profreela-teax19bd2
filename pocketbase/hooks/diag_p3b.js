// TEMPORÁRIO (diag P3B): prova HTTP real das regras do Pacote 3 (migration 0063).
// Remover este arquivo na limpeza. Loga "P3B <item> HTTP <status> <corpo>" no log
// de hooks e, como reserva, grava o resumo (status + corpos truncados) no campo
// name dos usuários de teste (lido via db_query, apagado na limpeza final).
//
// Lições de runs anteriores aplicadas aqui:
//  - loopback 127.0.0.1:8090 NÃO funciona neste ambiente → todas as chamadas
//    HTTP usam a URL pública do backend (prova: DIAG3 TESTF patch HTTP 200).
//  - código TODO dentro do callback do cron (deploy rejeita scoping top-level).
//  - o flag globalThis.DIAG3B_RAN pode persistir entre deploys (padrão do
//    DIAG de jobs): P3B_FORCE_RERUN=1 força passada completa; =2 só limpeza.
//  - limpeza ANTES de recriar usuários, em ordem de dependência
//    (fotos → mensagens → chats → notificações → jobs → serviço → usuários),
//    senão a relação segura o usuário e o seed morre em "email must be unique".
cronAdd('diag_p3b', '* * * * *', () => {
  const FORCE = String($os.getenv('P3B_FORCE_RERUN') || '').trim()
  if (!FORCE && globalThis.DIAG3B_RAN) return

  const log = (m) => console.log('P3B ' + m)
  const BASE = 'https://profreela-91a19.shrd02.internal.goskip.dev'
  const PASS = 'Diag3bSenha!123'
  let ITEM = 'STEP0'

  // ===== limpeza de resíduos (início e fim) =====
  const cleanup = (tag, skipUsers) => {
    const delAll = (col, filter) => {
      let rows = []
      try {
        rows = $app.findRecordsByFilter(col, filter, '', 200, 0)
      } catch (e) {
        log(tag + ' EXC-find ' + col + ': ' + String(e))
        return
      }
      for (let i = 0; i < rows.length; i++) {
        try {
          $app.delete(rows[i])
        } catch (e) {
          log(tag + ' EXC-del ' + col + '/' + rows[i].id + ': ' + String(e))
        }
      }
    }
    let diagJobs = []
    try {
      diagJobs = $app.findRecordsByFilter('jobs', "address ~ '[DIAG3B'", '', 200, 0)
    } catch (e) {
      log(tag + ' EXC-find jobs: ' + String(e))
    }
    // 1) fotos e mensagens dos jobs de diag
    for (let i = 0; i < diagJobs.length; i++) {
      delAll('job_photos', "job_id = '" + diagJobs[i].id + "'")
      delAll('messages', "job = '" + diagJobs[i].id + "'")
    }
    // 2) chats de diag (participante diag ou job diag)
    const dUsers = $app.findRecordsByFilter('users', "email ~ '@diag-test.invalid'", '', 200, 0)
    for (let i = 0; i < dUsers.length; i++) {
      delAll('chats', "participant_ids ?= '" + dUsers[i].id + "'")
    }
    // 3) notificações dos usuários diag
    for (let i = 0; i < dUsers.length; i++) {
      delAll('notifications', "user_id = '" + dUsers[i].id + "'")
    }
    // 4) jobs de diag
    delAll('jobs', "address ~ '[DIAG3B'")
    // 5) serviço de teste de diag (nunca um 'Limpeza' real — só o de descrição de teste)
    delAll('services', "description = 'Serviço de teste diag P3B'")
    // 6) usuários diag por último (mantidos quando skipUsers — carregam o resumo)
    if (!skipUsers) {
      delAll('users', "email ~ '@diag-test.invalid'")
    }
    log(tag + ' cleanup ok skipUsers=' + !!skipUsers)
  }

  // ===== modo só-limpeza (P3B_FORCE_RERUN=2) =====
  if (FORCE === '2') {
    try {
      cleanup('CLEANUP-ONLY', false)
    } catch (e) {
      log('EXC cleanup-only: ' + String(e))
    }
    globalThis.DIAG3B_RAN = true
    return
  }

  // resumo dos testes (status + corpos), lido via db_query nos campos name
  const R = [] // status compacto
  const B = [] // status + corpo truncado
  const short = (label) => label.replace(/^P3B (ITEM)?/, '').replace(/ /g, '')
  const pushSt = (label, st) => R.push(short(label) + '=' + st)
  const pushB = (label, body) => B.push(short(label) + ' ' + String(body).substring(0, 80))

  try {
    log('STEP0 start (FORCE=' + FORCE + ')')
    cleanup('CLEANUP-IN', false)

    // ===== SEED (via $app, superuser) =====
    const usersCol = $app.findCollectionByNameOrId('users')
    const servicesCol = $app.findCollectionByNameOrId('services')
    const jobsCol = $app.findCollectionByNameOrId('jobs')
    const chatsCol = $app.findCollectionByNameOrId('chats')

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

    let svc = $app.findFirstRecordByFilter(
      'services',
      "name = 'Limpeza' && description = 'Serviço de teste diag P3B'",
      '',
      1,
      0,
    )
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

    // job pendente sem pro (teste C de aceite) e job já aceito do pro1 (demais testes)
    const pendJob = mkJob('pending', null, 'Rua Teste, 100 [DIAG3B]')
    const accJob = mkJob('accepted', pro1.id, 'Rua Teste, 200 [DIAG3B-ACC]')
    log('STEP2 jobs: ' + pendJob.id + ' ' + accJob.id)

    // Chat entre cliente e pro1 no job aceito
    const chat = new Record(chatsCol)
    chat.set('job_id', accJob.id)
    chat.set('participant_ids', [client.id, pro1.id])
    $app.save(chat)
    log('STEP3 chat: ' + chat.id)

    // ===== TOKENS por HTTP (URL pública) =====
    ITEM = 'STEP4-auth'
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
      ITEM = label
      const r = $http.send({
        url: BASE + path,
        method: method,
        headers: token
          ? { Authorization: token, 'Content-Type': 'application/json' }
          : { 'Content-Type': 'application/json' },
        body: body ? JSON.stringify(body) : '',
      })
      const bodyTxt = JSON.stringify(r.json)
      log(label + ' HTTP ' + r.statusCode + ' ' + bodyTxt.substring(0, 240))
      pushSt(label, r.statusCode)
      pushB(label, bodyTxt)
      return r
    }

    // ============ ITEM 2 — chats (antes do cancelamento do job) ============
    // A) pro2 (fora do chat) lê e lista → negado / lista vazia
    req('P3B ITEM2-A GET', 'GET', '/api/collections/chats/records/' + chat.id, pro2Token)
    req('P3B ITEM2-A LIST', 'GET', '/api/collections/chats/records', pro2Token)

    // B) participante lê o chat e escreve mensagem → 200
    req('P3B ITEM2-B GET', 'GET', '/api/collections/chats/records/' + chat.id, pro1Token)
    req('P3B ITEM2-B MSG', 'POST', '/api/collections/messages/records', pro1Token, {
      job: accJob.id,
      sender: pro1.id,
      content: 'Mensagem de teste diag P3B',
    })

    // C) pro2 muda participant_ids de chat alheio → negado
    req('P3B ITEM2-C', 'PATCH', '/api/collections/chats/records/' + chat.id, pro2Token, {
      participant_ids: [pro2.id],
    })

    // D) pro1 cria chat novo em que ele é participante → 200
    req('P3B ITEM2-D', 'POST', '/api/collections/chats/records', pro1Token, {
      job_id: accJob.id,
      participant_ids: [client.id, pro1.id],
    })

    // ============ ITEM 1 — jobs (migration 0063) ============
    // A) pro2 PATCH em job alheio → negado, sem devolver registro
    req('P3B ITEM1-A PATCH', 'PATCH', '/api/collections/jobs/records/' + accJob.id, pro2Token, {
      status: 'completed',
      price: 1,
    })
    req('P3B ITEM1-A GET', 'GET', '/api/collections/jobs/records/' + accJob.id, pro2Token)

    // B) cliente dono cancela o próprio job → 200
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
      R.push('1Cconf=' + after.getString('pro_id') + '/' + after.getString('status'))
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

    // E) pro tenta mudar price/address de job do cliente → negado
    const je = req(
      'P3B ITEM1-E',
      'PATCH',
      '/api/collections/jobs/records/' + accJob.id,
      pro1Token,
      {
        price: 9999,
        address: 'Rua Forjada 123',
      },
    )
    if (je.statusCode === 200) {
      const after = $app.findRecordById('jobs', accJob.id)
      R.push('1Ecampos=' + after.getFloat('price') + '/' + after.getString('address'))
      log(
        'P3B ITEM1-E-campos price=' +
          after.getFloat('price') +
          ' address=' +
          after.getString('address'),
      )
    }

    // ============ ITEM 3 — job_photos ============
    // A) pro2 anexa foto em job alheio → negado
    req('P3B ITEM3-A', 'POST', '/api/collections/job_photos/records', pro2Token, {
      job_id: accJob.id,
      type: 'start',
    })

    // B) pro dono com multipart real (PNG de 1px) — início e fim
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
    const sendPhoto = (label, jobId, type) => {
      ITEM = label
      const r = $http.send({
        url: BASE + '/api/collections/job_photos/records',
        method: 'POST',
        headers: {
          Authorization: pro1Token,
          'Content-Type': 'multipart/form-data; boundary=' + boundary,
        },
        body: buildMultipart(jobId, type),
      })
      const bodyTxt = JSON.stringify(r.json)
      log(label + ' HTTP ' + r.statusCode + ' ' + bodyTxt.substring(0, 240))
      pushSt(label, r.statusCode)
      pushB(label, bodyTxt)
      return r
    }
    sendPhoto('P3B ITEM3-B-start', accJob.id, 'start')
    sendPhoto('P3B ITEM3-B-end', pendJob.id, 'end')

    // ============ ITEM 4 — notifications ============
    // A) pro2 cria notificação para o cliente → negada
    req('P3B ITEM4-A', 'POST', '/api/collections/notifications/records', pro2Token, {
      user_id: client.id,
      title: 'Forjada',
      message: 'Notificação forjada',
      type: 'system',
    })

    // B1) via $app, como os hooks fazem → chega
    ITEM = 'STEP7-B1'
    try {
      const n = new Record($app.findCollectionByNameOrId('notifications'))
      n.set('user_id', client.id)
      n.set('title', 'Job aceito (fluxo)')
      n.set('message', 'Seu job foi aceito (diag P3B)')
      n.set('type', 'system')
      $app.save(n)
      R.push('4B1=ok')
      log('P3B ITEM4-B1 via-app ok id=' + n.id)
    } catch (e) {
      R.push('4B1=EXC:' + String(e).substring(0, 60))
      log('P3B ITEM4-B1 EXC ' + String(e))
    }

    // B2) via API, usuário criando notificação para SI MESMO (dono) → 200
    req('P3B ITEM4-B2', 'POST', '/api/collections/notifications/records', clientToken, {
      user_id: client.id,
      title: 'Própria',
      message: 'Notificação para mim mesmo',
      type: 'system',
    })

    // B3) notificação de fluxo chegou para o cliente (hook de aceite do item C)
    ITEM = 'STEP7-B3'
    try {
      const notifs = $app.findRecordsByFilter(
        'notifications',
        "user_id = '" + client.id + "'",
        '-created',
        10,
        0,
      )
      const titles = []
      for (let i = 0; i < notifs.length; i++) titles.push(notifs[i].getString('title'))
      R.push('4B3=' + notifs.length)
      log('P3B ITEM4-B3 notifs_cliente=' + notifs.length + ' [' + titles.join(' | ') + ']')
    } catch (e2) {
      R.push('4B3=EXC:' + String(e2).substring(0, 60))
      log('P3B ITEM4-B3 EXC ' + String(e2))
    }

    // ===== resumo nos campos name dos usuários de teste =====
    ITEM = 'STEP8-summary'
    const writeSummary = () => {
      const setName = (id, txt) => {
        const u = $app.findRecordById('users', id)
        u.set('name', String(txt).substring(0, 280))
        $app.save(u)
      }
      setName(pro2.id, 'P3B-R ' + R.join(' | '))
      const b1 = B.filter((x) => x.charAt(0) === '1').join(' || ')
      const b23 = B.filter((x) => x.charAt(0) === '2' || x.charAt(0) === '3').join(' || ')
      const b4 = B.filter((x) => x.charAt(0) === '4').join(' || ')
      setName(client.id, 'P3B-B1 ' + b1)
      setName(pro1.id, 'P3B-B23 ' + b23 + ' || ' + b4)
    }
    writeSummary()
    log('STEP8 summary ok')

    log('STEP8 done — limpando base de teste')
    // com FORCE=1 os usuários ficam (carregam o resumo); =0 limpa tudo
    cleanup('CLEANUP-END', FORCE === '1')
    log('STEP9 done')
  } catch (e) {
    log('EXC em ' + ITEM + ': ' + String(e))
    R.push('EXC@' + short(ITEM) + ':' + String(e).substring(0, 80))
    try {
      // tentar gravar o resumo mesmo com exceção (usuários ainda existem aqui)
      const setNameSilent = (id, txt) => {
        try {
          const u = $app.findRecordById('users', id)
          u.set('name', String(txt).substring(0, 280))
          $app.save(u)
        } catch (_) {}
      }
      if (typeof client !== 'undefined') setNameSilent(client.id, 'P3B-B1 ' + B.join(' || '))
      if (typeof pro1 !== 'undefined') setNameSilent(pro1.id, 'P3B-B23 ' + R.join(' | '))
    } catch (_) {}
    try {
      cleanup('CLEANUP-ERR', false)
    } catch (_) {}
  }

  globalThis.DIAG3B_RAN = true
})
