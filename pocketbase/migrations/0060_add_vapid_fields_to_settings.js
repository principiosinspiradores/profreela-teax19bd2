// 0060_add_vapid_fields_to_settings.js — porta do Facilities B2B (0039)
migrate(
  (app) => {
    const col = app.findCollectionByNameOrId('settings')
    if (!col.fields.getByName('vapid_public_key')) {
      col.fields.add(new TextField({ name: 'vapid_public_key', required: false }))
    }
    if (!col.fields.getByName('vapid_private_key')) {
      col.fields.add(new TextField({ name: 'vapid_private_key', required: false }))
    }
    if (!col.fields.getByName('vapid_subject')) {
      col.fields.add(new TextField({ name: 'vapid_subject', required: false }))
    }
    app.save(col)
  },
  (app) => {
    const col = app.findCollectionByNameOrId('settings')
    ;['vapid_public_key', 'vapid_private_key', 'vapid_subject'].forEach((f) => {
      if (col.fields.getByName(f)) col.fields.removeByName(f)
    })
    app.save(col)
  },
)
