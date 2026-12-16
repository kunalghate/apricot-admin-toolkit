package formkit

// JSON as people and models write it: objects keep their key order (messages follow the spec's order),
// numbers stay as written, and small slips (comments, trailing commas) are read anyway. The helpers
// below read values the way JavaScript does, so the checker says the same as src/formkit/compile.ts.

import (
	"bytes"
	"encoding/json"
	"fmt"
	"math"
	"regexp"
	"strconv"
	"strings"
)

// Obj is a JSON object with its keys in order.
type Obj struct {
	Keys []string
	Vals map[string]any
}

func NewObj() *Obj { return &Obj{Vals: map[string]any{}} }

// Get gives a key's value and whether the key is there (a null value is there).
func (o *Obj) Get(k string) (any, bool) {
	if o == nil {
		return nil, false
	}
	v, ok := o.Vals[k]
	return v, ok
}

// Set adds a key at the end, or changes its value where it is.
func (o *Obj) Set(k string, v any) *Obj {
	if _, ok := o.Vals[k]; !ok {
		o.Keys = append(o.Keys, k)
	}
	o.Vals[k] = v
	return o
}

func (o *Obj) MarshalJSON() ([]byte, error) {
	var b bytes.Buffer
	b.WriteByte('{')
	for i, k := range o.Keys {
		if i > 0 {
			b.WriteByte(',')
		}
		kb, _ := marshal(k)
		b.Write(kb)
		b.WriteByte(':')
		vb, err := marshal(o.Vals[k])
		if err != nil {
			return nil, err
		}
		b.Write(vb)
	}
	b.WriteByte('}')
	return b.Bytes(), nil
}

// marshal is json.Marshal without escaping <, > and & (JavaScript's JSON.stringify doesn't).
func marshal(v any) ([]byte, error) {
	var b bytes.Buffer
	e := json.NewEncoder(&b)
	e.SetEscapeHTML(false)
	if err := e.Encode(v); err != nil {
		return nil, err
	}
	return bytes.TrimRight(b.Bytes(), "\n"), nil
}

// Marshal writes JSON like JavaScript's JSON.stringify(v).
func Marshal(v any) string {
	b, err := marshal(v)
	if err != nil {
		return "null"
	}
	return string(b)
}

// MarshalIndent writes JSON like JSON.stringify(v, null, 1).
func MarshalIndent(v any) string {
	b, err := marshal(v)
	if err != nil {
		return "null"
	}
	var out bytes.Buffer
	if json.Indent(&out, b, "", " ") != nil {
		return string(b)
	}
	return out.String()
}

// Parse reads JSON text into *Obj, []any, string, json.Number, bool and nil.
func Parse(text []byte) (any, error) {
	d := json.NewDecoder(bytes.NewReader(text))
	d.UseNumber()
	v, err := parseValue(d)
	if err != nil {
		return nil, err
	}
	if _, err := d.Token(); err == nil {
		return nil, fmt.Errorf("more than one value in the file")
	}
	return v, nil
}

func parseValue(d *json.Decoder) (any, error) {
	t, err := d.Token()
	if err != nil {
		return nil, err
	}
	switch x := t.(type) {
	case json.Delim:
		switch x {
		case '{':
			o := NewObj()
			for d.More() {
				kt, err := d.Token()
				if err != nil {
					return nil, err
				}
				k, _ := kt.(string)
				v, err := parseValue(d)
				if err != nil {
					return nil, err
				}
				o.Set(k, v)
			}
			if _, err := d.Token(); err != nil {
				return nil, err
			}
			return o, nil
		case '[':
			a := []any{}
			for d.More() {
				v, err := parseValue(d)
				if err != nil {
					return nil, err
				}
				a = append(a, v)
			}
			if _, err := d.Token(); err != nil {
				return nil, err
			}
			return a, nil
		}
		return nil, fmt.Errorf("unexpected %v", x)
	default:
		return x, nil
	}
}

var (
	slips    = regexp.MustCompile(`("(?:[^"\\]|\\.)*")|//[^\n]*|/\*[\s\S]*?\*/`)
	trailing = regexp.MustCompile(`,(\s*[\]}])`)
)

