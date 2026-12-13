{{- /* Markdown mirror: the static figure, its caption and a link to try it.
       One line per emitted string (see the cfimage variant). */ -}}
{{- $alt := .Get "alt" | default "" -}}
{{- with .Page.Resources.GetMatch (.Get "fallback") }}{{ printf "\n![%s](%s)\n" $alt .RelPermalink }}{{ end -}}
{{- with .Get "caption" }}{{ printf "\n*%s*\n" . }}{{ end -}}
{{- printf "\n[Try it on the page](%s#try-%s)\n" .Page.Permalink (.Get "name") -}}
