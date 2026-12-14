package main

import (
	"fmt"
	"os"
)

func debugSamples(r *replay) {
	if os.Getenv("QUEUE_DEBUG") == "" {
		return
	}
	for i, s := range r.sizeSamples {
		if i%10 != 0 || !s.hasTruth {
			continue
		}
		fmt.Fprintf(os.Stderr, "%s truth=%3d legacy=%5.1f new=%5.1f [%5.1f,%5.1f] age=%s\n",
			s.at.Format("15:04"), s.truth, s.legacy, s.mean, s.lo, s.hi, s.ageBucket)
	}
}
