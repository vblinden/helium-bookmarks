package feature_test

import (
	"fmt"
	"testing"
	"time"

	"go.laravel.com/laraveltest"

	"app/tests"
)

func TestRegistrationIsRateLimitedPerIP(t *testing.T) {
	client := tests.New(t)

	for i := range 20 {
		client.WithToken(fmt.Sprintf("token-%02d-0123456789abcdef", i)).
			PostJSON("/api/chains", map[string]any{"chain_id": fmt.Sprintf("chain-%02d-0123456789abcdef", i)}).
			AssertCreated()
	}
	client.WithToken("token-xx-0123456789abcdef").
		PostJSON("/api/chains", map[string]any{"chain_id": "chain-xx-0123456789abcdef"}).
		AssertTooManyRequests()

	client.WithIP("203.0.113.7").WithToken("token-yy-0123456789abcdef").
		PostJSON("/api/chains", map[string]any{"chain_id": "chain-yy-0123456789abcdef"}).
		AssertCreated()

	client.Travel(time.Hour)
	client.WithToken("token-xx-0123456789abcdef").
		PostJSON("/api/chains", map[string]any{"chain_id": "chain-xx-0123456789abcdef"}).
		AssertCreated()
}

func TestBadTokensAreRateLimitedPerIP(t *testing.T) {
	client := tests.New(t)

	for range 300 {
		client.WithToken("guess").GetJSON("/api/bookmarks/sync").AssertStatus(401)
	}
	client.WithToken("guess").GetJSON("/api/bookmarks/sync").AssertTooManyRequests()
}

func TestSyncIsRateLimitedPerChain(t *testing.T) {
	client := registeredClient(t)

	for range 120 {
		client.GetJSON("/api/bookmarks/sync").AssertOK()
	}
	client.GetJSON("/api/bookmarks/sync").AssertTooManyRequests()

	// The long poll has its own allowance, so it keeps working.
	client.GetJSON("/api/bookmarks/changes?since=-1").AssertOK()
}

func TestChainsHaveARecordCap(t *testing.T) {
	client := tests.New(t, laraveltest.Env(map[string]string{
		"SYNC_MAX_LIVE_RECORDS": "2",
		"SYNC_MAX_RECORDS":      "3",
	})).WithToken(token)
	client.PostJSON("/api/chains", map[string]any{"chain_id": chainID}).AssertCreated()

	push(client,
		map[string]any{"client_guid": guidA, "ciphertext": "a"},
		map[string]any{"client_guid": guidB, "ciphertext": "b"},
	)

	const guidC = "33333333-3333-4333-8333-333333333333"
	client.PostJSON("/api/bookmarks/sync", map[string]any{"changes": []map[string]any{
		{"client_guid": guidC, "ciphertext": "c"},
	}}).AssertStatus(422).AssertJSONPathWhere("message", func(m string) bool { return len(m) > 0 })

	// Deleting frees a live slot, but the tombstone still counts toward the total.
	push(client, map[string]any{"client_guid": guidA, "deleted": true, "base_version": 1})
	push(client, map[string]any{"client_guid": guidC, "ciphertext": "c"})

	const guidD = "44444444-4444-4444-8444-444444444444"
	client.PostJSON("/api/bookmarks/sync", map[string]any{"changes": []map[string]any{
		{"client_guid": guidD, "ciphertext": "d"},
	}}).AssertStatus(422)

	// A rejected batch writes nothing.
	client.AssertDatabaseCount("bookmarks", 3)
}
