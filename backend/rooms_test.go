package main

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"sync"
	"testing"
)

func testPeer(name string, size int) *peer {
	return &peer{user: &session{Name: name, done: make(chan struct{})}, send: make(chan []byte, size), done: make(chan struct{})}
}
func TestSlowPeerDoesNotInflateCount(t *testing.T) {
	slow, ok := testPeer("slow", 1), testPeer("owner", 4)
	r := room{clients: map[*peer]bool{slow: true, ok: true}}
	slow.send <- []byte("pending")
	r.presence()
	select {
	case <-slow.done:
	default:
		t.Fatal("slow writer still active")
	}
	if len(r.clients) != 1 || len(ok.send) != 1 {
		t.Fatal("incorrect membership")
	}
	var count struct{ Count int }
	if json.Unmarshal(<-ok.send, &count) != nil || count.Count != 1 {
		t.Fatal("stale presence")
	}
	r.drop(slow)
	if r.receive(slow, frame{Type: "update", Data: []byte{1}}) {
		t.Fatal("stale client could edit")
	}
}
func TestFrameAuthorization(t *testing.T) {
	c := testPeer("reader", 2)
	r := room{doc: document{Owner: "owner", Access: map[string]string{"reader": "viewer"}}, clients: map[*peer]bool{c: true}}
	update := frame{Type: "update", Data: []byte{1}}
	if r.receive(c, update) {
		t.Fatal("viewer wrote")
	}
	r.doc.Access["reader"] = "editor"
	if r.receive(c, frame{Type: "users"}) {
		t.Fatal("accepted forged presence")
	}
	if r.receive(c, frame{Type: "update", Data: make([]byte, maxDelta+1)}) {
		t.Fatal("accepted large payload")
	}
	close(c.user.done)
	if r.receive(c, update) {
		t.Fatal("expired session wrote")
	}
}
func TestConcurrentRoomReferences(t *testing.T) {
	s := &server{}
	active := &room{refs: 1, doc: document{ID: "id", Owner: "owner"}}
	s.hub.rooms = map[string]*room{"id": active}
	var wg sync.WaitGroup
	for i := 0; i < 200; i++ {
		wg.Add(1)
		go func() {
			defer wg.Done()
			r, release, err := s.acquire(context.Background(), "id", "owner")
			if err != nil || r != active {
				t.Error("split room")
				return
			}
			defer release()
			if _, _, err := s.acquire(context.Background(), "id", "stranger"); err == nil {
				t.Error("unauthorized join")
			}
		}()
	}
	wg.Wait()
	if active.refs != 1 || s.hub.rooms["id"] != active {
		t.Fatal("unbalanced references")
	}
}
func TestSessionAndOriginRequired(t *testing.T) {
	s := &server{origins: map[string]bool{"http://localhost:3000": true}}
	router := s.routes()
	for _, check := range []struct {
		method, path, origin string
		status               int
	}{
		{"GET", "/api/documents", "", 401},
		{"GET", "/api/ws?room=example", "", 403},
		{"GET", "/api/ws?room=example", "http://localhost:3000", 401},
		{"POST", "/api/documents", "https://other.invalid", 403},
		{"PUT", "/api/documents/id/access", "http://localhost:3000", 401},
		{"POST", "/save", "http://localhost:3000", 404},
	} {
		req := httptest.NewRequest(check.method, check.path, nil)
		req.Header.Set("Origin", check.origin)
		res := httptest.NewRecorder()
		router.ServeHTTP(res, req)
		if res.Code != check.status {
			t.Errorf("%s got %d", check.path, res.Code)
		}
	}
	u := testPeer("valid", 1).user
	s.sessions.Store("session", u)
	req := httptest.NewRequest("GET", "/api/me", nil)
	req.AddCookie(&http.Cookie{Name: "syncspace", Value: "session"})
	w := httptest.NewRecorder()
	router.ServeHTTP(w, req)
	if w.Code != 200 {
		t.Fatal("session not recognized")
	}
	s.expire("session")
	if u.valid() {
		t.Fatal("revoked session remained active")
	}
}
