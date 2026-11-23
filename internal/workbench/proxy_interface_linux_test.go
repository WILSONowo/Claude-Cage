package workbench

import (
	"context"
	"net"
	"os"
	"path/filepath"
	"testing"

	"github.com/sylvinus/agent-vm/internal/managedproxy"
)

// Run beside the bundled Linux core. Only the private control socket and
// generated config are exercised; this never modifies the machine's routes.
func TestStandaloneProxyRebindAndManualStop(t *testing.T) {
	if os.Getenv("CAGE_LINUX_INTEGRATION") != "1" {
		t.Skip("requires the bundled Linux core and an IPv4 uplink")
	}
	s := testServer(t)
	ctx := context.Background()
	store, err := managedproxy.Load(s.profile)
	if err != nil {
		t.Fatal(err)
	}
	l, err := net.Listen("tcp4", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	store.Port = l.Addr().(*net.TCPAddr).Port
	l.Close()
	if err := store.Save(s.profile); err != nil {
		t.Fatal(err)
	}
	cfg, err := loadConfig(s.configPath)
	if err != nil {
		t.Fatal(err)
	}
	cfg.ProxyURL = store.Endpoint()
	if err := writePrivate(s.configPath, cfg); err != nil {
		t.Fatal(err)
	}
	if err := managedproxy.Start(ctx, s.profile, store); err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() {
		if err := managedproxy.Stop(s.profile); err != nil {
			t.Error(err)
		}
	})
	path := filepath.Join(managedproxy.Dir(s.profile), "config.yaml")
	for _, stop := range []bool{false, true} {
		current, err := os.ReadFile(path)
		if err != nil {
			t.Fatal(err)
		}
		stale, err := managedproxy.BindInterface(current, "cage-removed-test-uplink")
		if err != nil {
			t.Fatal(err)
		}
		if err := managedproxy.Write(path, stale); err != nil {
			t.Fatal(err)
		}
		observation := s.observeProxyInterface(ctx)
		if !observation.standalone || observation.bindingMatches || observation.err != nil {
			t.Fatal("expected independent core with stale binding", observation.err)
		}
		if stop {
			if err := managedproxy.Stop(s.profile); err != nil {
				t.Fatal(err)
			}
		}
		previous := s.jobs.snapshot().ID
		s.op.Lock()
		s.applyProxyInterfaceObservation(observation)
		s.op.Unlock()
		job := awaitJobIdle(t, &s.jobs)
		if stop {
			if previous != job.ID || managedproxy.StandaloneCoreRunning(s.profile) {
				t.Fatal("monitor restarted a manually stopped core")
			}
		} else if job.Kind != "proxy-network" || job.Error != "" || !managedproxy.Running(ctx, s.profile, store) {
			t.Fatal("running standalone core did not recover", job)
		}
	}
}
