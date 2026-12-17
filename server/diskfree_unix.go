//go:build !windows

package main

import "syscall"

// diskFree is the space left for this user on the disk that holds dir, when the system says.
func diskFree(dir string) *int64 {
	var st syscall.Statfs_t
	if err := syscall.Statfs(dir, &st); err != nil {
		return nil
	}
	n := int64(st.Bavail) * int64(st.Bsize)
	return &n
}
