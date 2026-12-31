package main

import (
	"encoding/json"
	"log"
	"net/http"
	"sync"
	"time"

	"github.com/gorilla/websocket"
)

const batchWindow = 180 * time.Millisecond
const maxDelta = 512 << 10

type hub struct {
	mu    sync.Mutex
	rooms map[string]*room
}
type room struct {
	refs    int // guarded by hub.mu
	mu      sync.Mutex
	server  *server
	doc     document
	clients map[*peer]bool
	timer   *time.Timer
}
type peer struct {
	editToken string
	user      *session
	conn      *websocket.Conn
	send      chan []byte
	done      chan struct{}
	pending   []byte // one unacknowledged edit batch per socket, guarded by room.mu
}
type frame struct {
	Type     string `json:"type"`
	Data     []byte `json:"data,omitempty"`
	Position int    `json:"position,omitempty"`
}

func (h *hub) shutdown() {
	h.mu.Lock()
	rooms := make([]*room, 0, len(h.rooms))
	for _, r := range h.rooms {
		rooms = append(rooms, r)
	}
	h.mu.Unlock()
	for _, r := range rooms {
		r.mu.Lock()
		if r.timer != nil {
			r.timer.Stop()
			r.commit()
		}
		for c := range r.clients {
			r.drop(c)
		}
		r.mu.Unlock()
	}
}

// Membership, permissions, publication and persistence are serialized per room.
// Only the writer pump performs network writes. Slow peers reconnect from Mongo.
func (r *room) drop(c *peer) {
	if r.clients[c] {
		delete(r.clients, c)
		close(c.done)
	}
}
func (r *room) sendTo(c *peer, msg any) {
	data, _ := json.Marshal(msg)
	select {
	case c.send <- data:
	default:
		r.drop(c)
	}
}
func (r *room) fanout(msg any, except *peer) {
	data, _ := json.Marshal(msg)
	for c := range r.clients {
		if c == except {
			continue
		}
		select {
		case c.send <- data:
		default:
			r.drop(c)
		}
	}
}
func (r *room) presence() {
	for c := range r.clients {
		if len(c.send) == cap(c.send) {
			r.drop(c)
		}
	}
	r.fanout(map[string]any{"type": "users", "count": len(r.clients)}, nil)
}
func (r *room) canEdit(c *peer) bool {
	role := r.doc.linkRole(c.user.Name, c.editToken)
	return c.user.valid() && (role == "owner" || role == "editor")
}

func (r *room) receive(c *peer, f frame) bool {
	r.mu.Lock()
	defer r.mu.Unlock()
	if !r.clients[c] || !r.canEdit(c) {
		return false
	}
	switch f.Type {
	case "cursor":
		if f.Position < 0 || f.Position > 4<<20 {
			return false
		}
		n := len(r.clients)
		r.fanout(map[string]any{"type": "cursor", "name": c.user.Name, "position": f.Position}, c)
		if len(r.clients) != n {
			r.presence()
		}
	case "update":
		if len(f.Data) == 0 || len(f.Data) > maxDelta || c.pending != nil {
			return false
		}
		c.pending = f.Data
		if r.timer == nil {
			r.timer = time.AfterFunc(batchWindow, func() {
				r.mu.Lock()
				defer r.mu.Unlock()
				r.commit()
			})
		}
	default:
		return false
	}
	return true
}

// Commit before publication. Replaying unacknowledged updates after a disconnect
// is safe because Yjs identifies inserted items by writer ID and logical clock.
func (r *room) commit() {
	r.timer = nil
	j := job{State: r.doc.State, Kind: r.doc.Kind, ImageIDs: r.doc.imageIDs()}
	var batch []*peer
	for c := range r.clients {
		if c.pending == nil {
			continue
		}
		if r.canEdit(c) {
			batch = append(batch, c)
			j.Updates = append(j.Updates, c.pending)
		}
		c.pending = nil
	}
	if len(batch) == 0 {
		return
	}
	next, err := r.server.engine.compute(j)
	if err == nil && len(next.Delta) > 0 {
		err = r.server.persist(&r.doc, next)
	}
	if err != nil {
		log.Printf("Room commit failed: %v", err)
		// The outcome of a timed-out database write is unknown. Re-open from storage.
		r.doc = document{}
		for c := range r.clients {
			r.drop(c)
		}
		return
	}
	before := len(r.clients)
	if len(next.Delta) > 0 {
		r.fanout(frame{Type: "update", Data: next.Delta}, nil)
	}
	for i, c := range batch {
		if next.Accepted[i] {
			r.sendTo(c, frame{Type: "ack"})
		} else {
			r.sendTo(c, frame{Type: "rejected"})
		}
	}
	if len(r.clients) != before {
		r.presence()
	}
}

