package main

import (
	"context"
	"net/http"
	"strings"
	"time"

	"go.mongodb.org/mongo-driver/bson"
	"go.mongodb.org/mongo-driver/mongo"
	"go.mongodb.org/mongo-driver/mongo/options"
)

type seed struct {
	Kind   string `json:"kind"`
	Title  string `json:"title"`
	Blocks []struct {
		Heading bool   `json:"heading"`
		Text    string `json:"text"`
	} `json:"blocks"`
}

type document struct {
	Attachments []attachment      `bson:"attachments,omitempty" json:"-"`
	TrashedAt   *time.Time        `bson:"trashedAt,omitempty" json:"-"`
	Expires     *time.Time        `bson:"expires,omitempty" json:"-"`
	Comments    []comment         `bson:"comments,omitempty" json:"-"`
	Kind        string            `bson:"kind" json:"kind"`
	EditLink    string            `bson:"editLink,omitempty" json:"-"`
	EditExpires *time.Time        `bson:"editExpires,omitempty" json:"-"`
	Link        string            `bson:"link,omitempty" json:"-"`
	ID          string            `bson:"_id" json:"roomId"`
	Owner       string            `bson:"owner" json:"owner"`
	Access      map[string]string `bson:"access" json:"-"`
	Title       string            `bson:"title" json:"title"`
	Revision    int64             `bson:"revision" json:"revision"`
	UpdatedAt   time.Time         `bson:"updatedAt" json:"updatedAt"`
	State       []byte            `bson:"state" json:"-"`
}

