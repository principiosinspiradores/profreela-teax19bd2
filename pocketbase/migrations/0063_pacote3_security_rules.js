// Pacote 3 de correção de segurança — regras de acesso restantes
// (auditoria 29/12/2026). Nada além de regras: nenhum campo novo, nenhum hook.
//
// 1. jobs.updateRule — era "@request.auth.id != ''" (qualquer logado editava
//    qualquer job e o PATCH devolvia o registro inteiro). Passa a permitir:
//      - admin;
//      - cliente dono (customer_id = @request.auth.id);
//      - pro vinculado (pro_id = @request.auth.id);
//      - ACEITE: pro logado pegando job em oferta
//        (status = 'pending' && pro_id = '' && role = 'pro').
//    O aceite do app é PATCH direto em jobs (src/pages/pro/Dashboard.tsx ->
//    updateJob(id, { status:'accepted', pro_id, accepted_at })), sem hook de
//    escrita server-side — por isso a cláusula de aceite precisa ficar na
//    regra. declineJob também é PATCH sobre job visível (pro recusa oferta
//    pendente: status='pending', pro_id='').
//
// 2. chats — todas as regras eram "@request.auth.id != ''". List/view/create/
//    update passam a exigir participação (participant_ids ?= @request.auth.id,
//    sintaxe PocketBase >= 0.23 para relação multi) e, na criação, que o
//    criador esteja entre os participantes. Admin continua vendo tudo.
//
// 3. job_photos.createRule — alinhada ao list/view já corretos da 0055:
//    só participante do job (cliente ou pro vinculado) ou admin.
//
// 4. notifications.createRule — era "@request.auth.id != ''" (qualquer logado
//    criava notificação para qualquer usuário). Todas as notificações do app
//    nascem em hooks ($app.save ignora regra) — verificado em accept_job.js e
//    on_job_*; o front só lê (services/notifications.ts) e marca como lida
//    (update: user_id = dono). Fica: dono do registro ou admin.

migrate(
  (app) => {
    const col = (name) => app.findCollectionByNameOrId(name)

    // --- 1. jobs.updateRule -------------------------------------------------
    const jobs = col('jobs')
    jobs.updateRule =
      "@request.auth.role = 'admin' || " +
      'customer_id = @request.auth.id || ' +
      'pro_id = @request.auth.id || ' +
      "(status = 'pending' && pro_id = '' && @request.auth.role = 'pro')"
    app.save(jobs)

    // --- 2. chats ------------------------------------------------------------
    const chats = col('chats')
    const chatParticipant =
      "@request.auth.id != '' && (@request.auth.role = 'admin' || participant_ids ?= @request.auth.id)"
    chats.listRule = chatParticipant
    chats.viewRule = chatParticipant
    chats.updateRule = chatParticipant
    chats.createRule =
      "@request.auth.id != '' && (@request.auth.role = 'admin' || @request.body.participant_ids ?= @request.auth.id)"
    app.save(chats)

    // --- 3. job_photos.createRule -------------------------------------------
    const jp = col('job_photos')
    jp.createRule =
      "@request.auth.id != '' && (job_id.customer_id = @request.auth.id || job_id.pro_id = @request.auth.id || @request.auth.role = 'admin')"
    app.save(jp)

    // --- 4. notifications.createRule ----------------------------------------
    const nt = col('notifications')
    nt.createRule = "user_id = @request.auth.id || @request.auth.role = 'admin'"
    app.save(nt)
  },
  (app) => {
    const col = (name) => app.findCollectionByNameOrId(name)

    const jobs = col('jobs')
    jobs.updateRule = "@request.auth.id != ''"
    app.save(jobs)

    const chats = col('chats')
    chats.listRule = "@request.auth.id != ''"
    chats.viewRule = "@request.auth.id != ''"
    chats.createRule = "@request.auth.id != ''"
    chats.updateRule = "@request.auth.id != ''"
    app.save(chats)

    const jp = col('job_photos')
    jp.createRule = "@request.auth.id != ''"
    app.save(jp)

    const nt = col('notifications')
    nt.createRule = "@request.auth.id != ''"
    app.save(nt)
  },
)
