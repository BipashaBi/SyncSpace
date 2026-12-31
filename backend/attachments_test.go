package main

import (
	"bytes"
	"image"
	"image/jpeg"
	"image/png"
	"testing"
)

func TestRasterType(t *testing.T) {
	var p, j, wide bytes.Buffer
	small := image.NewRGBA(image.Rect(0, 0, 12, 12))
	if err := png.Encode(&p, small); err != nil {
		t.Fatal(err)
	}
	if err := jpeg.Encode(&j, small, nil); err != nil {
		t.Fatal(err)
	}
	if err := png.Encode(&wide, image.NewRGBA(image.Rect(0, 0, 8193, 1))); err != nil {
		t.Fatal(err)
	}
	for _, test := range []struct {
		data []byte
		want string
	}{
		{p.Bytes(), "image/png"},
		{j.Bytes(), "image/jpeg"},
		{[]byte("<svg></svg>"), ""},
		{nil, ""},
		{p.Bytes()[:p.Len()-15], ""},
		{wide.Bytes(), ""},
	} {
		if got := rasterType(test.data); got != test.want {
			t.Errorf("expected %q, got %q", test.want, got)
		}
	}
}
