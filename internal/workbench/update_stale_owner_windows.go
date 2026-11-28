package workbench

import (
	"errors"
	"net/http"
	"os"
	"path/filepath"

	"github.com/sylvinus/agent-vm/internal/cage"
	"github.com/sylvinus/agent-vm/internal/containerenv"
)

// A 0.1.36 controller can reject both handoff and stop when Windows denies
// OpenProcess on an exited VM owner. After consent, retire the verified stale
// marker and retry the old controller's own VM, job and terminal checks.
func (c *controllerClient) handoffStaleWindowsOwner() (bool, error) {
	if c.launch.Controller.Version != "0.1.36" || c.launch.Controller.Protocol != controlProtocol ||
		c.launch.DesktopGateway || c.launch.ClientOnly || c.launch.ConfigPath == "" ||
		filepath.Dir(c.launch.ConfigPath) != filepath.Clean(c.profile) || containerenv.Configured(c.profile) {
		return false, nil
	}
	// An old controller can still own a non-Debian guest. Its binding is
	// sufficient to rule out the stale Debian-owner recovery path.
	for _, binding := range []string{"windows-guest.json", "macos-guest.json"} {
		if _, err := os.Lstat(filepath.Join(c.profile, binding)); err == nil {
			return false, nil
		} else if !errors.Is(err, os.ErrNotExist) {
			return false, err
		}
	}
	if dirs, err := updateQEMUInstances(c.profile); err != nil || len(dirs) != 0 {
		return false, err
	}
	cleared, err := cage.RetireStaleVMOwner(c.profile)
	if err != nil || !cleared {
		return false, err
	}
	status, err := c.call("POST", "/api/handoff", map[string]string{"token": c.record.Token}, nil)
	if err != nil || status != http.StatusOK {
		return false, err
	}
	return true, c.waitForExit()
}
