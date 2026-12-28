// Server-side payment intent / split helper for the "pay at request" escrow
// flow (Airbnb / GetNinjas style) with real Mercado Pago integration.
//
// Webhook configuration in Mercado Pago panel:
// Configure notification URL: https://<PB_INSTANCE_URL>/backend/v1/payments/webhook
// Events: Payment (payment.created, payment.updated)
//
// The client pays BEFORE the job is created: the amount is captured up-front
// and held in escrow by the platform. When a professional later accepts and
// completes the job, a guarantee window runs from `completed_at`, after
// which the held payment is released to the professional (see the
// release_held_payments cron). If the job is cancelled before release, the
// held amount is refunded to the client (payment_status = 'refunded').
//
// Endpoints
//   GET  /backend/v1/payments/config
//   POST /backend/v1/payments/create-split       -> capture + hold (escrow)
//   POST /backend/v1/payments/capture-split      -> capture + split (admin/release)
//   POST /backend/v1/payments/release-payment    -> start the guarantee window
//   POST /backend/v1/payments/dispute-payment    -> pause the guarantee window
//   POST /backend/v1/payments/cancel-auth        -> refund the held payment
//   POST /backend/v1/payments/webhook            -> Mercado Pago IPN/webhook (public)
//
// NOTE (hooks run in a separate VM): all helper logic (settings lookup, fee
// computation, job lookup, event recording) is inlined inside each callback —
// top-level functions are NOT accessible at runtime.

