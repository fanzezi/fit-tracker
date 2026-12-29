// Package programs holds the built-in training programs: the .csv files in this folder.
package programs

import (
	"context"
	"embed"
	"fmt"
	"io/fs"
	"log/slog"
	"strings"

	"github.com/fanzezi/fit-tracker/backend/internal/fit"
	"github.com/fanzezi/fit-tracker/backend/internal/store"
)

//go:embed *.csv
var files embed.FS

// AddBuiltIn adds the built-in programs that aren't in the database yet. The file name is the program's
// key, so renaming a file adds it again.
func AddBuiltIn(ctx context.Context, db *store.Store) error {
	names, err := fs.Glob(files, "*.csv")
	if err != nil {
		return err
	}
	for _, name := range names {
		key := strings.ToLower(strings.TrimSuffix(name, ".csv"))
		if exists, err := db.HasBuiltInProgram(ctx, key); err != nil || exists {
			if err != nil {
				return err
			}
			continue
		}
		csv, err := files.ReadFile(name)
		if err != nil {
			return err
		}
		program, problems := fit.ParseProgram(string(csv), key)
		if program == nil {
			return fmt.Errorf("%s: %s", name, strings.Join(problems, " | "))
		}
		program.ID, program.BuiltInKey = fit.NewID(), &key
		if err := db.AddProgram(ctx, program); err != nil && !store.IsDuplicate(err) {
			return err
		}
		slog.Info("added built-in program", "name", program.Name)
	}
	return nil
}
