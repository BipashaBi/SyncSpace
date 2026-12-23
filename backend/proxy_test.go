package main

import (
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
)

func TestWorkerForwarding(t *testing.T) {
	const host = "syncspace.example"
	const token = "test-only"
	t.Setenv("GOOGLE_CLIENT_ID", "test")
	t.Setenv("GOOGLE_CLIENT_SECRET", "test")
	t.Setenv("GOOGLE_REDIRECT_URL", "https://"+host+"/api/auth/google/callback")
	s := &server{origins: map[string]bool{"https://" + host: true}}
	s.google.configure()
	for _, c := range []struct {
		name, secret, supplied, publicHost, method, path, origin string
		status                                                   int
		want                                                     string
	}{
		{"health probe", token, "", "", "GET", "/api/health", "", 200, `"ok"`},
		{"missing credentials", token, "", host, "GET", "/api/session", "", 403, ""},
		{"invalid credentials", token, "wrong", host, "GET", "/api/session", "", 403, ""},
		{"untrusted host", token, token, "other.example", "GET", "/api/session", "", 403, ""},
		{"public host", token, token, host, "GET", "/api/session", "", 200, `"google":true`},
		{"untrusted origin", token, token, host, "POST", "/api/login", "https://other.example", 403, "Origin denied"},
		{"ignore forwarded host by default", "", token, host, "GET", "/api/session", "", 200, `"google":false`},
	} {
		t.Run(c.name, func(t *testing.T) {
			t.Setenv("PROXY_SECRET", c.secret)
			r := httptest.NewRequest(c.method, "https://backend.example"+c.path, nil)
			r.Header.Set("X-SyncSpace-Host", c.publicHost)
			r.Header.Set("X-SyncSpace-Proxy", c.supplied)
			r.Header.Set("Origin", c.origin)
			w := httptest.NewRecorder()
			s.routes().ServeHTTP(w, r)
			if w.Code != c.status || !strings.Contains(w.Body.String(), c.want) || w.Header().Get("Cache-Control") != "no-store" {
				t.Fatalf("%s %q", http.StatusText(w.Code), w.Body.String())
			}
		})
	}
}
