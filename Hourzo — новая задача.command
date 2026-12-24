#!/bin/zsh
# Run from Finder without changing the working directory or login items.
set -eu
cd -- "${0:A:h}"
exec /usr/bin/swift scripts/hourzo-capture.swift "$@"
