package feature_test

import (
	"strconv"
	"testing"

	"go.laravel.com/db"
	"go.laravel.com/laraveltest"

	"app/tests"
)

const (
	token   = "test-auth-token-0123456789abcdef"
	chainID = "chain-0123456789abcdef"
	guidA   = "11111111-1111-4111-8111-111111111111"
	guidB   = "22222222-2222-4222-8222-222222222222"
)

type record struct {
	ClientGUID string `json:"client_guid"`
	Ciphertext string `json:"ciphertext"`
	Version    int64  `json:"version"`
	Seq        int64  `json:"seq"`
	Deleted    bool   `json:"deleted"`
}

type pullResponse struct {
	Records []record `json:"records"`
	Cursor  int64    `json:"cursor"`
	HasMore bool     `json:"has_more"`
}

type pushResponse struct {
	Records   []record `json:"records"`
	Conflicts []string `json:"conflicts"`
}

func registeredClient(t *testing.T) *laraveltest.Client {
	client := tests.New(t).WithToken(token)
	client.PostJSON("/api/chains", map[string]any{"chain_id": chainID}).AssertCreated()
	return client
}

func push(client *laraveltest.Client, changes ...map[string]any) pushResponse {
	return client.PostJSON("/api/bookmarks/sync", map[string]any{"changes": changes}).
		AssertOK().
		JSON[pushResponse]()
}

func pull(client *laraveltest.Client, since int64) pullResponse {
	path := "/api/bookmarks/sync"
	if since > 0 {
		path += "?since=" + strconv.FormatInt(since, 10)
	}
	return client.GetJSON(path).AssertOK().JSON[pullResponse]()
}

func TestSyncRequiresAuthentication(t *testing.T) {
	client := tests.New(t)

	client.GetJSON("/api/bookmarks/sync").AssertStatus(401)
	client.WithToken("wrong-token").GetJSON("/api/bookmarks/sync").AssertStatus(401)
}

func TestPushedRecordsArePulledInSequenceOrder(t *testing.T) {
	client := registeredClient(t)

	res := push(client,
		map[string]any{"client_guid": guidA, "ciphertext": "aaa"},
		map[string]any{"client_guid": guidB, "ciphertext": "bbb"},
	)
	if len(res.Records) != 2 || len(res.Conflicts) != 0 {
		t.Fatalf("unexpected push result: %+v", res)
	}

	all := pull(client, 0)
	if len(all.Records) != 2 || all.Records[0].ClientGUID != guidA || all.Cursor != all.Records[1].Seq {
		t.Fatalf("unexpected pull: %+v", all)
	}

	push(client, map[string]any{"client_guid": guidA, "ciphertext": "aaa2", "base_version": 1})

	next := pull(client, all.Cursor)
	if len(next.Records) != 1 || next.Records[0].Ciphertext != "aaa2" || next.Records[0].Version != 2 {
		t.Fatalf("expected only the updated record, got %+v", next)
	}
}

func TestStaleBaseVersionIsReportedAsConflict(t *testing.T) {
	client := registeredClient(t)

	push(client, map[string]any{"client_guid": guidA, "ciphertext": "v1"})
	push(client, map[string]any{"client_guid": guidA, "ciphertext": "v2", "base_version": 1})

	res := push(client, map[string]any{"client_guid": guidA, "ciphertext": "stale", "base_version": 1})
	if len(res.Conflicts) != 1 || res.Conflicts[0] != guidA {
		t.Fatalf("expected a conflict, got %+v", res)
	}

	res = push(client, map[string]any{"client_guid": guidA, "ciphertext": "again"})
	if len(res.Conflicts) != 1 {
		t.Fatalf("creating an existing guid should conflict, got %+v", res)
	}

	client.AssertDatabaseHas("bookmarks", db.Values{"client_guid": guidA, "ciphertext": "v2"})
}

func TestDeletesBecomeTombstonesWithoutContent(t *testing.T) {
	client := registeredClient(t)

	push(client, map[string]any{"client_guid": guidA, "ciphertext": "secret"})
	push(client, map[string]any{"client_guid": guidA, "deleted": true, "base_version": 1})

	all := pull(client, 0)
	if len(all.Records) != 1 || !all.Records[0].Deleted || all.Records[0].Ciphertext != "" {
		t.Fatalf("expected an empty tombstone, got %+v", all)
	}
}

func TestChainsCannotSeeEachOthersRecords(t *testing.T) {
	client := registeredClient(t)
	push(client, map[string]any{"client_guid": guidA, "ciphertext": "mine"})

	other := client.WithToken("other-auth-token-0123456789abcdef")
	other.PostJSON("/api/chains", map[string]any{"chain_id": "chain-other-0123456789"}).AssertCreated()

	if got := pull(other, 0); len(got.Records) != 0 {
		t.Fatalf("leaked records across chains: %+v", got)
	}

	res := push(other, map[string]any{"client_guid": guidA, "ciphertext": "theirs"})
	if len(res.Conflicts) != 0 {
		t.Fatalf("same guid in another chain must not conflict: %+v", res)
	}
	client.AssertDatabaseHas("bookmarks", db.Values{"client_guid": guidA, "ciphertext": "mine"})
}

func TestRegisteringAKnownChainWithAnotherTokenIsForbidden(t *testing.T) {
	client := registeredClient(t)

	client.WithToken("other-auth-token-0123456789abcdef").
		PostJSON("/api/chains", map[string]any{"chain_id": chainID}).
		AssertStatus(403)
}

func TestDestroyingAChainRemovesItsRecords(t *testing.T) {
	client := registeredClient(t)
	push(client, map[string]any{"client_guid": guidA, "ciphertext": "x"})

	client.DeleteJSON("/api/chain").AssertNoContent()

	client.AssertDatabaseCount("bookmarks", 0)
	client.AssertDatabaseCount("sync_chains", 0)
	client.GetJSON("/api/chain").AssertStatus(401)
}

func TestChangesAnswersImmediatelyWhenBehind(t *testing.T) {
	client := registeredClient(t)
	push(client, map[string]any{"client_guid": guidA, "ciphertext": "x"})

	client.GetJSON("/api/bookmarks/changes?since=0").
		AssertOK().
		AssertJSONPath("changed", true).
		AssertJSONPath("seq", 1)
}
