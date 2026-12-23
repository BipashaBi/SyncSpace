package main

import (
	"context"
	"time"

	"go.mongodb.org/mongo-driver/bson"
	"go.mongodb.org/mongo-driver/mongo"
	"go.mongodb.org/mongo-driver/mongo/options"
)

func connectMongo(parent context.Context) (*mongo.Client, error) {
	ctx, cancel := context.WithTimeout(parent, 20*time.Second)
	defer cancel()
	client, err := mongo.Connect(ctx, options.Client().ApplyURI(env("MONGO_URI", "mongodb://127.0.0.1:27017")).SetTimeout(5*time.Second))
	if err != nil {
		return nil, err
	}
	if err = client.Ping(ctx, nil); err != nil {
		client.Disconnect(context.Background())
		return nil, err
	}
	return client, nil
}

func (s *server) persist(d *document, next result) error {
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	now := time.Now()
	res, err := s.docs.UpdateOne(ctx, bson.M{"_id": d.ID, "revision": d.Revision},
		bson.M{"$set": bson.M{"state": next.State, "title": next.Title, "updatedAt": now}, "$inc": bson.M{"revision": 1}})
	if err != nil {
		return err
	}
	if res.MatchedCount != 1 {
		return mongo.ErrNoDocuments
	}
	d.Revision++
	d.Title = next.Title
	d.State = next.State
	d.UpdatedAt = now
	return nil
}
