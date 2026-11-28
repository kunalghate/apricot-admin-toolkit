package main

// Windows: SetThreadExecutionState (what video players use). The setting belongs to one OS
// thread, and Go moves goroutines between threads, so one locked thread owns it.
// Also: turn off QuickEdit in the console window. A click in the window otherwise starts
// text selection, which freezes the program until a key is pressed and would stall an upload.

import (
	"runtime"

	"golang.org/x/sys/windows"
)

const (
	esContinuous     = 0x80000000
	esSystemRequired = 0x00000001
)

var awakeCh = make(chan bool)

func init() {
	proc := windows.NewLazySystemDLL("kernel32.dll").NewProc("SetThreadExecutionState")
	go func() {
		runtime.LockOSThread()
		for on := range awakeCh {
			flags := uintptr(esContinuous)
			if on {
				flags |= esSystemRequired
			}
			_, _, _ = proc.Call(flags)
		}
	}()
}

func setAwake(on bool) { awakeCh <- on }

func disableQuickEdit() {
	h, err := windows.GetStdHandle(windows.STD_INPUT_HANDLE)
	if err != nil {
		return
	}
	var mode uint32
	if windows.GetConsoleMode(h, &mode) != nil {
		return
	}
	const enableQuickEditMode = 0x0040
	const enableExtendedFlags = 0x0080
	_ = windows.SetConsoleMode(h, (mode&^enableQuickEditMode)|enableExtendedFlags)
}
