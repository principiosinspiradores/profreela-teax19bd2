// on_job_created.js — CORRIGIDO
// Antes: exigia status='active' && profile_complete=true, e todo pro nasce
// 'pending' com profile_complete=false -> o profissional novo NUNCA era avisado.
// Agora: notifica todo pro com role='pro' e status diferente de 'blocked'/'deleted'.
// Mantidos: suspenso, blocked_until vigente, o próprio cliente e quem já recusou.
onRecordAfterCreateSuccess((e) => {
  try {
    const job = e.record
    if (!job) return
    if (job.getString('status') !== 'pending') return

    const jobId = job.getString('id')
    const customerId = job.getString('customer_id')
    const serviceId = job.getString('service_id')
    const scheduledAt = job.getString('scheduled_at')
    const jobType = job.getString('type')
    const jobHours = job.getFloat('hours')

    let serviceName = 'serviço'
    if (serviceId) {
      try {
        const svc = $app.findFirstRecordByData('services', 'id', serviceId)
        if (svc) serviceName = svc.getString('name') || serviceName
      } catch (_) {}
    }

    let whenLabel = 'agendamento a definir'
    if (scheduledAt) {
      try {
        const d = new Date(scheduledAt)
        const local = new Date(d.getTime() - 3 * 3600000)
        const pad = (n) => (String(n).length < 2 ? '0' + n : String(n))
        const datePart = pad(local.getUTCDate()) + '/' + pad(local.getUTCMonth() + 1)
        const start = pad(local.getUTCHours()) + ':' + pad(local.getUTCMinutes())
        if (jobHours > 0) {
          const end = new Date(d.getTime() + jobHours * 3600000 - 3 * 3600000)
          whenLabel =
            datePart +
            ' das ' +
            start +
            ' às ' +
            pad(end.getUTCHours()) +
            ':' +
            pad(end.getUTCMinutes())
        } else {
          whenLabel = datePart + ' às ' + start
        }
      } catch (_) {}
    } else if (jobType === 'emergency') {
      whenLabel = 'início imediato'
    }

    const title = 'Nova solicitação disponível'
    const message = 'Uma nova solicitação de ' + serviceName + ' está disponível para ' + whenLabel

    let notifCol = null
    try {
      notifCol = $app.findCollectionByNameOrId('notifications')
    } catch (_) {
      return
    }

    // CORREÇÃO: 'pending' entra na oferta. Só ficam de fora bloqueado/excluído.
    let pros = []
    try {
      pros = $app.findRecordsByFilter(
        'users',
        "role = 'pro' && status != 'blocked' && status != 'deleted'",
        '-created',
        500,
        0,
      )
    } catch (_) {
      return
    }

    const declinedRaw = job.get('declined_by') || []
    const declined = Array.isArray(declinedRaw) ? declinedRaw : declinedRaw ? [declinedRaw] : []
    const nowMs = Date.now()

    for (let i = 0; i < pros.length; i++) {
      const pro = pros[i]
      try {
        if (pro.getBool('suspended')) continue
        const proId = pro.getString('id')
        if (!proId || proId === customerId) continue
        if (declined.indexOf(proId) !== -1) continue
        const blockedUntil = pro.getString('blocked_until')
        if (blockedUntil) {
          const ms = new Date(blockedUntil).getTime()
          if (!isNaN(ms) && ms > nowMs) continue
        }
        const n = new Record(notifCol)
        n.set('user_id', proId)
        n.set('type', 'new_job')
        n.set('title', title)
        n.set('message', message)
        n.set('job_id', jobId)
        n.set('read_status', false)
        $app.save(n)
      } catch (err) {
        console.log('[on_job_created] falha ao notificar pro ' + pro.getString('id') + ': ' + err)
      }
    }
  } catch (err) {
    console.log('[on_job_created] erro: ' + err)
  } finally {
    e.next()
  }
}, 'jobs')
