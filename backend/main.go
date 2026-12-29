package main

import (
	"context"
	"crypto/rand"
	"crypto/subtle"
	"encoding/hex"
	"encoding/json"
	"errors"
	"io"
	"log"
	"net/http"
	"os"
	"os/signal"
	"strings"
	"sync"
	"syscall"
	"time"

	"go.mongodb.org/mongo-driver/mongo"
)

type server struct {
	docs, users  *mongo.Collection
	accountLocks [64]sync.Mutex
	sessions     sync.Map // opaque session ID -> *session
	origins      map[string]bool
	secure       bool
	google       googleLogin
	engine       engine
	hub          hub
}

func env(key, fallback string) string {
	if s := os.Getenv(key); s != "" {
		return s
	}
	return fallback
}

func newServer(db *mongo.Database) *server {
	s := &server{docs: db.Collection("crdt_documents"), users: db.Collection("accounts"), origins: map[string]bool{}, secure: os.Getenv("SECURE_COOKIE") == "true"}
	for _, v := range strings.Split(env("APP_ORIGINS", "http://localhost:5173,http://127.0.0.1:5173,http://localhost:3000,http://127.0.0.1:3000"), ",") {
		if origin := strings.TrimSpace(v); origin != "" {
			s.origins[origin] = true
		}
	}
	s.google.configure()
	s.hub.rooms = make(map[string]*room)
	return s
}

