package main

import (
	"net/http"
	"slices"

	"go.mongodb.org/mongo-driver/bson"
	"go.mongodb.org/mongo-driver/mongo/options"
)

// Personal display and input preferences are not part of a shared Yjs document.
type editorPreferences struct {
	PageSize    string `json:"pageSize,omitempty" bson:"pageSize,omitempty"`
	Font        string `json:"font" bson:"font"`
	Size        int    `json:"size" bson:"size"`
	Spacing     string `json:"spacing" bson:"spacing"`
	Zoom        int    `json:"zoom" bson:"zoom"`
	Outline     bool   `json:"outline" bson:"outline"`
	Focus       bool   `json:"focus" bson:"focus"`
	Spellcheck  bool   `json:"spellcheck" bson:"spellcheck"`
	Words       bool   `json:"words" bson:"words"`
	ReadingTime bool   `json:"readingTime" bson:"readingTime"`
	Cursors     bool   `json:"cursors" bson:"cursors"`
	Typing      bool   `json:"typing" bson:"typing"`
	Thumbnails  bool   `json:"thumbnails" bson:"thumbnails"`
	StartSlide  string `json:"startSlide" bson:"startSlide"`
	Gridlines   bool   `json:"gridlines" bson:"gridlines"`
	Formulas    bool   `json:"formulas" bson:"formulas"`
	Enter       string `json:"enter" bson:"enter"`
}

func (p editorPreferences) valid() bool {
	// Older accounts have no page size stored and use the original A4 default.
	return slices.Contains([]string{"", "A4", "A5", "LETTER", "LEGAL"}, p.PageSize) &&
		slices.Contains([]string{"Inter", "Arial", "Georgia", "Verdana", "monospace"}, p.Font) &&
		slices.Contains([]int{14, 16, 18, 20}, p.Size) &&
		slices.Contains([]string{"tight", "standard", "relaxed"}, p.Spacing) &&
		p.Zoom >= 70 && p.Zoom <= 160 && p.Zoom%10 == 0 &&
		slices.Contains([]string{"first", "current"}, p.StartSlide) &&
		slices.Contains([]string{"down", "right", "stay"}, p.Enter)
}

// Each section has an independent version so simultaneous edits to different
// settings pages do not conflict. Field names are supplied by the router.
func preferenceHandler[T interface{ valid() bool }](s *server, field string) http.HandlerFunc {
	version := field + "Version"
	type record struct {
		Version  int64 `json:"version" bson:"version"`
		Settings *T    `json:"settings" bson:"settings"`
	}
	return s.protected(func(w http.ResponseWriter, r *http.Request, u *session) {
		filter := bson.M{"_id": u.Name}
		if r.Method == http.MethodGet {
			var result record
			projection := bson.M{"_id": 0, "settings": "$" + field, "version": "$" + version}
			if err := s.users.FindOne(r.Context(), filter, options.FindOne().SetProjection(projection)).Decode(&result); err != nil {
				fail(w, 503, "Preferences unavailable.")
				return
			}
			respond(w, 200, result)
			return
		}
		var req struct {
			Version  *int64 `json:"version"`
			Settings *T     `json:"settings"`
		}
		if !decode(w, r, &req) {
			return
		}
		if req.Version == nil || *req.Version < 0 || req.Settings == nil || !(*req.Settings).valid() {
			fail(w, 400, "Invalid preferences.")
			return
		}
		filter[version] = *req.Version
		if *req.Version == 0 {
			filter[version] = bson.M{"$in": bson.A{nil, 0}}
		}
		lock := s.accountLock(u.Name)
		lock.Lock()
		defer lock.Unlock()
		if !u.valid() {
			fail(w, 401, "Sign in again")
			return
		}
		result, err := s.users.UpdateOne(r.Context(), filter, bson.M{"$set": bson.M{field: req.Settings}, "$inc": bson.M{version: 1}})
		if err != nil {
			fail(w, 503, "Could not save preferences.")
			return
		}
		if result.MatchedCount == 0 {
			fail(w, 409, "Preferences changed in another session.")
			return
		}
		respond(w, 200, record{Version: *req.Version + 1, Settings: req.Settings})
	})
}
