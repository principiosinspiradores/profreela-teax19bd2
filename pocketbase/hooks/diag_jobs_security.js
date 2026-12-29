// Hook de DIAGNÓSTICO TEMPORÁRIO — pacote 2 de segurança (jobs).
// Cron que roda a cada 1 minuto, executa os testes A–F UMA vez via HTTP real
// contra o PRÓPRIO backend (as regras ao vivo das coleções), imprime cada
// resultado com console.log no formato "DIAG_TEST [X] ..." e depois apaga
// os registros de teste e remove o próprio cron (cronRemove).
// REMOVER o arquivo inteiro na etapa de limpeza seguinte.

cronAdd('diag_jobs_security_once', '*/1 * * * *', () => {
  if (globalThis.DIAG_JOBS_SEC_RAN === 'run6') return
  globalThis.DIAG_JOBS_SEC_RAN = 'run6'
  if ($os.getenv('DIAG2_FORCE') !== 'true') {
    console.log('DIAG_TEST [BOOT] DIAG2_FORCE ausente — cron inativo')
    return
  }

  // -- helpers -----------------------------------------------------------------

  const BASE_URL = 'https://profreela-91a19.shrd02.internal.goskip.dev'
  const EMAIL_DOMAIN = '@diag-test.invalid'
  const PASS = 'DiagSenha123!X'

  function log(test, label, status, body) {
    let bodyStr
    try {
      bodyStr = JSON.stringify(body)
    } catch (_) {
      bodyStr = String(body)
    }
    if (bodyStr && bodyStr.length > 900) bodyStr = bodyStr.substring(0, 900) + '...'
    console.log('DIAG_TEST [' + test + '] ' + label + ' status=' + status + ' body=' + bodyStr)
  }

  function fail(test, label, err) {
    console.log('DIAG_TEST [' + test + '] ' + label + ' ERROR=' + String(err))
  }

  function findUserByEmail(email) {
    try {
      return $app.findFirstRecordByFilter('users', 'email = "' + email + '"')
    } catch (_) {
      return null
    }
  }

  function createUser(email, role, extras) {
    const existing = findUserByEmail(email)
    if (existing) return existing
    const col = $app.findCollectionByNameOrId('users')
    const rec = new Record(col)
    rec.set('email', email)
    rec.setPassword(PASS)
    rec.set('name', 'DIAG ' + role)
    rec.set('role', role)
    rec.set('status', 'active')
    rec.set('terms_accepted', true)
    rec.set('emailVisibility', false)
    rec.set('profile_complete', true)
    if (extras) {
      for (const k in extras) {
        rec.set(k, extras[k])
      }
    }
    $app.save(rec)
    return findUserByEmail(email)
  }

  function deleteJobsOfUser(userId) {
    let jobs = []
    try {
      jobs = $app.findRecordsByFilter(
        'jobs',
        "customer_id = '" + userId + "' || pro_id = '" + userId + "'",
        '',
        200,
        0,
      )
    } catch (_) {
      return 0
    }
    let n = 0
    for (let i = 0; i < jobs.length; i++) {
      try {
        $app.delete(jobs[i])
        n++
      } catch (_) {}
    }
    return n
  }

  function deleteUser(email) {
    const u = findUserByEmail(email)
    if (!u) return false
    deleteJobsOfUser(u.id)
    try {
      $app.delete(u)
    } catch (_) {
      return false
    }
    return true
  }

  // Executa UMA requisição HTTP crua contra o próprio backend e devolve
  // { status, json } — como o app faria, exercitando as regras ao vivo.
  function http(method, path, token, bodyObj) {
    const headers = { 'Content-Type': 'application/json' }
    if (token) {
      headers['Authorization'] = token
    }
    let res
    try {
      res = $http.send({
        url: BASE_URL + path,
        method: method,
        headers: headers,
        body: bodyObj ? JSON.stringify(bodyObj) : null,
        timeout: 20,
      })
    } catch (err) {
      return { status: 0, json: { error: String(err) } }
    }
    let j = res.json
    if (j === null || j === undefined) {
      try {
        j = JSON.parse(res.raw)
      } catch (_) {
        j = res.raw
      }
    }
    return { status: res.statusCode, json: j }
  }

  function login(email) {
    const r = http('POST', '/api/collections/users/auth-with-password', '', {
      identity: email,
      password: PASS,
    })
    const ok = r.status === 200 && r.json && r.json.token
    return {
      ok: ok,
      token: ok ? r.json.token : '',
      id: ok && r.json.record ? r.json.record.id : '',
    }
  }

  // -- setup --------------------------------------------------------------------

  const ts = Date.now()
  const clientEmail = 'diagclient' + ts + EMAIL_DOMAIN
  const proEmail = 'diagpro' + ts + EMAIL_DOMAIN
  const victimEmail = 'diagvictim' + ts + EMAIL_DOMAIN
  let clientUser = null
  let proUser = null
  let victimUser = null
  try {
    clientUser = createUser(clientEmail, 'client', {
      cpf: '11144477735',
      latitude: -23.55,
      longitude: -46.63,
      phone: '11999990001',
    })
    proUser = createUser(proEmail, 'pro', {
      cpf: '22233344456',
      latitude: -23.56,
      longitude: -46.64,
      phone: '11999990002',
      rating_avg: 4.5,
      rating_count: 12,
    })
    victimUser = createUser(victimEmail, 'pro', {
      cpf: '33344455567',
      latitude: -23.57,
      longitude: -46.65,
      phone: '11999990003',
      rating_avg: 4.0,
      rating_count: 5,
    })
  } catch (err) {
    fail('SETUP', 'criar usuários de teste', err)
    globalThis.DIAG_JOBS_SEC_RAN = false
    return
  }
  if (!clientUser || !proUser || !victimUser) {
    log('SETUP', 'FALHA ao criar usuários de teste', 0, '')
    globalThis.DIAG_JOBS_SEC_RAN = false
    return
  }
  log(
    'SETUP',
    'usuários criados',
    200,
    JSON.stringify({
      client: clientUser.id,
      pro: proUser.id,
      victim: victimUser.id,
    }),
  )

  // -- testes A–F (HTTP real) ---------------------------------------------------

  // service_id real (obrigatório pela coleção jobs): usa um serviço existente,
  // ou cria um de teste se a coleção estiver vazia.
  let serviceId = ''
  try {
    const svc = $app.findRecordsByFilter('services', '', '', 1, 0)
    if (svc.length > 0) {
      serviceId = svc[0].id
    } else {
      const svcCol = $app.findCollectionByNameOrId('services')
      const svcRec = new Record(svcCol)
      svcRec.set('name', 'DIAG svc')
      svcRec.set('base_price', 100)
      svcRec.set('description', 'DIAG temp')
      svcRec.set('icon', 'wrench')
      $app.save(svcRec)
      serviceId = svcRec.id
      globalThis.DIAG_SVC_ID = serviceId
    }
  } catch (errSvc) {
    fail('SETUP', 'resolver service_id', errSvc)
  }
  log('SETUP', 'service_id', serviceId ? 200 : 0, serviceId)

  let jobId = ''
  try {
    // A) Login do cliente → 200; POST jobs com customer_id=próprio, sem pro_id → 200
    const loginC = login(clientEmail)
    log('A', 'login cliente', loginC.ok ? 200 : loginC.status, loginC.ok ? 'ok' : loginC.json)
    if (loginC.ok) {
      const create = http('POST', '/api/collections/jobs/records', loginC.token, {
        customer_id: loginC.id,
        service_id: serviceId,
        price: 100,
        address: 'DIAG A',
        title: 'DIAG A',
        description: 'Job de diagnóstico A',
        status: 'pending',
        scheduled_at: new Date(Date.now() + 3600_000).toISOString().replace(/\.\d+Z$/, '.000Z'),
      })
      log(
        'A',
        'POST jobs customer_id=próprio, sem pro_id (esperado 200)',
        create.status,
        create.json,
      )
      jobId = (create.json && create.json.id) || ''
    } else {
      log('A', 'FALHA no login do cliente, sem jobId', 0, '')
    }

    // B) Login do pro → POST jobs forjando vínculo → 400/403, nunca 200
    const loginP = login(proEmail)
    log('B', 'login pro', loginP.ok ? 200 : loginP.status, loginP.ok ? 'ok' : loginP.json)
    if (loginP.ok) {
      const forged1 = http('POST', '/api/collections/jobs/records', loginP.token, {
        customer_id: loginC.id,
        pro_id: victimUser.id,
        service_id: serviceId,
        price: 100,
        address: 'DIAG B1',
        title: 'DIAG B1',
        description: 'Forjar vínculo: customer real, pro vítima',
        status: 'pending',
      })
      log(
        'B',
        'POST jobs customer=cliente real, pro=vítima (esperado 400/403)',
        forged1.status,
        forged1.json,
      )

      const forged2 = http('POST', '/api/collections/jobs/records', loginP.token, {
        customer_id: loginP.id,
        pro_id: victimUser.id,
        service_id: serviceId,
        price: 100,
        address: 'DIAG B2',
        title: 'DIAG B2',
        description: 'Forjar vínculo: customer=próprio pro, pro vítima',
        status: 'pending',
      })
      log(
        'B',
        'POST jobs customer=próprio pro, pro=vítima (esperado 400/403)',
        forged2.status,
        forged2.json,
      )
    } else {
      log('B', 'FALHA no login do pro, pulando teste B', 0, '')
    }

    // C) POST jobs sem token → 401/403
    const anon = http('POST', '/api/collections/jobs/records', '', {
      customer_id: 'qualquer',
      service_id: serviceId,
      price: 100,
      address: 'DIAG C',
      title: 'DIAG C',
      description: 'POST anônimo',
      status: 'pending',
    })
    log('C', 'POST jobs sem token (esperado 401/403)', anon.status, anon.json)

    if (jobId) {
      // D) Cliente lê o próprio job com expand=pro_id → o expand NÃO pode vazar
      //    cpf/email/latitude/longitude do pro; DEVE ter name/avatar/rating.
      const readD = http(
        'GET',
        "/api/collections/jobs/records?filter=(id='" + jobId + "')&expand=pro_id",
        loginC.token,
        null,
      )
      let expandKeys = []
      let leaked = []
      let missing = []
      const b = readD.json
      if (b && b.items && b.items.length > 0 && b.items[0].expand && b.items[0].expand.pro_id) {
        const exp = b.items[0].expand.pro_id
        expandKeys = Object.keys(exp)
        const forbidden = ['cpf', 'email', 'latitude', 'longitude']
        for (let i = 0; i < forbidden.length; i++) {
          if (Object.prototype.hasOwnProperty.call(exp, forbidden[i])) leaked.push(forbidden[i])
        }
        const expected = ['name', 'avatar', 'rating_avg', 'rating_count', 'phone']
        for (let i = 0; i < expected.length; i++) {
          if (!Object.prototype.hasOwnProperty.call(exp, expected[i])) missing.push(expected[i])
        }
      } else {
        expandKeys = ['<expand.pro_id ausente ou sem items>']
        missing = ['<expand.pro_id ausente ou sem items>']
      }
      log('D', 'GET jobs com expand=pro_id (status)', readD.status, '')
      log('D', 'chaves do expand', 0, JSON.stringify(expandKeys))
      log(
        'D',
        'CAMPOS PROIBIDOS PRESENTES (deve ser [])',
        leaked.length ? 1 : 0,
        JSON.stringify(leaked),
      )
      log(
        'D',
        'CAMPOS ESPERADOS AUSENTES (deve ser [])',
        missing.length ? 1 : 0,
        JSON.stringify(missing),
      )

      // E) Segundo cliente tenta ler o job do primeiro → 404/negado; via lista → não aparece.
      const email2 = 'diagclient2' + ts + EMAIL_DOMAIN
      let created2 = false
      try {
        const u2 = createUser(email2, 'client', {})
        created2 = !!u2
      } catch (err2) {
        fail('E', 'criar segundo cliente', err2)
      }
      if (created2) {
        const login2 = login(email2)
        if (login2.ok) {
          const readOne = http('GET', '/api/collections/jobs/records/' + jobId, login2.token, null)
          log(
            'E',
            'GET job de outro cliente por id (esperado 404/negado)',
            readOne.status,
            readOne.json,
          )
          const readList = http(
            'GET',
            "/api/collections/jobs/records?filter=(id='" + jobId + "')",
            login2.token,
            null,
          )
          let appeared = !!(readList.json && readList.json.items && readList.json.items.length > 0)
          log(
            'E',
            'GET lista com filter do job de outro cliente (esperado items=[])',
            readList.status,
            readList.json,
          )
          log(
            'E',
            'job apareceu na lista de outro cliente? (deve ser false)',
            appeared ? 1 : 0,
            String(appeared),
          )
        } else {
          log('E', 'FALHA no login do segundo cliente', 0, '')
        }
        deleteUser(email2)
      }
    }

    if (jobId) {
      // F) O pro de teste aceita a oferta (PATCH legítimo) → 200; depois GET com
      //    expand=pro_id mostra o pro. Se o PATCH legítimo for bloqueado → REGRESSÃO.
      const loginF = login(proEmail)
      if (loginF.ok) {
        const patch = http('PATCH', '/api/collections/jobs/records/' + jobId, loginF.token, {
          status: 'accepted',
          pro_id: loginF.id,
        })
        log('F', 'PATCH legítimo aceitar oferta (esperado 200)', patch.status, patch.json)
        if (patch.status !== 200) {
          log(
            'F',
            '*** REGRESSÃO: PATCH legítimo do pro foi BLOQUEADO ***',
            patch.status,
            patch.json,
          )
        }
        const readF = http(
          'GET',
          '/api/collections/jobs/records/' + jobId + '?expand=pro_id',
          loginC.token,
          null,
        )
        let proId = ''
        if (readF.json && readF.json.expand && readF.json.expand.pro_id) {
          proId = readF.json.expand.pro_id.id || ''
        }
        log(
          'F',
          'GET com expand=pro_id após aceitar (id do pro deve ser o do teste)',
          readF.status,
          proId || readF.json,
        )
      } else {
        log('F', 'FALHA no login do pro, pulando teste F', 0, '')
      }
    }
  } catch (err) {
    fail('RUN', 'executar testes A-F', err)
  }

  // -- cleanup: apagar registros de teste ----------------------------------------

  let deleted = { users: 0, jobs: 0, services: 0 }
  try {
    deleted.jobs += deleteJobsOfUser(clientUser.id)
    deleted.jobs += deleteJobsOfUser(proUser.id)
    deleted.jobs += deleteJobsOfUser(victimUser.id)
    if (deleteUser(clientEmail)) deleted.users++
    if (deleteUser(proEmail)) deleted.users++
    if (deleteUser(victimEmail)) deleted.users++
    // Resquícios da run anterior (run4): usuários DIAG que sobraram.
    deleted.jobs += deleteJobsOfUser('w5935wzph6nn5mi')
    deleted.jobs += deleteJobsOfUser('inm3qjjv7db92ml')
    deleted.jobs += deleteJobsOfUser('q20ogpbtxuqjuzf')
    if (deleteUser('diag1798561197@exemplo.teste')) deleted.users++
    if (deleteUser('diagpro1798565040057@diag-test.invalid')) deleted.users++
    if (deleteUser('diagvictim1798565040057@diag-test.invalid')) deleted.users++
    if (globalThis.DIAG_SVC_ID) {
      try {
        $app.delete($app.findRecordById('services', globalThis.DIAG_SVC_ID))
        deleted.services++
      } catch (_) {}
    }
    log('CLEANUP', 'registros de teste apagados', 200, JSON.stringify(deleted))
  } catch (err) {
    fail('CLEANUP', 'apagar registros de teste', err)
  }

  // -- remove o próprio cron para não rodar de novo -------------------------------

  try {
    cronRemove('diag_jobs_security_once')
    console.log('DIAG_TEST [DONE] cron diag_jobs_security_once removido após execução única')
  } catch (err) {
    fail('DONE', 'remover cron', err)
  }
})
