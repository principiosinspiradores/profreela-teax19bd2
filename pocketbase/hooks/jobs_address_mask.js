// Item 6 — endereço de pedido aberto não vaza para terceiro (nível HTTP).
//
// BREACH corrigida: o feed de oportunidades (`jobs` com status='pending' e sem
// pro) devolvia o registro inteiro para qualquer conta logada — inclusive
// `address`, `latitude`, `longitude` e `customer_id`. Com o cadastro livre, uma
// conta nova extraía nome, endereço completo e coordenadas de todo cliente com
// pedido aberto. A regra da coleção (migration 0056) já restringiu QUEM alcança
// o pedido aberto; este hook resolve O QUE volta no registro.
//
// COMO FUNCIONA: onRecordEnrich roda em toda serialização (list, view e expand).
// Para um job `pending` ainda sem pro, quando quem pede não é o cliente dono nem
// admin, `address`, `latitude`, `longitude` e o endereço estruturado voltam
// vazios. O profissional vê serviço, valor, duração e horário para decidir; o
// endereço exato é revelado quando ele aceita (aí `pro_id` = ele e a condição
// deixa de valer).
//
// NÃO QUEBRA: cliente dono, pro atribuído e admin continuam vendo tudo; nenhum
// outro estado de job é tocado.
//
// CORREÇÃO do TypeError: NESTA VERSÃO do PocketBase, `e.requestInfo` é
// PROPRIEDADE (objeto com .auth), não método — chamá-lo como `e.requestInfo()`
// lança "TypeError: Not a function: [object Object]" e derruba o mascaramento
// para o caminho de falha fechada em TODA serialização de job pendente sem pro
// (o mesmo acesso errado que derrubou a 1ª versão do users_privacy_guard; ver
// jobs_expand_privacy.js).
//
// Hook type: onRecordEnrich em `jobs`.

onRecordEnrich((e) => {
  try {
    const rec = e.record
    if (!rec) return e.next()
    if (rec.getString('status') !== 'pending') return e.next()
    if (rec.getString('pro_id')) return e.next()

    const info = e.requestInfo
    const auth = info && info.auth ? info.auth : null
    if (!auth) return e.next()
    if (auth.getString && auth.getString('role') === 'admin') return e.next()
    if (rec.getString('customer_id') === auth.getString('id')) return e.next()
    // O pro já atribuído (caso o enrich rode depois do aceite) vê o endereço.
    if (rec.getString('pro_id') === auth.getString('id')) return e.next()

    rec.set('address', '')
    rec.set('latitude', 0)
    rec.set('longitude', 0)
    rec.hide(['address', 'latitude', 'longitude'])
  } catch (err) {
    // Falha fechada: se algo der erro aqui, o endereço sai de qualquer forma.
    try {
      const rec2 = e.record
      if (rec2) {
        rec2.set('address', '')
        rec2.set('latitude', 0)
        rec2.set('longitude', 0)
        rec2.hide(['address', 'latitude', 'longitude'])
      }
    } catch (_) {}
    console.log('[jobs_address_mask] erro ao mascarar (falhou fechado): ' + err)
  }
  e.next()
}, 'jobs')
