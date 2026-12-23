package main

import (
	"go.mongodb.org/mongo-driver/bson"
	"go.mongodb.org/mongo-driver/mongo"
	"go.mongodb.org/mongo-driver/mongo/options"
	"net/http"
	"time"
)

// A published link is a separate, revocable, read-only capability. It never
// becomes a session or a WebSocket permission. Default access stays private.
func (s *server) changeLink(w http.ResponseWriter, r *http.Request, u *session) {
	var req struct {
		Enabled *bool `json:"enabled"`
		Days    *int  `json:"days"`
	}
	if !decode(w, r, &req) {
		return
	}
	if req.Enabled == nil {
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
	res, err := s.docs.UpdateOne(r.Context(), bson.M{"_id": r.PathValue("id"), "owner": u.Name, "trashedAt": nil}, bson.M{"$set": bson.M{"link": token, "expires": expires}})
	if err != nil {
		fail(w, 503, "Could not update link")
		return
	}
	if res.MatchedCount != 1 {
		fail(w, 403, "Only the owner can change link access")
		return
	}
	respond(w, 200, token)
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
	err := s.docs.FindOne(r.Context(), bson.M{"_id": r.PathValue("id"), "link": req.Token, "trashedAt": nil, "$or": bson.A{bson.M{"expires": nil}, bson.M{"expires": bson.M{"$gt": time.Now()}}}}, options.FindOne().SetProjection(bson.M{"kind": 1, "state": 1})).Decode(&d)
	if err == mongo.ErrNoDocuments {
		fail(w, 404, "Link unavailable")
		return
	}
	if err != nil {
		fail(w, 503, "Storage unavailable")
		return
	}
	respond(w, 200, map[string]any{"kind": d.Kind, "data": d.State})
}
