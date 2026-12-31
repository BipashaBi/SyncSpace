package main

import (
	"crypto/subtle"
	"go.mongodb.org/mongo-driver/bson"
	"go.mongodb.org/mongo-driver/mongo"
	"go.mongodb.org/mongo-driver/mongo/options"
	"net/http"
	"time"
)

// Normal invitations and links have separate lifetimes. A visitor using an
// editor link must still have a signed-in session. Never upgrade the ACL.
func (d *document) linkRole(name, token string) string {
	if token == "" {
		return d.role(name)
	}
	if name == "" || d.TrashedAt != nil || len(token) != 64 ||
		(d.EditExpires != nil && !time.Now().Before(*d.EditExpires)) ||
		subtle.ConstantTimeCompare([]byte(d.EditLink), []byte(token)) != 1 {
		return ""
	}
	return "editor"
}

func (s *server) changeLink(w http.ResponseWriter, r *http.Request, u *session) {
	var req struct {
		Role    string `json:"role"`
		Enabled *bool  `json:"enabled"`
		Days    *int   `json:"days"`
	}
	if !decode(w, r, &req) {
		return
	}
	if req.Enabled == nil || (req.Role != "" && req.Role != "viewer" && req.Role != "editor") {
		fail(w, 400, "Choose a sharing mode")
		return
	}
	days := 0
	if req.Days != nil {
		days = *req.Days
	} else if *req.Enabled {
		var a struct {
			Options workspaceOptions `bson:"options"`
		}
		if err := s.users.FindOne(r.Context(), bson.M{"_id": u.Name}, options.FindOne().SetProjection(bson.M{"options": 1})).Decode(&a); err != nil {
			fail(w, 503, "Could not load sharing defaults.")
			return
		}
		days = a.Options.Days
	}
	if !validDays(days) {
		fail(w, 400, "Choose a supported expiration period.")
		return
	}
	var expires *time.Time
	if *req.Enabled && days > 0 {
		date := time.Now().Add(time.Duration(days) * 24 * time.Hour)
		expires = &date
	}
	token := ""
	if *req.Enabled {
		token = randomID()
	}
	// Older clients request only a viewer link and expect a string.
	// Role-aware clients display the actual server expiration.
	var response any = token
	if req.Role != "" {
		response = map[string]any{"token": token, "expires": expires}
	}
	if req.Role == "editor" {
		// Serialize with socket admission and commits so revocation also affects
		// open tabs and any queued edits that have not been committed.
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
			fail(w, 403, "Only the owner can change link access")
			return
		}
		res, err := s.docs.UpdateOne(r.Context(), bson.M{"_id": d.ID, "owner": u.Name, "trashedAt": nil},
			bson.M{"$set": bson.M{"editLink": token, "editExpires": expires}})
		if err != nil || res.MatchedCount != 1 {
			fail(w, 503, "Could not update editor link")
			return
		}
		d.EditLink, d.EditExpires = token, expires
		for c := range room.clients {
			if c.editToken != "" {
				room.drop(c)
			}
		}
		room.presence()
		respond(w, 200, response)
		return
	}
	res, err := s.docs.UpdateOne(r.Context(), bson.M{"_id": r.PathValue("id"), "owner": u.Name, "trashedAt": nil}, bson.M{"$set": bson.M{"link": token, "expires": expires}})
	if err != nil {
		fail(w, 503, "Could not update link")
		return
	}
	if res.MatchedCount != 1 {
		fail(w, 403, "Only the owner can change link access")
		return
	}
	respond(w, 200, response)
}

func (s *server) readLink(w http.ResponseWriter, r *http.Request) {
	var req struct {
		Token string `json:"token"`
	}
	if !decode(w, r, &req) {
		return
	}
	if len(req.Token) != 64 {
		fail(w, 404, "Link unavailable")
		return
	}
	var d document
	err := s.docs.FindOne(r.Context(), bson.M{"_id": r.PathValue("id"), "link": req.Token, "trashedAt": nil, "$or": bson.A{bson.M{"expires": nil}, bson.M{"expires": bson.M{"$gt": time.Now()}}}}, options.FindOne().SetProjection(bson.M{"kind": 1, "state": 1, "attachments.id": 1, "attachments.name": 1, "attachments.bytes": 1, "attachments.imageType": 1})).Decode(&d)
	if err == mongo.ErrNoDocuments {
		fail(w, 404, "Link unavailable")
		return
	}
	if err != nil {
		fail(w, 503, "Storage unavailable")
		return
	}
	respond(w, 200, map[string]any{"kind": d.Kind, "data": d.State, "attachments": d.Attachments})
}
