package queueest

import "time"

// Event types shared by the simulator and the evaluation harness. They mirror
// the queue_position_events log plus observations.
const (
	EventJoined    = "JOINED"
	EventRenewed   = "RENEWED"
	EventLeft      = "LEFT"
	EventBoarded   = "BOARDED"
	EventExpired   = "EXPIRED"
	EventCorrected = "POSITION_CORRECTED"
	EventObserved  = "OBSERVATION"
)

// Event is one line of events.jsonl. Field names mirror the database columns
// where they exist. TruthAhead is harness-only ground truth attached to JOINED
// events by the simulator; estimators must ignore it.
type Event struct {
	At           time.Time `json:"at"`
	Type         string    `json:"type"`
	StationID    string    `json:"stationId,omitempty"`
	CheckInID    string    `json:"checkInId,omitempty"`
	UserID       string    `json:"userId,omitempty"`
	Position     int       `json:"position,omitempty"`
	PrevPosition int       `json:"prevPosition,omitempty"`
	Source       string    `json:"source,omitempty"` // STAFF or STUDENT
	QueueSize    int       `json:"queueSize,omitempty"`
	Verified     bool      `json:"verified,omitempty"`
	TruthAhead   int       `json:"truthAhead,omitempty"`
}

// IsTerminal reports whether the event removes a check-in from the line.
func (e Event) IsTerminal() bool {
	return e.Type == EventLeft || e.Type == EventBoarded || e.Type == EventExpired
}