func (d *document) role(name string) string {
	if d.TrashedAt != nil {
		return ""
	}
	if d.Owner == name {
		return "owner"
	}
	return d.Access[name]
}
func (d *document) editable(name string) bool {
	return d.role(name) == "owner" || d.role(name) == "editor"
}
func (s *server) create(w http.ResponseWriter, r *http.Request, u *session) {
	var data seed
	if !decode(w, r, &data) {
		return
	}
	if data.Kind == "" {
		data.Kind = "document"
	}
	if data.Kind != "document" && data.Kind != "presentation" && data.Kind != "spreadsheet" {
		fail(w, 400, "Unknown file type")
		return
	}
	if len(data.Title) > 512 || len(data.Blocks) > 100 {
		fail(w, 400, "Template too large")
		return
	}
	initial, err := s.engine.compute(job{Seed: &data})
	if err != nil {
		fail(w, 503, "Editor service unavailable")
		return
	}
	doc := document{Kind: data.Kind, ID: randomID(), Title: initial.Title, UpdatedAt: time.Now(), State: initial.State, Owner: u.Name, Access: map[string]string{}}
	if _, err = s.docs.InsertOne(r.Context(), doc); err != nil {
		fail(w, 503, "Storage unavailable")
		return
	}
	respond(w, 201, doc)
}
func (s *server) list(w http.ResponseWriter, r *http.Request, u *session) {
	filter := bson.M{"trashedAt": nil, "$or": bson.A{bson.M{"owner": u.Name}, bson.M{"access." + u.Name: bson.M{"$in": bson.A{"viewer", "editor"}}}}}
	cur, err := s.docs.Find(r.Context(), filter, options.Find().SetProjection(bson.M{"state": 0, "attachments": 0, "comments": 0, "access": 0, "link": 0, "editLink": 0}).SetSort(bson.M{"updatedAt": -1}))
	if err != nil {
		fail(w, 503, "Storage unavailable")
		return
	}
	defer cur.Close(r.Context())
	docs := []document{}
	if err := cur.All(r.Context(), &docs); err != nil {
		fail(w, 503, "Storage unavailable")
		return
	}
	respond(w, 200, docs)
}
func (s *server) describe(w http.ResponseWriter, r *http.Request, u *session) {
	var d document
	err := s.docs.FindOne(r.Context(), bson.M{"_id": r.PathValue("id")}, options.FindOne().SetProjection(bson.M{"state": 0, "attachments": 0, "comments": 0})).Decode(&d)
	if err != nil && err != mongo.ErrNoDocuments {
		fail(w, 503, "Storage unavailable")
		return
	}
	// A fragment link confers access only on the request carrying it.
	// Never return owner metadata, comments or other tokens to link clients.
	if token := r.Header.Get("X-SyncSpace-Edit"); token != "" {
		if err != nil || d.linkRole(u.Name, token) != "editor" {
			fail(w, 404, "Editor link unavailable")
			return
		}
		respond(w, 200, map[string]string{"role": "editor"})
		return
	}
	if err != nil || d.role(u.Name) == "" {
		fail(w, 404, "Document unavailable")
		return
	}
	result := map[string]any{"document": d, "role": d.role(u.Name)}
	if d.Owner == u.Name {
		result["access"] = d.Access
		if d.Expires != nil && !d.Expires.After(time.Now()) {
			d.Link = ""
		}
		result["link"] = d.Link
		result["expires"] = d.Expires
		if d.EditExpires == nil || d.EditExpires.After(time.Now()) {
			result["editLink"] = d.EditLink
			result["editExpires"] = d.EditExpires
		}
	}
	respond(w, 200, result)
}
func (s *server) access(w http.ResponseWriter, r *http.Request, u *session) {
	var req struct {
		Name string `json:"username"`
		Role string `json:"role"`
	}
	if !decode(w, r, &req) {
		return
	}
	name := strings.ToLower(strings.TrimSpace(req.Name))
	if !username.MatchString(name) || name == u.Name || (req.Role != "editor" && req.Role != "viewer" && req.Role != "remove") {
		fail(w, 400, "Invalid person or role")
		return
	}
	room, release, err := s.acquire(r.Context(), r.PathValue("id"), u.Name)
	if err != nil {
		roomError(w, err)
		return
	}
	defer release()
	room.mu.Lock()
	defer room.mu.Unlock()
	d := &room.doc
	if d.Owner != u.Name || d.TrashedAt != nil {
		fail(w, 403, "Only the owner can change access")
		return
	}
	if req.Role != "remove" {
		err := s.users.FindOne(r.Context(), bson.M{"_id": name}).Err()
		if err == mongo.ErrNoDocuments {
			fail(w, 404, "Ask this person to create an account first.")
			return
		}
		if err != nil {
			fail(w, 503, "Storage unavailable")
			return
		}
	}
	prior := d.Access[name]
	update := bson.M{"$set": bson.M{"access." + name: req.Role}}
	if req.Role == "remove" {
		update = bson.M{"$unset": bson.M{"access." + name: ""}}
	}
	result, err := s.docs.UpdateOne(r.Context(), bson.M{"_id": d.ID, "owner": u.Name}, update)
	if err != nil || result.MatchedCount != 1 {
		fail(w, 503, "Could not change access")
		return
	}
	if req.Role == "remove" {
		delete(d.Access, name)
	} else {
		d.Access[name] = req.Role
	}
	for c := range room.clients {
		if c.user.Name == name {
			room.drop(c)
		}
	}
	room.presence()
	if prior == "" && req.Role != "remove" {
		s.notify(r.Context(), d, u.Name, name, "invitations")
	}
	respond(w, 200, d.Access)
}

func roomError(w http.ResponseWriter, err error) {
	if err == mongo.ErrNoDocuments {
		fail(w, 404, "Document unavailable")
	} else {
		fail(w, 503, "Storage unavailable")
	}
}

// A reference covers the upgrade window too, so the last departure cannot
// unregister a room while another connection is still joining it.
func (s *server) acquire(ctx context.Context, id, name string) (*room, func(), error) {
	return s.acquireWithLink(ctx, id, name, "")
}

func (s *server) acquireWithLink(ctx context.Context, id, name, token string) (*room, func(), error) {
	h := &s.hub
	h.mu.Lock()
	a := h.rooms[id]
	if a == nil {
		a = &room{clients: map[*peer]bool{}, server: s}
		h.rooms[id] = a
	}
	a.refs++
	h.mu.Unlock()
	release := func() {
		h.mu.Lock()
		a.refs--
		if a.refs == 0 {
			delete(h.rooms, id)
		}
		h.mu.Unlock()
	}
	a.mu.Lock()
	defer a.mu.Unlock()
	if a.doc.ID == "" {
		var d document
		if err := s.docs.FindOne(ctx, bson.M{"_id": id}, options.FindOne().SetProjection(bson.M{"attachments.data": 0})).Decode(&d); err != nil {
			release()
			return nil, nil, err
		}
		a.doc = d
	}
	if a.doc.linkRole(name, token) == "" {
		release()
		return nil, nil, mongo.ErrNoDocuments
	}
	return a, release, nil
}
