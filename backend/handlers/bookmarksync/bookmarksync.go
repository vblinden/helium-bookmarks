package bookmarksync

import (
	"context"
	"errors"
	"strconv"
	"time"

	"go.laravel.com/db"
	"go.laravel.com/model"
	"go.laravel.com/validation"
	"go.laravel.com/validation/rule"
	"go.laravel.com/web"

	"app/models"
	"app/services"
)

const pageSize = 500

var errChainFull = errors.New("This sync chain is full. Delete some bookmarks, or delete the synced data from the server and set up sync again.")

// quota tracks a chain's record counts while a batch is applied. Deleted
// records stay as tombstones and count toward the total, so delete churn
// can't grow a chain without bound either.
type quota struct {
	live, total     int64
	maxLive, maxAll int64
}

func loadQuota(ctx context.Context, chainID int64) (*quota, error) {
	total, err := model.Query[models.Bookmark]().Where("sync_chain_id", "=", chainID).Count(ctx)
	if err != nil {
		return nil, err
	}
	live, err := model.Query[models.Bookmark]().Where("sync_chain_id", "=", chainID).WhereNull("deleted_at").Count(ctx)
	if err != nil {
		return nil, err
	}
	limits := services.From(ctx).Sync
	return &quota{live: int64(live), total: int64(total), maxLive: limits.MaxLiveRecords, maxAll: limits.MaxRecords}, nil
}

func (q *quota) add(live, total int64) error {
	if (live > 0 && q.live+live > q.maxLive) || (total > 0 && q.total+total > q.maxAll) {
		return errChainFull
	}
	q.live += live
	q.total += total
	return nil
}

// Record is what clients see of a stored bookmark: an opaque, encrypted blob
// plus the bookkeeping they need to sync it.
type Record struct {
	ClientGUID string `json:"client_guid"`
	Ciphertext string `json:"ciphertext,omitempty"`
	Version    int64  `json:"version"`
	Seq        int64  `json:"seq"`
	Deleted    bool   `json:"deleted"`
}

func recordOf(b models.Bookmark) Record {
	return Record{
		ClientGUID: b.ClientGUID,
		Ciphertext: b.Ciphertext,
		Version:    b.Version,
		Seq:        b.Seq,
		Deleted:    b.DeletedAt != nil,
	}
}

type IndexQuery struct {
	Since int64 `json:"since"`
}

// Index returns changes after the client's cursor, in commit order. Sequence
// numbers come from a per-chain counter bumped inside the push transaction,
// so a cursor can never skip a row that commits later.
func Index(r *web.Request) *web.Response {
	chain := models.CurrentChain(r)
	query, err := r.Query[IndexQuery]()
	if err != nil {
		return web.Fail(err)
	}

	bookmarks, err := model.Query[models.Bookmark]().
		Where("sync_chain_id", "=", chain.ID).
		Where("seq", ">", query.Since).
		OrderBy("seq").
		Limit(pageSize).
		Get(r)
	if err != nil {
		return web.Fail(err)
	}

	records := make([]Record, 0, len(bookmarks))
	cursor := query.Since
	for _, b := range bookmarks {
		records = append(records, recordOf(b))
		cursor = b.Seq
	}

	return web.JSON(map[string]any{
		"records":  records,
		"cursor":   cursor,
		"has_more": len(bookmarks) == pageSize,
	})
}

type Change struct {
	ClientGUID  string `json:"client_guid"`
	Ciphertext  string `json:"ciphertext"`
	Deleted     bool   `json:"deleted"`
	BaseVersion *int64 `json:"base_version"`
}

func (c *Change) Rules() validation.Rules {
	return validation.For(c,
		rule.Field(&c.ClientGUID, rule.Required, rule.Min(16), rule.Max(64)),
		rule.Field(&c.Ciphertext, rule.Max(16_384)),
	)
}

type StoreBody struct {
	Changes []Change `json:"changes"`
}

func (b *StoreBody) Rules() validation.Rules {
	return validation.For(b,
		rule.Field(&b.Changes, rule.Required, rule.Max(pageSize)),
	)
}

type storeResult struct {
	Records   []Record `json:"records"`
	Conflicts []string `json:"conflicts"`
}

// Store applies a batch of changes atomically. A change whose base_version
// doesn't match the stored version is a conflict: it is skipped and reported,
// and the client pulls the newer version instead of overwriting it.
func Store(r *web.Request) *web.Response {
	chain := models.CurrentChain(r)
	body, err := r.Validate[StoreBody]()
	if err != nil {
		return web.Fail(err)
	}

	for i, change := range body.Changes {
		if !change.Deleted && change.Ciphertext == "" {
			var errs validation.Errors
			errs.Add("changes."+strconv.Itoa(i)+".ciphertext", "The ciphertext field is required.")
			return web.InvalidErrors(errs)
		}
	}

	result, err := db.TransactionValueWithAttempts(r, 3, func(ctx context.Context) (storeResult, error) {
		res := storeResult{Records: []Record{}, Conflicts: []string{}}
		q, err := loadQuota(ctx, chain.ID)
		if err != nil {
			return res, err
		}
		for _, change := range body.Changes {
			record, conflict, err := apply(ctx, chain, q, change)
			if err != nil {
				return res, err
			}
			if conflict {
				res.Conflicts = append(res.Conflicts, change.ClientGUID)
				continue
			}
			if record != nil {
				res.Records = append(res.Records, *record)
			}
		}
		return res, nil
	})
	if errors.Is(err, errChainFull) {
		return web.Invalid("changes", err.Error())
	}
	if err != nil {
		return web.Fail(err)
	}

	return web.JSON(result)
}

func apply(ctx context.Context, chain *models.SyncChain, q *quota, change Change) (*Record, bool, error) {
	existing, err := model.Query[models.Bookmark]().
		Where("sync_chain_id", "=", chain.ID).
		Where("client_guid", "=", change.ClientGUID).
		First(ctx)
	found := err == nil
	if err != nil && !db.IsNotFound(err) {
		return nil, false, err
	}

	if change.Deleted && !found {
		return nil, false, nil
	}
	if change.Deleted && existing.DeletedAt != nil {
		rec := recordOf(existing)
		return &rec, false, nil
	}
	if found && (change.BaseVersion == nil || *change.BaseVersion != existing.Version) {
		return nil, true, nil
	}

	switch {
	case !found:
		err = q.add(1, 1)
	case change.Deleted:
		err = q.add(-1, 0)
	case existing.DeletedAt != nil:
		err = q.add(1, 0)
	}
	if err != nil {
		return nil, false, err
	}

	if err := model.Increment(ctx, chain, "last_seq", 1); err != nil {
		return nil, false, err
	}
	now := time.Now().UTC()

	if !found {
		bookmark := models.Bookmark{
			SyncChainID: chain.ID,
			ClientGUID:  change.ClientGUID,
			Ciphertext:  change.Ciphertext,
			Version:     1,
			Seq:         chain.LastSeq,
			CreatedAt:   now,
			UpdatedAt:   now,
		}
		if err := model.Create(ctx, &bookmark); err != nil {
			return nil, false, err
		}
		rec := recordOf(bookmark)
		return &rec, false, nil
	}

	existing.Version++
	existing.Seq = chain.LastSeq
	existing.UpdatedAt = now
	if change.Deleted {
		existing.DeletedAt = &now
		existing.Ciphertext = ""
	} else {
		existing.DeletedAt = nil
		existing.Ciphertext = change.Ciphertext
	}
	if err := model.Save(ctx, &existing); err != nil {
		return nil, false, err
	}
	rec := recordOf(existing)
	return &rec, false, nil
}
