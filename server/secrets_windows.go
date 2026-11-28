package main

// Secrets saved by the earlier (Bun-based) version may use a different Credential Manager
// target name than this version. If a secret is not found under the new name, look for an
// entry that names both the toolkit and the item, read it, and save it under the new name.

import (
	"strings"
	"unicode/utf16"

	"github.com/danieljoos/wincred"
)

func legacySecret(name string) string {
	creds, err := wincred.List()
	if err != nil {
		return ""
	}
	for _, c := range creds {
		if c == nil || !strings.Contains(c.TargetName, secretService) || !strings.Contains(c.TargetName, name) {
			continue
		}
		g, err := wincred.GetGenericCredential(c.TargetName)
		if err != nil || len(g.CredentialBlob) == 0 {
			continue
		}
		return decodeBlob(g.CredentialBlob)
	}
	return ""
}

// decodeBlob reads a credential stored as UTF-8 or as UTF-16 (the Windows convention).
func decodeBlob(b []byte) string {
	if len(b) >= 2 && len(b)%2 == 0 && b[1] == 0 {
		u := make([]uint16, len(b)/2)
		for i := range u {
			u[i] = uint16(b[2*i]) | uint16(b[2*i+1])<<8
		}
		return strings.TrimRight(string(utf16.Decode(u)), "\x00")
	}
	return string(b)
}

// deleteLegacySecret removes any old-format entry for this item, so no secret is left behind.
func deleteLegacySecret(name string) {
	creds, err := wincred.List()
	if err != nil {
		return
	}
	for _, c := range creds {
		if c != nil && strings.Contains(c.TargetName, secretService) && strings.Contains(c.TargetName, name) {
			if g, err := wincred.GetGenericCredential(c.TargetName); err == nil {
				_ = g.Delete()
			}
		}
	}
}
