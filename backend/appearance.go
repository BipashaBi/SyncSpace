package main

import (
	"regexp"
	"slices"
	"strings"
	"unicode"
	"unicode/utf8"
)

// Allow only color values and known interface options. Clients cannot store
// arbitrary CSS, resource URLs or font declarations.
type palette struct {
	ID     string `json:"id" bson:"id"`
	Name   string `json:"name" bson:"name"`
	Accent string `json:"accent" bson:"accent"`
	Light  string `json:"light" bson:"light"`
	Dark   string `json:"dark" bson:"dark"`
}

type appearance struct {
	Mode     string    `json:"mode" bson:"mode"`
	Theme    string    `json:"theme" bson:"theme"`
	Font     string    `json:"font" bson:"font"`
	Size     string    `json:"size" bson:"size"`
	Density  string    `json:"density" bson:"density"`
	Contrast bool      `json:"contrast" bson:"contrast"`
	Motion   bool      `json:"motion" bson:"motion"`
	Custom   []palette `json:"custom" bson:"custom"`
}

var hexColor = regexp.MustCompile("^#[0-9a-fA-F]{6}$")
var customID = regexp.MustCompile("^custom-[0-9a-f]{16}$")
var builtInThemes = map[string]string{
	"neutral": "Neutral", "sky": "Sky Blue", "ocean": "Ocean", "mint": "Mint", "forest": "Forest",
	"peach": "Peach", "rose": "Rose", "honey": "Honey", "graphite": "Graphite",
}

func (p appearance) valid() bool {
	if !slices.Contains([]string{"light", "dark", "system"}, p.Mode) ||
		!slices.Contains([]string{"inter", "system", "serif", "mono"}, p.Font) ||
		!slices.Contains([]string{"small", "standard", "large"}, p.Size) ||
		!slices.Contains([]string{"compact", "comfortable"}, p.Density) || p.Custom == nil || len(p.Custom) > 8 {
		return false
	}
	ids, names := map[string]bool{}, map[string]bool{}
	for id, name := range builtInThemes {
		ids[id] = true
		// Older accounts could already have a personal theme called Neutral.
		// Keep accepting that label so saves still work. IDs distinguish them.
		if id != "neutral" {
			names[strings.ToLower(name)] = true
		}
	}
	for _, c := range p.Custom {
		name := strings.ToLower(c.Name)
		if !customID.MatchString(c.ID) || ids[c.ID] || names[name] || name == "" ||
			strings.TrimSpace(name) != name || utf8.RuneCountInString(c.Name) > 32 ||
			strings.IndexFunc(name, unicode.IsControl) >= 0 ||
			!hexColor.MatchString(c.Accent) || !hexColor.MatchString(c.Light) || !hexColor.MatchString(c.Dark) {
			return false
		}
		ids[c.ID] = true
		names[name] = true
	}
	return ids[p.Theme]
}
