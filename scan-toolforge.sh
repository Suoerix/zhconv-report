#!/bin/bash
path="/public/dumps/public/zhwiki/latest"

# Check if split dump files exist
splits=$(ls "$path"/zhwiki-latest-pages-articles[0-9]*.bz2 2>/dev/null | wc -l)

if (( splits > 1 )); then
	echo "Found $splits split dump files, using parallel mode"
	node dist/main.js --parallel "$path" "$1"
else
	echo "Using single-file mode"
	node dist/main.js "$path/zhwiki-latest-pages-articles.xml.bz2" "$1"
fi
