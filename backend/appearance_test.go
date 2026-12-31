package main

import (
	"fmt"
	"strings"
	"testing"
)

func TestAppearanceOptions(t *testing.T) {
	p := appearance{Mode: "system", Theme: "sky", Font: "inter", Size: "standard", Density: "comfortable", Custom: []palette{}}
	for id := range builtInThemes {
		p.Theme = id
		if !p.valid() {
			t.Fatalf("invalid preset %s", id)
		}
	}
	for _, mutation := range []func(*appearance){
		func(a *appearance) { a.Mode = "blue" },
		func(a *appearance) { a.Font = "url(https://example.org)" },
		func(a *appearance) { a.Density = "other" },
		func(a *appearance) { a.Size = "large " },
		func(a *appearance) { a.Custom = nil },
		func(a *appearance) { a.Theme = "custom-aabbccddeeff0011" },
	} {
		a := p
		mutation(&a)
		if a.valid() {
			t.Fatalf("unexpectedly accepted %+v", a)
		}
	}
	c := palette{"custom-aabbccddeeff0011", "My theme", "#00fFcc", "#FFFFFF", "#000000"}
	p.Custom = []palette{c}
	p.Theme = c.ID
	if !p.valid() {
		t.Fatal("custom theme rejected")
	}
	p.Custom[0].Name = "Neutral"
	if !p.valid() {
		t.Fatal("an existing custom theme called Neutral must still be usable")
	}
	p.Custom[0] = c
	for _, mutation := range []func(*palette){
		func(a *palette) { a.Accent = "red" },
		func(a *palette) { a.Light = "#eee" },
		func(a *palette) { a.Dark = "url(https://example.org)" },
		func(a *palette) { a.Name = "sKy Blue" },
		func(a *palette) { a.Name = strings.Repeat("a", 33) },
		func(a *palette) { a.Name = "\n" },
		func(a *palette) { a.ID = "forest" },
	} {
		bad := c
		mutation(&bad)
		p.Custom = []palette{bad}
		if p.valid() {
			t.Fatalf("unexpectedly accepted %+v", bad)
		}
	}
	p.Custom = []palette{c}
	for i := 1; i <= 8; i++ {
		other := c
		other.Name = fmt.Sprintf("Theme %d", i)
		other.ID = fmt.Sprintf("custom-%016x", i)
		p.Custom = append(p.Custom, other)
		if p.valid() != (i < 8) {
			t.Fatalf("unexpected result with %d themes", len(p.Custom))
		}
	}
}
