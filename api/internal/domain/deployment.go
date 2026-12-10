package domain

import "fmt"

// DeploymentAction is a coordinator action on a deployment.
type DeploymentAction string

const (
	ActionApprove  DeploymentAction = "APPROVE"
	ActionReject   DeploymentAction = "REJECT"
	ActionDispatch DeploymentAction = "DISPATCH"
	ActionServe    DeploymentAction = "SERVE"
	ActionReturn   DeploymentAction = "RETURN"
	ActionComplete DeploymentAction = "COMPLETE"
	ActionCancel   DeploymentAction = "CANCEL"
)

// NextDeploymentStatus applies the deployment lifecycle state machine.
func NextDeploymentStatus(from DeploymentStatus, action DeploymentAction) (DeploymentStatus, error) {
	switch action {
	case ActionApprove:
		if from != DeploymentProposed {
			return from, fmt.Errorf("only PROPOSED deployments can be approved (current: %s)", from)
		}
		return DeploymentApproved, nil
	case ActionReject:
		if from != DeploymentProposed {
			return from, fmt.Errorf("only PROPOSED deployments can be rejected (current: %s)", from)
		}
		return DeploymentRejected, nil
	case ActionDispatch:
		if from != DeploymentApproved {
			return from, fmt.Errorf("only APPROVED deployments can be dispatched (current: %s)", from)
		}
		return DeploymentDispatched, nil
	case ActionServe:
		if from != DeploymentDispatched {
			return from, fmt.Errorf("only DISPATCHED deployments can begin serving (current: %s)", from)
		}
		return DeploymentServing, nil
	case ActionReturn:
		if from != DeploymentServing {
			return from, fmt.Errorf("only SERVING deployments can begin return (current: %s)", from)
		}
		return DeploymentReturning, nil
	case ActionComplete:
		if from != DeploymentReturning {
			return from, fmt.Errorf("only RETURNING deployments can be completed (current: %s)", from)
		}
		return DeploymentCompleted, nil
	case ActionCancel:
		if from != DeploymentProposed && from != DeploymentApproved {
			return from, fmt.Errorf("only PROPOSED or APPROVED deployments can be cancelled (current: %s)", from)
		}
		return DeploymentCancelled, nil
	default:
		return from, fmt.Errorf("unknown deployment action %q", action)
	}
}

// IsActiveDeploymentStatus reports whether the status counts as an active deployment.
func IsActiveDeploymentStatus(s DeploymentStatus) bool {
	switch s {
	case DeploymentApproved, DeploymentDispatched, DeploymentServing, DeploymentReturning:
		return true
	}
	return false
}

// IsTerminalDeploymentStatus reports whether the deployment lifecycle has ended.
func IsTerminalDeploymentStatus(s DeploymentStatus) bool {
	switch s {
	case DeploymentCompleted, DeploymentRejected, DeploymentCancelled:
		return true
	}
	return false
}
