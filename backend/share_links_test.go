package main

import (
	"testing"
	"time"
)

func TestEditorLinkAuthorization(t *testing.T) {
	token := randomID()
	r := &room{doc: document{Owner: "owner", Link: randomID(), EditLink: token, Access: map[string]string{"reader": "viewer", "member": "editor"}}}
	peer := testPeer("reader", 4)
	peer.editToken = token
	if !r.canEdit(peer) || r.doc.role("reader") != "viewer" || r.doc.linkRole("owner", token) != "editor" {
		t.Fatal("an editor link should grant only editing and leave private access unchanged")
	}
	if r.doc.linkRole("guest", "") != "" || r.doc.linkRole("guest", r.doc.Link) != "" || r.doc.linkRole("", token) != "" {
		t.Fatal("editor access granted without a signed-in user and an editor link")
	}
	past := time.Now().Add(-time.Second)
	r.doc.EditExpires = &past
	if r.canEdit(peer) {
		t.Fatal("expired editor still authorized")
	}
	r.doc.EditExpires = nil
	r.doc.EditLink = randomID()
	if r.canEdit(peer) || r.doc.linkRole("member", "") != "editor" {
		t.Fatal("rotated link leaked or damaged private access")
	}
	peer.editToken = r.doc.EditLink
	r.doc.TrashedAt = &past
	if r.canEdit(peer) {
		t.Fatal("link opened trashed file")
	}
}
