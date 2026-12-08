package tests

// Experimental features super admins turn on or off for the whole
// instance (experimental.go): /api/me names those on to everyone, the
// settings list them all with who turned each on and when, and each
// change, but none that changes nothing, is one of the instance's events.

import (
	"database/sql"
	"encoding/json"
	"net/http"
	"slices"
	"testing"
	"time"
)

type featureRow struct {
	ID          string     `json:"id"`
	Name        string     `json:"name"`
	Description string     `json:"description"`
	Enabled     bool       `json:"enabled"`
	EnabledBy   string     `json:"enabledBy"`
	EnabledAt   *time.Time `json:"enabledAt"`
}

// Starts the test with every experimental feature off on its database,
// which no other test uses meanwhile, and leaves it so.
func featuresOff(t *testing.T) *sql.DB {
	t.Helper()
	db := secretsDB(t)
	if _, err := db.Exec("DELETE FROM instance_features"); err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { db.Exec("DELETE FROM instance_features") })
	return db
}

// The features /api/me names as on, which it always names, [] for none.
func featuresOn(a *app) []string {
	a.t.Helper()
	var me map[string]json.RawMessage
	a.call("GET", "/api/me", nil, http.StatusOK, &me)
	raw, ok := me["features"]
	if !ok || string(raw) == "null" {
		a.t.Fatalf("/api/me names no features: %v", me)
	}
	var ids []string
	if err := json.Unmarshal(raw, &ids); err != nil {
		a.t.Fatal(err)
	}
	return ids
}

// Whether two features read the same, when they were turned on too.
func sameFeature(f, g featureRow) bool {
	at, gat := f.EnabledAt, g.EnabledAt
	f.EnabledAt, g.EnabledAt = nil, nil
	return f == g && (at == nil) == (gat == nil) && (at == nil || at.Equal(*gat))
}

func featureOf(t *testing.T, fs []featureRow, id string) featureRow {
	t.Helper()
	i := slices.IndexFunc(fs, func(f featureRow) bool { return f.ID == id })
	if i < 0 {
		t.Fatalf("no feature %s in %+v", id, fs)
	}
	return fs[i]
}

// The instance's events about experimental features after the one with
// the id, each its kind, who and what.
func featureEvents(t *testing.T, db *sql.DB, after int64) [][3]string {
	t.Helper()
	rows, err := db.Query(`SELECT e.kind, COALESCE(u.name, ''), e.detail FROM instance_events e LEFT JOIN users u ON u.id = e.user_id
		WHERE e.id > ? AND e.kind LIKE 'feature.%' ORDER BY e.id`, after)
	if err != nil {
		t.Fatal(err)
	}
	defer rows.Close()
	var out [][3]string
	for rows.Next() {
		var e [3]string
		if err := rows.Scan(&e[0], &e[1], &e[2]); err != nil {
			t.Fatal(err)
		}
		out = append(out, e)
	}
	return out
}

func lastInstanceEvent(t *testing.T, db *sql.DB) int64 {
	t.Helper()
	var id int64
	if err := db.QueryRow("SELECT COALESCE(MAX(id), 0) FROM instance_events").Scan(&id); err != nil {
		t.Fatal(err)
	}
	return id
}

