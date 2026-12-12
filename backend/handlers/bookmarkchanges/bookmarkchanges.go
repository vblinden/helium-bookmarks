package bookmarkchanges

import (
	"time"

	"go.laravel.com/model"
	"go.laravel.com/web"

	"app/models"
)

const (
	maxWait   = 25 * time.Second
	pollEvery = time.Second
)

type IndexQuery struct {
	Since int64 `json:"since"`
}

// Index is a long poll: it answers as soon as the chain has changes after
// `since`, or after maxWait with changed=false. Extensions loop on it so other
// devices' edits arrive within a second or two instead of on the next alarm.
func Index(r *web.Request) *web.Response {
	chain := models.CurrentChain(r)
	query, err := r.Query[IndexQuery]()
	if err != nil {
		return web.Fail(err)
	}

	deadline := time.NewTimer(maxWait)
	defer deadline.Stop()
	tick := time.NewTicker(pollEvery)
	defer tick.Stop()

	seq := chain.LastSeq
	for seq <= query.Since {
		select {
		case <-r.Done():
			return web.NoContent()
		case <-deadline.C:
			return web.JSON(map[string]any{"changed": false, "seq": seq})
		case <-tick.C:
			current, err := model.Query[models.SyncChain]().Find(r, chain.ID)
			if err != nil {
				return web.Fail(err)
			}
			seq = current.LastSeq
		}
	}

	return web.JSON(map[string]any{"changed": true, "seq": seq})
}
