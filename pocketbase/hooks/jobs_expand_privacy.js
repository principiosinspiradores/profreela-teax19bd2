// Pacote 2 de correção de segurança — máscara de PRIVACIDADE no expand de
// `jobs` (auditoria 29/12/2026).
//
// VETOR: mesmo com a createRule fechada (migration 0062), todo expand de
// pro_id/customer_id em jobs serializa o registro inteiro de `users`,
// incluindo cpf, email, latitude e longitude — dados que a tela do app não
// usa e que o users_privacy_guard só mascara nas leituras DIRETAS de users
// (o expand não passa por aquele hook).
//
// POR QUE onRecordEnrich (e não onRecordsListRequest): na fonte desta versão
// do PocketBase (apis/record_helpers.go), onRecordsListRequest roda ANTES de
// EnrichRecords — o ?expand= é resolvido DEPOIS do trigger, então mascarar
// ali não tem efeito. onRecordEnrich roda DENTRO do expandFetch e RECEBE o
// requestInfo completo com auth em `e.requestInfo.auth` (propriedade — NÃO é
// `e.requestInfo()` (método) nem `e.auth`; foi essa forma de acesso que
// derrubou a primeira versão do users_privacy_guard).
//
// MASCARADO: apenas cpf, email, latitude e longitude do registro EXPANDIDO
// de users. Mantidos: name, avatar, rating_avg, rating_count e phone (o
// histórico do cliente exibe o telefone desbloqueado via
// phone_unlocked_for_client). Admin e superusuário não são mascarados.
//
// Só toca em registros da coleção `users` que chegam como expand a partir de
// um requestInfo de contexto `expand` (jobs). Leituras diretas de users
// continuam cobertas pelo users_privacy_guard.

onRecordEnrich((e) => {
  var MASKED_FIELDS = ['cpf', 'email', 'latitude', 'longitude']
  try {
    var info = e.requestInfo
    var auth = info && info.auth ? info.auth : null

    // Admin/superusuário: sem máscara (painel precisa dos dados).
    var privileged = false
    try {
      if (info && info.hasSuperuserAuth && info.hasSuperuserAuth()) privileged = true
    } catch (_) {}
    try {
      if (auth && auth.getString && auth.getString('role') === 'admin') privileged = true
    } catch (_) {}
    if (privileged) {
      return e.next()
    }

    // Só importa quando é expand de outra coleção (jobs → users).
    if (!info || info.context !== 'expand') {
      return e.next()
    }

    // O registro enriquecido precisa ser da coleção users.
    var recCollection = ''
    try {
      recCollection = e.record.collection().name
    } catch (_) {}
    if (recCollection !== 'users') {
      return e.next()
    }

    // Proprietário do próprio registro: nada a esconder.
    var authId = ''
    try {
      if (auth) authId = auth.getString('id') || ''
    } catch (_) {}
    var recId = ''
    try {
      recId = e.record.getString('id') || ''
    } catch (_) {}
    if (authId && recId && authId === recId) {
      return e.next()
    }

    for (var i = 0; i < MASKED_FIELDS.length; i++) {
      try {
        e.record.set(MASKED_FIELDS[i], '')
      } catch (_) {}
    }
  } catch (err) {
    try {
      console.log('[jobs_expand_privacy] erro: ' + err)
    } catch (_) {}
  }
  return e.next()
}, 'users')
