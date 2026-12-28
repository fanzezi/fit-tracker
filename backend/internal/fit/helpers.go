package fit

import (
	"cmp"
	"slices"
	"strings"
	"unicode/utf16"
)

// Length counts a text's characters like the browser does ("🏃" is 2), so the limits match the forms.
func Length(s string) int {
	n := 0
	for _, r := range s {
		n += max(1, utf16.RuneLen(r))
	}
	return n
}

// Shorten cuts a text to at most n characters (see Length).
func Shorten(s string, n int) string {
	for i, r := range s {
		if n -= max(1, utf16.RuneLen(r)); n < 0 {
			return s[:i]
		}
	}
	return s
}

// ExerciseKey is how exercises are matched: by name, ignoring case and spaces at the ends.
func ExerciseKey(name string) string { return strings.ToLower(strings.TrimSpace(name)) }

// compareNames sorts names, ignoring case.
func compareNames(a, b string) int { return cmp.Compare(strings.ToUpper(a), strings.ToUpper(b)) }

type group[K comparable, V any] struct {
	key   K
	items []V
}

// groupBy splits items by key. Groups come in the order their key first appears.
func groupBy[K comparable, V any](items []V, key func(V) K) []group[K, V] {
	var groups []group[K, V]
	index := map[K]int{}
	for _, item := range items {
		k := key(item)
		i, ok := index[k]
		if !ok {
			i = len(groups)
			index[k] = i
			groups = append(groups, group[K, V]{key: k})
		}
		groups[i].items = append(groups[i].items, item)
	}
	return groups
}

func filter[V any](items []V, keep func(V) bool) []V {
	kept := make([]V, 0, len(items))
	for _, item := range items {
		if keep(item) {
			kept = append(kept, item)
		}
	}
	return kept
}

func sum[V any](items []V, amount func(V) Num) Num {
	var total Num
	for _, item := range items {
		total = total.Add(amount(item))
	}
	return total
}

func count[V any](items []V, matches func(V) bool) int {
	n := 0
	for _, item := range items {
		if matches(item) {
			n++
		}
	}
	return n
}

// uniqueDays returns the different days, in order.
func uniqueDays(days []Date) []Date {
	sorted := slices.Clone(days)
	slices.Sort(sorted)
	return slices.Compact(sorted)
}

func datesOf(workouts []*Workout) []Date {
	days := make([]Date, len(workouts))
	for i, w := range workouts {
		days[i] = w.Date
	}
	return days
}

// oldestFirst orders by day, then by when they were logged.
func oldestFirst(a, b *Workout) int {
	return cmp.Or(cmp.Compare(a.Date, b.Date), a.CreatedAt.Compare(b.CreatedAt))
}

// finishedInOrder returns the finished workouts, oldest first.
func finishedInOrder(workouts []*Workout) []*Workout {
	finished := filter(workouts, func(w *Workout) bool { return !w.InProgress })
	slices.SortStableFunc(finished, oldestFirst)
	return finished
}

// last returns at most the n last items.
func last[V any](items []V, n int) []V { return items[max(0, len(items)-n):] }
