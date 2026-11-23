package managedproxy

import (
	"encoding/binary"
	"net"
	"net/netip"
	"os"
	"strconv"
	"strings"
)

type localServers struct {
	hostname  string
	addresses map[netip.Addr]bool
}

func newLocalServers() localServers {
	host, _ := os.Hostname()
	return localServers{hostname: strings.ToLower(strings.TrimSuffix(host, "."))}
}

func (local *localServers) contains(server string) bool {
	host := strings.ToLower(strings.TrimSuffix(strings.TrimSpace(server), "."))
	if host == "" {
		return false
	}
	if host == "localhost" || strings.HasSuffix(host, ".localhost") || host == "localhost.localdomain" || host == "ip6-localhost" || host == "ip6-loopback" {
		return true
	}
	if local.hostname != "" {
		short, _, _ := strings.Cut(local.hostname, ".")
		if host == local.hostname || host == short || host == short+".local" {
			return true
		}
	}
	ip, err := netip.ParseAddr(strings.TrimSuffix(strings.TrimPrefix(host, "["), "]"))
	if err != nil {
		ip = legacyIPv4(host)
		if !ip.IsValid() {
			return false
		}
	}
	ip = ip.WithZone("").Unmap()
	if ip.IsLoopback() || ip.IsUnspecified() {
		return true
	}
	if local.addresses == nil {
		local.addresses = make(map[netip.Addr]bool)
		addrs, _ := net.InterfaceAddrs()
		for _, addr := range addrs {
			if prefix, err := netip.ParsePrefix(addr.String()); err == nil {
				local.addresses[prefix.Addr().Unmap()] = true
			}
		}
	}
	return local.addresses[ip]
}

// Some clients accept the inet_aton notation (127.1, hexadecimal, or one
// integer). Treat those spellings as the same address during import.
func legacyIPv4(host string) netip.Addr {
	if len(host) == 0 || host[0] < '0' || host[0] > '9' {
		return netip.Addr{}
	}
	parts := strings.Split(host, ".")
	if len(parts) > 4 {
		return netip.Addr{}
	}
	var value uint32
	for i, part := range parts {
		bits := 8
		if i == len(parts)-1 {
			bits = 32 - i*8
		}
		octet, err := strconv.ParseUint(part, 0, bits)
		if err != nil || strings.ContainsAny(part, "_+") {
			return netip.Addr{}
		}
		if i == len(parts)-1 {
			value |= uint32(octet)
		} else {
			value |= uint32(octet) << (24 - 8*i)
		}
	}
	var raw [4]byte
	binary.BigEndian.PutUint32(raw[:], value)
	return netip.AddrFrom4(raw)
}