// ReadLenient reads JSON, forgiving comments and trailing commas. note says when it had to.
// A JSON error says the line.
func ReadLenient(text []byte) (v any, note string, err error) {
	text = bytes.TrimPrefix(text, []byte("\uFEFF"))
	if v, err := Parse(text); err == nil {
		return v, "", nil
	} else {
		relaxed := slips.ReplaceAllStringFunc(string(text), func(m string) string {
			if strings.HasPrefix(m, `"`) {
				return m
			}
			return ""
		})
		relaxed = trailing.ReplaceAllString(relaxed, "$1")
		if v2, err2 := Parse([]byte(relaxed)); err2 == nil {
			return v2, "The file isn't strict JSON (comments or trailing commas). It was read anyway; write strict JSON next time.", nil
		}
		msg := err.Error()
		var se *json.SyntaxError
		var off int64 = -1
		if ok := asSyntax(err, &se); ok {
			off = se.Offset
		}
		if off >= 0 && int(off) <= len(text) {
			before := string(text[:off])
			line := strings.Count(before, "\n") + 1
			lines := strings.Split(string(text), "\n")
			lt := ""
			if line-1 < len(lines) {
				lt = strings.TrimSpace(lines[line-1])
				if len(lt) > 160 {
					lt = lt[:160]
				}
			}
			msg += fmt.Sprintf("\nLine %d: %s", line, lt)
		}
		return nil, "", fmt.Errorf("%s", msg)
	}
}

func asSyntax(err error, out **json.SyntaxError) bool {
	se, ok := err.(*json.SyntaxError)
	if ok {
		*out = se
	}
	return ok
}

// ── JavaScript's view of values ─────────────────────────────────────────────

func isObj(v any) (*Obj, bool) {
	o, ok := v.(*Obj)
	return o, ok && o != nil
}

func isArr(v any) ([]any, bool) {
	a, ok := v.([]any)
	return a, ok
}

// numText writes a number the way JavaScript's String(n) does for ordinary numbers.
func numText(f float64) string {
	if math.IsNaN(f) {
		return "NaN"
	}
	if math.IsInf(f, 0) {
		if f > 0 {
			return "Infinity"
		}
		return "-Infinity"
	}
	if f == math.Trunc(f) && math.Abs(f) < 1e21 {
		return strconv.FormatFloat(f, 'f', -1, 64)
	}
	return strconv.FormatFloat(f, 'g', -1, 64)
}

// jsString is String(v), trimmed, with undefined and null as "" (compile.ts str).
func str(v any) string { return strings.TrimSpace(jsString(v)) }

func jsString(v any) string {
	switch x := v.(type) {
	case nil:
		return ""
	case string:
		return x
	case json.Number:
		f, err := x.Float64()
		if err != nil {
			return x.String()
		}
		return numText(f)
	case float64:
		return numText(x)
	case int:
		return strconv.Itoa(x)
	case bool:
		return strconv.FormatBool(x)
	case []any:
		parts := make([]string, len(x))
		for i, e := range x {
			if e != nil {
				parts[i] = jsString(e)
			}
		}
		return strings.Join(parts, ",")
	case *Obj:
		return "[object Object]"
	}
	return fmt.Sprint(v)
}

// jsNumber is Number(v): NaN when it isn't a number.
func jsNumber(v any) float64 {
	switch x := v.(type) {
	case nil:
		return 0
	case bool:
		if x {
			return 1
		}
		return 0
	case json.Number:
		f, err := x.Float64()
		if err != nil {
			return math.NaN()
		}
		return f
	case float64:
		return x
	case int:
		return float64(x)
	case string:
		s := strings.TrimSpace(x)
		if s == "" {
			return 0
		}
		f, err := strconv.ParseFloat(s, 64)
		if err != nil || strings.ContainsAny(s, "_") {
			return math.NaN()
		}
		return f
	case []any:
		if len(x) == 0 {
			return 0
		}
		if len(x) == 1 {
			return jsNumber(jsString(x[0]))
		}
	}
	return math.NaN()
}

func isNumber(v any) bool {
	switch v.(type) {
	case json.Number, float64, int:
		return true
	}
	return false
}

// truthy is JavaScript's truthiness.
func truthy(v any) bool {
	switch x := v.(type) {
	case nil:
		return false
	case bool:
		return x
	case string:
		return x != ""
	case json.Number, float64, int:
		f := jsNumber(x)
		return f != 0 && !math.IsNaN(f)
	}
	return true
}

// yes reads a yes/no value; ok is false when it isn't one (compile.ts yes).
func yes(v any) (b bool, ok bool) {
	switch x := v.(type) {
	case bool:
		return x, true
	case json.Number, float64, int:
		f := jsNumber(x)
		if f == 1 {
			return true, true
		}
		if f == 0 {
			return false, true
		}
		return false, false
	case string:
		if x == "1" {
			return true, true
		}
		if x == "0" {
			return false, true
		}
		switch Loose(x) {
		case "yes", "true", "on", "y", "checked":
			return true, true
		case "no", "false", "off", "n", "unchecked", "":
			return false, true
		}
	}
	return false, false
}

var looseRe = regexp.MustCompile(`[^a-z0-9]+`)

// Loose: lowercase, with anything that isn't a letter or digit taken out ("Multi-Line" = "multi line").
func Loose(s string) string { return looseRe.ReplaceAllString(strings.ToLower(s), "") }

var digits = regexp.MustCompile(`^\d+$`)