// A super admin turns a feature on, which /api/me then names to everyone,
// and off again; nobody else may see or change them.
func TestExperimentalFeatures(t *testing.T) {
	parallel(t)
	a, prov := usersApp(t)
	db := featuresOff(t)
	usersSignIn(a, prov, usersAda)
	ada := *a
	bobby := usersNewPerson("Bob")
	usersAdd(a, bobby.email)
	usersSignIn(a, prov, bobby)
	bob := *a
	since := lastInstanceEvent(t, db)
	// A feature that graduated or was dropped since it was turned on.
	if _, err := db.Exec("INSERT INTO instance_features (feature) VALUES ('graduated')"); err != nil {
		t.Fatal(err)
	}

	for _, who := range []*app{&ada, &bob} {
		if on := featuresOn(who); len(on) != 0 {
			t.Errorf("before any is turned on, /api/me names %v", on)
		}
	}
	var fs []featureRow
	ada.call("GET", "/api/instance/features", nil, http.StatusOK, &fs)
	if len(fs) == 0 || fs[0].ID != "factory" || slices.ContainsFunc(fs, func(f featureRow) bool { return f.ID == "graduated" }) {
		t.Fatalf("the features: %+v", fs)
	}
	if f := fs[0]; f.Name != "Task boards as a factory" || f.Description == "" || f.Enabled || f.EnabledBy != "" || f.EnabledAt != nil {
		t.Errorf("the factory, off: %+v", f)
	}

	// Only a super admin sees and turns them.
	bob.refused("GET", "/api/instance/features", nil, http.StatusForbidden, "only an admin")
	bob.refused("PUT", "/api/instance/features/factory", map[string]any{"enabled": true}, http.StatusForbidden, "only an admin")
	ada.refused("PUT", "/api/instance/features/nonesuch", map[string]any{"enabled": true}, http.StatusNotFound, "no such experimental feature")
	ada.refused("PUT", "/api/instance/features/graduated", map[string]any{"enabled": true}, http.StatusNotFound, "no such experimental feature")
	ada.refused("PUT", "/api/instance/features/factory", map[string]any{}, http.StatusBadRequest, "enabled")
	if on := featuresOn(&bob); len(on) != 0 {
		t.Errorf("after the refusals, /api/me names %v", on)
	}

	before := time.Now().Add(-time.Minute)
	var f featureRow
	ada.call("PUT", "/api/instance/features/factory", map[string]any{"enabled": true}, http.StatusOK, &f)
	if !f.Enabled || f.EnabledBy != "Ada Lovelace" || f.EnabledAt == nil || f.EnabledAt.Before(before) || f.EnabledAt.After(time.Now().Add(time.Minute)) {
		t.Errorf("the factory, turned on: %+v", f)
	}
	for _, who := range []*app{&ada, &bob} {
		if on := featuresOn(who); !slices.Equal(on, []string{"factory"}) {
			t.Errorf("once it is on, /api/me names %v", on)
		}
	}
	ada.call("GET", "/api/instance/features", nil, http.StatusOK, &fs)
	if g := featureOf(t, fs, "factory"); !sameFeature(g, f) {
		t.Errorf("the factory listed %+v, turned on %+v", g, f)
	}

	// Turning it on again changes nothing, not when or by whom.
	var again featureRow
	ada.call("PUT", "/api/instance/features/factory", map[string]any{"enabled": true}, http.StatusOK, &again)
	if !sameFeature(again, f) {
		t.Errorf("turned on again: %+v, was %+v", again, f)
	}

	ada.call("PUT", "/api/instance/features/factory", map[string]any{"enabled": false}, http.StatusOK, &f)
	if f.Enabled || f.EnabledBy != "" || f.EnabledAt != nil {
		t.Errorf("the factory, turned off: %+v", f)
	}
	for _, who := range []*app{&ada, &bob} {
		if on := featuresOn(who); len(on) != 0 {
			t.Errorf("once it is off, /api/me names %v", on)
		}
	}
	ada.call("PUT", "/api/instance/features/factory", map[string]any{"enabled": false}, http.StatusOK, &f)
	if f.Enabled {
		t.Errorf("turned off again: %+v", f)
	}

	want := [][3]string{
		{"feature.enabled", "Ada Lovelace", "turned on the experimental feature Task boards as a factory (factory)"},
		{"feature.disabled", "Ada Lovelace", "turned off the experimental feature Task boards as a factory (factory)"},
	}
	if got := featureEvents(t, db, since); !slices.Equal(got, want) {
		t.Errorf("the instance's events: %q, want %q", got, want)
	}
}

// Without sign-in everyone is a super admin, who turns features on, by
// nobody.
func TestExperimentalFeaturesWithoutSignIn(t *testing.T) {
	parallel(t)
	a := newApp(t)
	db := featuresOff(t)
	since := lastInstanceEvent(t, db)
	if on := featuresOn(a); len(on) != 0 {
		t.Errorf("before any is turned on, /api/me names %v", on)
	}
	var f featureRow
	a.call("PUT", "/api/instance/features/factory", map[string]any{"enabled": true}, http.StatusOK, &f)
	if !f.Enabled || f.EnabledBy != "" || f.EnabledAt == nil {
		t.Errorf("the factory, turned on by nobody: %+v", f)
	}
	if on := featuresOn(a); !slices.Equal(on, []string{"factory"}) {
		t.Errorf("once it is on, /api/me names %v", on)
	}
	var fs []featureRow
	a.call("GET", "/api/instance/features", nil, http.StatusOK, &fs)
	if g := featureOf(t, fs, "factory"); !sameFeature(g, f) {
		t.Errorf("the factory listed %+v, turned on %+v", g, f)
	}
	want := [][3]string{{"feature.enabled", "", "turned on the experimental feature Task boards as a factory (factory)"}}
	if got := featureEvents(t, db, since); !slices.Equal(got, want) {
		t.Errorf("the instance's events: %q, want %q", got, want)
	}
}
