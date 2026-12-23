package main

import (
	"context"
	"net/http"
	"net/http/httptest"
	"net/url"
	"os"
	"strings"
	"testing"

	"golang.org/x/oauth2"
)

func TestGoogleFlow(t *testing.T) {
	const host = "http://localhost:3000"
	t.Setenv("GOOGLE_CLIENT_ID", "test-app")
	t.Setenv("GOOGLE_CLIENT_SECRET", "test-secret")
	t.Setenv("GOOGLE_REDIRECT_URL", host+"/api/auth/google/callback")
	s := &server{origins: map[string]bool{host: true}}
	s.google.configure()
	w := httptest.NewRecorder()
	s.googleStart(w, httptest.NewRequest("GET", host+"/api/auth/google/start?next=//example.org", nil))
	redirect, err := url.Parse(w.Header().Get("Location"))
	if err != nil || redirect.Host != "accounts.google.com" || w.Code != 302 {
		t.Fatal("unexpected OAuth URL")
	}
	query := redirect.Query()
	state := query.Get("state")
	saved, ok := s.google.pending.Load(state)
	if !ok || saved.(loginAttempt).returnTo != "/" || query.Get("code_challenge_method") != "S256" {
		t.Fatal("unsafe state, redirect or PKCE")
	}
	cookie := w.Result().Cookies()[0]
	if !cookie.HttpOnly || cookie.SameSite != http.SameSiteLaxMode || cookie.Value != state {
		t.Fatal("missing flow binding")
	}
	callback := func(withCookie bool) int {
		result := httptest.NewRecorder()
		req := httptest.NewRequest("GET", host+"/api/auth/google/callback?error=access_denied&state="+state, nil)
		if withCookie {
			req.AddCookie(cookie)
		}
		s.googleCallback(result, req)
		return result.Code
	}
	if callback(false) != 400 || callback(true) != 303 || callback(true) != 400 {
		t.Fatal("state binding or one-use enforcement failed")
	}
}

func TestGoogleVerifiedSubject(t *testing.T) {
	provider := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		if r.URL.Path == "/token" && r.FormValue("code_verifier") == "check" && r.FormValue("code") == "sample" {
			w.Write([]byte(`{"access_token":"example","token_type":"Bearer"}`))
		} else if r.Header.Get("Authorization") == "Bearer example" && r.URL.Path == "/verified" {
			w.Write([]byte(`{"sub":"test-subject","email_verified":true}`))
		} else {
			w.Write([]byte(`{"sub":"ignored","email_verified":false}`))
		}
	}))
	defer provider.Close()
	g := googleLogin{userInfo: provider.URL + "/verified", config: oauth2.Config{Endpoint: oauth2.Endpoint{TokenURL: provider.URL + "/token", AuthStyle: oauth2.AuthStyleInParams}}}
	if sub, err := g.identity(context.Background(), "sample", "check"); err != nil || sub.Sub != "test-subject" {
		t.Fatal("expected verified subject", err)
	}
	g.userInfo = provider.URL + "/unverified"
	if _, err := g.identity(context.Background(), "sample", "check"); err == nil {
		t.Fatal("accepted unverified account")
	}
}

// Optional local integration check. Only create test accounts in a fresh
// random database when the operator explicitly supplies a disposable URI.
func TestGoogleAccountAndSession(t *testing.T) {
	uri := os.Getenv("MONGO_TEST_URI")
	if uri == "" {
		t.Skip("set MONGO_TEST_URI for Google session integration")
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
	db := client.Database("syncspace_oauth_test_" + randomID()[:16])
	defer db.Drop(ctx)
	s := newServer(db)
	if err := s.indexGoogle(ctx); err != nil {
		t.Fatal(err)
	}
	mock := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		switch r.URL.Path {
		case "/token":
			w.Write([]byte(`{"access_token":"testing","token_type":"Bearer"}`))
		case "/userinfo":
			w.Write([]byte(`{"sub":"one-stable-subject","email_verified":true}`))
		}
	}))
	defer mock.Close()
	s.google.config.Endpoint.TokenURL = mock.URL + "/token"
	s.google.userInfo = mock.URL + "/userinfo"
	router := s.routes()
	signIn := func() string {
		path := "/slides/" + randomID()
		start := httptest.NewRecorder()
		router.ServeHTTP(start, httptest.NewRequest("GET", host+"/api/auth/google/start?next="+path, nil))
		cookie := start.Result().Cookies()[0]
		req := httptest.NewRequest("GET", host+"/api/auth/google/callback?state="+cookie.Value+"&code=test", nil)
		req.AddCookie(cookie)
		result := httptest.NewRecorder()
		router.ServeHTTP(result, req)
		if result.Code != 303 || result.Header().Get("Location") != path {
			t.Fatal("callback failed to return to invited file")
		}
		me := httptest.NewRecorder()
		who := httptest.NewRequest("GET", host+"/api/me", nil)
		for _, c := range result.Result().Cookies() {
			if c.Name == "syncspace" {
				who.AddCookie(c)
			}
		}
		router.ServeHTTP(me, who)
		if me.Code != 200 || !strings.HasPrefix(me.Body.String(), `"sky_`) {
			t.Fatal("Google session not authenticated")
		}
		return me.Body.String()
	}
	if signIn() != signIn() {
		t.Fatal("Google did not resume the same account")
	}
}
