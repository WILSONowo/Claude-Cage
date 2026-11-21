package instance

import (
	"context"
	"encoding/json"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	hostagentevents "github.com/lima-vm/lima/v2/pkg/hostagent/events"
	"github.com/lima-vm/lima/v2/pkg/limatype"
)

// Port forwarding and vsock events repeat the last boot status every few
// seconds; only a change of that status, such as a new cloud-init line, is
// progress that postpones the idle deadline (#632).
func TestBootProgressIgnoresRepeatedStatus(t *testing.T) {
	line := func(text string) *hostagentevents.CloudInitProgress {
		return &hostagentevents.CloudInitProgress{Active: true, LogLine: text}
	}
	running := hostagentevents.Status{Running: true, SSHLocalPort: 60022, CloudInitProgress: line("Setting up git ...")}
	heartbeat := running
	heartbeat.PortForward = &hostagentevents.PortForwardEvent{}
	heartbeat.Vsock = &hostagentevents.VsockEvent{}
	if bootProgress(heartbeat) != bootProgress(running) {
		t.Fatal("a port forwarding heartbeat counted as boot progress")
	}
	next := running
	next.CloudInitProgress = line("Setting up curl ...")
	completed := running
	completed.CloudInitProgress = &hostagentevents.CloudInitProgress{Completed: true, LogLine: "Setting up git ..."}
	for name, status := range map[string]hostagentevents.Status{
		"new cloud-init line":  next,
		"cloud-init completed": completed,
		"degraded":             {Running: true, Degraded: true, SSHLocalPort: 60022, CloudInitProgress: running.CloudInitProgress},
		"exiting":              {Exiting: true, SSHLocalPort: 60022, CloudInitProgress: running.CloudInitProgress},
		"error":                {Running: true, SSHLocalPort: 60022, CloudInitProgress: running.CloudInitProgress, Errors: []string{"failed"}},
		"ssh port":             {SSHLocalPort: 60022},
	} {
		if bootProgress(status) == bootProgress(running) {
			t.Errorf("%s did not count as progress", name)
		}
	}
}

// writeHostAgentEvent appends one event as the hostagent writes ha.stdout.log.
func writeHostAgentEvent(t *testing.T, path string, status hostagentevents.Status) {
	t.Helper()
	data, err := json.Marshal(hostagentevents.Event{Time: time.Now(), Status: status})
	if err != nil {
		t.Fatal(err)
	}
	f, err := os.OpenFile(path, os.O_APPEND|os.O_CREATE|os.O_WRONLY, 0o600)
	if err != nil {
		t.Fatal(err)
	}
	defer f.Close()
	if _, err := f.Write(append(data, '\n')); err != nil {
		t.Fatal(err)
	}
}

// A VM whose cloud-init progress stopped reaching the host keeps sending
// port forwarding events. The wait must still end after the idle timeout
// with an error, instead of lasting the overall timeout or reporting success.
func TestWatchHostAgentEventsStallsDespiteHeartbeats(t *testing.T) {
	dir := t.TempDir()
	stdout, stderr := filepath.Join(dir, "ha.stdout.log"), filepath.Join(dir, "ha.stderr.log")
	begin := time.Now().Add(-time.Second)
	progress := &hostagentevents.CloudInitProgress{Active: true}
	writeHostAgentEvent(t, stdout, hostagentevents.Status{SSHLocalPort: 60022})
	writeHostAgentEvent(t, stdout, hostagentevents.Status{SSHLocalPort: 60022, CloudInitProgress: progress})
	writeHostAgentEvent(t, stdout, hostagentevents.Status{Running: true, SSHLocalPort: 60022, CloudInitProgress: progress})
	done := make(chan struct{})
	stopped := make(chan struct{})
	defer func() { close(done); <-stopped }()
	go func() {
		defer close(stopped)
		for {
			select {
			case <-done:
				return
			case <-time.After(50 * time.Millisecond):
				writeHostAgentEvent(t, stdout, hostagentevents.Status{Running: true, SSHLocalPort: 60022, CloudInitProgress: progress, PortForward: &hostagentevents.PortForwardEvent{}})
			}
		}
	}()
	ctx := WithWatchHostAgentTimeout(WithLinuxBaseProvisioning(context.Background()), 400*time.Millisecond)
	osType := limatype.LINUX
	inst := &limatype.Instance{Config: &limatype.LimaYAML{OS: &osType}}
	started := time.Now()
	err := watchHostAgentEvents(ctx, inst, stdout, stderr, begin, true)
	if err == nil || !strings.Contains(err.Error(), "没有观察到") {
		t.Fatalf("stalled cloud-init progress ended with %v", err)
	}
	if elapsed := time.Since(started); elapsed > 10*time.Second {
		t.Fatalf("heartbeats kept the wait alive for %v", elapsed)
	}
}
