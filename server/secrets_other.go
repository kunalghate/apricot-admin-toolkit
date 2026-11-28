//go:build !windows

package main

// On macOS the earlier version's Keychain items have the same service and account names,
// so they are found directly.
func legacySecret(name string) string { return "" }

func deleteLegacySecret(name string) {}
