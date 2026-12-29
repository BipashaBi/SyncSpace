package main

import (
	"context"
	"encoding/json"
	"go.mongodb.org/mongo-driver/bson"
	"net/http/httptest"
	"os"
	"strings"
	"testing"
	"time"
)

func TestLinkExpiryAndStorage(t *testing.T) {
	uri := os.Getenv("MONGO_TEST_URI")
	if uri == "" {
		t.Skip("set MONGO_TEST_URI to run storage tests")
	}
	t.Setenv("MONGO_URI", uri)
	ctx := context.Background()
	client, err := connectMongo(ctx)
	if err != nil {
		t.Fatal(err)
	}
	defer client.Disconnect(ctx)
	db := client.Database("syncspace_options_" + randomID()[:12])
	defer db.Drop(ctx)
	s := newServer(db)
	d := document{Owner: "owner", ID: randomID(), Kind: "document", State: []byte("sample"), Access: map[string]string{"reader": "viewer"}}
	if _, err = s.docs.InsertOne(ctx, d); err != nil {
		t.Fatal(err)
	}
	_, err = s.users.InsertOne(ctx, bson.M{"_id": d.Owner, "options": bson.M{"days": 7}})
	if err != nil {
		t.Fatal(err)
	}
	if _, err = s.users.InsertOne(ctx, bson.M{"_id": "reader"}); err != nil {
		t.Fatal(err)
	}
	owner := &session{Name: d.Owner, done: make(chan struct{})}
	other := &session{Name: "reader", done: make(chan struct{})}
	call := func(user *session, action, body string, status int) string {
		t.Helper()
		r := httptest.NewRequest("POST", "/api/account/links", strings.NewReader(body))
		r.SetPathValue("id", d.ID)
		r.SetPathValue("type", "files")
		r.SetPathValue("action", action)
		w := httptest.NewRecorder()
		switch action {
		case "link":
			s.changeLink(w, r, user)
		case "view":
			s.readLink(w, r)
		case "links":
			s.inventory(w, r, user)
		default:
			s.manageFile(w, r, user)
		}
		if w.Code != status {
			t.Fatalf("action %s expected %d got %d %s", action, status, w.Code, w.Body.String())
		}
		return w.Body.String()
	}
	call(other, "link", `{"enabled":true}`, 403)
	call(owner, "link", `{"enabled":true,"days":-1}`, 400)
	var token string
	if err := json.Unmarshal([]byte(call(owner, "link", `{"enabled":true}`, 200)), &token); err != nil {
		t.Fatal(err)
	}
	view := `{"token":"` + token + `"}`
	call(nil, "view", view, 200)
	if !strings.Contains(call(owner, "links", "", 200), token) || strings.Contains(call(other, "links", "", 200), token) {
		t.Fatal("private link inventory failed")
	}
	var stored document
	if err := s.docs.FindOne(ctx, bson.M{"_id": d.ID}).Decode(&stored); err != nil || stored.Expires == nil || time.Until(*stored.Expires) < 167*time.Hour {
		t.Fatal("default expiration missing")
	}
	if _, err := s.docs.UpdateOne(ctx, bson.M{"_id": d.ID}, bson.M{"$set": bson.M{"expires": time.Now().Add(-time.Minute)}}); err != nil {
		t.Fatal(err)
	}
	call(nil, "view", view, 404)
	if strings.Contains(call(owner, "links", "", 200), token) {
		t.Fatal("expired link listed")
	}
	call(other, "link", `{"enabled":true,"role":"editor"}`, 403)
	call(owner, "link", `{"enabled":true,"role":"owner"}`, 400)
	var created struct {
		Token   string
		Expires *time.Time
	}
	if err := json.Unmarshal([]byte(call(owner, "link", `{"enabled":true,"role":"editor"}`, 200)), &created); err != nil || len(created.Token) != 64 || token == created.Token || created.Expires == nil {
		t.Fatal("missing independent editor link")
	}
	edit := created.Token
	if !strings.Contains(call(owner, "links", "", 200), edit) || strings.Contains(call(other, "links", "", 200), edit) {
		t.Fatal("editor link inventory must be private")
	}
	call(nil, "view", `{"token":"`+edit+`"}`, 404)
	call(other, "trash", "", 404)
	call(owner, "delete", "", 404)
	call(owner, "trash", "", 204)
	call(owner, "restore", "", 204)
	var restored document
	if err := s.docs.FindOne(ctx, bson.M{"_id": d.ID}).Decode(&restored); err != nil || restored.Link != "" || restored.EditLink != "" || restored.EditExpires != nil || restored.TrashedAt != nil || restored.role("reader") != "" {
		t.Fatal("restore must be private")
	}
	call(owner, "trash", "", 204)
	call(other, "delete", "", 404)
	call(owner, "delete", "", 204)
}
