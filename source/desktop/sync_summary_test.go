package main

import (
	"encoding/json"
	"net/http/httptest"
	"strings"
	"testing"
)

func TestSharedImportHistory(t *testing.T) {
	root := t.TempDir()
	a, b := newVaultServer(root), newVaultServer(root)
	call := func(s *server, q, body string, want int) []importRecord {
		t.Helper()
		r := httptest.NewRequest("POST", "http://"+s.host+"/api/sync/summary"+q, strings.NewReader(body))
		r.Header.Set("X-Studio-Session", s.secret)
		res := httptest.NewRecorder()
		s.ServeHTTP(res, r)
		if res.Code != want || strings.Contains(res.Body.String(), "private-name") {
			t.Fatal(res.Code, res.Body.String())
		}
		var rows []importRecord
		if want == 200 && json.Unmarshal(res.Body.Bytes(), &rows) != nil {
			t.Fatal("invalid response")
		}
		return rows
	}
	row := `{"source":"Files","total":4,"saved":1,"repaired":1,"missing":1,"duplicate":1,"file":"private-name.slp"}`
	for range 15 {
		call(a, "?generation=initial", row, 200)
	}
	if rows := call(b, "", "", 200); len(rows) != 12 || rows[0].Saved != 1 || rows[0].Repaired != 1 || rows[0].When <= 0 {
		t.Fatal(rows)
	}
	call(a, "?generation=initial", `{"source":"Test","total":1}`, 400)
	replayRequest(t, b, "clear", nil)
	call(a, "?generation=initial", row, 409)
	if len(call(a, "", "", 200)) != 0 {
		t.Fatal("history survived library reset")
	}
}
