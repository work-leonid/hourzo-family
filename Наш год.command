#!/bin/zsh -l
cd "${0:A:h}" || exit 1
url=http://127.0.0.1:4327
if curl -fs "$url/api/2027" >/dev/null; then
  open "$url"
else
  (for i in {1..50}; do sleep .1; if curl -fs "$url/api/2027" >/dev/null; then open "$url"; break; fi; done) &
  exec node server.mjs
fi
