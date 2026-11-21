// 0057_fix_jobs_feed_status_gate
//
// REGRESSÃO introduzida pela 0056 (item 6).
//
// O QUE ACONTECEU
//   0056 fechou o feed de pedidos abertos (que estava aberto para QUALQUER conta
//   logada, vazando address/latitude/longitude de todo cliente) trocando o
//   termo por:
//     status = 'pending' && pro_id = '' && @request.auth.role = 'pro'
//       && @request.auth.profile_complete = true
//   `profile_complete` pareceu o gate natural, mas na prática NUNCA é true para
//   um profissional novo: o AuthDialog cadastra role='pro' com status='pending'
//   e profile_complete=false, e pro_profile_complete.js só marca true quando
//   existe documento com status='approved' E telefone preenchido E conta de
//   recebimento com status='verified'. As duas primeiras condições dependem de
//   um admin — e hoje não existe tela nem conta de admin no projeto.
//   Resultado: todo profissional entra no painel e vê a lista de pedidos vazia.
//   A correção da brecha virou uma quebra silenciosa do fluxo principal.
//
// A CORREÇÃO (aqui)
//   Troca o gate de "perfil completo" por "conta não bloqueada":
//     @request.auth.status != 'blocked' && @request.auth.status != 'deleted'
//   Por que é equivalente e melhor:
//     - é verificável hoje — todo pro nasce com status='pending', que passa;
//     - barra quem foi bloqueado ou excluído (o status já existia na coleção e
//       já é o campo usado pelo resto do app para suspender conta);
//     - não afrouxa o resto: o feed continua restrito a role='pro', a jobs
//       status='pending' sem pro atribuído, e cliente/pro atribuído/admin
//       seguem vendo apenas o que a regra manda.
//   O que NÃO muda: createRule/updateRule/deleteRule; a máscara de endereço
//   (hooks/jobs_address_mask.js) e o guard de campos de dinheiro
//   (hooks/jobs_payment_guard.js) continuam valendo; nenhuma tela.
//
// AVISO PARA AS PRÓXIMAS MIGRATIONS
//   Preview e produção COMPARTILHAM o mesmo banco: toda migration vale na hora,
//   sem publicar. Antes de mudar regra de leitura, simule com o estado REAL dos
//   dados. Regra que exige campo que nunca fica true quebra o app em silêncio —
//   foi exatamente o que aconteceu na 0056.

const JOBS_FEED_RULE =
  "@request.auth.id != '' && (@request.auth.role = 'admin' || customer_id = @request.auth.id || pro_id = @request.auth.id || (status = 'pending' && pro_id = '' && @request.auth.role = 'pro' && @request.auth.status != 'blocked' && @request.auth.status != 'deleted'))"

const JOBS_FEED_RULE_0056 =
  "@request.auth.id != '' && (@request.auth.role = 'admin' || customer_id = @request.auth.id || pro_id = @request.auth.id || (status = 'pending' && pro_id = '' && @request.auth.role = 'pro' && @request.auth.profile_complete = true))"

migrate(
  (app) => {
    const jobs = app.findCollectionByNameOrId('jobs')
    jobs.listRule = JOBS_FEED_RULE
    jobs.viewRule = JOBS_FEED_RULE
    app.save(jobs)
  },
  (app) => {
    // Rollback: volta ao estado da 0056 (feed vazio para pro novo, em vez de
    // feed aberto para conta logada qualquer, que era a brecha de antes).
    const jobs = app.findCollectionByNameOrId('jobs')
    jobs.listRule = JOBS_FEED_RULE_0056
    jobs.viewRule = JOBS_FEED_RULE_0056
    app.save(jobs)
  },
)
