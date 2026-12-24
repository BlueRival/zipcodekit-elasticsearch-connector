#!/bin/sh
# Installs the packed package as a user gets it: unpacked into
# .real/node_modules/@zipcodekit/elasticsearch, with the packages it needs, zipcodekit included,
# and no development package. Nothing is built, and no script of a package runs.
#
#   sh test/real/install-package.sh <packed package, zipcodekit-elasticsearch-<version>.tgz>
#
# npm ci, with the lock file of the repository, installs exactly the versions in the lock
# file, checked against their hashes, and fails when the package.json in the package differs.
set -eu
package="${1:?the packed package}"
target=.real/node_modules/@zipcodekit/elasticsearch
mkdir -p "$target"
tar -xzf "$package" -C "$target" --strip-components=1
cp package-lock.json "$target/"
npm ci --prefix "$target" --omit=dev --ignore-scripts
printf '{ "private": true }\n' > .real/package.json
cp test/real/run.mjs .real/
