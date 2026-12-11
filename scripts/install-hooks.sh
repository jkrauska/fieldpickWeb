#!/bin/sh
# Installs the privacy guard as a git pre-commit hook.
set -e
hook="$(git rev-parse --git-path hooks)/pre-commit"
printf '#!/bin/sh\nexec node scripts/privacy-guard.mjs --staged\n' > "$hook"
chmod +x "$hook"
echo "installed $hook"
