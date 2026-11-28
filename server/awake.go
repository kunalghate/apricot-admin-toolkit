package main

// Keep the computer from going to sleep while an upload runs. No admin rights needed.

import "sync"

var (
	awakeMu    sync.Mutex
	awakeHolds int
)

func holdAwake() {
	awakeMu.Lock()
	defer awakeMu.Unlock()
	awakeHolds++
	if awakeHolds == 1 {
		setAwake(true)
	}
}

func releaseAwake() {
	awakeMu.Lock()
	defer awakeMu.Unlock()
	if awakeHolds > 0 {
		awakeHolds--
	}
	if awakeHolds == 0 {
		setAwake(false)
	}
}
