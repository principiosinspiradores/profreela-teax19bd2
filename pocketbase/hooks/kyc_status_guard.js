// Guard do UPDATE de `docs`/`pro_payment_accounts` (nível HTTP) — KYC e repasse.
//
// BREACH 1 (fechada em 0055 + guard anterior): o dono alterava
// status/reviewed_at/reviewed_by/reviewer_note e auto-aprovava o próprio KYC.
//
// BREACH 2 (fechada agora — item 5 da ordem): o guard anterior protegia SÓ os
// campos de auditoria. A chave PIX e o titular continuavam livres, então o pro
// verificado trocava o destino do repasse mantendo o selo `verified` — e todo
// payout seguinte pagava na conta de terceiro.
//
// COMO FUNCIONA:
//   documents — restaura status/reviewed_at/reviewed_by/reviewer_note (como antes).
//
//   pro_payment_accounts — quando o registro JÁ está `verified` e o dono tenta
//   mudar o destino do dinheiro (pix_key, pix_key_type, doc_number, doc_type,
//   holder_name, bank_name, bank_agency, bank_account, user_id), a requisição é
//   RECUSADA com 403 e mensagem clara. Recusa explícita, não descarte silencioso
//   (senão o front mostraria "salvo" sem ter salvo nada). O caminho legítimo para
//   trocar a chave é o do app: trocar derruba o status para `pending`
//   (upsertProPaymentAccount envia status='pending'), o registro deixa de ser
//   `verified`, e a partir daí os campos voltam a ser editáveis até o admin
//   revisar de novo.
//
//   admin passa direto nos dois casos (é quem aprova, recusa e corrige).
//
// Hook type: onRecordUpdateRequest em `documents` e `pro_payment_accounts`.

const REVIEWED_FIELDS = ['status', 'reviewed_at', 'reviewed_by', 'reviewer_note']
const PAYOUT_DESTINATION_FIELDS = [
  'pix_key',
  'pix_key_type',
  'doc_number',
  'doc_type',
  'holder_name',
  'bank_name',
  'bank_agency',
  'bank_account',
  'user_id',
]

const kycRestore = (e) => {
  const auth = e.requestInfo().auth

  // Sem auth o PocketBase já barrou pela updateRule; segue o fluxo normal.
  if (!auth) {
    e.next()
    return
  }

  // Admin passa direto (aprova/recusa/corrige).
  if (auth.getString && auth.getString('role') === 'admin') {
    e.next()
    return
  }

  const original = e.record.original()
  if (!original) {
    e.next()
    return
  }

  const changed = (field) => {
    const before = original.get(field)
    const after = e.record.get(field)
    try {
      return JSON.stringify(before) !== JSON.stringify(after)
    } catch (_) {
      return String(before) !== String(after)
    }
  }

  const colName = e.record.collection().name

  // Conta de recebimento já verificada: o destino do dinheiro é imutável para o
  // dono. Recusa explícita, não descarte silencioso.
  if (colName === 'pro_payment_accounts' && original.getString('status') === 'verified') {
    const touched = []
    for (let i = 0; i < PAYOUT_DESTINATION_FIELDS.length; i++) {
      if (changed(PAYOUT_DESTINATION_FIELDS[i])) touched.push(PAYOUT_DESTINATION_FIELDS[i])
    }
    if (touched.length > 0) {
      console.log(
        '[kyc_status_guard] troca de destino de repasse bloqueada na conta verificada #' +
          e.record.getString('id') +
          ': ' +
          touched.join(', '),
      )
      throw new ForbiddenError(
        'Esta conta de recebimento já está verificada. Para alterar a chave Pix ou o titular, ' +
          'fale com o suporte — a conta precisa ser verificada de novo antes de continuar recebendo.',
      )
    }
  }

  const restored = []
  for (let i = 0; i < REVIEWED_FIELDS.length; i++) {
    const field = REVIEWED_FIELDS[i]
    if (changed(field)) {
      e.record.set(field, original.get(field))
      restored.push(field)
    }
  }

  if (restored.length > 0) {
    console.log(
      '[kyc_status_guard] campos de review restaurados (' +
        colName +
        ' #' +
        e.record.getString('id') +
        '): ' +
        restored.join(', '),
    )
  }

  e.next()
}

onRecordUpdateRequest(kycRestore, 'documents')
onRecordUpdateRequest(kycRestore, 'pro_payment_accounts')
