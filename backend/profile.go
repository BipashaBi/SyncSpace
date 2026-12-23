package main

import (
	"bytes"
	"encoding/base64"
	"image/jpeg"
	"net/http"
	"net/mail"
	"strings"
	"unicode"
	"unicode/utf8"

	"go.mongodb.org/mongo-driver/bson"
	"go.mongodb.org/mongo-driver/mongo"
	"go.mongodb.org/mongo-driver/mongo/options"
)

// Contact details are private profile data, never an identity or recovery key.
type profile struct {
	DisplayName string `json:"displayName" bson:"displayName"`
	Email       string `json:"email" bson:"email"`
	Bio         string `json:"bio" bson:"bio"`
	Photo       string `json:"photo" bson:"photo"`
}

type account struct {
	Profile     profile `bson:"profile"`
	Version     int64   `bson:"profileVersion"`
	Hash        []byte  `bson:"hash"`
	GoogleSub   string  `bson:"googleSub"`
	GoogleEmail string  `bson:"googleEmail"`
}

func (s *server) readAccount(w http.ResponseWriter, r *http.Request, u *session) (account, bool) {
	var a account
	if !u.valid() {
		fail(w, 401, "Sign in again")
		return a, false
	}
	err := s.users.FindOne(r.Context(), bson.M{"_id": u.Name}).Decode(&a)
	if err != nil {
		fail(w, 503, "Account unavailable")
		return a, false
	}
	return a, true
}

func (s *server) accountInfo(w http.ResponseWriter, r *http.Request, u *session) {
	lock := s.accountLock(u.Name)
	lock.Lock()
	defer lock.Unlock()
	a, ok := s.readAccount(w, r, u)
	if !ok {
		return
	}
	info := map[string]any{
		"username": u.Name, "profile": a.Profile, "version": a.Version,
		"hasPassword": len(a.Hash) > 0, "hasGoogle": a.GoogleSub != "", "googleEmail": a.GoogleEmail,
		"googleAvailable": s.googleAvailable(r),
	}
	if proof := u.activeProof(); proof != nil {
		info["pendingGoogle"] = map[string]string{"id": proof.ID, "email": proof.Identity.Email}
	}
	respond(w, 200, info)
}

const photoPrefix = "data:image/jpeg;base64,"

// Decode only small square JPEGs, then re-encode to strip metadata and
// reject disguised formats. The client crops larger originals locally.
func cleanPhoto(src string) (string, bool) {
	if src == "" {
		return "", true
	}
	if !strings.HasPrefix(src, photoPrefix) || len(src) > 48000 {
		return "", false
	}
	raw, err := base64.StdEncoding.DecodeString(strings.TrimPrefix(src, photoPrefix))
	if err != nil {
		return "", false
	}
	cfg, err := jpeg.DecodeConfig(bytes.NewReader(raw))
	if err != nil || cfg.Width != 144 || cfg.Height != 144 {
		return "", false
	}
	img, err := jpeg.Decode(bytes.NewReader(raw))
	if err != nil {
		return "", false
	}
	var encoded bytes.Buffer
	if jpeg.Encode(&encoded, img, &jpeg.Options{Quality: 85}) != nil {
		return "", false
	}
	return photoPrefix + base64.StdEncoding.EncodeToString(encoded.Bytes()), true
}

func (p *profile) normalize() string {
	p.DisplayName = strings.TrimSpace(p.DisplayName)
	p.Email = strings.TrimSpace(p.Email)
	p.Bio = strings.TrimSpace(p.Bio)
	if utf8.RuneCountInString(p.DisplayName) > 60 || strings.IndexFunc(p.DisplayName, unicode.IsControl) >= 0 {
		return "Use a single line of up to 60 characters for your display name."
	}
	if utf8.RuneCountInString(p.Bio) > 300 {
		return "Use up to 300 characters for your bio."
	}
	if p.Email != "" {
		address, err := mail.ParseAddress(p.Email)
		if err != nil || address.Address != p.Email || len(p.Email) > 254 || strings.ContainsAny(p.Email, "\r\n") {
			return "Enter a valid email address."
		}
	}
	photo, valid := cleanPhoto(p.Photo)
	if !valid {
		return "Choose a valid profile photo."
	}
	p.Photo = photo
	return ""
}

func (s *server) saveProfile(w http.ResponseWriter, r *http.Request, u *session) {
	var req struct {
		Profile *profile `json:"profile"`
		Version *int64   `json:"version"`
	}
	if !decode(w, r, &req) {
		return
	}
	if req.Profile == nil || req.Version == nil || *req.Version < 0 {
		fail(w, 400, "Missing profile or revision")
		return
	}
	if msg := req.Profile.normalize(); msg != "" {
		fail(w, 400, msg)
		return
	}
	filter := bson.M{"_id": u.Name, "profileVersion": *req.Version}
	if *req.Version == 0 {
		filter["profileVersion"] = bson.M{"$in": bson.A{nil, 0}}
	}
	lock := s.accountLock(u.Name)
	lock.Lock()
	defer lock.Unlock()
	if !u.valid() {
		fail(w, 401, "Sign in again")
		return
	}
	var updated account
	err := s.users.FindOneAndUpdate(r.Context(), filter, bson.M{
		"$set": bson.M{"profile": req.Profile}, "$inc": bson.M{"profileVersion": 1},
	}, options.FindOneAndUpdate().SetReturnDocument(options.After)).Decode(&updated)
	if err == mongo.ErrNoDocuments {
		fail(w, 409, "This profile was updated elsewhere. Reload before saving again.")
		return
	}
	if err != nil {
		fail(w, 503, "Could not save profile")
		return
	}
	respond(w, 200, map[string]any{"profile": updated.Profile, "version": updated.Version})
}
