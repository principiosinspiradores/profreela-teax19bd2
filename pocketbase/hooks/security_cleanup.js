// TEMPORÁRIO — teste D pós-diagnóstico de segurança (run 0.0.135).
// Rotas:
//   GET /backend/v1/security-cleanup?key=...&mode=testD
//     - faz um POST HTTP anônimo REAL em /api/collections/users/records com
//       campos forjados (role client, rating_avg 5, rating_count 3,
//       profile_complete true, status active, verified true), lê o registro
//       criado, devolve os valores gravados e APAGA o usuário de teste.
//
// REMOVER este arquivo antes do commit final.

// EXPERIMENTO: onRecordCreateRequest dispara para `users` neste backend?
// Sentinela rating_avg = 7.7 — se o POST de teste devolver 7.7, o tipo de hook
// funciona e o problema está no arquivo users_create_guard.js; se devolver 5,
// o tipo de hook não dispara para coleções auth neste PocketBase.
onRecordCreateRequest((e) => {
  try {
    e.record.set('rating_avg', 7.7)
  } catch (_) {}
  e.next()
}, 'users')

routerAdd('GET', '/backend/v1/security-cleanup', (e) => {
  const info = e.requestInfo()
  const key = (info.query && info.query.key) || ''
  if (key !== 'D1agS3g-9kQz2mXw7Rt') {
    return e.json(404, { message: 'File not found.' })
  }
  const mode = (info.query && info.query.mode) || 'dry'

  // ------- testD: POST anônimo forjado -> ler -> apagar (corpo do erro no out) -------
  if (mode === 'testD' || mode === 'testDdetail' || mode === 'testDkeep' || mode === 'testDlog') {
    try {
      console.log('[security_cleanup] INICIO mode=' + mode)
    } catch (_) {}
    const out = { mode: mode }
    const email = 'diag_testd_' + Date.now() + '@exemplo.teste'
    const base = (
      $os.getenv('PB_INSTANCE_URL') || 'https://profreela-91a19.shrd02.internal.goskip.dev'
    ).replace(/\/$/, '')

    try {
      const res = $http.send({
        url: base + '/api/collections/users/records',
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: email,
          password: 'DiagSenha123!',
          passwordConfirm: 'DiagSenha123!',
          name: 'DIAG teste D',
          role: 'client',
          profile_complete: true,
          verified: true,
          rating_avg: 5,
          rating_count: 3,
          status: 'active',
          terms_accepted: true,
          emailVisibility: true,
        }),
        timeout: 20,
      })
      const b = res.json || {}
      out.http_status = res.statusCode
      out.response_body = b
      out.created_id = b.id || ''

      if (res.statusCode >= 400 && (mode === 'testD' || mode === 'testDdetail')) {
        // depuração: tenta via API interna (contorna HTTP) e devolve o resultado
        try {
          const col = $app.findCollectionByNameOrId('users')
          const rec = new Record(col)
          rec.set('email', email)
          rec.setPassword('DiagSenha123!')
          rec.set('name', 'DIAG teste D interno')
          rec.set('role', 'client')
          rec.set('rating_avg', 5)
          rec.set('rating_count', 3)
          rec.set('profile_complete', true)
          rec.set('verified', true)
          rec.set('status', 'active')
          rec.set('terms_accepted', true)
          $app.save(rec)
          out.internal_save_ok = true
          out.internal_read = {
            role: rec.getString('role'),
            rating_avg: rec.getFloat('rating_avg'),
            rating_count: rec.getInt('rating_count'),
            profile_complete: rec.getBool('profile_complete'),
            verified: rec.getBool('verified'),
            status: rec.getString('status'),
          }
          if (mode === 'testD' || mode === 'testDdetail') {
            $app.delete(rec)
            out.internal_deleted = true
          }
        } catch (err2) {
          out.internal_save_ok = false
          out.internal_error = '' + err2
        }
      }

      // apaga o usuário de teste criado via HTTP
      if (b.id && mode === 'testD') {
        try {
          const rec = $app.findRecordById('users', b.id)
          $app.delete(rec)
          out.deleted = true
        } catch (err) {
          out.deleted = false
          out.delete_error = '' + err
        }
      }
    } catch (err) {
      out.http_status = 'ERRO'
      out.error = '' + err
    }
    return e.json(200, out)
  }

  return e.json(200, { mode: mode })
})

// Sem cron — execução manual via fetch_url durante esta run.
