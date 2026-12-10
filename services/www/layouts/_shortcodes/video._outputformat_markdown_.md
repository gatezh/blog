{{- /* Markdown mirror of the video shortcode: the poster as an image, then a link
       to the clip itself, since Markdown has no video. Canonical asset URLs, no
       Cloudflare prefix (see the cfimage variant).

       One line per emitted string: a tab gotmplfmt adds inside a block would land
       in this plain-text output and make the line an indented code block. */ -}}
{{- $label := .Get "label" | default "" -}}
{{- with .Page.Resources.GetMatch (.Get "poster") }}{{ printf "\n![%s](%s)\n" $label .RelPermalink }}{{ end -}}
{{- with .Page.Resources.GetMatch (.Get "src") }}{{ printf "\n[Watch the clip](%s)\n" .RelPermalink }}{{ end -}}
{{- with .Get "caption" }}{{ printf "\n*%s*\n" . }}{{ end -}}
