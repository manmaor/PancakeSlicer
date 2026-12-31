package main

import (
	"encoding/json"
	"errors"
	"net/http"
	"os"
	"path/filepath"
	"regexp"
	"strings"
	"sync"
	"time"
)

type stockSpool struct {
	ID        string   `json:"id"`
	Name      string   `json:"name"`
	Material  string   `json:"material"`
	Colour    string   `json:"colour"`
	Filament  string   `json:"filament"`
	Brand     string   `json:"brand,omitempty"`
	Remaining *float64 `json:"remaining,omitempty"`
}

type spoolDoc struct {
	Updated time.Time    `json:"updated"`
	Source  string       `json:"source,omitempty"`
	Spools  []stockSpool `json:"spools"`
}

type spoolStore struct {
	mu   sync.Mutex
	path string
}

const maxSpools = 2000

var spoolColour = regexp.MustCompile(`^#?[0-9A-Fa-f]{6}([0-9A-Fa-f]{2})?$`)

func newSpoolStore(dir string) *spoolStore {
	return &spoolStore{path: filepath.Join(dir, "spools.json")}
}

func (st *spoolStore) read() (spoolDoc, error) {
	doc := spoolDoc{Spools: []stockSpool{}}
	b, err := os.ReadFile(st.path)
	if errors.Is(err, os.ErrNotExist) {
		return doc, nil
	}
	if err != nil {
		return doc, err
	}
	if err := json.Unmarshal(b, &doc); err != nil {
		return spoolDoc{Spools: []stockSpool{}}, err
	}
	if doc.Spools == nil {
		doc.Spools = []stockSpool{}
	}
	return doc, nil
}

func cleanSpools(in []stockSpool) ([]stockSpool, string) {
	if len(in) > maxSpools {
		return nil, "too many spools"
	}
	seen := map[string]bool{}
	out := make([]stockSpool, 0, len(in))
	for _, sp := range in {
		sp.ID, sp.Name, sp.Material, sp.Filament, sp.Brand = strings.TrimSpace(sp.ID), strings.TrimSpace(sp.Name), strings.TrimSpace(sp.Material), strings.TrimSpace(sp.Filament), strings.TrimSpace(sp.Brand)
		if sp.ID == "" || seen[sp.ID] {
			return nil, "every spool needs its own id"
		}
		if !spoolColour.MatchString(sp.Colour) {
			return nil, "spool " + sp.ID + " needs a #RRGGBB colour"
		}
		seen[sp.ID] = true
		sp.Colour = "#" + strings.ToUpper(strings.TrimPrefix(sp.Colour, "#")[:6])
		out = append(out, sp)
	}
	return out, ""
}

func (s *Server) spoolRoutes(mux router) {
	mux.HandleFunc("GET /api/spools", func(w http.ResponseWriter, r *http.Request) {
		s.spools.mu.Lock()
		doc, err := s.spools.read()
		s.spools.mu.Unlock()
		if err != nil {
			fail(w, 500, "spools_unreadable", err.Error())
			return
		}
		writeJSON(w, 200, doc)
	})
	mux.HandleFunc("PUT /api/spools", func(w http.ResponseWriter, r *http.Request) {
		var body spoolDoc
		if err := json.NewDecoder(http.MaxBytesReader(w, r.Body, 2<<20)).Decode(&body); err != nil {
			fail(w, 400, "spools_body")
			return
		}
		list, problem := cleanSpools(body.Spools)
		if problem != "" {
			fail(w, 400, "spools_invalid", problem)
			return
		}
		doc := spoolDoc{Updated: time.Now().UTC(), Source: strings.TrimSpace(body.Source), Spools: list}
		b, err := json.MarshalIndent(doc, "", " ")
		if err == nil {
			s.spools.mu.Lock()
			if err = os.MkdirAll(filepath.Dir(s.spools.path), 0o755); err == nil {
				err = writeFileAtomic(s.spools.path, b)
			}
			s.spools.mu.Unlock()
		}
		if err != nil {
			fail(w, 500, "spools_not_saved", err.Error())
			return
		}
		writeJSON(w, 200, doc)
	})
}
