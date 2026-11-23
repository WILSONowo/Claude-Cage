package workbench

import (
	"context"
	"errors"
	"os"
	"path/filepath"
	"time"

	"github.com/sylvinus/agent-vm/internal/containerenv"
	"github.com/sylvinus/agent-vm/internal/diagnostics"
	"github.com/sylvinus/agent-vm/internal/managedproxy"
	"github.com/sylvinus/agent-vm/internal/usererror"
)

var physicalProxyInterface = managedproxy.PhysicalInterface
var proxyBindingMatches = managedproxy.BindingMatches

type proxyInterfaceObservation struct {
	name, configuration, jobID string
	bound                      string
	bindingMatches             bool
	standalone                 bool
	bindingErr                 error
	err                        error
}

// Reading the host route can block inside the operating system and does not
// need to serialize with projects, terminals or environment operations.
func (s *Server) observeProxyInterface(ctx context.Context) proxyInterfaceObservation {
	job := s.jobs.snapshot()
	if job.Running {
		return proxyInterfaceObservation{}
	}
	// Native guest supervision also runs during reconnect. Avoid a container
	// state query here since it invokes an engine command.
	standalone := false
	if s.macosGuest == nil && s.windowsGuest == nil && !containerenv.Configured(s.profile) && !s.vmRunning() {
		standalone = managedproxy.StandaloneCoreRunning(s.profile)
		if !standalone {
			return proxyInterfaceObservation{}
		}
	}
	cfg, err := loadConfig(s.configPath)
	if err != nil {
		return proxyInterfaceObservation{}
	}
	observed := proxyInterfaceObservation{configuration: cfg.Fingerprint(), jobID: job.ID, standalone: standalone}
	configPath := filepath.Join(managedproxy.Dir(s.profile), "config.yaml")
	observed.bound, observed.bindingErr = managedproxy.BoundInterface(configPath)
	if s.proxyStore.Applied(s.profile, cfg.ProxyURL, cfg.ProxyRevision) != nil {
		return proxyInterfaceObservation{}
	}
	observed.name, observed.err = physicalProxyInterface(ctx)
	if observed.err == nil && observed.bindingErr == nil && observed.bound == observed.name {
		observed.bindingMatches = proxyBindingMatches(configPath, observed.name)
	}
	return observed
}

// The lifecycle lock covers effects such as revocation and recovery admission.
// Discard observations made before a configuration change or a lifecycle job.
func (s *Server) applyProxyInterfaceObservation(observed proxyInterfaceObservation) {
	job := s.jobs.snapshot()
	if observed.configuration == "" || job.Running || job.ID != observed.jobID {
		return
	}
	cfg, err := loadConfig(s.configPath)
	if err != nil || cfg.Fingerprint() != observed.configuration {
		return
	}
	if s.proxyStore.Applied(s.profile, cfg.ProxyURL, cfg.ProxyRevision) != nil {
		return
	}
	if observed.err != nil {
		reason := observed.err.Error()
		_ = s.closeProxyGate(reason)
		s.mu.Lock()
		s.safety.monitorError = reason
		s.proxyNetworkLost = true
		s.mu.Unlock()
		return
	}
	s.mu.Lock()
	lost := s.proxyNetworkLost
	retry := s.proxyNetworkRetry
	s.mu.Unlock()
	if observed.bindingErr != nil && !(lost && os.IsNotExist(observed.bindingErr)) || (observed.bindingMatches && !lost) {
		return
	}
	if lost && time.Now().Before(retry) {
		return
	}
	if !s.vmRunning() && !(observed.standalone && managedproxy.StandaloneCoreRunning(s.profile)) {
		return
	}
	// Revoke the previous report before the asynchronous recovery can start.
	reason := "物理网卡已变化，正在重新绑定代理并检查出口"
	if observed.bound == observed.name && !lost {
		reason = "代理节点路由接口已变化，正在重新绑定代理并检查出口"
	}
	if err := s.closeProxyGate(reason); err != nil {
		return
	}
	s.mu.Lock()
	s.proxyNetworkLost = true
	s.proxyNetworkRetry = time.Now().Add(15 * time.Second)
	s.mu.Unlock()
	_, _ = s.submitJob("proxy-network", func() error { return s.rebindProxyInterface(observed.standalone) })
}

func (s *Server) monitorProxyInterface() {
	s.applyProxyInterfaceObservation(s.observeProxyInterface(s.lifetimeContext()))
}

func (s *Server) rebindProxyInterface(standalone bool) (returned error) {
	defer func() {
		s.mu.Lock()
		defer s.mu.Unlock()
		if returned == nil {
			s.proxyNetworkLost = false
			s.proxyNetworkRetry = time.Time{}
			s.safety.monitorError = ""
			return
		}
		// Keep the outage pending even if the restored uplink has the same
		// interface name. Only a complete rebind/check resolves the outage.
		s.proxyNetworkLost = true
		s.proxyNetworkRetry = time.Now().Add(15 * time.Second)
		if !errors.Is(returned, context.Canceled) {
			s.safety.monitorError = diagnostics.Redact(usererror.Display("恢复代理连接", returned, "连接恢复后会自动重试，也可手动重新检测。").Error())
		}
	}()
	s.setMessage("正在识别物理网卡并重新绑定代理…")
	cfg, err := loadConfig(s.configPath)
	if err != nil {
		return err
	}
	p, err := managedproxy.Applied(s.profile, cfg.ProxyURL, cfg.ProxyRevision)
	if err != nil {
		return err
	}
	if !s.vmRunning() {
		if !standalone || !managedproxy.StandaloneCoreRunning(s.profile) {
			return nil
		}
		return managedproxy.RebindStandalone(s.operationContext(), s.profile)
	}
	return s.applyProxy(p, cfg, nil, false)
}