// ---------------------------------------------------------------------------
// GET /backend/v1/payments/config
// ---------------------------------------------------------------------------
routerAdd('GET', '/backend/v1/payments/config', (e) => {
  const provider = $os.getenv('PAYMENT_PROVIDER') || ''
  let publicKey = ''
  if (provider === 'stripe') {
    publicKey = $os.getenv('STRIPE_PUBLIC_KEY') || ''
  } else if (provider === 'mercadopago') {
    publicKey = $os.getenv('MERCADOPAGO_PUBLIC_KEY') || ''
  }

  let demoEnabled = false
  try {
    const settingsRows = $app.findRecordsByFilter('settings', '1=1', '', 1, 0)
    if (settingsRows.length > 0) {
      demoEnabled = settingsRows[0].getBool('payments_demo_enabled')
    }
  } catch (_) {}

  if (!provider) {
    return e.json(200, {
      ok: true,
      config: {
        provider: null,
        publicKey: '',
        demoEnabled: demoEnabled,
      },
    })
  }
  return e.json(200, {
    ok: true,
    config: {
      provider: provider,
      publicKey: publicKey,
      demoEnabled: demoEnabled,
    },
  })
})
// ---------------------------------------------------------------------------
// POST /backend/v1/payments/create-split
//   body: { amount, currency, proAccountId, description, jobId, paymentToken, paymentMethodId, payerEmail, installments }
// ---------------------------------------------------------------------------
routerAdd('POST', '/backend/v1/payments/create-split', (e) => {
  const auth = e.requestInfo().auth
  if (!auth) {
    return e.json(401, { ok: false, error: 'Autenticação necessária.' })
  }

  const authId = auth.getString('id')
  const authRole = auth.getString('role')
  const isAdmin = authRole === 'admin'

  const body = e.requestInfo().body || {}
  let amount = parseFloat(body.amount || '0')
  const currency = (body.currency || 'brl').toString().toLowerCase()
  let proAccountId = (body.proAccountId || '').toString().trim()
  const description = (body.description || 'Serviço ProFreela').toString()
  const jobId = (body.jobId || '').toString().trim()
  const provider = $os.getenv('PAYMENT_PROVIDER') || ''

  // Blindagem geral: rejeitar amount <= 0 (ou não numérico)
  if (!amount || !isFinite(amount) || amount <= 0) {
    return e.json(400, { ok: false, error: 'Valor inválido.' })
  }

  // --- VÍNCULO DO JOB (auditoria 28/12/2026) -------------------------------
  // Quando jobId vem no corpo, o job tem de ser do próprio cliente, estar apto
  // a receber pagamento, e o amount tem de ser o preço do job. Antes, qualquer
  // conta logada marcava job de TERCEIRO como pago e autorizava qualquer valor
  // (a captura usa job.price, então a autorização não cobria o serviço).
  let linkedJob = null
  if (jobId) {
    try {
      linkedJob = $app.findFirstRecordByData('jobs', 'id', jobId)
    } catch (_) {
      linkedJob = null
    }
    if (!linkedJob) {
      return e.json(404, { ok: false, error: 'Serviço não encontrado.' })
    }
    if (!isAdmin && linkedJob.getString('customer_id') !== authId) {
      return e.json(403, { ok: false, error: 'Este serviço não pertence a você.' })
    }
    const currentPaymentStatus = linkedJob.getString('payment_status')
    if (
      currentPaymentStatus === 'held' ||
      currentPaymentStatus === 'released' ||
      currentPaymentStatus === 'captured' ||
      currentPaymentStatus === 'disputed'
    ) {
      return e.json(400, {
        ok: false,
        error: 'Este serviço já tem pagamento ativo (status: ' + currentPaymentStatus + ').',
      })
    }
    const jobPrice = linkedJob.getFloat('price')
    if (jobPrice > 0 && Math.abs(jobPrice - amount) > 0.01) {
      return e.json(400, {
        ok: false,
        error: 'O valor autorizado não corresponde ao valor do serviço.',
      })
    }
    amount = jobPrice > 0 ? jobPrice : amount
  }

  // Split por recebedor NÃO está implementado (conta única da plataforma).
  // Aceitar proAccountId do corpo deixava o cliente escolher o destino do
  // dinheiro no Stripe (transfer_data) — só admin pode informar.
  if (proAccountId && !isAdmin) {
    proAccountId = ''
  }

  // Sem jobId não há job para carimbar: o vínculo é o token do cartão desta
  // sessão + o user_id em metadata. Sem token não há cobrança real.
  if (provider === 'mercadopago' && !jobId && !body.paymentToken && !isAdmin) {
    return e.json(400, { ok: false, error: 'Dados de pagamento incompletos.' })
  }

  // Helper inline para registrar auditoria em payment_events
  const logPaymentEvent = function (jId, pIntentId, evType, provStatus, payloadData) {
    try {
      const pCol = $app.findCollectionByNameOrId('payment_events')
      const ev = new Record(pCol)
      ev.set('job_id', jId)
      ev.set('payment_intent_id', pIntentId)
      ev.set('event_type', evType)
      ev.set('provider_status', provStatus)
      ev.set('payload', JSON.stringify(payloadData || {}))
      $app.save(ev)
    } catch (err) {
      console.log('[create-split] erro ao gravar payment_event:', err)
    }
  }

  const nowIso = new Date().toISOString()
  let intentId = ''
  let providerResponse = null
  const installments = parseInt(body.installments || '1', 10) || 1
  const paymentMethodId = (body.paymentMethodId || '').toString().trim()

  if (provider === 'stripe') {
    const secretKey = $os.getenv('STRIPE_SECRET_KEY') || ''
    if (!secretKey) {
      return e.json(503, { ok: false, error: 'Stripe não configurado.' })
    }
    let stripeBody =
      'amount=' +
      Math.round(amount * 100) +
      '&currency=' +
      currency +
      '&description=' +
      encodeURIComponent(description) +
      '&capture_method=manual' +
      '&application_fee_amount=' +
      feeAmountCents
    if (proAccountId) {
      stripeBody += '&transfer_data[destination]=' + encodeURIComponent(proAccountId)
    }
    const res = $http.send({
      url: 'https://api.stripe.com/v1/payment_intents',
      method: 'POST',
      headers: {
        Authorization: 'Bearer ' + secretKey,
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body: stripeBody,
      timeout: 20,
    })
    providerResponse = res.json || {}
    if (res.statusCode >= 200 && res.statusCode < 300 && providerResponse.id) {
      intentId = providerResponse.id
      logPaymentEvent(jobId, intentId, 'create', providerResponse.status || 'requires_capture', {
        provider: 'stripe',
        amount: amount,
        capture_method: 'manual',
        user_id: authId,
      })
    } else {
      logPaymentEvent(jobId, '', 'error', 'failed', {
        provider: 'stripe',
        statusCode: res.statusCode,
        response: providerResponse,
      })
      return e.json(res.statusCode, providerResponse || { ok: false, error: 'Falha no Stripe.' })
    }
  } else if (provider === 'mercadopago') {
    const accessToken = $os.getenv('MERCADOPAGO_ACCESS_TOKEN') || ''
    if (!accessToken) {
      return e.json(503, { ok: false, error: 'Mercado Pago não configurado.' })
    }

    const payload = {
      transaction_amount: amount,
      description: description,
      capture: false,
      installments: installments,
      statement_descriptor: 'PROFREELA',
    }
    if (jobId) {
      payload.external_reference = jobId
      payload.metadata = { job_id: jobId, user_id: authId }
    } else {
      // Pré-pagamento (o job ainda não existe): a referência é quem pagou, para
      // o vínculo ser conferível quando a criação do job chegar.
      payload.external_reference = authId
      payload.metadata = { user_id: authId }
    }
    if (body.paymentToken) {
      payload.token = body.paymentToken
      if (paymentMethodId) {
        payload.payment_method_id = paymentMethodId
      }
    }
    payload.payer = { entity_type: 'individual' }
    if (body.payerEmail) payload.payer.email = body.payerEmail
    if (proAccountId) payload.application_fee = feeAmountCents / 100

    const res = $http.send({
      url: 'https://api.mercadopago.com/v1/payments',
      method: 'POST',
      headers: {
        Authorization: 'Bearer ' + accessToken,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(payload),
      timeout: 25,
    })
    providerResponse = res.json || {}
    const mpStatus = providerResponse.status || ''

    if (res.statusCode >= 200 && res.statusCode < 300 && providerResponse.id) {
      intentId = String(providerResponse.id)

      // Com capture:false, Mercado Pago retorna status === 'authorized'
      // Também aceitamos 'approved' caso o gateway autorize e aprove
      if (mpStatus !== 'authorized' && mpStatus !== 'approved') {
        // Recusado, pendente ou cancelado
        logPaymentEvent(jobId, intentId, 'error', mpStatus, {
          provider: 'mercadopago',
          status_detail: providerResponse.status_detail,
          statusCode: res.statusCode,
          amount: amount,
          payment_method_id: paymentMethodId || providerResponse.payment_method_id,
        })

        return e.json(402, {
          ok: false,
          error: 'Pagamento recusado pela operadora. Tente outro cartão.',
          status: mpStatus,
          status_detail: providerResponse.status_detail,
        })
      }

      // Status é 'authorized' ou 'approved'! Registrar evento de pré-autorização
      logPaymentEvent(jobId, intentId, 'create', mpStatus, {
        provider: 'mercadopago',
        amount: amount,
        installments: installments,
        payment_method_id: paymentMethodId || providerResponse.payment_method_id,
        status_detail: providerResponse.status_detail,
        capture: false,
        user_id: authId,
      })
    } else {
      // Erro HTTP do Mercado Pago
      logPaymentEvent(jobId, '', 'error', mpStatus || 'error', {
        provider: 'mercadopago',
        statusCode: res.statusCode,
        response: providerResponse,
      })
      return e.json(
        res.statusCode || 500,
        providerResponse || { ok: false, error: 'Falha no Mercado Pago.' },
      )
    }
  } else {
    // Demo mode: só permitido se explicitamente habilitado nas configurações
    let demoAllowed = false
    try {
      const rows = $app.findRecordsByFilter('settings', '1=1', '', 1, 0)
      if (rows.length > 0) {
        demoAllowed = rows[0].getBool('payments_demo_enabled')
      }
    } catch (_) {}

    if (!demoAllowed) {
      return e.json(503, {
        ok: false,
        error: 'Pagamento temporariamente indisponível. Tente novamente em instantes.',
      })
    }

    // Demo mode: synthesize a realistic intent id.
    intentId = 'pi_demo_' + $security.randomString(16)
    logPaymentEvent(jobId, intentId, 'create', 'authorized', {
      provider: 'demo',
      amount: amount,
      installments: installments,
      payment_method_id: paymentMethodId || 'credit_card',
      user_id: authId,
    })
  }

  // Persist the pre-auth (authorized) state and audit data on the job (if a jobId was provided).
  if (jobId) {
    try {
      const job = linkedJob || $app.findFirstRecordByData('jobs', 'id', jobId)
      if (job) {
        job.set('payment_status', 'authorized')
        job.set('payment_intent_id', intentId)
        job.set('payment_authorized_at', nowIso)
        if (paymentMethodId) {
          job.set('payment_method', paymentMethodId)
        } else if (providerResponse && providerResponse.payment_method_id) {
          job.set('payment_method', String(providerResponse.payment_method_id))
        }
        if (installments > 0) {
          job.set('payment_installments', installments)
        }
        $app.save(job)
      }
    } catch (err) {
      // A autorização já existe na operadora: não devolver erro ao cliente por
      // causa da gravação local (o checkout cria o job logo em seguida, com
      // payment_status='authorized' e o mesmo payment_intent_id).
      console.log('[create-split] erro ao gravar job:', err)
    }
  }

  return e.json(200, {
    ok: true,
    demo: provider === '',
    payment_status: 'authorized',
    payment_intent_id: intentId,
    authorized_at: nowIso,
    split: {
      total: amount,
      currency: currency,
      platform_fee: feeAmountCents / 100,
      pro_amount: (Math.round(amount * 100) - feeAmountCents) / 100,
    },
  })
})
