package domain

import (
	"fmt"
	"time"
)

// NextTicketStatus validates an allowed ticket transition.
func NextTicketStatus(from TicketStatus, validation ValidationType) (TicketStatus, error) {
	switch validation {
	case ValidationBoarding:
		if from != TicketActive {
			return from, fmt.Errorf("ticket is not ACTIVE (current: %s)", from)
		}
		return TicketInUse, nil
	case ValidationDropoff:
		if from != TicketInUse {
			return from, fmt.Errorf("ticket is not IN_USE (current: %s)", from)
		}
		return TicketRedeemed, nil
	default:
		return from, fmt.Errorf("unknown validation type %q", validation)
	}
}

// CanValidateTicket reports whether a validation is permitted for the ticket status.
func CanValidateTicket(status TicketStatus, vt ValidationType) bool {
	_, err := NextTicketStatus(status, vt)
	return err == nil
}

// IsTicketExpired reports whether an ACTIVE ticket is past its expiry time.
// A nil expiresAt means the ticket is valid until used. In-use tickets may
// always be completed (drop-off) even after expiry.
func IsTicketExpired(status TicketStatus, expiresAt *time.Time, now time.Time) bool {
	return status == TicketActive && expiresAt != nil && !now.Before(*expiresAt)
}
