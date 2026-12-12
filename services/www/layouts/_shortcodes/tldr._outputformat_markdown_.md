{{- /* Markdown mirror of the tldr shortcode: each group's rules as a numbered list
       of links to their headings.

       One line per emitted string: a tab gotmplfmt adds inside a block would
       land in this plain-text output and make the line an indented code block. */ -}}
{{- range partialCached "rule-groups.html" .Page .Page.Path }}
	{{- if .items }}{{ printf "\n**%s**\n\n" .title }}{{ end }}
	{{- range .items }}{{ printf "%s. [%s](#%s)\n" .num .text .id }}{{ end }}
{{- end -}}
