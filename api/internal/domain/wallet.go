package domain

import "time"

// WalletStatus is the lifecycle state of a wallet.
type WalletStatus string

const (
	WalletActive WalletStatus = "ACTIVE"
	WalletFrozen WalletStatus = "FROZEN"
	WalletClosed WalletStatus = "CLOSED"
)

// WalletTransactionType classifies a ledger entry.
type WalletTransactionType string

const (
	WalletFunding        WalletTransactionType = "FUNDING"
	WalletTicketPurchase WalletTransactionType = "TICKET_PURCHASE"
	WalletRefund         WalletTransactionType = "REFUND"
	WalletAdjustment     WalletTransactionType = "ADJUSTMENT"
)

// WalletDirection is the sign of a ledger entry.
type WalletDirection string

const (
	WalletCredit WalletDirection = "CREDIT"
	WalletDebit  WalletDirection = "DEBIT"
)

// WalletTransactionStatus is the settlement state of a ledger entry.
type WalletTransactionStatus string

const (
	WalletPending    WalletTransactionStatus = "PENDING"
	WalletSuccessful WalletTransactionStatus = "SUCCESSFUL"
	WalletFailed     WalletTransactionStatus = "FAILED"
	WalletReversed   WalletTransactionStatus = "REVERSED"
)

// Wallet is a user's internal mobility balance.
type Wallet struct {
	ID          string       `json:"id"`
	UserID      string       `json:"userId"`
	Currency    string       `json:"currency"`
	Status      WalletStatus `json:"status"`
	BalanceKobo int64        `json:"balanceKobo"`
	CreatedAt   time.Time    `json:"createdAt"`
	UpdatedAt   time.Time    `json:"updatedAt"`
}

// WalletTransaction is one immutable entry in the wallet ledger.
type WalletTransaction struct {
	ID                   string                  `json:"id"`
	WalletID             string                  `json:"walletId"`
	Reference            string                  `json:"reference"`
	Type                 WalletTransactionType   `json:"type"`
	Direction            WalletDirection         `json:"direction"`
	AmountKobo           int64                   `json:"amountKobo"`
	Currency             string                  `json:"currency"`
	Status               WalletTransactionStatus `json:"status"`
	Description          string                  `json:"description"`
	Provider             string                  `json:"provider,omitempty"`
	ProviderReference    string                  `json:"providerReference,omitempty"`
	IdempotencyKey       string                  `json:"-"`
	RelatedTicketID      *string                 `json:"relatedTicketId,omitempty"`
	RelatedTransactionID *string                 `json:"relatedTransactionId,omitempty"`
	CreatedAt            time.Time               `json:"createdAt"`
	UpdatedAt            time.Time               `json:"updatedAt"`
}
