package main

import (
	"context"
	"crypto/tls"
	"fmt"
	"net"
	"net/http"
	"net/mail"
	"net/smtp"
	"os"
	"regexp"
	"strings"
	"time"
	"unicode/utf8"

	"go.mongodb.org/mongo-driver/bson"
	"go.mongodb.org/mongo-driver/mongo/options"
)

type workspaceOptions struct {
	Invitations bool   `bson:"invitations" json:"invitations"`
	Comments    bool   `bson:"comments" json:"comments"`
	Mentions    bool   `bson:"mentions" json:"mentions"`
	Email       bool   `bson:"email" json:"email"`
	Role        string `bson:"role" json:"role"`
	Days        int    `bson:"days" json:"days"`
	Shortcuts   bool   `bson:"shortcuts" json:"shortcuts"`
}

func (p workspaceOptions) valid() bool {
	return (p.Role == "viewer" || p.Role == "editor") && validDays(p.Days)
}
func validDays(n int) bool { return n == 0 || n == 1 || n == 7 || n == 30 }

type activity struct {
	ID    string    `bson:"id" json:"id"`
	Type  string    `bson:"type" json:"type"`
	Actor string    `bson:"actor" json:"actor"`
	File  string    `bson:"file" json:"file"`
	Kind  string    `bson:"kind" json:"kind"`
	Title string    `bson:"title" json:"title"`
	At    time.Time `bson:"at" json:"at"`
	Read  bool      `bson:"read" json:"read"`
}

// Save a bounded, private inbox. Never include comment text or public link tokens.
func (s *server) notify(ctx context.Context, d *document, actor, recipient, event string) {
	if recipient == actor {
		return
	}
	n := activity{ID: randomID(), Type: event, Actor: actor, File: d.ID, Kind: d.Kind, Title: d.Title, At: time.Now()}
	var account struct {
		Email   string           `bson:"googleEmail"`
		Google  string           `bson:"googleSub"`
		Options workspaceOptions `bson:"options"`
	}
	filter := bson.M{"_id": recipient, "options." + event: bson.M{"$ne": false}}
	update := bson.M{"$push": bson.M{"inbox": bson.M{"$each": bson.A{n}, "$position": 0, "$slice": 100}}}
	if err := s.users.FindOneAndUpdate(ctx, filter, update, options.FindOneAndUpdate().SetProjection(bson.M{"options": 1, "googleEmail": 1, "googleSub": 1})).Decode(&account); err != nil {
		return
	}
	if account.Options.Email && account.Google != "" && account.Email != "" && emailConfigured() {
		select {
		case mailSlots <- struct{}{}:
			go func() { defer func() { <-mailSlots }(); sendNotice(account.Email) }()
		default:
		}
	}
}

func (s *server) inbox(w http.ResponseWriter, r *http.Request, u *session) {
	filter := bson.M{"_id": u.Name}
	if r.Method == http.MethodPut {
		var req struct {
			IDs []string `json:"ids"`
		}
		if !decode(w, r, &req) {
			return
		}
		if len(req.IDs) > 100 {
			fail(w, 400, "Too many notifications")
			return
		}
		if len(req.IDs) > 0 {
			opts := options.Update().SetArrayFilters(options.ArrayFilters{Filters: []interface{}{bson.M{"item.id": bson.M{"$in": req.IDs}}}})
			if _, err := s.users.UpdateOne(r.Context(), filter, bson.M{"$set": bson.M{"inbox.$[item].read": true}}, opts); err != nil {
				fail(w, 503, "Could not update inbox")
				return
			}
		}
	}
	var account struct {
		Inbox []activity `bson:"inbox"`
	}
	if err := s.users.FindOne(r.Context(), filter, options.FindOne().SetProjection(bson.M{"inbox": 1})).Decode(&account); err != nil {
		fail(w, 503, "Could not open inbox")
		return
	}
	if account.Inbox == nil {
		account.Inbox = []activity{}
	}
	respond(w, 200, map[string]any{"items": account.Inbox, "mailReady": emailConfigured()})
}

