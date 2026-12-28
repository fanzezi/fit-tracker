package fit

import (
	"errors"
	"math/big"
	"strconv"
	"strings"

	"github.com/jackc/pgx/v5/pgtype"
	"github.com/shopspring/decimal"
)

// Num is an exact decimal number (weights, distances, minutes). A float64 can't hold 0.1 exactly, so
// totals would drift; Num keeps every digit, up to 28 of them.
//
// The zero value is 0. Compare with Cmp, Less or Equal, never with ==.
type Num struct{ d decimal.Decimal }

const maxDecimals = 28

// maxNum is the largest whole number a Num can hold (96 bits).
var maxNum = new(big.Int).Sub(new(big.Int).Lsh(big.NewInt(1), 96), big.NewInt(1))

var errNum = errors.New("not a number we can use")

// N makes a Num from a whole number.
func N(n int) Num { return Num{decimal.NewFromInt(int64(n))} }

// Dec makes a Num from text such as "42.2". It panics on anything else, so only use it for constants.
func Dec(s string) Num {
	n, err := ParseNum(s)
	if err != nil {
		panic("fit.Dec(" + strconv.Quote(s) + "): " + err.Error())
	}
	return n
}

// ParseNum reads a number like 72.5 or 1e3. It refuses what doesn't fit instead of using
// lots of memory on something like 1e999999999.
func ParseNum(s string) (Num, error) {
	if len(s) == 0 || len(s) > 200 {
		return Num{}, errNum
	}
	if i := strings.IndexAny(s, "eE"); i >= 0 {
		if exp, err := strconv.Atoi(s[i+1:]); err != nil || exp > 100 || exp < -100 {
			return Num{}, errNum
		}
	}
	d, err := decimal.NewFromString(s)
	if err != nil {
		return Num{}, errNum
	}
	n := fitted(d)
	if n.d.Abs().BigInt().Cmp(maxNum) > 0 {
		return Num{}, errNum
	}
	return n, nil
}

// fitted rounds to as many decimals as fit in 96 bits (at most 28), halves to even.
func fitted(d decimal.Decimal) Num {
	if d.Exponent() >= -maxDecimals && d.Coefficient().BitLen() <= 96 {
		return Num{d}
	}
	for places := min(-d.Exponent(), maxDecimals); places > 0; places-- {
		if r := d.RoundBank(places); r.Coefficient().BitLen() <= 96 {
			return Num{r}
		}
	}
	return Num{d.RoundBank(0)}
}

func (n Num) Add(m Num) Num { return fitted(n.d.Add(m.d)) }
func (n Num) Mul(m Num) Num { return fitted(n.d.Mul(m.d)) }

// Div divides. Dividing by zero panics, like whole numbers do.
func (n Num) Div(m Num) Num { return fitted(n.d.DivRound(m.d, 40)) }

func (n Num) Cmp(m Num) int    { return n.d.Cmp(m.d) }
func (n Num) Equal(m Num) bool { return n.Cmp(m) == 0 }
func (n Num) Less(m Num) bool  { return n.Cmp(m) < 0 }
func (n Num) Positive() bool   { return n.d.Sign() > 0 }
func (n Num) IsZero() bool     { return n.d.Sign() == 0 }

// Ceil rounds up to a whole number.
func (n Num) Ceil() Num { return Num{n.d.Ceil()} }

// RoundEven rounds, with halves to the even neighbour (2.25 → 2.2).
func (n Num) RoundEven(places int) Num { return Num{n.d.RoundBank(int32(places))} }

// RoundHalfUp rounds the way people do by hand (2.25 → 2.3).
func (n Num) RoundHalfUp(places int) Num { return Num{n.d.Round(int32(places))} }

// HasAtMost tells whether the number has at most this many decimals.
func (n Num) HasAtMost(places int) bool { return n.d.Equal(n.d.Truncate(int32(places))) }

// String writes the number without trailing zeros.
func (n Num) String() string { return n.d.String() }

// Grouped writes a number for people, with thousand separators: 10,000.
func (n Num) Grouped() string {
	whole, fraction, _ := strings.Cut(n.String(), ".")
	for i := len(whole) - 3; i > 0; i -= 3 {
		whole = whole[:i] + "," + whole[i:]
	}
	if fraction != "" {
		return whole + "." + fraction
	}
	return whole
}

func (n Num) MarshalJSON() ([]byte, error) { return []byte(n.String()), nil }

// UnmarshalJSON accepts 72.5 and "72.5".
func (n *Num) UnmarshalJSON(b []byte) error {
	s := string(b)
	if len(s) >= 2 && s[0] == '"' {
		s = s[1 : len(s)-1]
	}
	v, err := ParseNum(s)
	if err != nil {
		return err
	}
	*n = v
	return nil
}

// ScanNumeric reads a Postgres numeric.
func (n *Num) ScanNumeric(v pgtype.Numeric) error {
	if !v.Valid || v.NaN || v.InfinityModifier != pgtype.Finite {
		return errNum
	}
	n.d = decimal.NewFromBigInt(v.Int, v.Exp)
	return nil
}

// NumericValue writes a Postgres numeric.
func (n Num) NumericValue() (pgtype.Numeric, error) {
	return pgtype.Numeric{Int: n.d.Coefficient(), Exp: n.d.Exponent(), Valid: true}, nil
}

func orZero(n *Num) Num {
	if n == nil {
		return Num{}
	}
	return *n
}

func maxOf(a, b Num) Num {
	if a.Less(b) {
		return b
	}
	return a
}

func minOf(a, b Num) Num {
	if b.Less(a) {
		return b
	}
	return a
}
