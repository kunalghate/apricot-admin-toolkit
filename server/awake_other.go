//go:build !darwin && !windows

package main

func setAwake(on bool) {}

func disableQuickEdit() {}
