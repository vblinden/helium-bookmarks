package migrations

import "go.laravel.com/db"

var All = []db.Migration{
	{Name: "0001_01_01_000000_create_users_table", Run: createUsersTable},
	{Name: "0001_01_01_000001_create_cache_table", Run: createCacheTable},
	{Name: "0001_01_01_000002_create_jobs_table", Run: createJobsTable},
	{Name: "2026_12_12_112905_create_api_tokens_table", Run: createApiTokensTable},
	{Name: "2026_12_12_113910_create_sync_chains_table", Run: createSyncChainsTable},
	{Name: "2026_12_12_113920_create_bookmarks_table", Run: createBookmarksTable},
}
