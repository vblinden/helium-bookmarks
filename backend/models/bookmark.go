package models

import "time"

type Bookmark struct {
	ID          int64      `json:"id"`
	SyncChainID int64      `json:"sync_chain_id"`
	ClientGUID  string     `json:"client_guid"`
	Ciphertext  string     `json:"ciphertext"`
	Version     int64      `json:"version" db:",default"`
	Seq         int64      `json:"seq" db:",default"`
	DeletedAt   *time.Time `json:"deleted_at"`
	CreatedAt   time.Time  `json:"created_at"`
	UpdatedAt   time.Time  `json:"updated_at"`

	SyncChain *SyncChain `json:"sync_chain,omitzero" model:"belongs_to"`
}
