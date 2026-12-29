package main

import (
	"net/http"
	"time"

	"go.mongodb.org/mongo-driver/bson"
	"go.mongodb.org/mongo-driver/mongo"
	"go.mongodb.org/mongo-driver/mongo/options"
)

// Keep attachments in the parent record so trash, restore and deletion are
// atomic. Reserve space under MongoDB's 16 MiB limit for the snapshot and comments.
// Only the download route reads binary data. Rooms hold metadata only.
const maxAttachmentBytes = 8 << 20
const maxAttachments = 20

type attachment struct {
	ID    string `bson:"id" json:"id"`
	Name  string `bson:"name" json:"name"`
	Bytes int    `bson:"bytes" json:"bytes"`
	Data  []byte `bson:"data,omitempty" json:"-"`
}

func (s *server) changeAttachment(w http.ResponseWriter, r *http.Request, u *session) {
	token := r.Header.Get("X-SyncSpace-Edit")
	room, release, err := s.acquireWithLink(r.Context(), r.PathValue("id"), u.Name, token)
	if err != nil {
		roomError(w, err)
		return
	}
	defer release()
	canEdit := func() bool {
		role := room.doc.linkRole(u.Name, token)
		return (room.doc.Kind == "" || room.doc.Kind == "document") && u.valid() && (role == "owner" || role == "editor")
	}
	var file attachment
	if r.Method == http.MethodPost {
		room.mu.Lock()
		allowed := canEdit()
		room.mu.Unlock()
		if !allowed {
			fail(w, 403, "Editing access required.")
			return
		}
		// Do not stall a room while a slow client is uploading.
		name, data := readUpload(w, r)
		if data == nil {
			return
		}
		file = attachment{ID: randomID(), Name: name, Bytes: len(data), Data: data}
	}
	room.mu.Lock()
	defer room.mu.Unlock()
	if !canEdit() {
		fail(w, 403, "Editing access required.")
		return
	}
	list := room.doc.Attachments
	filter := bson.M{"_id": room.doc.ID, "trashedAt": nil}
	now := time.Now()
	change := bson.M{"$set": bson.M{"updatedAt": now}}
	index := -1
	if r.Method == http.MethodPost {
		total := file.Bytes
		for _, f := range list {
			total += f.Bytes
		}
		if len(list) >= maxAttachments || total > maxAttachmentBytes {
			fail(w, 413, "A document can hold up to 20 attachments and 8 MB in total.")
			return
		}
		change["$push"] = bson.M{"attachments": file}
	} else {
		id := r.PathValue("file")
		for i, f := range list {
			if f.ID == id {
				index = i
				break
			}
		}
		if index < 0 {
			fail(w, 404, "Attachment unavailable.")
			return
		}
		filter["attachments.id"] = id
		change["$pull"] = bson.M{"attachments": bson.M{"id": id}}
	}
	res, err := s.docs.UpdateOne(r.Context(), filter, change)
	if err != nil || res.MatchedCount != 1 {
		fail(w, 503, "Could not update the attachments.")
		return
	}
	if index < 0 {
		file.Data = nil
		list = append(list, file)
	} else {
		list = append(list[:index], list[index+1:]...)
	}
	room.doc.UpdatedAt = now
	room.doc.Attachments = list
	room.fanout(map[string]any{"type": "attachments", "attachments": list}, nil)
	w.WriteHeader(http.StatusNoContent)
}

// Recheck permission in the same query as the read. Neither a document ID nor a
// previously visible attachment ID grants access after a link has been revoked.
func (s *server) downloadAttachment(w http.ResponseWriter, r *http.Request) {
	id := r.PathValue("file")
	filter := bson.M{"_id": r.PathValue("id"), "trashedAt": nil, "attachments.id": id}
	view, edit := r.Header.Get("X-SyncSpace-View"), r.Header.Get("X-SyncSpace-Edit")
	u := s.currentSession(r)
	switch {
	case view != "" && edit == "" && len(view) == 64:
		filter["link"] = view
		filter["$or"] = bson.A{bson.M{"expires": nil}, bson.M{"expires": bson.M{"$gt": time.Now()}}}
	case view == "" && u != nil && len(edit) == 64:
		filter["editLink"] = edit
		filter["$or"] = bson.A{bson.M{"editExpires": nil}, bson.M{"editExpires": bson.M{"$gt": time.Now()}}}
	case view == "" && edit == "" && u != nil:
		filter["$or"] = bson.A{bson.M{"owner": u.Name}, bson.M{"access." + u.Name: bson.M{"$in": bson.A{"viewer", "editor"}}}}
	default:
		fail(w, 404, "Attachment unavailable.")
		return
	}
	var doc document
	err := s.docs.FindOne(r.Context(), filter, options.FindOne().SetProjection(bson.M{"attachments.$": 1})).Decode(&doc)
	if err != nil && err != mongo.ErrNoDocuments {
		fail(w, 503, "Download unavailable.")
		return
	}
	if len(doc.Attachments) != 1 || doc.Attachments[0].ID != id {
		fail(w, 404, "Attachment unavailable.")
		return
	}
	file := doc.Attachments[0]
	serveDownload(w, file.Name, file.Data)
}
