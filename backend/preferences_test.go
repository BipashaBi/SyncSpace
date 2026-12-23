package main

import "testing"

func TestEditorPreferences(t *testing.T) {
	p := editorPreferences{Font: "Inter", Size: 16, Spacing: "standard", Zoom: 100, StartSlide: "current", Enter: "down"}
	if !p.valid() {
		t.Fatal("editor defaults must be valid")
	}
	for _, apply := range []func(*editorPreferences){
		func(p *editorPreferences) { p.Size = 99 },
		func(p *editorPreferences) { p.PageSize = "B0" },
		func(p *editorPreferences) { p.Zoom = 165 },
		func(p *editorPreferences) { p.Zoom = 0 },
		func(p *editorPreferences) { p.Zoom = 85 },
		func(p *editorPreferences) { p.Font = "unknown" },
		func(p *editorPreferences) { p.Spacing = "10px" },
		func(p *editorPreferences) { p.Enter = "diagonal" },
		func(p *editorPreferences) { p.StartSlide = "last" },
	} {
		invalid := p
		apply(&invalid)
		if invalid.valid() {
			t.Errorf("accepted invalid preferences: %+v", invalid)
		}
	}
	for _, zoom := range []int{70, 160} {
		p.Zoom = zoom
		if !p.valid() {
			t.Errorf("zoom %d should be valid", zoom)
		}
	}
}
