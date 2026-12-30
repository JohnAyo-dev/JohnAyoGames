#!/usr/bin/env bash
# Runs the drawing-stage tests against a throwaway Postgres database.
set -euo pipefail
DB=${DB:-jags_game03_test}
cd "$(dirname "$0")"
psql -X -q -v ON_ERROR_STOP=1 -d postgres -c "drop database if exists $DB" -c "create database $DB"
psql -X -v ON_ERROR_STOP=1 -d "$DB" -f stub_platform.sql
psql -X -v ON_ERROR_STOP=1 -d "$DB" -f draw_tests.sql
