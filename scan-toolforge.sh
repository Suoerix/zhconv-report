#!/bin/bash
if (( $# < 1 ))
then
	echo 'Usage: bash scan-toolforge.sh'
	exit 1
fi
path="/public/dumps/public/zhwiki/latest"
node dist/main.js "$path/zhwiki-latest-pages-articles.xml.bz2" "$1"
