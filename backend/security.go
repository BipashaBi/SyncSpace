package main

import (
	"hash/fnv"
	"net/http"
	"sort"
	"strings"
	"sync"
	"time"

	"go.mongodb.org/mongo-driver/bson"
	"go.mongodb.org/mongo-driver/mongo"
	"golang.org/x/crypto/bcrypt"
)

// Serialize credential checks, sign-in and revocation for a given account.
// Bounded stripes keep requests for nonexistent users from accumulating locks.
func (s *server) accountLock(name string) *sync.Mutex {
	h := fnv.New32a()
	h.Write([]byte(name))
	return &s.accountLocks[int(h.Sum32())%len(s.accountLocks)]
}

func deviceName(agent string) string {
	browser, os := "Browser", ""
	switch {
	case strings.Contains(agent, "Edg/"):
		browser = "Edge"
	case strings.Contains(agent, "Firefox/"), strings.Contains(agent, "FxiOS/"):
		browser = "Firefox"
	case strings.Contains(agent, "Chrome/"), strings.Contains(agent, "CriOS/"):
		browser = "Chrome"
	case strings.Contains(agent, "Safari/"):
		browser = "Safari"
	}
	switch {
	case strings.Contains(agent, "Android"):
		os = "Android"
	case strings.Contains(agent, "iPhone"):
		os = "iPhone"
	case strings.Contains(agent, "iPad"):
		os = "iPad"
	case strings.Contains(agent, "Windows"):
		os = "Windows"
	case strings.Contains(agent, "Macintosh"):
		os = "macOS"
	case strings.Contains(agent, "Linux"):
		os = "Linux"
	}
	if os == "" {
		return browser
	}
	return browser + " on " + os
}

type sessionView struct {
	ID       string    `json:"id"`
	Device   string    `json:"device"`
	Method   string    `json:"method"`
	Current  bool      `json:"current"`
	Started  time.Time `json:"started"`
	LastSeen time.Time `json:"lastSeen"`
}

func (s *server) listSessions(w http.ResponseWriter, r *http.Request, u *session) {
	list := []sessionView{}
	s.sessions.Range(func(_, v any) bool {
		peer := v.(*session)
		if peer.Name == u.Name && peer.valid() {
			list = append(list, sessionView{peer.ID, peer.Device, peer.Method, peer == u, peer.Started, time.Unix(peer.lastSeen.Load(), 0)})
		}
		return true
	})
	sort.Slice(list, func(i, j int) bool {
		if list[i].Current != list[j].Current {
			return list[i].Current
		}
		return list[i].Started.After(list[j].Started)
	})
	respond(w, 200, list)
}

func (s *server) revokeSession(w http.ResponseWriter, r *http.Request, u *session) {
	lock := s.accountLock(u.Name)
	lock.Lock()
	defer lock.Unlock()
	id := r.PathValue("id")
	if !u.valid() {
		fail(w, 401, "Sign in again")
		return
	}
	if id == u.ID {
		fail(w, 400, "Use Sign out to end this session.")
		return
	}
	found := false
	s.sessions.Range(func(k, v any) bool {
		peer := v.(*session)
		if peer.Name == u.Name && peer.ID == id {
			s.expire(k.(string))
			found = true
			return false
		}
		return true
	})
	if !found {
		fail(w, 404, "Session no longer available")
		return
	}
	w.WriteHeader(http.StatusNoContent)
}
func (s *server) revokeAll(name string) {
	s.sessions.Range(func(k, v any) bool {
		if v.(*session).Name == name {
			s.expire(k.(string))
		}
		return true
	})
}
func (s *server) logoutAll(w http.ResponseWriter, r *http.Request, u *session) {
	lock := s.accountLock(u.Name)
	lock.Lock()
	defer lock.Unlock()
	if !u.valid() {
		fail(w, 401, "Sign in again")
		return
	}
	s.revokeAll(u.Name)
	s.cookie(w, "", -1)
	w.WriteHeader(http.StatusNoContent)
}

