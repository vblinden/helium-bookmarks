package migrations

import (
	"context"
)

// Retained so historical migration names stay registered; API tokens were
// replaced by phrase-based sync chains.
func createApiTokensTable(ctx context.Context) error {
	return nil
}