func (c *peer) write() {
	ping := time.NewTicker(15 * time.Second)
	defer ping.Stop()
	defer c.conn.Close()
	for {
		select {
		case <-c.done:
			c.conn.WriteControl(websocket.CloseMessage, websocket.FormatCloseMessage(websocket.CloseGoingAway, "Rejoin to refresh access"), time.Now().Add(time.Second))
			return
		case <-c.user.done:
			return
		case data := <-c.send:
			select {
			case <-c.done:
				return
			default:
			}
			if !c.user.valid() {
				return
			}
			c.conn.SetWriteDeadline(time.Now().Add(6 * time.Second))
			if c.conn.WriteMessage(websocket.TextMessage, data) != nil {
				return
			}
		case <-ping.C:
			if c.conn.WriteControl(websocket.PingMessage, nil, time.Now().Add(5*time.Second)) != nil {
				return
			}
		}
	}
}
func (s *server) socket(w http.ResponseWriter, req *http.Request, u *session) {
	// Keep the link out of URLs, proxy access logs and the negotiated
	// protocol. Only the fixed "syncspace" protocol is echoed to the browser.
	token := ""
	if offered := websocket.Subprotocols(req); len(offered) != 0 {
		if len(offered) != 2 || offered[0] != "syncspace" || len(offered[1]) != 69 || offered[1][:5] != "edit." {
			fail(w, 400, "Invalid editor link")
			return
		}
		token = offered[1][5:]
	}
	r, release, err := s.acquireWithLink(req.Context(), req.URL.Query().Get("room"), u.Name, token)
	if err != nil {
		roomError(w, err)
		return
	}
	defer release()
	upgrader := websocket.Upgrader{Subprotocols: []string{"syncspace"}, HandshakeTimeout: 5 * time.Second, CheckOrigin: func(req *http.Request) bool { return s.origins[req.Header.Get("Origin")] }}
	conn, err := upgrader.Upgrade(w, req, nil)
	if err != nil {
		return
	}
	c := &peer{user: u, editToken: token, conn: conn, send: make(chan []byte, 64), done: make(chan struct{})}
	r.mu.Lock()
	role := r.doc.linkRole(u.Name, token)
	if !u.valid() || role == "" || len(r.clients) >= 32 {
		r.mu.Unlock()
		conn.Close()
		return
	}
	r.clients[c] = true
	if token != "" && r.doc.EditExpires != nil {
		expire := time.AfterFunc(time.Until(*r.doc.EditExpires), func() {
			r.mu.Lock()
			defer r.mu.Unlock()
			if r.clients[c] {
				r.drop(c)
				r.presence()
			}
		})
		defer expire.Stop()
	}
	r.sendTo(c, map[string]any{"type": "state", "kind": r.doc.Kind, "role": role, "username": u.Name, "data": r.doc.State, "attachments": r.doc.Attachments})
	r.presence()
	r.mu.Unlock()
	defer func() {
		r.mu.Lock()
		if r.clients[c] {
			r.drop(c)
			r.presence()
		}
		r.mu.Unlock()
	}()
	go c.write()
	conn.SetReadLimit(750 << 10)
	conn.SetReadDeadline(time.Now().Add(45 * time.Second))
	conn.SetPongHandler(func(string) error { return conn.SetReadDeadline(time.Now().Add(45 * time.Second)) })
	var lastCursor time.Time
	for {
		var f frame
		if err := conn.ReadJSON(&f); err != nil {
			return
		}
		if f.Type == "cursor" {
			if time.Since(lastCursor) < 80*time.Millisecond {
				continue
			}
			lastCursor = time.Now()
		}
		if !r.receive(c, f) {
			return
		}
	}
}
