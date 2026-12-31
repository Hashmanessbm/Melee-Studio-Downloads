package main

import (
	"context"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"reflect"
	"strings"
	"testing"
)

func sharedStartRequest(key string) *http.Request {
	return httptest.NewRequest(http.MethodPost, "/api/start?mode=preview&start=-123&end=999&height=1080&sharedKey="+key, nil)
}

func TestSharedCaptureInput(t *testing.T) {
	s, v, key, data := sharedAssetFixture(t)
	before := sharedTree(t, string(v))
	for _, query := range []string{"preview&start=-123&end=999&height=1080", "capture&start=4&end=99&height=720&last=999", "play&start=0&end=99&height=528"} {
		input := filepath.Join(t.TempDir(), "match.slp")
		r := httptest.NewRequest(http.MethodPost, "/api/start?mode="+query+"&sharedKey="+key, nil)
		if err := s.writeCaptureInput(httptest.NewRecorder(), r, input); err != nil {
			t.Fatal(err)
		}
		owner, err := os.Stat(v.path("assets", key))
		if err != nil {
			t.Fatal(err)
		}
		private, err := os.Lstat(input)
		if err != nil || !private.Mode().IsRegular() || os.SameFile(owner, private) || pbRead(t, input) != data {
			t.Fatal("expected a complete independent private snapshot")
		}
	}
	if !reflect.DeepEqual(before, sharedTree(t, string(v))) {
		t.Fatal("starting a shared replay modified the owner library")
	}
	if _, err := os.Stat(filepath.Dir(s.prefs)); !os.IsNotExist(err) {
		t.Fatal("starting a shared replay created a local profile")
	}
	s.shared.root = ""
	input := filepath.Join(t.TempDir(), "match.slp")
	r := httptest.NewRequest(http.MethodPost, "/api/start?mode=play&start=0&end=99&height=720", strings.NewReader(data))
	if err := s.writeCaptureInput(httptest.NewRecorder(), r, input); err != nil || pbRead(t, input) != data {
		t.Fatal("ordinary replay upload failed")
	}
}

func checkSharedCaptureDenied(t *testing.T, s *server, v clipVault, r *http.Request, input string) {
	t.Helper()
	err := s.writeCaptureInput(httptest.NewRecorder(), r, input)
	if err == nil {
		t.Fatal("unexpectedly accepted a shared replay")
	}
	for _, private := range []string{string(v), input, r.URL.Query().Get("sharedKey")} {
		if private != "" && strings.Contains(err.Error(), private) {
			t.Fatal("error exposed private replay information")
		}
	}
	if _, err := os.Lstat(input); !os.IsNotExist(err) {
		t.Fatal("failed snapshot left an input behind")
	}
}

func TestSharedCaptureRequestValidation(t *testing.T) {
	s, v, key, data := sharedAssetFixture(t)
	input := filepath.Join(t.TempDir(), "match.slp")
	for _, value := range []string{"", "video-" + key[7:], strings.ToUpper(key), "..%2F" + key, key + "%3Aextra", key + "&x=%zz",
		key + "&%73haredKey=" + key, key + "&height=720", key + "&path=match.slp"} {
		checkSharedCaptureDenied(t, s, v, sharedStartRequest(value), input)
	}
	r := sharedStartRequest(key)
	r.Method = http.MethodGet
	checkSharedCaptureDenied(t, s, v, r, input)
	for _, size := range []int64{int64(len(data)), -1, 0} {
		r := httptest.NewRequest(http.MethodPost, "/api/start?sharedKey="+key, strings.NewReader(data))
		r.ContentLength = size
		checkSharedCaptureDenied(t, s, v, r, input)
	}
	r = sharedStartRequest(key)
	r.TransferEncoding = []string{"chunked"}
	checkSharedCaptureDenied(t, s, v, r, input)
	s.shared.root = ""
	checkSharedCaptureDenied(t, s, v, sharedStartRequest(key), input)
}

func TestSharedCaptureRejectsInvalidSources(t *testing.T) {
	s, v, key, data := sharedAssetFixture(t)
	input := filepath.Join(t.TempDir(), "match.slp")
	pbFile(t, input, "existing")
	if err := s.writeCaptureInput(httptest.NewRecorder(), sharedStartRequest(key), input); err == nil ||
		strings.Contains(err.Error(), input) || pbRead(t, input) != "existing" {
		t.Fatal("overwrote, removed or disclosed a previous file")
	}
	input = filepath.Join(t.TempDir(), "match.slp")
	pbFile(t, v.path("assets", key), data[:len(data)-1]+"z")
	checkSharedCaptureDenied(t, s, v, sharedStartRequest(key), input)
	pbFile(t, v.path("assets", key), data)
	if err := os.Remove(v.path("replays", key+".json")); err != nil {
		t.Fatal(err)
	}
	checkSharedCaptureDenied(t, s, v, sharedStartRequest(key), input)
	for _, bad := range []string{data[:24], "x" + data[1:], data[:15] + "x" + data[16:]} {
		key, summary := syncFixture(bad)
		pbFile(t, v.path("assets", key), bad)
		pbFile(t, v.path("replays", key+".json"), string(summary))
		checkSharedCaptureDenied(t, s, v, sharedStartRequest(key), input)
	}
}

// Run the mutation synchronously on the first cancellation check after
// creation of the destination. No sleeps or concurrent access to the fixture.
type sharedCaptureContext struct {
	context.Context
	input  string
	change func()
}

func (ctx *sharedCaptureContext) Err() error {
	if ctx.change != nil {
		if _, err := os.Stat(ctx.input); err == nil {
			change := ctx.change
			ctx.change = nil
			change()
		}
	}
	return ctx.Context.Err()
}

func TestSharedCaptureRechecksDuringCopy(t *testing.T) {
	for _, action := range []string{"cancel", "opt-out", "unlisted", "clear-and-restore", "unrelated-update"} {
		t.Run(action, func(t *testing.T) {
			s, v, key, data := sharedAssetFixture(t)
			input := filepath.Join(t.TempDir(), "match.slp")
			parent, cancel := context.WithCancel(t.Context())
			defer cancel()
			ctx := &sharedCaptureContext{Context: parent, input: input}
			ctx.change = func() {
				lock, err := tryVaultLock(v.path("library.lock"))
				if err != nil {
					t.Fatal("copy blocked the owner library")
				}
				defer lock.Close()
				switch action {
				case "cancel":
					cancel()
				case "opt-out":
					pbFile(t, v.path("replays.off"), "")
				case "unlisted":
					if err := os.Remove(v.path("replays", key+".json")); err != nil {
						t.Fatal(err)
					}
				case "clear-and-restore":
					pbFile(t, v.path(replayClearMarker), randomID())
				case "unrelated-update":
					pbFile(t, v.path("catalog.rev"), randomID())
				}
			}
			r := sharedStartRequest(key).WithContext(ctx)
			if action == "unrelated-update" {
				if err := s.writeCaptureInput(httptest.NewRecorder(), r, input); err != nil || pbRead(t, input) != data {
					t.Fatal("an unrelated catalog update invalidated the replay")
				}
			} else {
				checkSharedCaptureDenied(t, s, v, r, input)
			}
			if ctx.change != nil {
				t.Fatal("copy did not reach the mutation point")
			}
		})
	}
}
