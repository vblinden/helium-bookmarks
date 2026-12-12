package models

import (
	"context"
	"strconv"
	"time"

	"go.laravel.com/auth"
)

type SyncChain struct {
	ID            int64     `json:"id"`
	ChainID       string    `json:"chain_id"`
	AuthTokenHash string    `json:"-"`
	LastSeq       int64     `json:"-" db:",default"`
	CreatedAt     time.Time `json:"created_at"`
	UpdatedAt     time.Time `json:"updated_at"`
}

func (c SyncChain) AuthIdentifier() string {
	return strconv.FormatInt(c.ID, 10)
}

func (c SyncChain) AuthPassword() string {
	return ""
}

func (c SyncChain) AuthRememberToken() string {
	return ""
}

func CurrentChain(ctx context.Context) *SyncChain {
	return auth.User[SyncChain](ctx)
}