func randomID() string {
	b := make([]byte, 32)
	if _, err := rand.Read(b); err != nil {
		panic(err)
	}
	return hex.EncodeToString(b)
}
func respond(w http.ResponseWriter, status int, value any) {
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(status)
	json.NewEncoder(w).Encode(value)
}
func fail(w http.ResponseWriter, status int, msg string) {
	respond(w, status, map[string]string{"error": msg})
}
func decode(w http.ResponseWriter, r *http.Request, dest any) bool {
	decoder := json.NewDecoder(http.MaxBytesReader(w, r.Body, 64<<10))
	decoder.DisallowUnknownFields()
	if decoder.Decode(dest) != nil || decoder.Decode(new(any)) != io.EOF {
		fail(w, 400, "Invalid request")
		return false
	}
	return true
}
func (s *server) routes() http.Handler {
	proxySecret := os.Getenv("PROXY_SECRET")
	mux := http.NewServeMux()
	mux.HandleFunc("GET /api/health", func(w http.ResponseWriter, r *http.Request) { respond(w, 200, "ok") })
	mux.HandleFunc("GET /api/auth/google/config", s.googleConfig)
	mux.HandleFunc("GET /api/auth/google/start", s.googleStart)
	mux.HandleFunc("GET /api/auth/google/callback", s.googleCallback)
	mux.HandleFunc("PUT /api/documents/{id}/link", s.protected(s.changeLink))
	mux.HandleFunc("POST /api/documents/{id}/view", s.readLink)
	mux.HandleFunc("POST /api/register", s.authenticate)
	mux.HandleFunc("POST /api/login", s.authenticate)
	mux.HandleFunc("POST /api/logout", s.logout)
	mux.HandleFunc("GET /api/account", s.protected(s.accountInfo))
	for _, method := range []string{"GET ", "PUT "} {
		mux.HandleFunc(method+"/api/account/appearance", preferenceHandler[appearance](s, "appearance"))
		mux.HandleFunc(method+"/api/account/editor", preferenceHandler[editorPreferences](s, "editor"))
		mux.HandleFunc(method+"/api/account/options", preferenceHandler[workspaceOptions](s, "options"))
		mux.HandleFunc(method+"/api/account/inbox", s.protected(s.inbox))
	}
	mux.HandleFunc("PUT /api/account/profile", s.protected(s.saveProfile))
	mux.HandleFunc("PUT /api/account/password", s.protected(s.changePassword))
	mux.HandleFunc("GET /api/account/sessions", s.protected(s.listSessions))
	mux.HandleFunc("DELETE /api/account/sessions/{id}", s.protected(s.revokeSession))
	mux.HandleFunc("POST /api/account/logout-all", s.protected(s.logoutAll))
	mux.HandleFunc("POST /api/account/google/start", s.protected(s.startGoogleLink))
	mux.HandleFunc("PUT /api/account/google", s.protected(s.changeGoogle))
	mux.HandleFunc("DELETE /api/account/google/pending", s.protected(s.cancelGoogle))
	mux.HandleFunc("GET /api/account/storage", s.protected(s.inventory))
	mux.HandleFunc("GET /api/account/links", s.protected(s.inventory))
	mux.HandleFunc("POST /api/account/uploads", s.protected(s.upload))
	mux.HandleFunc("GET /api/account/uploads/{id}", s.protected(s.upload))
	mux.HandleFunc("POST /api/account/storage/{type}/{id}/{action}", s.protected(s.manageFile))
	mux.HandleFunc("POST /api/documents/{id}/attachments", s.protected(s.changeAttachment))
	mux.HandleFunc("DELETE /api/documents/{id}/attachments/{file}", s.protected(s.changeAttachment))
	mux.HandleFunc("GET /api/documents/{id}/attachments/{file}", s.downloadAttachment)
	mux.HandleFunc("GET /api/documents/{id}/comments", s.protected(s.comments))
	mux.HandleFunc("POST /api/documents/{id}/comments", s.protected(s.comments))
	mux.HandleFunc("GET /api/session", s.sessionInfo)
	mux.HandleFunc("GET /api/me", s.protected(func(w http.ResponseWriter, r *http.Request, u *session) { respond(w, 200, u.Name) }))
	mux.HandleFunc("POST /api/documents", s.protected(s.create))
	mux.HandleFunc("GET /api/documents", s.protected(s.list))
	mux.HandleFunc("GET /api/documents/{id}", s.protected(s.describe))
	mux.HandleFunc("PUT /api/documents/{id}/access", s.protected(s.access))
	mux.HandleFunc("GET /api/ws", s.protected(s.socket))
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Cache-Control", "no-store")
		w.Header().Set("X-Content-Type-Options", "nosniff")
		// Only a trusted proxy may supply the public host for Google sign-in.
		// Render's own health probe must work without the proxy.
		if proxySecret != "" && !(r.Method == http.MethodGet && r.URL.Path == "/api/health") {
			host := r.Header.Get("X-SyncSpace-Host")
			token := r.Header.Get("X-SyncSpace-Proxy")
			if subtle.ConstantTimeCompare([]byte(token), []byte(proxySecret)) != 1 || !s.origins["https://"+host] {
				fail(w, http.StatusForbidden, "Use the configured SyncSpace site")
				return
			}
			r.Host = host
		}
		origin := r.Header.Get("Origin")
		if (origin != "" || r.Method != "GET" || r.URL.Path == "/api/ws") && !s.origins[origin] {
			fail(w, 403, "Origin denied")
			return
		}
		mux.ServeHTTP(w, r)
	})
}

func run() error {
	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()
	client, err := connectMongo(ctx)
	if err != nil {
		return err
	}
	defer client.Disconnect(context.Background())
	s := newServer(client.Database(env("MONGO_DB", "syncspace")))
	if err := s.indexGoogle(ctx); err != nil {
		return err
	}
	defer s.engine.close()
	if _, err := s.engine.compute(job{Seed: &seed{}}); err != nil {
		return err
	}
	srv := &http.Server{Addr: ":" + env("PORT", "8080"), Handler: s.routes(), ReadHeaderTimeout: 5 * time.Second, ReadTimeout: 15 * time.Second, WriteTimeout: 20 * time.Second, IdleTimeout: 60 * time.Second}
	done := make(chan struct{})
	go func() {
		<-ctx.Done()
		shutdown, cancel := context.WithTimeout(context.Background(), 10*time.Second)
		defer cancel()
		srv.Shutdown(shutdown)
		s.hub.shutdown()
		close(done)
	}()
	log.Println("SyncSpace listening on", srv.Addr)
	err = srv.ListenAndServe()
	if errors.Is(err, http.ErrServerClosed) {
		<-done
		return nil
	}
	return err
}
func main() {
	if err := run(); err != nil {
		log.Fatal(err)
	}
}
