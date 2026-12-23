package main

import (
	"net/http"
	"regexp"
	"strings"
	"sync/atomic"
	"time"

	"go.mongodb.org/mongo-driver/bson"
	"go.mongodb.org/mongo-driver/mongo"
	"golang.org/x/crypto/bcrypt"
)

const lifetime = 24 * time.Hour

var username = regexp.MustCompile("^[a-z0-9][a-z0-9_-]{2,31}$")

type session struct {
	Name     string
	ID       string // Public revocation handle, never a session cookie.
	Device   string
	Method   string
	Started  time.Time
	lastSeen atomic.Int64
	// The following fields are guarded by the account lock.
	proof    *googleProof
	failures int
	window   time.Time
	done     chan struct{}
}

func (u *session) valid() bool {
	select {
	case <-u.done:
		return false
	default:
		return true
	}
}
func (s *server) expire(key string) {
	if v, ok := s.sessions.LoadAndDelete(key); ok {
		u := v.(*session)
		close(u.done) // LoadAndDelete grants exactly one caller ownership.
	}
}
func (s *server) cookie(w http.ResponseWriter, key string, age int) {
	http.SetCookie(w, &http.Cookie{Name: "syncspace", Value: key, Path: "/api", MaxAge: age, HttpOnly: true, Secure: s.secure, SameSite: http.SameSiteStrictMode})
}
func (s *server) logout(w http.ResponseWriter, r *http.Request) {
	if c, err := r.Cookie("syncspace"); err == nil {
		s.expire(c.Value)
	}
	s.cookie(w, "", -1)
	w.WriteHeader(204)
}
func (s *server) authenticate(w http.ResponseWriter, r *http.Request) {
	var req struct {
		Username string `json:"username"`
		Password string `json:"password"`
	}
	if !decode(w, r, &req) {
		return
	}
	name := strings.ToLower(strings.TrimSpace(req.Username))
	if !username.MatchString(name) || len(req.Password) < 8 || len(req.Password) > 72 {
		fail(w, 400, "Use a 3–32 character username and an 8–72 byte password.")
		return
	}
	lock := s.accountLock(name)
	lock.Lock()
	defer lock.Unlock()
	if r.URL.Path == "/api/register" {
		hash, err := bcrypt.GenerateFromPassword([]byte(req.Password), bcrypt.DefaultCost)
		if err != nil {
			fail(w, 500, "Registration failed")
			return
		}
		_, err = s.users.InsertOne(r.Context(), bson.M{"_id": name, "hash": hash})
		if mongo.IsDuplicateKeyError(err) {
			fail(w, 409, "Username already in use")
			return
		}
		if err != nil {
			fail(w, 503, "Storage unavailable")
			return
		}
	} else {
		var account struct {
			Hash []byte `bson:"hash"`
		}
		err := s.users.FindOne(r.Context(), bson.M{"_id": name}).Decode(&account)
		if err != nil && err != mongo.ErrNoDocuments {
			fail(w, 503, "Storage unavailable")
			return
		}
		if err != nil || bcrypt.CompareHashAndPassword(account.Hash, []byte(req.Password)) != nil {
			fail(w, 401, "Invalid username or password")
			return
		}
	}
	if c, err := r.Cookie("syncspace"); err == nil {
		s.expire(c.Value)
	}
	s.startSession(w, r, name, "Password")
	respond(w, 200, name)
}
func (s *server) startSession(w http.ResponseWriter, r *http.Request, name, method string) {
	key := randomID()
	now := time.Now()
	u := &session{Name: name, ID: randomID(), Device: deviceName(r.UserAgent()), Method: method, Started: now, done: make(chan struct{})}
	u.lastSeen.Store(now.Unix())
	s.sessions.Store(key, u)
	time.AfterFunc(lifetime, func() { s.expire(key) })
	s.cookie(w, key, int(lifetime.Seconds()))
}

// A missing or expired cookie is normal when opening the sign-in page.
// Only this session summary is public. The protected routes still require a valid cookie.
func (s *server) currentSession(r *http.Request) *session {
	c, err := r.Cookie("syncspace")
	if err != nil {
		return nil
	}
	v, ok := s.sessions.Load(c.Value)
	if !ok {
		return nil
	}
	u := v.(*session)
	if !u.valid() {
		return nil
	}
	return u
}

func (s *server) sessionInfo(w http.ResponseWriter, r *http.Request) {
	name := ""
	if u := s.currentSession(r); u != nil {
		name = u.Name
	}
	respond(w, 200, map[string]any{"username": name, "google": s.googleAvailable(r)})
}

func (s *server) protected(fn func(http.ResponseWriter, *http.Request, *session)) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		u := s.currentSession(r)
		if u == nil {
			fail(w, 401, "Sign in required")
			return
		}
		if expected := r.Header.Get("X-SyncSpace-User"); expected != "" && expected != u.Name {
			fail(w, 409, "Your account changed in another tab. Reload before continuing.")
			return
		}
		u.lastSeen.Store(time.Now().Unix())
		fn(w, r, u)
	}
}
