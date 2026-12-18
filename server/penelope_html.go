package main

// Small helpers for reading Penelope's server-made HTML pages: the form controls of an edit screen, the
// visible text of an element, and links' query values.

import (
	"regexp"
	"strconv"
	"strings"

	"golang.org/x/net/html"
)

func parseHTML(s string) *html.Node {
	n, err := html.Parse(strings.NewReader(s))
	if err != nil {
		return &html.Node{Type: html.DocumentNode}
	}
	return n
}

func attr(n *html.Node, key string) string {
	for _, a := range n.Attr {
		if a.Key == key {
			return a.Val
		}
	}
	return ""
}

func hasAttr(n *html.Node, key string) bool {
	for _, a := range n.Attr {
		if a.Key == key {
			return true
		}
	}
	return false
}

func hasClass(n *html.Node, class string) bool {
	if n.Type != html.ElementNode {
		return false
	}
	for _, c := range strings.Fields(attr(n, "class")) {
		if c == class {
			return true
		}
	}
	return false
}

// walk visits n and everything under it, in document order. Returning false skips the node's children.
func walk(n *html.Node, visit func(*html.Node) bool) {
	if !visit(n) {
		return
	}
	for c := n.FirstChild; c != nil; c = c.NextSibling {
		walk(c, visit)
	}
}

func findAll(n *html.Node, match func(*html.Node) bool) []*html.Node {
	var out []*html.Node
	walk(n, func(x *html.Node) bool {
		if match(x) {
			out = append(out, x)
		}
		return true
	})
	return out
}

func findFirst(n *html.Node, match func(*html.Node) bool) *html.Node {
	var found *html.Node
	walk(n, func(x *html.Node) bool {
		if found != nil {
			return false
		}
		if match(x) {
			found = x
			return false
		}
		return true
	})
	return found
}

var spaces = regexp.MustCompile(`\s+`)

// textOf is the visible text under n, with runs of spaces made one. Scripts and styles are skipped.
func textOf(n *html.Node) string {
	var b strings.Builder
	walk(n, func(x *html.Node) bool {
		if x.Type == html.ElementNode && (x.Data == "script" || x.Data == "style") {
			return false
		}
		if x.Type == html.TextNode {
			b.WriteString(x.Data)
			b.WriteByte(' ')
		}
		if x.Type == html.ElementNode && x.Data == "br" {
			b.WriteByte(' ')
		}
		return true
	})
	return strings.TrimSpace(spaces.ReplaceAllString(strings.ReplaceAll(b.String(), " ", " "), " "))
}

// formControls are an edit screen's inputs, as the browser would send them, plus each select's chosen
// option's text.
type formControls struct {
	values map[string]string
	// The text of each select's chosen option ("Radio List (single)").
	chosen map[string]string
	// Checkboxes that are on.
	checked map[string]bool
}

func readForm(page string) formControls {
	f := formControls{values: map[string]string{}, chosen: map[string]string{}, checked: map[string]bool{}}
	root := parseHTML(scriptless(page))
	walk(root, func(n *html.Node) bool {
		if n.Type != html.ElementNode {
			return true
		}
		name := attr(n, "name")
		switch n.Data {
		case "input":
			if name == "" {
				return true
			}
			switch strings.ToLower(attr(n, "type")) {
			case "button", "submit", "image":
			case "checkbox":
				if hasAttr(n, "checked") {
					f.checked[name] = true
					f.values[name] = attr(n, "value")
				}
			case "radio":
				if hasAttr(n, "checked") {
					f.values[name] = attr(n, "value")
				}
			default:
				f.values[name] = attr(n, "value")
			}
		case "textarea":
			if name != "" {
				f.values[name] = textOf(n)
			}
		case "select":
			if name == "" {
				return false
			}
			for _, o := range findAll(n, func(x *html.Node) bool { return x.Type == html.ElementNode && x.Data == "option" }) {
				if hasAttr(o, "selected") {
					f.values[name] = attr(o, "value")
					f.chosen[name] = textOf(o)
				}
			}
			return false
		}
		return true
	})
	return f
}

// choice is a select's chosen text, or "" when nothing real is chosen.
func (f formControls) choice(name string) string {
	c := f.chosen[name]
	if c == "-Select-" || c == "-Inherit-" {
		return ""
	}
	return c
}

var scriptBlock = regexp.MustCompile(`(?is)<script.*?</script>`)

func scriptless(s string) string { return scriptBlock.ReplaceAllString(s, "") }

// queryInt reads one number from a link such as "javascript:iframeLoadPage('/documentControl?actionType=editPart&kPartID=12&…')".
func queryInt(link, key string) int {
	re := regexp.MustCompile(`[?&]` + regexp.QuoteMeta(key) + `=(-?\d+)`)
	if m := re.FindStringSubmatch(link); m != nil {
		n, _ := strconv.Atoi(m[1])
		return n
	}
	return 0
}

// actionOf is a link's actionType.
func actionOf(link string) string {
	m := regexp.MustCompile(`actionType=([A-Za-z]+)`).FindStringSubmatch(link)
	if m == nil {
		return ""
	}
	return m[1]
}

// labeledValues reads a "title | value" table (Penelope's info boxes) into a map, label → value.
func labeledValues(n *html.Node) map[string]string {
	out := map[string]string{}
	for _, td := range findAll(n, func(x *html.Node) bool { return x.Type == html.ElementNode && x.Data == "td" && hasClass(x, "title") }) {
		label := textOf(td)
		for v := td.NextSibling; v != nil; v = v.NextSibling {
			if v.Type == html.ElementNode && v.Data == "td" {
				if _, seen := out[label]; !seen {
					out[label] = textOf(v)
				}
				break
			}
		}
	}
	return out
}