func (u *session) verifyPassword(w http.ResponseWriter, hash []byte, password string) bool {
	if time.Since(u.window) > time.Minute {
		u.window = time.Now()
		u.failures = 0
	}
	if u.failures >= 5 {
		fail(w, 429, "Too many attempts. Wait a minute and try again.")
		return false
	}
	if len(password) > 72 || len(hash) == 0 || bcrypt.CompareHashAndPassword(hash, []byte(password)) != nil {
		u.failures++
		fail(w, 403, "Your current password is incorrect.")
		return false
	}
	u.failures = 0
	return true
}

// After a credential change the requesting browser gets a fresh session.
// Expiring the original sessions also closes their live WebSockets.
func (s *server) updateCredentials(w http.ResponseWriter, r *http.Request, u *session, filter, update bson.M) {
	filter["_id"] = u.Name
	res, err := s.users.UpdateOne(r.Context(), filter, update)
	if mongo.IsDuplicateKeyError(err) {
		fail(w, 409, "This Google account already belongs to another workspace.")
		return
	}
	if err != nil {
		fail(w, 503, "Could not update sign-in settings.")
		return
	}
	if res.MatchedCount != 1 {
		fail(w, 409, "Sign-in settings changed. Reload and try again.")
		return
	}
	s.revokeAll(u.Name)
	s.startSession(w, r, u.Name, "Password")
	w.WriteHeader(http.StatusNoContent)
}

func (s *server) changePassword(w http.ResponseWriter, r *http.Request, u *session) {
	var req struct {
		Current  string `json:"current"`
		Password string `json:"password"`
		Proof    string `json:"proof"`
	}
	if !decode(w, r, &req) {
		return
	}
	if len(req.Password) < 8 || len(req.Password) > 72 || strings.TrimSpace(req.Password) == "" {
		fail(w, 400, "Use a password between 8 and 72 bytes.")
		return
	}
	lock := s.accountLock(u.Name)
	lock.Lock()
	defer lock.Unlock()
	a, ok := s.readAccount(w, r, u)
	if !ok {
		return
	}
	filter := bson.M{}
	if len(a.Hash) > 0 {
		if !u.verifyPassword(w, a.Hash, req.Current) {
			return
		}
		if req.Current == req.Password {
			fail(w, 400, "Choose a different password.")
			return
		}
		filter["hash"] = a.Hash
	} else {
		proof := u.activeProof()
		if proof == nil || req.Proof != proof.ID || a.GoogleSub == "" || proof.Identity.Sub != a.GoogleSub {
			fail(w, 403, "Verify your linked Google account first.")
			return
		}
		filter["hash"] = bson.M{"$exists": false}
		filter["googleSub"] = a.GoogleSub
	}
	hash, err := bcrypt.GenerateFromPassword([]byte(req.Password), bcrypt.DefaultCost)
	if err != nil {
		fail(w, 500, "Could not update the password.")
		return
	}
	s.updateCredentials(w, r, u, filter, bson.M{"$set": bson.M{"hash": hash}})
}

func (s *server) changeGoogle(w http.ResponseWriter, r *http.Request, u *session) {
	var req struct {
		Current string `json:"current"`
		Proof   string `json:"proof"`
		Action  string `json:"action"`
	}
	if !decode(w, r, &req) {
		return
	}
	lock := s.accountLock(u.Name)
	lock.Lock()
	defer lock.Unlock()
	a, ok := s.readAccount(w, r, u)
	if !ok {
		return
	}
	if len(a.Hash) == 0 {
		fail(w, 403, "Set a password before disconnecting Google.")
		return
	}
	if !u.verifyPassword(w, a.Hash, req.Current) {
		return
	}
	if req.Action == "unlink" && a.GoogleSub != "" {
		s.updateCredentials(w, r, u, bson.M{"hash": a.Hash, "googleSub": a.GoogleSub}, bson.M{"$unset": bson.M{"googleSub": "", "googleEmail": ""}})
		return
	}
	proof := u.activeProof()
	if req.Action != "link" || a.GoogleSub != "" || proof == nil || proof.ID != req.Proof {
		fail(w, 403, "Verify the Google account again.")
		return
	}
	s.updateCredentials(w, r, u, bson.M{"hash": a.Hash, "googleSub": bson.M{"$exists": false}}, bson.M{"$set": bson.M{"googleSub": proof.Identity.Sub, "googleEmail": proof.Identity.Email}})
}
