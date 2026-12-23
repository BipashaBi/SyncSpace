package main

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"testing"
)

func TestSessionSummary(t *testing.T) {
	s := &server{}
	h := s.routes()
	s.sessions.Store("active", &session{Name: "writer", ID: "private", done: make(chan struct{})})
	expired := &session{Name: "old", done: make(chan struct{})}
	close(expired.done)
	s.sessions.Store("expired", expired)
	for cookie, want := range map[string]string{"": "", "expired": "", "unknown": "", "active": "writer"} {
		req := httptest.NewRequest("GET", "/api/session", nil)
		if cookie != "" {
			req.AddCookie(&http.Cookie{Name: "syncspace", Value: cookie})
		}
		res := httptest.NewRecorder()
		h.ServeHTTP(res, req)
		var data map[string]any
		if res.Code != 200 || res.Header().Get("Cache-Control") != "no-store" || json.Unmarshal(res.Body.Bytes(), &data) != nil || len(data) != 2 || data["username"] != want || data["google"] != false {
			t.Fatalf("incorrect session response for %q: %v", cookie, data)
		}
		req.URL.Path = "/api/me"
		res = httptest.NewRecorder()
		h.ServeHTTP(res, req)
		if (want == "" && res.Code != 401) || (want != "" && res.Code != 200) {
			t.Errorf("incorrect identity check for %q: %d", cookie, res.Code)
		}
	}
}
