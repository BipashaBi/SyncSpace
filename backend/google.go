package main

import (
	"context"
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"net/url"
	"os"
	"regexp"
	"strings"
	"sync"
	"time"

	"go.mongodb.org/mongo-driver/bson"
	"go.mongodb.org/mongo-driver/mongo"
	"go.mongodb.org/mongo-driver/mongo/options"
	"golang.org/x/oauth2"
)

type googleLogin struct {
	config   oauth2.Config
	userInfo string
	pending  sync.Map
}
type loginAttempt struct {
	verifier, returnTo string
	owner              *session
}

type googleIdentity struct {
	Sub      string `json:"sub"`
	Verified bool   `json:"email_verified"`
	Email    string `json:"email"`
}

type googleProof struct {
	Identity googleIdentity
	ID       string
	Expires  time.Time
}

func (u *session) activeProof() *googleProof {
	if u.proof != nil && time.Now().Before(u.proof.Expires) {
		return u.proof
	}
	return nil
}
func (s *server) cancelGoogle(w http.ResponseWriter, r *http.Request, u *session) {
	lock := s.accountLock(u.Name)
	lock.Lock()
	u.proof = nil
	lock.Unlock()
	w.WriteHeader(http.StatusNoContent)
}

func (g *googleLogin) configure() {
	g.config = oauth2.Config{
		ClientID: os.Getenv("GOOGLE_CLIENT_ID"), ClientSecret: os.Getenv("GOOGLE_CLIENT_SECRET"),
		RedirectURL: os.Getenv("GOOGLE_REDIRECT_URL"), Scopes: []string{"openid", "email"},
		Endpoint: oauth2.Endpoint{AuthURL: "https://accounts.google.com/o/oauth2/v2/auth", TokenURL: "https://oauth2.googleapis.com/token", AuthStyle: oauth2.AuthStyleInParams},
	}
	g.userInfo = "https://openidconnect.googleapis.com/v1/userinfo"
}
func (s *server) googleEnabled() bool {
	c := s.google.config
	u, err := url.Parse(c.RedirectURL)
	if err != nil || u.Path != "/api/auth/google/callback" || u.RawQuery != "" || u.Fragment != "" || u.User != nil {
		return false
	}
	origin := u.Scheme + "://" + u.Host
	return s.origins[origin] && c.ClientID != "" && c.ClientSecret != "" && (u.Scheme == "https" || (u.Scheme == "http" && (u.Hostname() == "localhost" || u.Hostname() == "127.0.0.1")))
}
func (s *server) googleAvailable(r *http.Request) bool {
	enabled := s.googleEnabled()
	if enabled {
		redirect, _ := url.Parse(s.google.config.RedirectURL)
		enabled = strings.EqualFold(redirect.Host, r.Host)
	}
	return enabled
}
func (s *server) googleConfig(w http.ResponseWriter, r *http.Request) {
	respond(w, 200, map[string]bool{"enabled": s.googleAvailable(r)})
}

var filePath = regexp.MustCompile("^/(docs|slides|sheets)/[a-f0-9]{64}$")

