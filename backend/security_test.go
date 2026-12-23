package main

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"net/url"
	"os"
	"strings"
	"testing"
)

// Exercise real account records using only a temporary local database and
// a mock provider. No real client credentials or Google accounts are used.
func TestGoogleSecuritySettings(t *testing.T) {
	uri := os.Getenv("MONGO_TEST_URI")
	if uri == "" {
		t.Skip("set MONGO_TEST_URI for sign-in settings tests")
	}
	const host = "http://localhost:3000"
	t.Setenv("MONGO_URI", uri)
	t.Setenv("APP_ORIGINS", host)
	t.Setenv("GOOGLE_CLIENT_ID", "test-client")
	t.Setenv("GOOGLE_CLIENT_SECRET", "test-secret")
	t.Setenv("GOOGLE_REDIRECT_URL", host+"/api/auth/google/callback")
	ctx := context.Background()
	client, err := connectMongo(ctx)
	if err != nil {
		t.Fatal(err)
	}
	defer client.Disconnect(ctx)
	db := client.Database("syncspace_settings_" + randomID()[:16])
	defer db.Drop(ctx)
	s := newServer(db)
	if err := s.indexGoogle(ctx); err != nil {
		t.Fatal(err)
	}
	mock := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		switch r.URL.Path {
		case "/token":
			json.NewEncoder(w).Encode(map[string]string{"access_token": r.FormValue("code"), "token_type": "Bearer"})
		case "/userinfo":
			name := strings.TrimPrefix(r.Header.Get("Authorization"), "Bearer ")
			json.NewEncoder(w).Encode(googleIdentity{Sub: name, Email: name + "@example.org", Verified: true})
		}
	}))
	defer mock.Close()
	s.google.config.Endpoint.TokenURL = mock.URL + "/token"
	s.google.userInfo = mock.URL + "/userinfo"
	router := s.routes()
	call := func(c *http.Cookie, method, path, body string, status int) *httptest.ResponseRecorder {
		t.Helper()
		req := httptest.NewRequest(method, host+"/api"+path, strings.NewReader(body))
		req.Header.Set("Origin", host)
		if c != nil {
			req.AddCookie(c)
		}
		w := httptest.NewRecorder()
		router.ServeHTTP(w, req)
		if w.Code != status {
			t.Fatalf("%s %s expected %d, got %d", method, path, status, w.Code)
		}
		return w
	}
	sessionCookie := func(w *httptest.ResponseRecorder) *http.Cookie {
		t.Helper()
		for _, c := range w.Result().Cookies() {
			if c.Name == "syncspace" && c.Value != "" {
				return c
			}
		}
		t.Fatal("no new session")
		return nil
	}
	google := func(user *http.Cookie, id string) *httptest.ResponseRecorder {
		t.Helper()
		var w *httptest.ResponseRecorder
		if user != nil {
			w = call(user, "POST", "/account/google/start", "", 200)
		} else {
			w = call(nil, "GET", "/auth/google/start", "", 302)
		}
		flow := w.Result().Cookies()[0]
		return call(flow, "GET", "/auth/google/callback?code="+url.QueryEscape(id)+"&state="+flow.Value, "", 303)
	}
	proof := func(user *http.Cookie) string {
		var d struct{ PendingGoogle struct{ ID string } }
		if err := json.Unmarshal(call(user, "GET", "/account", "", 200).Body.Bytes(), &d); err != nil {
			t.Fatal(err)
		}
		return d.PendingGoogle.ID
	}
	const pass = `{"username":"owner","password":"password-example"}`
	first := sessionCookie(call(nil, "POST", "/register", pass, 200))
	extra := sessionCookie(call(nil, "POST", "/login", pass, 200))
	if got := google(first, "alex").Header().Get("Location"); got != "/settings/security?google=verified" {
		t.Fatal("linking did not return to security")
	}
	id := proof(first)
	if id == "" || proof(extra) != "" {
		t.Fatal("proof not bound to initiating session")
	}
	payload := `{"action":"link","current":"password-example","proof":"` + id + `"}`
	call(extra, "PUT", "/account/google", payload, 403)
	call(first, "PUT", "/account/google", strings.Replace(payload, "password-example", "incorrect", 1), 403)
	linked := sessionCookie(call(first, "PUT", "/account/google", payload, 204))
	call(first, "GET", "/me", "", 401)
	call(extra, "GET", "/me", "", 401)
	googleSession := sessionCookie(google(nil, "alex"))
	if strings.TrimSpace(call(googleSession, "GET", "/me", "", 200).Body.String()) != `"owner"` {
		t.Fatal("Google sign-in went to a different workspace")
	}
	stranger := sessionCookie(call(nil, "POST", "/register", strings.Replace(pass, "owner", "stranger", 1), 200))
	google(stranger, "alex")
	call(stranger, "PUT", "/account/google", strings.Replace(payload, id, proof(stranger), 1), 409)
	unlinked := sessionCookie(call(linked, "PUT", "/account/google", `{"action":"unlink","current":"password-example"}`, 204))
	call(googleSession, "GET", "/me", "", 401)
	call(unlinked, "GET", "/me", "", 200)
	googleOnly := sessionCookie(google(nil, "second"))
	call(googleOnly, "PUT", "/account/google", `{"action":"unlink"}`, 403)
	call(googleOnly, "PUT", "/account/password", `{"password":"example-2"}`, 403)
	google(googleOnly, "alex")
	if proof(googleOnly) != "" {
		t.Fatal("wrong Google subject verified")
	}
	google(googleOnly, "second")
	if proof(googleOnly) == "" {
		t.Fatal("reauthentication failed")
	}
	withPassword := sessionCookie(call(googleOnly, "PUT", "/account/password", `{"password":"example-2","proof":"`+proof(googleOnly)+`"}`, 204))
	name := strings.TrimSpace(call(withPassword, "GET", "/me", "", 200).Body.String())
	call(nil, "POST", "/login", `{"username":`+name+`,"password":"example-2"}`, 200)
}
