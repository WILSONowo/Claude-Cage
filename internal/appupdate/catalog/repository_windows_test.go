package catalog

import (
	"strings"
	"testing"
)

func TestWindowsForkReleaseSelection(t *testing.T) {
	const version = "1.0.0"
	const prefix = "https://github.com/WILSONowo/Claude-Cage/releases/download/v1.0.0/"
	const name = "Cage-1.0.0-windows-amd64-setup"
	if ReleasesURL != "https://api.github.com/repos/WILSONowo/Claude-Cage/releases?per_page=100" {
		t.Fatal("Windows release query must stay on the fork")
	}
	file := func(name string) Asset {
		return Asset{Name: name, URL: prefix + name, State: "uploaded", Size: 10, Digest: "sha256:" + strings.Repeat("a", 64)}
	}
	manual, signed := file(name+"-unsigned.exe"), file(name+".exe")
	upstream := signed
	upstream.URL = strings.Replace(upstream.URL, "/WILSONowo/", "/Lee-xeo/", 1)
	for _, tc := range []struct {
		label  string
		files  []Asset
		want   string
		manual bool
	}{
		{"unsigned visible for manual install", []Asset{manual}, manual.Name, true},
		{"signed preferred", []Asset{manual, signed}, signed.Name, false},
		{"signed remains preferred", []Asset{signed, manual}, signed.Name, false},
		{"other repository rejected", []Asset{upstream}, "", false},
	} {
		t.Run(tc.label, func(t *testing.T) {
			c, err := Select([]Release{{Tag: "v" + version, Assets: tc.files}}, "0.1.49", "windows", "amd64")
			if err != nil {
				t.Fatal(err)
			}
			if tc.want == "" {
				if c != nil {
					t.Fatal("unexpected update")
				}
				return
			}
			if c == nil || c.Archive.Name != tc.want || c.ManualOnly != tc.manual {
				t.Fatalf("unexpected candidate: %+v", c)
			}
		})
	}
}
