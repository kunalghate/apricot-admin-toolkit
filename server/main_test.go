package main

import (
	"os"
	"testing"
)

// TestMain points every test at a throwaway data folder, so a test that opens the database without
// setting its own folder can never touch the user's real one (it once upgraded it to a new schema).
func TestMain(m *testing.M) {
	dir, err := os.MkdirTemp("", "apricot-toolkit-test-")
	if err != nil {
		panic(err)
	}
	os.Setenv("APRICOT_TOOLKIT_DATA", dir)
	code := m.Run()
	resetDatabase()
	os.RemoveAll(dir)
	os.Exit(code)
}
