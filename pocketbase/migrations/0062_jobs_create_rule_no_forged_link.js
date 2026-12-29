// Pacote 2 de correção de segurança — fechar o vetor de fabricação de vínculo
// em `jobs` (auditoria 29/12/2026).
//
// BRECHA: a createRule de jobs era apenas `@request.auth.id != ''`. Qualquer
// conta logada criava um job com `pro_id` apontando para um profissional
// qualquer (a vítima) e `customer_id` para si mesma; a listRule/viewRule
// liberava a leitura pelo `customer_id`, e o expand de `pro_id` devolvia CPF,
// e-mail, telefone, latitude e longitude da vítima.
//
// FIX: criar job só com customer_id = próprio usuário, e pro_id vazio (pedido
// aberto) ou igual ao próprio usuário (autoprofissional — shape que o
// RequestService jamais envia, mas que existia na regra antiga; mantido para
// não mudar comportamento além do necessário).
//
// listRule/viewRule e demais coleções NÃO são tocadas.

migrate(
  (app) => {
    const col = app.findCollectionByNameOrId('jobs')
    col.createRule =
      "@request.auth.id != '' && @request.body.customer_id = @request.auth.id && (@request.body.pro_id = '' || @request.body.pro_id = @request.auth.id)"
    app.save(col)
  },
  (app) => {
    const col = app.findCollectionByNameOrId('jobs')
    col.createRule = "@request.auth.id != ''"
    app.save(col)
  },
)
