package chains

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"net/http"

	"go.laravel.com/auth"
	"go.laravel.com/db"
	"go.laravel.com/model"
	"go.laravel.com/validation"
	"go.laravel.com/validation/rule"
	"go.laravel.com/web"

	"app/models"
)

func Authenticate(r *web.Request) (*models.SyncChain, error) {
	token := r.BearerToken()
	if token == "" {
		return nil, nil
	}

	hash := hashToken(token)
	chain, err := model.Query[models.SyncChain]().Where("auth_token_hash", "=", hash).First(r)
	if db.IsNotFound(err) {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}

	return auth.Found(&chain, nil)
}

type RegisterBody struct {
	ChainID string `json:"chain_id"`
}

func (b *RegisterBody) Rules() validation.Rules {
	return validation.For(b,
		rule.Field(&b.ChainID, rule.Required, rule.Min(16), rule.Max(128)),
	)
}

func Register(r *web.Request) *web.Response {
	token := r.BearerToken()
	if token == "" {
		return web.Abort(http.StatusUnauthorized)
	}

	body, err := r.Validate[RegisterBody]()
	if err != nil {
		return web.Fail(err)
	}

	hash := hashToken(token)
	existing, err := model.Query[models.SyncChain]().Where("chain_id", "=", body.ChainID).First(r)
	if err != nil && !db.IsNotFound(err) {
		return web.Fail(err)
	}
	if err == nil {
		if existing.AuthTokenHash != hash {
			return web.Abort(http.StatusForbidden)
		}

		return web.JSON(map[string]any{
			"chain_id": existing.ChainID,
		})
	}

	byToken, err := model.Query[models.SyncChain]().Where("auth_token_hash", "=", hash).First(r)
	if err != nil && !db.IsNotFound(err) {
		return web.Fail(err)
	}
	if err == nil {
		return web.JSON(map[string]any{
			"chain_id": byToken.ChainID,
		})
	}

	chain := models.SyncChain{
		ChainID:       body.ChainID,
		AuthTokenHash: hash,
	}
	if err := model.Create(r, &chain); err != nil {
		return web.Fail(err)
	}

	return web.Created(map[string]any{
		"chain_id": chain.ChainID,
	})
}

func Show(r *web.Request) *web.Response {
	chain := models.CurrentChain(r)

	count, err := model.Query[models.Bookmark]().
		Where("sync_chain_id", "=", chain.ID).
		WhereNull("deleted_at").
		Count(r)
	if err != nil {
		return web.Fail(err)
	}

	return web.JSON(map[string]any{
		"chain_id":       chain.ChainID,
		"bookmark_count": count,
	})
}

// Destroy removes the chain and every synced record. Bookmarks are deleted
// explicitly because SQLite only cascades when foreign keys are enabled.
func Destroy(r *web.Request) *web.Response {
	chain := models.CurrentChain(r)

	err := db.Transaction(r, func(ctx context.Context) error {
		if _, err := model.Query[models.Bookmark]().Where("sync_chain_id", "=", chain.ID).Delete(ctx); err != nil {
			return err
		}
		return model.Delete(ctx, chain)
	})
	if err != nil {
		return web.Fail(err)
	}

	return web.NoContent()
}

func hashToken(token string) string {
	sum := sha256.Sum256([]byte(token))

	return hex.EncodeToString(sum[:])
}
