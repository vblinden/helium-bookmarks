package migrations

import (
	"context"

	"go.laravel.com/schema"
)

func createSyncChainsTable(ctx context.Context) error {
	return schema.Create(ctx, "sync_chains", func(table *schema.Blueprint) {
		table.ID()
		table.String("chain_id").Unique()
		table.String("auth_token_hash").Unique()
		table.BigInteger("last_seq").Default(0)
		table.Timestamps()
	})
}
