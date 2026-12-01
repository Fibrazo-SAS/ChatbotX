#!/usr/bin/env bash
set -eu

# Habilita maintenance mode en el server de ChatbotX vía Teleport.
#
# Expected environment variables (provided by the workflow):
#   SSH_USER, SSH_CONFIG, TELEPORT_SSH_HOST, WORKSPACE

: "${SSH_USER:?SSH_USER is required}"
: "${SSH_CONFIG:?SSH_CONFIG is required}"
: "${TELEPORT_SSH_HOST:?TELEPORT_SSH_HOST is required}"
: "${WORKSPACE:?WORKSPACE is required}"

echo "Enabling maintenance mode on ${TELEPORT_SSH_HOST}"

ssh -F "${SSH_CONFIG}" -o BatchMode=yes "${SSH_USER}@${TELEPORT_SSH_HOST}" "
  set -eu
  export TERM=xterm;
  touch ${WORKSPACE}/.maintenance;
"

echo "Maintenance mode enabled on ${TELEPORT_SSH_HOST}"
