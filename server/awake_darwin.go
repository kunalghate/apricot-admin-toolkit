package main

// Mac: the built-in caffeinate command, tied to this process so it stops if the toolkit stops.

import (
	"os"
	"os/exec"
	"strconv"
)

var caffeinate *exec.Cmd

func setAwake(on bool) {
	if on && caffeinate == nil {
		cmd := exec.Command("caffeinate", "-i", "-w", strconv.Itoa(os.Getpid()))
		if cmd.Start() == nil {
			caffeinate = cmd
			go func(c *exec.Cmd) { _ = c.Wait() }(cmd)
		}
	}
	if !on && caffeinate != nil {
		_ = caffeinate.Process.Kill()
		caffeinate = nil
	}
}

func disableQuickEdit() {}
