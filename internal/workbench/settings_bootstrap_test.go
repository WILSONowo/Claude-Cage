package workbench

import (
	"context"
	"errors"
	"slices"
	"testing"

	"github.com/sylvinus/agent-vm/internal/cage"
	"github.com/sylvinus/agent-vm/internal/managedproxy"
)

func TestSettingsProbeUsesCandidateBootstrapBeforeSave(t *testing.T) {
	for _, fail := range []bool{false, true} {
		s := testServer(t)
		old, err := loadConfig(s.configPath)
		if err != nil {
			t.Fatal(err)
		}
		cfg := old
		cfg.DNS = cage.NewDNSOptions(nil, []string{"https://9.9.9.9/dns-query"}, false)
		prior, err := managedproxy.Load(s.profile)
		if err != nil {
			t.Fatal(err)
		}
		live := prior.NodeResolvers()
		validate := validateProxyCore
		t.Cleanup(func() { validateProxyCore = validate })
		validateProxyCore = func(context.Context, string, managedproxy.Store) error { return nil }
		start, probe := startProxyCore, probeSettingsLocation
		t.Cleanup(func() { startProxyCore, probeSettingsLocation = start, probe })
		startProxyCore = func(_ context.Context, _ string, store managedproxy.Store) error {
			live = store.NodeResolvers()
			return nil
		}
		called := false
		probeSettingsLocation = func(_ context.Context, _ cage.Config, _ Preferences) (Location, error) {
			called = true
			stored, err := loadConfig(s.configPath)
			if err != nil || !slices.Equal(stored.BootstrapEndpoints(), old.BootstrapEndpoints()) {
				t.Fatal("settings published before validation", err)
			}
			if !slices.Equal(live, cfg.BootstrapEndpoints()) {
				t.Fatal("exit check still uses the old bootstrap resolver")
			}
			if fail {
				return Location{}, errors.New("synthetic proxy timeout")
			}
			return Location{IP: "8.8.8.8", CountryCode: "US", Region: "California", City: "Los Angeles", Timezone: "America/Los_Angeles"}, nil
		}
		err = s.apply(savedProfile{cfg, s.preferences}, true)
		if !called || (err != nil) != fail {
			t.Fatalf("probe=%t failure=%t err=%v", called, fail, err)
		}
		saved, err := loadConfig(s.configPath)
		if err != nil {
			t.Fatal(err)
		}
		store, err := managedproxy.Load(s.profile)
		if err != nil {
			t.Fatal(err)
		}
		want := cfg.BootstrapEndpoints()
		if fail {
			want = old.BootstrapEndpoints()
		}
		if !slices.Equal(saved.BootstrapEndpoints(), want) || !slices.Equal(store.NodeResolvers(), want) {
			t.Fatal("runtime and persisted DNS diverged")
		}
		startProxyCore, probeSettingsLocation = start, probe
	}
}
