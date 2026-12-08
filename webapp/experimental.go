package main

// Experimental features: parts of the app not yet everyone's, which super
// admins turn on or off for the whole instance in the settings' Experimental
// tab, in the Instance group. The features there are is a catalogue kept
// here in code (experimentalFeatures), each with an id the frontend goes by,
// a name and a sentence on what it does; which of them are on is kept in
// instance_features, a row each, above the projects, so every replica reads
// the same. A row means the feature is on, with who turned it on and when;
// turning it off deletes it. A row whose id is no longer in the catalogue,
// a feature that graduated or was dropped, is ignored, never listed.
//
// Every page learns what is on from GET /api/me's features (users.go),
// which reads it with enabledFeatures, so turning one on or off shows the
// next time a page reads who is signed in. Each change is recorded in
// instance_events. Without sign-in every request is a super admin's, as for
// every route about the instance.

import (
	"context"
	"database/sql"
	"encoding/json"
	"net/http"
	"slices"
	"time"
)

// An experimental feature of the catalogue.
type experimentalFeature struct {
	ID          string
	Name        string
	Description string
}

// Every experimental feature, in the order the settings list them and
// /api/me names those on.
var experimentalFeatures = []experimentalFeature{
	{
		ID:   "factory",
		Name: "Task boards as a factory",
		Description: "A Factory button beside Flows on every task board draws the board as an isometric factory floor: " +
			"each column a pad its records stack up on as crates, each flow a machine, each run going a glow inside its machine. " +
			"Just for fun: it changes nothing the board does.",
	},
}

// The feature of the catalogue with the id, if any.
func experimentalFeatureOf(id string) (experimentalFeature, bool) {
	i := slices.IndexFunc(experimentalFeatures, func(f experimentalFeature) bool { return f.ID == id })
	if i < 0 {
		return experimentalFeature{}, false
	}
	return experimentalFeatures[i], true
}

// The ids of the experimental features turned on in the instance, in the
// catalogue's order, none of those no longer in it; empty, never nil, when
// none is on.
func enabledFeatures(ctx context.Context, db rowsQuerier) ([]string, error) {
	on := map[string]bool{}
	err := scanAll(ctx, db, "SELECT feature FROM instance_features", func(rows *sql.Rows) error {
		var id string
		err := rows.Scan(&id)
		on[id] = true
		return err
	})
	if err != nil {
		return nil, err
	}
	ids := []string{}
	for _, f := range experimentalFeatures {
		if on[f.ID] {
			ids = append(ids, f.ID)
		}
	}
	return ids, nil
}

// An experimental feature as super admins see it: whether it is on, and
// who turned it on and when; enabledBy is "" and enabledAt null while it
// is off, and enabledBy "" too when nobody signed in turned it on.
type featureJSON struct {
	ID          string     `json:"id"`
	Name        string     `json:"name"`
	Description string     `json:"description"`
	Enabled     bool       `json:"enabled"`
	EnabledBy   string     `json:"enabledBy"`
	EnabledAt   *time.Time `json:"enabledAt"`
}

// Every feature of the catalogue, in its order, as it is now.
func listFeatures(ctx context.Context, db rowsQuerier) ([]featureJSON, error) {
	type turnedOn struct {
		by string
		at time.Time
	}
	on := map[string]turnedOn{}
	err := scanAll(ctx, db, `SELECT f.feature, COALESCE(NULLIF(u.name, ''), u.email, ''), f.enabled_at
		FROM instance_features f LEFT JOIN users u ON u.id = f.enabled_by`, func(rows *sql.Rows) error {
		var id string
		var t turnedOn
		err := rows.Scan(&id, &t.by, &t.at)
		on[id] = t
		return err
	})
	if err != nil {
		return nil, err
	}
	out := make([]featureJSON, len(experimentalFeatures))
	for i, f := range experimentalFeatures {
		out[i] = featureJSON{ID: f.ID, Name: f.Name, Description: f.Description}
		if t, ok := on[f.ID]; ok {
			at := t.at
			out[i].Enabled, out[i].EnabledBy, out[i].EnabledAt = true, t.by, &at
		}
	}
	return out, nil
}

// Turns the feature on for whom (nil without sign-in), or off, and says
// whether that changed anything: turning on one already on keeps who
// turned it on and when, and turning off one already off does nothing.
// Two super admins doing the same at once change it once.
func turnFeature(ctx context.Context, db *sql.DB, id string, enabled bool, who *int64) (bool, error) {
	var res sql.Result
	var err error
	if enabled {
		res, err = db.ExecContext(ctx, "INSERT IGNORE INTO instance_features (feature, enabled_by) VALUES (?, ?)", id, who)
	} else {
		res, err = db.ExecContext(ctx, "DELETE FROM instance_features WHERE feature = ?", id)
	}
	if err != nil {
		return false, err
	}
	n, err := res.RowsAffected()
	return n > 0, err
}

func registerExperimentalRoutes(mux *http.ServeMux, db *sql.DB) {
	// Every experimental feature, whether it is on and who turned it on;
	// for super admins.
	mux.HandleFunc("GET /api/instance/features", func(w http.ResponseWriter, r *http.Request) {
		if refuseNonSuper(w, r) {
			return
		}
		features, err := listFeatures(r.Context(), db)
		if err != nil {
			serverError(w, err)
			return
		}
		writeJSON(w, http.StatusOK, features)
	})
	// Turns a feature on or off for the whole instance, recording the
	// change in instance_events, and answers with the feature as it is
	// now; for super admins.
	mux.HandleFunc("PUT /api/instance/features/{id}", func(w http.ResponseWriter, r *http.Request) {
		if refuseNonSuper(w, r) {
			return
		}
		f, ok := experimentalFeatureOf(r.PathValue("id"))
		if !ok {
			http.Error(w, "no such experimental feature", http.StatusNotFound)
			return
		}
		var body struct {
			Enabled *bool `json:"enabled"`
		}
		if err := json.NewDecoder(r.Body).Decode(&body); err != nil {
			http.Error(w, "invalid JSON: "+err.Error(), http.StatusBadRequest)
			return
		}
		if body.Enabled == nil {
			http.Error(w, "say whether the feature is on with enabled, true or false", http.StatusBadRequest)
			return
		}
		ctx := r.Context()
		changed, err := turnFeature(ctx, db, f.ID, *body.Enabled, requestUserID(r))
		if err != nil {
			serverError(w, err)
			return
		}
		if changed && *body.Enabled {
			instanceEvent(ctx, db, requestUserID(r), "feature.enabled", "turned on the experimental feature %s (%s)", f.Name, f.ID)
		} else if changed {
			instanceEvent(ctx, db, requestUserID(r), "feature.disabled", "turned off the experimental feature %s (%s)", f.Name, f.ID)
		}
		features, err := listFeatures(ctx, db)
		if err != nil {
			serverError(w, err)
			return
		}
		i := slices.IndexFunc(features, func(g featureJSON) bool { return g.ID == f.ID })
		writeJSON(w, http.StatusOK, features[i])
	})
}
