package services

import (
	"context"

	laravel "go.laravel.com"
	"go.laravel.com/config"
)

type Services struct {
	Sync Sync
}

// Sync holds per-chain storage limits.
type Sync struct {
	// MaxLiveRecords caps bookmarks and folders that aren't deleted.
	MaxLiveRecords int64
	// MaxRecords caps all records, tombstones included.
	MaxRecords int64
}

func New(env *config.Env, app *laravel.App) Services {
	return Services{
		Sync: Sync{
			MaxLiveRecords: int64(env.Int("SYNC_MAX_LIVE_RECORDS", 50_000)),
			MaxRecords:     int64(env.Int("SYNC_MAX_RECORDS", 100_000)),
		},
	}
}

func From(ctx context.Context) *Services {
	return laravel.ServicesOf[*Services](ctx)
}
