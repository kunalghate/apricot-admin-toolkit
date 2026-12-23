package main

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strconv"
	"testing"
)

// A list that ignores paging is read once, not 100 times. (Field lists don't page at all: fieldList.)
func TestListAllIgnoredPaging(t *testing.T) {
	for _, n := range []int{151, 100, 40} {
		calls := 0
		srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			if r.URL.Path == "/v1/oauth/token" {
				_ = json.NewEncoder(w).Encode(map[string]any{"access_token": "t", "expires_in": 3600})
				return
			}
			calls++
			data := []any{}
			for i := 1; i <= n; i++ {
				data = append(data, map[string]any{"id": i, "attributes": map[string]any{"label": "F" + strconv.Itoa(i)}})
			}
			_ = json.NewEncoder(w).Encode(map[string]any{"data": data})
		}))
		t.Setenv("APRICOT_API_BASE", srv.URL)
		c := newApricotClient("list-"+strconv.Itoa(n)+t.Name(), "id", "secret")
		got, err := c.listAll("/forms", nil)
		srv.Close()
		if err != nil {
			t.Fatal(err)
		}
		want := 1
		if n == 100 {
			want = 2 // a full page, then the same page again: nothing new
		}
		if len(got) != n || calls != want {
			t.Fatalf("%d fields: got %d in %d requests, want %d requests", n, len(got), calls, want)
		}
	}
}

// A form's fields come in one request, without paging.
func TestFieldListOneRequest(t *testing.T) {
	var queries []string
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path == "/v1/oauth/token" {
			_ = json.NewEncoder(w).Encode(map[string]any{"access_token": "t", "expires_in": 3600})
			return
		}
		queries = append(queries, r.URL.RawQuery)
		data := []any{}
		for i := 1; i <= 151; i++ {
			data = append(data, map[string]any{"id": i, "attributes": map[string]any{"label": "F" + strconv.Itoa(i), "field_type_id": 1}})
		}
		_ = json.NewEncoder(w).Encode(map[string]any{"data": data})
	}))
	defer srv.Close()
	t.Setenv("APRICOT_API_BASE", srv.URL)
	c := newApricotClient("fields-"+t.Name(), "id", "secret")
	got, err := c.fields(13)
	if err != nil {
		t.Fatal(err)
	}
	if len(got) != 151 || len(queries) != 1 || queries[0] != "" {
		t.Fatalf("%d fields in %d requests %q", len(got), len(queries), queries)
	}
}
