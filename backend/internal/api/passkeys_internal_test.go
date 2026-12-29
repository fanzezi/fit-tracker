package api

import (
	"encoding/hex"
	"testing"

	"github.com/google/uuid"
)

// Passkeys made on the .NET version hold the user's id in .NET's byte order. Changing this locks those people out.
func TestUserHandleKeepsTheOldByteOrder(t *testing.T) {
	got := hex.EncodeToString(userHandle(uuid.MustParse("00112233-4455-6677-8899-aabbccddeeff")))
	if want := "33221100554477668899aabbccddeeff"; got != want {
		t.Errorf("got %s, want %s", got, want)
	}
}
