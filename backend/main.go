// FitTrack's backend: a web API on top of PostgreSQL.
//
//	go run . -dev    development on this computer: port 5080, the local database and the test login
package main

import (
	"context"
	"flag"
	"log/slog"
	"net/http"
	"os"
	"os/signal"
	"syscall"
	"time"

	"github.com/fanzezi/fit-tracker/backend/internal/api"
	"github.com/fanzezi/fit-tracker/backend/internal/config"
	"github.com/fanzezi/fit-tracker/backend/internal/store"
	"github.com/fanzezi/fit-tracker/backend/programs"
)

func main() {
	development := flag.Bool("dev", false, "development on this computer: local database, and a test login without a passkey")
	flag.Parse()
	if err := run(*development); err != nil {
		slog.Error("FitTrack stopped", "error", err)
		os.Exit(1)
	}
}

func run(development bool) error {
	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()

	settings, err := config.Load(development)
	if err != nil {
		return err
	}
	db, closeDB, err := store.Open(ctx, settings.DatabaseURL)
	if err != nil {
		return err
	}
	defer closeDB()

	// A problem with the built-in programs must not stop the app: they are simply added on a later start.
	if err := programs.AddBuiltIn(ctx, db); err != nil {
		slog.Error("could not add the built-in programs", "error", err)
	}

	handler, err := api.New(db, settings.API)
	if err != nil {
		return err
	}
	server := &http.Server{
		Addr:              settings.Address,
		Handler:           handler,
		ReadHeaderTimeout: 10 * time.Second,
		ReadTimeout:       time.Minute,
		WriteTimeout:      time.Minute,
		IdleTimeout:       2 * time.Minute,
	}

	failed := make(chan error, 1)
	go func() { failed <- server.ListenAndServe() }()
	slog.Info("FitTrack is running", "address", settings.Address, "development", development)

	select {
	case err := <-failed:
		return err
	case <-ctx.Done():
	}
	// Finish what is being answered, then stop.
	waiting, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()
	return server.Shutdown(waiting)
}
