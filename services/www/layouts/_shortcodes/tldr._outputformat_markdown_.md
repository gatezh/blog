{{- /* Markdown mirror: each group's rules as linked numbered lists. One line per
       emitted string (see the cfimage variant). */ -}}
{{- range partialCached "rule-groups.html" .Page .Page.Path }}
	{{- if .items }}{{ printf "\n**%s**\n\n" .title }}{{ end }}
	{{- range .items }}{{ printf "%s. [%s](#%s)\n" .num .text .id }}{{ end }}
{{- end -}}
