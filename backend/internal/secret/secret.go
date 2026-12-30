// Package secret encrypts what the database must not be able to give away, such as other services' keys.
package secret

import (
	"crypto/aes"
	"crypto/cipher"
	"encoding/base64"
	"errors"
)

// KeySize is the number of random bytes in the encryption key.
const KeySize = 32

// Box encrypts with AES-256-GCM: what it gives can't be read or changed without the key.
type Box struct{ gcm cipher.AEAD }

// New takes the encryption key as text: 32 random bytes in base64. Its errors never contain the key.
func New(key string) (*Box, error) {
	bytes, err := base64.StdEncoding.DecodeString(key)
	if err != nil || len(bytes) != KeySize {
		return nil, errors.New("must be 32 random bytes in base64")
	}
	block, err := aes.NewCipher(bytes)
	if err != nil {
		return nil, err
	}
	gcm, err := cipher.NewGCMWithRandomNonce(block)
	if err != nil {
		return nil, err
	}
	return &Box{gcm}, nil
}

// Seal encrypts a text. It only opens again for the same owner, so moving it to someone else's row is useless.
func (b *Box) Seal(text, owner string) []byte {
	return b.gcm.Seal(nil, nil, []byte(text), []byte(owner))
}

var ErrSealed = errors.New("sealed with another key or for another owner, or damaged")

func (b *Box) Open(sealed []byte, owner string) (string, error) {
	text, err := b.gcm.Open(nil, nil, sealed, []byte(owner))
	if err != nil {
		return "", ErrSealed
	}
	return string(text), nil
}
