package main

import (
	"io"
	"mime"
	"net/http"
	"strings"
	"time"
	"unicode"
	"unicode/utf8"

	"go.mongodb.org/mongo-driver/bson"
	"go.mongodb.org/mongo-driver/mongo/options"
)

type storedFile struct {
	ID        string     `bson:"_id" json:"id"`
	Title     string     `bson:"title" json:"title"`
	Kind      string     `bson:"kind" json:"kind"`
	Bytes     int64      `bson:"bytes" json:"bytes"`
	TrashedAt *time.Time `bson:"trashedAt" json:"trashedAt"`
	Role      string     `bson:"-" json:"role,omitempty"`
	Link      string     `bson:"link" json:"link,omitempty"`
	Expires   *time.Time `bson:"expires" json:"expires,omitempty"`
}

// Only the owner sees the inventory. Calculate payload sizes in MongoDB so
// listing files never downloads their contents to the API server.
func (s *server) inventory(w http.ResponseWriter, r *http.Request, u *session) {
	links := r.URL.Path == "/api/account/links"
	result := []storedFile{}
	// Project each kind of link into its own row, even when a file has both.
	sources := []string{"files", "uploads"}
	if links {
		sources = []string{"viewer", "editor"}
	}
	for _, source := range sources {
		col := s.docs
		if source == "uploads" {
			col = col.Database().Collection("uploads")
		}
		filter := bson.M{"owner": u.Name}
		proj := bson.M{"kind": 1, "title": 1, "trashedAt": 1, "bytes": bson.M{"$binarySize": "$state"}}
		if source == "files" {
			proj["bytes"] = bson.M{"$add": bson.A{bson.M{"$binarySize": "$state"}, bson.M{"$sum": "$attachments.bytes"}}}
		}
		if links {
			filter["trashedAt"] = nil
			key, expiry := "link", "expires"
			if source == "editor" {
				key, expiry = "editLink", "editExpires"
			}
			filter[key] = bson.M{"$type": "string", "$ne": ""}
			filter["$or"] = bson.A{bson.M{expiry: nil}, bson.M{expiry: bson.M{"$gt": time.Now()}}}
			proj["expires"] = "$" + expiry
			proj["link"] = "$" + key
		}
		cur, err := col.Find(r.Context(), filter, options.Find().SetProjection(proj).SetSort(bson.M{"updatedAt": -1}))
		if err != nil {
			fail(w, 503, "Files unavailable.")
			return
		}
		var files []storedFile
		if err := cur.All(r.Context(), &files); err != nil {
			fail(w, 503, "Files unavailable.")
			return
		}
		if links {
			for i := range files {
				files[i].Role = source
			}
		}
		result = append(result, files...)
	}
	respond(w, 200, result)
}

const maxUpload = 5 << 20

func serveDownload(w http.ResponseWriter, name string, data []byte) {
	w.Header().Set("Content-Type", "application/octet-stream")
	w.Header().Set("Content-Disposition", mime.FormatMediaType("attachment", map[string]string{"filename": name}))
	w.Header().Set("Content-Security-Policy", "default-src 'none'; sandbox")
	w.Write(data)
}

func readUpload(w http.ResponseWriter, r *http.Request) (string, []byte) {
	name := strings.TrimSpace(r.URL.Query().Get("name"))
	if name == "" || name == "." || name == ".." || !utf8.ValidString(name) || len(name) > 240 || strings.ContainsAny(name, "/\\") || strings.IndexFunc(name, unicode.IsControl) >= 0 {
		fail(w, 400, "Choose a shorter file name without path separators.")
		return "", nil
	}
	data, err := io.ReadAll(http.MaxBytesReader(w, r.Body, maxUpload))
	if err != nil || len(data) == 0 {
		fail(w, 400, "Choose a nonempty file up to 5 MB.")
		return "", nil
	}
	return name, data
}

func (s *server) upload(w http.ResponseWriter, r *http.Request, u *session) {
	col := s.docs.Database().Collection("uploads")
	if r.Method == http.MethodGet {
		var f struct {
			Title string `bson:"title"`
			Data  []byte `bson:"state"`
		}
		err := col.FindOne(r.Context(), bson.M{"_id": r.PathValue("id"), "owner": u.Name, "trashedAt": nil}).Decode(&f)
		if err != nil {
			fail(w, 404, "File unavailable.")
			return
		}
		serveDownload(w, f.Title, f.Data)
		return
	}
	name, data := readUpload(w, r)
	if data == nil {
		return
	}
	id := randomID()
	_, err := col.InsertOne(r.Context(), bson.M{"_id": id, "owner": u.Name, "title": name, "state": data, "kind": "upload", "updatedAt": time.Now()})
	if err != nil {
		fail(w, 503, "Upload failed.")
		return
	}
	respond(w, 201, map[string]string{"id": id})
}

func (s *server) manageFile(w http.ResponseWriter, r *http.Request, u *session) {
	col := s.docs
	upload := r.PathValue("type") == "uploads"
	if upload {
		col = col.Database().Collection("uploads")
	} else if r.PathValue("type") != "files" {
		fail(w, 404, "Unknown file type.")
		return
	}
	id := r.PathValue("id")
	filter := bson.M{"_id": id, "owner": u.Name, "trashedAt": bson.M{"$ne": nil}}
	var matched int64
	var err error
	switch r.PathValue("action") {
	case "trash":
		filter["trashedAt"] = nil
		var active *room
		if !upload {
			a, release, e := s.acquire(r.Context(), id, u.Name)
			if e != nil {
				roomError(w, e)
				return
			}
			defer release()
			a.mu.Lock()
			defer a.mu.Unlock()
			if a.doc.Owner != u.Name {
				fail(w, 404, "File unavailable.")
				return
			}
			if len(a.clients) > 0 {
				fail(w, 409, "Close this file in all open editors before moving it to trash.")
				return
			}
			active = a
		}
		now := time.Now()
		res, e := col.UpdateOne(r.Context(), filter, bson.M{"$set": bson.M{"trashedAt": now, "access": bson.M{}}, "$unset": bson.M{"link": "", "expires": "", "editLink": "", "editExpires": ""}})
		err = e
		if err == nil {
			matched = res.MatchedCount
			if matched > 0 && active != nil {
				active.doc.TrashedAt = &now
				active.doc.Access = map[string]string{}
				active.doc.EditLink = ""
				active.doc.EditExpires = nil
			}
		}
	case "restore":
		res, e := col.UpdateOne(r.Context(), filter, bson.M{"$unset": bson.M{"trashedAt": ""}})
		err = e
		if err == nil {
			matched = res.MatchedCount
		}
	case "delete":
		res, e := col.DeleteOne(r.Context(), filter)
		err = e
		if err == nil {
			matched = res.DeletedCount
		}
	default:
		fail(w, 400, "Invalid action.")
		return
	}
	if err != nil {
		fail(w, 503, "Storage unavailable.")
		return
	}
	if matched == 0 {
		fail(w, 404, "File unavailable or already changed.")
		return
	}
	w.WriteHeader(204)
}
