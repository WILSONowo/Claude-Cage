package reversesshfs

import (
	"errors"
	"io"
	"os"
	"time"
)

// ConfinedWriteTimeout bounds one complete response packet write. It does not
// expire idle reads or wait for peer EOF, and closes both stream directions.
const ConfinedWriteTimeout = 30 * time.Second

// ErrPinnedRootMismatch means OpenRoot attached a different directory than the
// caller authorized. No SFTP request is served.
var ErrPinnedRootMismatch = errors.New("project root identity changed")

// ServeConfined serves only localPath over an already secured transport. It uses
// the same root and metadata protections as builtin reverse-sshfs mounts.
func ServeConfined(transport io.ReadWriteCloser, localPath string, readonly bool, readonlyNames []string) error {
	return serveConfined(transport, localPath, readonly, readonlyNames, nil, nil)
}

// Owner is the UID and GID that sshfs presents to the guest.
type Owner struct{ UID, GID uint32 }

// ServeConfinedAs presents files as owner on the guest.
func ServeConfinedAs(transport io.ReadWriteCloser, localPath string, owner Owner, readonly bool, readonlyNames []string) error {
	return serveConfined(transport, localPath, readonly, readonlyNames, nil, &owner)
}

// ServeConfinedPinned verifies both opened directory handles before serving requests.
func ServeConfinedPinned(transport io.ReadWriteCloser, localPath string, readonly bool, readonlyNames []string, identity os.FileInfo, owner *Owner) error {
	if identity == nil {
		return os.ErrInvalid
	}
	return serveConfined(transport, localPath, readonly, readonlyNames, identity, owner)
}

func serveConfined(transport io.ReadWriteCloser, localPath string, readonly bool, readonlyNames []string, identity os.FileInfo, owner *Owner) error {
	server, root, err := newRootedServer(transport, localPath, readonly, readonlyNames)
	if err != nil {
		return err
	}
	defer root.Close()
	defer server.Close()
	if identity != nil && !root.sameOpenedRoot(identity) {
		return ErrPinnedRootMismatch
	}
	if owner != nil {
		root.presentAs(*owner)
	}
	return server.Serve()
}

// ServeConfinedVirtual exposes the selected directory at / without disclosing
// its host path. All reads, writes and Guard decisions use the same confined
// root and metadata protections as ServeConfined.
func ServeConfinedVirtual(transport io.ReadWriteCloser, localPath string, readonly bool, readonlyNames []string) error {
	server, root, err := newRootedServerAt(transport, localPath, "/", readonly, readonlyNames)
	if err != nil {
		return err
	}
	defer root.Close()
	defer server.Close()
	return server.Serve()
}
