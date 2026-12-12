{{- /* Markdown mirror of the guess shortcode: the code with its results, then
       the note, as written, with a blank line between them. The greedy match finds the closing fence. */ -}}
{{- printf "\n%s\n" (replaceRE "(?s)^(.*\n```)\n(\\S)" "$1\n\n$2" (strings.TrimSpace .Inner)) -}}
