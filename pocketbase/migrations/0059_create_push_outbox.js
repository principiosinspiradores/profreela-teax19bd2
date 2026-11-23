// 0059_create_push_outbox.js — porta do Facilities B2B (0037)
// A fila é escrita SÓ pelo servidor (createRule/deleteRule = null).
migrate(
  (app) => {
    const usersId = app.findCollectionByNameOrId('_pb_users_auth_').id

    const col = new Collection({
      name: 'push_outbox',
      type: 'base',
      listRule: "@request.auth.id != '' && user = @request.auth.id",
      viewRule: "@request.auth.id != '' && user = @request.auth.id",
      createRule: null,
      updateRule: "@request.auth.id != '' && user = @request.auth.id",
      deleteRule: null,
      fields: [
        {
          name: 'user',
          type: 'relation',
          collectionId: usersId,
          maxSelect: 1,
          required: true,
          cascadeDelete: true,
        },
        { name: 'endpoint', type: 'text', required: false, max: 2000 },
        { name: 'title', type: 'text', required: true, max: 250 },
        { name: 'body', type: 'text', required: true, max: 1000 },
        { name: 'url', type: 'text', required: false, max: 500 },
        { name: 'tag', type: 'text', required: false, max: 100 },
        { name: 'lido', type: 'bool', required: false },
        { name: 'enviado', type: 'bool', required: false },
        { name: 'tentativas', type: 'number', onlyInt: true, min: 0 },
        { name: 'created', type: 'autodate', onCreate: true, onUpdate: false },
        { name: 'updated', type: 'autodate', onCreate: true, onUpdate: true },
      ],
      indexes: [
        'CREATE INDEX idx_push_outbox_pend ON push_outbox (lido, enviado, created)',
        'CREATE INDEX idx_push_outbox_user ON push_outbox (user, lido)',
        'CREATE INDEX idx_push_outbox_endpoint ON push_outbox (endpoint, lido)',
      ],
    })
    app.save(col)
  },
  (app) => {
    try {
      app.delete(app.findCollectionByNameOrId('push_outbox'))
    } catch (_) {}
  },
)
