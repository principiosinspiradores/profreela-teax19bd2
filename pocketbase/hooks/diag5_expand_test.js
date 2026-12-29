// TEMPORÁRIO — DIAG5: prova empírica da máscara de expand (Teste D do pacote 2).
// Executa UMA VEZ no próprio carregamento do hook (o deploy dispara o teste e
// as linhas DIAG5 aparecem no log de hooks imediatamente). Cron 1x mantido só
// como fallback caso o load não consiga concluir (flag globalThis.DIAG5_RAN).
// Roda: cria usuário cliente + pro de teste, cria job como cliente via HTTP
// (regra 0062), PATCH de aceite como pro via HTTP (payload exato do front),
// lê o job como cliente com ?expand=pro_id, customer_id e loga UMA linha
// compacta com as chaves do expand. Depois APAGA os próprios registros de
// teste (autolimpeza) para deixar a base limpa.
// REMOVER ESTE ARQUIVO após ler o log.

const diag5Run = function () {
  if (globalThis.DIAG5_RAN && !$os.getenv('DIAG5_FORCE')) return false
  globalThis.DIAG5_RAN = true
  console.log('DIAG5 execução iniciada')

  const base = ($os.getenv('PB_INSTANCE_URL') || '').replace(/\/+$/, '')
  if (!base) {
    console.log('DIAG5 ERRO: PB_INSTANCE_URL ausente')
    return false
  }

  const stamp = Date.now()
  const clientEmail = 'diag5client' + stamp + '@diag5-test.invalid'
  const proEmail = 'diag5pro' + stamp + '@diag5-test.invalid'
  const password = 'Diag5!senha' + stamp

  let clientUser = null
  let proUser = null
  let job = null
  let svc = null

  try {
    // --- serviço (usa um existente; se não houver, cria) ---
    let services = []
    try {
      services = $app.findRecordsByFilter('services', '1=1', '', 1, 0)
    } catch (_) {}
    if (services.length > 0) {
      svc = services[0]
    } else {
      const svcCol = $app.findCollectionByNameOrId('services')
      svc = new Record(svcCol)
      svc.set('name', 'DIAG5 Serviço Temp')
      svc.set('base_price', 100)
      svc.set('description', 'registro de teste DIAG5')
      $app.save(svc)
    }

    // --- usuários (via $app: sem guard HTTP, é contexto de superusuário) ---
    const usersCol = $app.findCollectionByNameOrId('users')

    clientUser = new Record(usersCol)
    clientUser.set('email', clientEmail)
    clientUser.set('password', password)
    clientUser.set('name', 'DIAG5 cliente')
    clientUser.set('role', 'client')
    clientUser.set('status', 'active')
    clientUser.set('terms_accepted', true)
    clientUser.set('cpf', '11122233344')
    clientUser.set('phone', '11999990001')
    clientUser.set('latitude', -23.55)
    clientUser.set('longitude', -46.63)
    $app.save(clientUser)

    proUser = new Record(usersCol)
    proUser.set('email', proEmail)
    proUser.set('password', password)
    proUser.set('name', 'DIAG5 pro')
    proUser.set('role', 'pro')
    proUser.set('status', 'active')
    proUser.set('terms_accepted', true)
    proUser.set('profile_complete', true)
    proUser.set('cpf', '22233344456')
    proUser.set('phone', '11999990002')
    proUser.set('latitude', -23.56)
    proUser.set('longitude', -46.64)
    proUser.set('rating_avg', 4.5)
    proUser.set('rating_count', 12)
    $app.save(proUser)

    // --- tokens via HTTP ---
    const authClient = $http.send({
      url: base + '/api/collections/users/auth-with-password',
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ identity: clientEmail, password: password }),
      timeout: 15,
    })
    const clientToken = authClient.json && authClient.json.token ? authClient.json.token : ''
    const authPro = $http.send({
      url: base + '/api/collections/users/auth-with-password',
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ identity: proEmail, password: password }),
      timeout: 15,
    })
    const proToken = authPro.json && authPro.json.token ? authPro.json.token : ''
    if (!clientToken || !proToken) {
      console.log('DIAG5 ERRO: token vazio client=' + !!clientToken + ' pro=' + !!proToken)
      return false
    }

    // --- job como cliente via HTTP (createRule 0062: customer_id = próprio) ---
    const scheduledAt = new Date(Date.now() + 48 * 3600000).toISOString()
    const createRes = $http.send({
      url: base + '/api/collections/jobs/records',
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: clientToken },
      body: JSON.stringify({
        customer_id: clientUser.getString('id'),
        pro_id: '',
        service_id: svc.getString('id'),
        status: 'pending',
        price: 130,
        hours: 4,
        type: 'scheduled',
        scheduled_at: scheduledAt,
        address: 'Rua DIAG5 Teste, 100 - Sao Paulo, SP',
      }),
      timeout: 15,
    })
    if (createRes.statusCode >= 300) {
      console.log('DIAG5 ERRO: POST job ' + createRes.statusCode)
      return false
    }
    const jobId = createRes.json && createRes.json.id ? createRes.json.id : ''
    if (!jobId) {
      console.log('DIAG5 ERRO: job sem id')
      return false
    }

    // --- PATCH de aceite como pro (payload exato do front) ---
    const patchRes = $http.send({
      url: base + '/api/collections/jobs/records/' + jobId,
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Authorization: proToken },
      body: JSON.stringify({
        status: 'accepted',
        pro_id: proUser.getString('id'),
        accepted_at: new Date().toISOString(),
      }),
      timeout: 15,
    })

    // --- leitura como cliente com expand ---
    const getRes = $http.send({
      url: base + '/api/collections/jobs/records/' + jobId + '?expand=pro_id,customer_id',
      method: 'GET',
      headers: { Authorization: clientToken },
      timeout: 15,
    })

    if (getRes.json && getRes.json.expand) {
      const exp = getRes.json.expand
      const probe = function (rel) {
        const r = exp[rel]
        if (!r) return 'DIAG5 expand ' + rel + ': AUSENTE no expand'
        const keys = Object.keys(r).sort().join(',')
        const has = function (f) {
          const v = r[f]
          const present = v !== undefined && v !== null && v !== ''
          return f + '=' + (present ? 'presente' : 'ausente')
        }
        return (
          'DIAG5 expand ' +
          rel +
          ' keys: [' +
          keys +
          '] ' +
          ['cpf', 'email', 'latitude', 'longitude', 'name', 'phone', 'rating_avg', 'avatar']
            .map(has)
            .join(' ') +
          ' status=' +
          (getRes.json.status || '') +
          ' patch=' +
          patchRes.statusCode
        )
      }
      console.log(probe('pro_id'))
      console.log(probe('customer_id'))
    } else {
      console.log('DIAG5 ERRO: GET ' + getRes.statusCode + ' sem expand')
    }
  } catch (err) {
    console.log('DIAG5 ERRO: ' + err)
  }

  // --- autolimpeza (sempre, mesmo com erro parcial) ---
  // 1. jobs de teste (por customer_id, cobre o job criado e o reaberto)
  if (clientUser) {
    try {
      const testJobs = $app.findRecordsByFilter(
        'jobs',
        "customer_id = '" + clientUser.getString('id') + "'",
        '',
        50,
        0,
      )
      for (let j = 0; j < testJobs.length; j++) {
        try {
          $app.delete(testJobs[j])
        } catch (_) {}
      }
    } catch (_) {}
  }
  // 2. notifications de teste
  try {
    const notifCol = $app.findCollectionByNameOrId('notifications')
    for (let u = 0; u < [clientUser, proUser].length; u++) {
      const u2 = [clientUser, proUser][u]
      if (!u2) continue
      const notifs = $app.findRecordsByFilter(
        'notifications',
        "user_id = '" + u2.getString('id') + "'",
        '',
        50,
        0,
      )
      for (let i = 0; i < notifs.length; i++) {
        try {
          $app.delete(notifs[i])
        } catch (_) {}
      }
    }
  } catch (_) {}
  // 3. chats de teste
  if (clientUser) {
    try {
      const chats = $app.findRecordsByFilter(
        'chats',
        "job_id = '" + (job ? job.getString('id') : '___') + "'",
        '',
        10,
        0,
      )
      for (let c = 0; c < chats.length; c++) {
        try {
          $app.delete(chats[c])
        } catch (_) {}
      }
    } catch (_) {}
  }
  // 4. usuários de teste
  try {
    if (clientUser) $app.delete(clientUser)
  } catch (_) {}
  try {
    if (proUser) $app.delete(proUser)
  } catch (_) {}
  // 5. serviço criado (só se foi criado por este teste)
  try {
    if (svc && svc.getString('name') === 'DIAG5 Serviço Temp') $app.delete(svc)
  } catch (_) {}

  console.log('DIAG5 fim da execução (registros de teste apagados)')
  return true
}

// --- execução 1x no carregamento do hook ---
try {
  const ok = diag5Run()
  if (!ok) {
    // falhou no load (ex.: HTTP ainda não escuta): libera o cron para tentar de novo
    globalThis.DIAG5_RAN = false
    console.log('DIAG5 load não concluiu — cron diag5_expand_once tentará novamente')
  } else {
    console.log('DIAG5 execução no load do hook concluída')
  }
} catch (e) {
  globalThis.DIAG5_RAN = false
  console.log('DIAG5 ERRO no load: ' + e)
}

// --- fallback: cron 1x (só faz algo se o load não concluiu) ---
cronAdd('diag5_expand_once', '*/10 * * * *', diag5Run)
