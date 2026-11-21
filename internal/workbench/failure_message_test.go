package workbench

import (
	"errors"
	"strings"
	"testing"
)

func TestExecutionFailureNamesInterruptedTLSHandshake(t *testing.T) {
	for _, line := range []string{
		"curl: (35) TLS connect error: error:0A000126:SSL routines::unexpected eof while reading",
		"curl: (35) OpenSSL SSL_connect: SSL_ERROR_SYSCALL in connection to downloads.claude.ai:443",
	} {
		output := "curl is already the newest version (8.14.1-2+deb13u7).\n正在验证 Anthropic 安装源…\n" + line + "\n"
		message := executionFailure("安装或更新环境软件", errors.New("exit status 35"), output).Error()
		if !strings.Contains(message, "TLS") || !strings.Contains(message, "TLS 1.2") || strings.Contains(message, "可识别") {
			t.Fatalf("%q -> %q", line, message)
		}
	}
}

func TestExecutionFailureNamesInterruptedPackageInstallation(t *testing.T) {
	output := "Debian mirror unavailable; using the next source: [url]\nE: dpkg was interrupted, you must manually run 'sudo dpkg --configure -a' to correct the problem.\n"
	message := executionFailure("启动环境", errors.New("exit status 100"), output).Error()
	if !strings.Contains(message, "上次中断的软件安装未能自动补完") || strings.Contains(message, "可识别") {
		t.Fatalf("%q", message)
	}
}
