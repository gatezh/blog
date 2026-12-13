{{- /* Markdown mirror: the code with its results, a blank line, then the note.
       The greedy match finds the closing fence. */ -}}
{{- printf "\n%s\n" (replaceRE "(?s)^(.*\n```)\n(\\S)" "$1\n\n$2" (strings.TrimSpace .Inner)) -}}
