// 0061_users_read_rules_require_auth
//
// BREACH (auditoria 28/12/2026, provada em produção e reproduzida no
// PocketBase 0.36 local): a listRule/viewRule de `users` era
//     id = @request.auth.id || @request.auth.role = 'admin' || role = 'pro'
// O termo `role = 'pro'` não depende de quem pede. Com isso, um GET
// /api/collections/users/records SEM NENHUM TOKEN respondia 200 com e-mail e
// telefone do profissional (medido: HTTP 200, e-mail e telefone preenchidos).
// Com N profissionais cadastrados isso é a base inteira exposta por uma URL
// aberta — dado de contato (LGPD) e, junto com o guard de privacidade que
// estava falhando, também CPF e geolocalização.
//
// CORREÇÃO (aditiva — nenhum fluxo do app muda):
//   - a descoberta de profissionais (`getNearbyPros`, `getActivePros`) continua
//     igual para qualquer usuário LOGADO: `role = 'pro'`;
//   - o que passa a ser exigido é estar autenticado para essa parte da regra.
//     Anônimo não tem `@request.auth.id`, então não vê registro nenhum;
//   - `id = @request.auth.id` e `@request.auth.role = 'admin'` seguem iguais
//     (o dono vê o próprio perfil; admin vê tudo).
//
// Além disso, a createRule fica explícita. Antes era `role != 'admin'`, que é
// NULL-safe por acidente (com `role` nulo a comparação dá nulo, que o
// PocketBase trata como permitido). Agora: só 'client' ou 'pro', ou um admin
// já autenticado. O resto dos campos de controle do corpo (status,
// profile_complete, verified, rating_*) é barrado pelo hook
// `users_create_guard.js`, que roda antes do save.
//
// IMPACTO EM PRODUÇÃO: nenhum registro é alterado — só duas regras de leitura
// e uma de criação da coleção `users`. Rollback restaura exatamente o que está
// no ar hoje (está na função de revert).
//
// ⚠ PREVIEW E PRODUÇÃO COMPARTILHAM O MESMO BANCO: aplicar esta migration
// (skip_project_apply_changes) muda a regra no banco que produção usa, ANTES
// de publicar. É o que fecha o vazamento — e é por isso que depende do "Aprovar"
// do Janluy, ciente de que a regra entra no ar imediatamente.

migrate(
  (app) => {
    const users = app.findCollectionByNameOrId('_pb_users_auth_')

    // Leitura: o dono vê o próprio; o admin vê tudo; qualquer usuário LOGADO
    // vê os profissionais. Anônimo não vê nada.
    users.listRule =
      "id = @request.auth.id || @request.auth.role = 'admin' || (@request.auth.id != '' && role = 'pro')"
    users.viewRule =
      "id = @request.auth.id || @request.auth.role = 'admin' || (@request.auth.id != '' && role = 'pro')"

    // Criação: só cliente ou profissional. Nunca admin, nunca role vazio.
    users.createRule = "@request.auth.role = 'admin' || role = 'client' || role = 'pro'"

    app.save(users)
  },
  (app) => {
    const users = app.findCollectionByNameOrId('_pb_users_auth_')
    users.listRule = "id = @request.auth.id || @request.auth.role = 'admin' || role = 'pro'"
    users.viewRule = "id = @request.auth.id || @request.auth.role = 'admin' || role = 'pro'"
    users.createRule = "role != 'admin'"
    app.save(users)
  },
)
