// on_job_accept.js — NOVO
// Notifica o CLIENTE quando o profissional aceita o serviço (o bell já existia,
// faltava o evento que CRIA a notificação). Idempotente por transição
// pending -> accepted. Sem job_id duplicado pendente.
onRecordAfterUpdateSuccess((e) => {
  try {
    const rec = e.record
    if (!rec) return
    if (rec.getString('status') !== 'accepted') return

    const prev = rec.original()
    const prevStatus = prev ? prev.getString('status') : ''
    if (prevStatus === 'accepted') return

    const jobId = rec.getString('id')
    const customerId = rec.getString('customer_id')
    const proId = rec.getString('pro_id')
    if (!jobId || !customerId) return

    let proName = 'Um profissional'
    if (proId) {
      try {
        const pro = $app.findFirstRecordByData('users', 'id', proId)
        if (pro) proName = pro.getString('name') || proName
      } catch (_) {}
    }

    // não duplicar: uma notificação de aceite por job+cliente
    try {
      const existing = $app.findRecordsByFilter(
        'notifications',
        "user_id = '" + customerId + "' && job_id = '" + jobId + "' && type = 'system'",
        '-created',
        1,
        0,
      )
      if (existing && existing.length > 0) return
    } catch (_) {}

    const col = $app.findCollectionByNameOrId('notifications')
    const n = new Record(col)
    n.set('user_id', customerId)
    n.set('type', 'system')
    n.set('title', 'Profissional confirmado')
    n.set('message', proName + ' aceitou o seu serviço. Acompanhe pelo painel.')
    n.set('job_id', jobId)
    n.set('read_status', false)
    $app.save(n)
  } catch (err) {
    console.log('[on_job_accept] erro: ' + err)
  } finally {
    e.next()
  }
}, 'jobs')
