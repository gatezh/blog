{{- /* Markdown mirror: the poster, then a link to the clip. No Cloudflare
       prefix, one line per emitted string (see the cfimage variant). */ -}}
{{- $label := .Get "label" | default "" -}}
{{- with .Page.Resources.GetMatch (.Get "poster") }}{{ printf "\n![%s](%s)\n" $label .RelPermalink }}{{ end -}}
{{- with .Page.Resources.GetMatch (.Get "src") }}{{ printf "\n[Watch the clip](%s)\n" .RelPermalink }}{{ end -}}
{{- with .Get "caption" }}{{ printf "\n*%s*\n" . }}{{ end -}}
