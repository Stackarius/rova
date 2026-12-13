package api

import "sync"

// singleflightGroup coalesces concurrent identical work (for example, every
// student at one station polling the live queue) so the database is read once
// and the result is shared by all waiters.
type singleflightGroup struct {
	mu    sync.Mutex
	calls map[string]*singleflightCall
}

type singleflightCall struct {
	wg  sync.WaitGroup
	val any
	err error
}

// Do runs fn for key unless an identical call is already in flight, in which
// case it waits for that result. The third return value reports a shared result.
func (g *singleflightGroup) Do(key string, fn func() (any, error)) (any, error, bool) {
	g.mu.Lock()
	if g.calls == nil {
		g.calls = map[string]*singleflightCall{}
	}
	if call, ok := g.calls[key]; ok {
		g.mu.Unlock()
		call.wg.Wait()
		return call.val, call.err, true
	}
	call := &singleflightCall{}
	call.wg.Add(1)
	g.calls[key] = call
	g.mu.Unlock()

	call.val, call.err = fn()
	call.wg.Done()

	g.mu.Lock()
	delete(g.calls, key)
	g.mu.Unlock()
	return call.val, call.err, false
}
