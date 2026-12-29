#!/bin/sh
# Double-click this on a Mac. It does the same as ohm.sh. Through sh, so that macOS, which
# checks each downloaded file that is run, only has to be told about this one.
exec /bin/sh "$(dirname "$0")/ohm.sh" "$@"