func (s *server) setLoginCookie(w http.ResponseWriter, state string, age int) {
	http.SetCookie(w, &http.Cookie{Name: "syncspace_google", Value: state, Path: "/api/auth/google", HttpOnly: true, Secure: s.secure, SameSite: http.SameSiteLaxMode, MaxAge: age})
}
func (s *server) googleStart(w http.ResponseWriter, r *http.Request) {
	if !s.googleEnabled() {
		fail(w, 503, "Google sign-in is not configured")
		return
	}
	redirect, _ := url.Parse(s.google.config.RedirectURL)
	if !strings.EqualFold(redirect.Host, r.Host) {
		fail(w, 400, "Use the configured Google sign-in address")
		return
	}
	next := r.URL.Query().Get("next")
	if !filePath.MatchString(next) {
		next = "/"
	}
	http.Redirect(w, r, s.beginGoogle(w, loginAttempt{returnTo: next}), http.StatusFound)
}
func (s *server) startGoogleLink(w http.ResponseWriter, r *http.Request, u *session) {
	if !s.googleAvailable(r) {
		fail(w, 503, "Google sign-in is not configured for this address.")
		return
	}
	lock := s.accountLock(u.Name)
	lock.Lock()
	defer lock.Unlock()
	if !u.valid() {
		fail(w, 401, "Sign in again")
		return
	}
	u.proof = nil
	respond(w, 200, s.beginGoogle(w, loginAttempt{owner: u, returnTo: "/settings/security"}))
}
func (s *server) beginGoogle(w http.ResponseWriter, attempt loginAttempt) string {
	state := randomID()
	attempt.verifier = oauth2.GenerateVerifier()
	s.google.pending.Store(state, attempt)
	time.AfterFunc(5*time.Minute, func() { s.google.pending.Delete(state) })
	s.setLoginCookie(w, state, 300)
	return s.google.config.AuthCodeURL(state, oauth2.S256ChallengeOption(attempt.verifier), oauth2.SetAuthURLParam("prompt", "select_account"))
}
func (g *googleLogin) identity(ctx context.Context, code, verifier string) (googleIdentity, error) {
	token, err := g.config.Exchange(ctx, code, oauth2.VerifierOption(verifier))
	if err != nil {
		return googleIdentity{}, err
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, g.userInfo, nil)
	if err != nil {
		return googleIdentity{}, err
	}
	token.SetAuthHeader(req)
	res, err := http.DefaultClient.Do(req)
	if err != nil {
		return googleIdentity{}, err
	}
	defer res.Body.Close()
	var profile googleIdentity
	if res.StatusCode != 200 || json.NewDecoder(io.LimitReader(res.Body, 65536)).Decode(&profile) != nil || !profile.Verified || profile.Sub == "" || len(profile.Sub) > 255 {
		return googleIdentity{}, errors.New("Google identity unavailable")
	}
	return profile, nil
}
func (s *server) googleCallback(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Referrer-Policy", "no-referrer")
	state := r.URL.Query().Get("state")
	cookie, err := r.Cookie("syncspace_google")
	if !s.googleEnabled() || err != nil || state == "" || cookie.Value != state {
		fail(w, 400, "Invalid sign-in request. Please sign in again.")
		return
	}
	s.setLoginCookie(w, "", -1)
	stored, ok := s.google.pending.LoadAndDelete(state)
	if !ok {
		fail(w, 400, "Sign-in expired. Please sign in again.")
		return
	}
	attempt := stored.(loginAttempt)
	failed := func() { http.Redirect(w, r, attempt.returnTo+"?signin=failed", http.StatusSeeOther) }
	code := r.URL.Query().Get("code")
	if code == "" {
		failed()
		return
	}
	ctx, cancel := context.WithTimeout(r.Context(), 15*time.Second)
	defer cancel()
	identity, err := s.google.identity(ctx, code, attempt.verifier)
	if err != nil {
		failed()
		return
	}
	sub := identity.Sub
	// A linking callback only creates a short-lived proof bound to the original
	// session. A separate, same-origin confirmation is required to change access.
	if u := attempt.owner; u != nil {
		lock := s.accountLock(u.Name)
		lock.Lock()
		defer lock.Unlock()
		var existing account
		if !u.valid() || s.users.FindOne(ctx, bson.M{"_id": u.Name}).Decode(&existing) != nil || identity.Email == "" ||
			(existing.GoogleSub != "" && existing.GoogleSub != sub) {
			failed()
			return
		}
		u.proof = &googleProof{Identity: identity, ID: randomID(), Expires: time.Now().Add(5 * time.Minute)}
		http.Redirect(w, r, attempt.returnTo+"?google=verified", http.StatusSeeOther)
		return
	}
	// Bind by Google's stable subject. Never claim an existing password
	// account by matching a display name, handle, or email address.
	var account struct {
		Name string `bson:"_id"`
	}
	err = s.users.FindOneAndUpdate(ctx, bson.M{"googleSub": sub}, bson.M{"$set": bson.M{"googleEmail": identity.Email}, "$setOnInsert": bson.M{"_id": "sky_" + randomID()[:12], "googleSub": sub, "profile": profile{Email: identity.Email}}}, options.FindOneAndUpdate().SetUpsert(true).SetReturnDocument(options.After)).Decode(&account)
	if err != nil {
		failed()
		return
	}
	lock := s.accountLock(account.Name)
	lock.Lock()
	defer lock.Unlock()
	if s.users.FindOne(ctx, bson.M{"_id": account.Name, "googleSub": sub}).Err() != nil {
		failed()
		return
	}
	if old, err := r.Cookie("syncspace"); err == nil {
		s.expire(old.Value)
	}
	s.startSession(w, r, account.Name, "Google")
	http.Redirect(w, r, attempt.returnTo, http.StatusSeeOther)
}
func (s *server) indexGoogle(ctx context.Context) error {
	if !s.googleEnabled() {
		return nil
	}
	_, err := s.users.Indexes().CreateOne(ctx, mongo.IndexModel{Keys: bson.D{{Key: "googleSub", Value: 1}}, Options: options.Index().SetUnique(true).SetSparse(true)})
	return err
}
