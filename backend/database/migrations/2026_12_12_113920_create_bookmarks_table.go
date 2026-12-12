package migrations

import (
	"context"

	"go.laravel.com/schema"
)

func createBookmarksTable(ctx context.Context) error {
	return schema.Create(ctx, "bookmarks", func(table *schema.Blueprint) {
		table.ID()
		table.ForeignID("sync_chain_id").References("sync_chains").CascadeOnDelete()
		table.String("client_guid")
		table.Text("ciphertext")
		table.BigInteger("version").Default(1)
		table.BigInteger("seq").Default(0)
		table.SoftDeletes()
		table.Timestamps()

		table.Unique("sync_chain_id", "client_guid")
		table.Index("sync_chain_id", "seq")
	})
}
