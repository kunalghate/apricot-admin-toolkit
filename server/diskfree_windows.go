//go:build windows

package main

import "golang.org/x/sys/windows"

// diskFree is the space left for this user on the disk that holds dir, when the system says.
func diskFree(dir string) *int64 {
	p, err := windows.UTF16PtrFromString(dir)
	if err != nil {
		return nil
	}
	var free, total, all uint64
	if err := windows.GetDiskFreeSpaceEx(p, &free, &total, &all); err != nil {
		return nil
	}
	n := int64(free)
	return &n
}
