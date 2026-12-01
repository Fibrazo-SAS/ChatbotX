#!/usr/bin/env bash
set -eu

# Restore — después de un deploy FALLIDO: saca el maintenance y levanta las
# apps (patrón deploy-v3: UNA sesión SSH).
#
# Es el respaldo a nivel workflow (cubre el caso donde el runner muere a mitad
# de deploy). Idempotente: si el build falló, quedan las imágenes viejas y
# `up` las levanta tal cual estaban.
#
# Expected environment variables (provided by the workflow):
#   SSH_USER, SSH_CONFIG, TELEPORT_SSH_HOST, WORKSPACE, COMPOSE_FILES

: "${SSH_USER:?SSH_USER is required}"
: "${SSH_CONFIG:?SSH_CONFIG is required}"
: "${TELEPORT_SSH_HOST:?TELEPORT_SSH_HOST is required}"
: "${WORKSPACE:?WORKSPACE is required}"

echo "Restoring apps after failed deploy on ${TELEPORT_SSH_HOST}"

ssh -F "${SSH_CONFIG}" -o BatchMode=yes "${SSH_USER}@${TELEPORT_SSH_HOST}" "
  set -eu
  export TERM=xterm;

  printf \"Changing to web directory '%s'\n\" ${WORKSPACE};
  cd ${WORKSPACE} || exit 1;

  echo 'Removing maintenance mode';
  rm -f ${WORKSPACE}/.maintenance;

  # Apps up con las imágenes que haya (si el build falló, quedan las viejas).
  echo 'Starting app containers';
  docker compose ${COMPOSE_FILES} up -d --no-deps builder worker realtime javascript-executor caddy || true;
"

echo "Restore completed on ${TELEPORT_SSH_HOST}"