type comment struct {
	Author string    `json:"author" bson:"author"`
	Text   string    `json:"text" bson:"text"`
	At     time.Time `json:"at" bson:"at"`
}

var mentionPattern = regexp.MustCompile(`(?:^|[^a-zA-Z0-9_])@([a-zA-Z0-9_-]+)`)

func (s *server) comments(w http.ResponseWriter, r *http.Request, u *session) {
	var req struct {
		Text string `json:"text"`
	}
	if r.Method == http.MethodPost {
		if !decode(w, r, &req) {
			return
		}
		req.Text = strings.TrimSpace(req.Text)
		if req.Text == "" || utf8.RuneCountInString(req.Text) > 1000 {
			fail(w, 400, "Write a comment of up to 1,000 characters.")
			return
		}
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
	if d.role(u.Name) == "" {
		fail(w, 404, "File unavailable")
		return
	}
	if r.Method == http.MethodPost {
		if !d.editable(u.Name) {
			fail(w, 403, "Only editors can comment.")
			return
		}
		if len(d.Comments) >= 500 {
			fail(w, 409, "This file has reached its 500 comment limit.")
			return
		}
		c := comment{Author: u.Name, Text: req.Text, At: time.Now()}
		res, err := s.docs.UpdateOne(r.Context(), bson.M{"_id": d.ID, "trashedAt": nil}, bson.M{"$push": bson.M{"comments": c}})
		if err != nil || res.MatchedCount != 1 {
			fail(w, 503, "Could not save comment.")
			return
		}
		d.Comments = append(d.Comments, c)
		mentions := map[string]bool{}
		for _, match := range mentionPattern.FindAllStringSubmatch(req.Text, -1) {
			mentions[strings.ToLower(match[1])] = true
		}
		recipients := []string{d.Owner}
		for name := range d.Access {
			recipients = append(recipients, name)
		}
		for _, name := range recipients {
			event := "comments"
			if mentions[name] {
				event = "mentions"
			}
			s.notify(r.Context(), d, u.Name, name, event)
		}
	}
	if d.Comments == nil {
		respond(w, 200, []comment{})
		return
	}
	respond(w, 200, d.Comments)
}

// Email is optional, opt-in, and limited to a verified linked Google address.
// SMTP submission requires STARTTLS and sends no file names or private content.
var mailSlots = make(chan struct{}, 4)

func emailConfigured() bool {
	return os.Getenv("SMTP_ADDR") != "" && os.Getenv("SMTP_FROM") != "" && os.Getenv("SMTP_USER") != "" && os.Getenv("SMTP_PASSWORD") != ""
}
func sendNotice(recipient string) {
	addr := os.Getenv("SMTP_ADDR")
	host, _, err := net.SplitHostPort(addr)
	if err != nil {
		return
	}
	from, err := mail.ParseAddress(os.Getenv("SMTP_FROM"))
	if err != nil {
		return
	}
	to, err := mail.ParseAddress(recipient)
	if err != nil {
		return
	}
	conn, err := net.DialTimeout("tcp", addr, 5*time.Second)
	if err != nil {
		return
	}
	defer conn.Close()
	conn.SetDeadline(time.Now().Add(12 * time.Second))
	c, err := smtp.NewClient(conn, host)
	if err != nil {
		return
	}
	defer c.Close()
	if c.StartTLS(&tls.Config{ServerName: host, MinVersion: tls.VersionTLS12}) != nil {
		return
	}
	if c.Auth(smtp.PlainAuth("", os.Getenv("SMTP_USER"), os.Getenv("SMTP_PASSWORD"), host)) != nil {
		return
	}
	if c.Mail(from.Address) != nil || c.Rcpt(to.Address) != nil {
		return
	}
	data, err := c.Data()
	if err != nil {
		return
	}
	fmt.Fprintf(data, "From: %s\r\nTo: %s\r\nSubject: New activity in SyncSpace\r\n\r\nOpen Notifications in SyncSpace to see your latest activity. You can turn off email in Settings.\r\n", from.String(), to.String())
	data.Close()
	c.Quit()
}
