#!/usr/bin/env bash
set -eu

# Smoke tests — ChatbotX (patrón deploy-v3: UNA sesión SSH)
#
# El loop de retries corre DENTRO del server: una sola conexión SSH por job.
#
# Expected environment variables (provided by the workflow):
#   SSH_USER, SSH_CONFIG, TELEPORT_SSH_HOST, PORT (default 3123)

: "${SSH_USER:?SSH_USER is required}"
: "${SSH_CONFIG:?SSH_CONFIG is required}"
: "${TELEPORT_SSH_HOST:?TELEPORT_SSH_HOST is required}"

PORT="${PORT:-3123}"
RETRIES="${RETRIES:-18}"        # intentos (18 * 5s = 90s de espera máxima)
RETRY_DELAY="${RETRY_DELAY:-5}" # segundos entre intentos

echo "Running smoke tests on ${TELEPORT_SSH_HOST} (retries: ${RETRIES} x ${RETRY_DELAY}s)"

ssh -F "${SSH_CONFIG}" -o BatchMode=yes "${SSH_USER}@${TELEPORT_SSH_HOST}" "
  set -eu
  export TERM=xterm;
  HTTP_CODE='000';
  for i in \$(seq 1 ${RETRIES}); do
    HTTP_CODE=\$(curl -sf -o /dev/null -w '%{http_code}' http://localhost:${PORT}/api/health || echo '000');
    if [ \"\${HTTP_CODE}\" = '200' ]; then
      break;
    fi;
    echo \"  attempt \${i}/${RETRIES}: builder health HTTP \${HTTP_CODE} (waiting ${RETRY_DELAY}s...)\";
    sleep ${RETRY_DELAY};
  done;
  printf 'Builder health: HTTP %s\n' \"\${HTTP_CODE}\";
  [ \"\${HTTP_CODE}\" = '200' ] || { echo 'SMOKE FAILED' >&2; exit 1; };
"

echo "Smoke tests passed on ${TELEPORT_SSH_HOST}"
