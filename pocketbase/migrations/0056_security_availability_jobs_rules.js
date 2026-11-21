// Correções de acesso em `availability` e `jobs` — itens 3 e 6 da ordem de
// segurança (0.0.128).
//
// ITEM 3 — `availability`
//   Antes: as cinco regras eram "@request.auth.id != ''", sem NENHUM vínculo com
//   pro_id. Qualquer conta listava a agenda de todos os profissionais e podia
//   marcar todo mundo como indisponível ou apagar os registros com um PATCH/
//   DELETE — derrubando a oferta do marketplace sem ninguém clicar em nada.
//   Agora: cada regra exige que o registro seja do próprio profissional, ou que
//   quem escreve seja admin.
//
// ITEM 6 — `jobs` (list/view)
//   Antes: o termo de oferta "(status = 'pending' && pro_id = '')" liberava a
//   lista inteira de pedidos abertos para QUALQUER conta logada — e cada linha
//   traz address, latitude, longitude, price e customer_id. Como o cadastro é
//   livre, uma conta nova extraía nome e endereço completo de todo cliente com
//   pedido aberto (risco LGPD e físico).
//   Agora: o feed de pedidos abertos é só para profissional (role = 'pro') com
//   perfil completo — o mesmo gate que on_job_created.js já usa para notificar.
//   O endereço/coordenada continua alcançável só pelo cliente dono, pelo pro
//   atribuído e pelo admin.
//
// O que NÃO muda aqui: createRule/updateRule de `jobs` (o guard de campos vive
// em pocketbase/hooks/jobs_payment_guard.js) e nenhuma tela.

migrate(
  (app) => {
    // ---- item 3: availability com vínculo a pro_id -------------------------
    const av = app.findCollectionByNameOrId('availability')
    const avRule =
      "@request.auth.id != '' && (pro_id = @request.auth.id || @request.auth.role = 'admin')"
    av.listRule = avRule
    av.viewRule = avRule
    av.createRule = avRule
    av.updateRule = avRule
    av.deleteRule = avRule
    app.save(av)

    // ---- item 6: feed de pedidos abertos só para pro com perfil completo ---
    const jobs = app.findCollectionByNameOrId('jobs')
    const jobsRule =
      "@request.auth.id != '' && (@request.auth.role = 'admin' || customer_id = @request.auth.id || pro_id = @request.auth.id || (status = 'pending' && pro_id = '' && @request.auth.role = 'pro' && @request.auth.profile_complete = true))"
    jobs.listRule = jobsRule
    jobs.viewRule = jobsRule
    app.save(jobs)
  },
  (app) => {
    // Revert
    const av = app.findCollectionByNameOrId('availability')
    av.listRule = "@request.auth.id != ''"
    av.viewRule = "@request.auth.id != ''"
    av.createRule = "@request.auth.id != ''"
    av.updateRule = "@request.auth.id != ''"
    av.deleteRule = "@request.auth.id != ''"
    app.save(av)

    const jobs = app.findCollectionByNameOrId('jobs')
    const oldRule =
      "@request.auth.id != '' && (@request.auth.role = 'admin' || customer_id = @request.auth.id || pro_id = @request.auth.id || (status = 'pending' && pro_id = ''))"
    jobs.listRule = oldRule
    jobs.viewRule = oldRule
    app.save(jobs)
  },
)
