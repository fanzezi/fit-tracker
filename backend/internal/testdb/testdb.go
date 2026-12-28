// Package testdb tells the tests which database to use.
package testdb

import (
	"os"

	"github.com/fanzezi/fit-tracker/backend/internal/config"
)

// URL is FITTRACK_TEST_DATABASE_URL (on GitHub), or else fittrack_test in the local Docker container.
// The tests empty this database, so its name must contain "test".
func URL() (string, error) {
	if url := os.Getenv("FITTRACK_TEST_DATABASE_URL"); url != "" {
		return url, nil
	}
	return config.LocalDatabase("fittrack_test", ".")
}
