import assert from 'node:assert/strict';
import { test } from 'node:test';
import { A, sqlRolledBack, TWO_PROJECTS } from './helpers.mjs';

const guide = `(select id from flows where project_id = '${A}')`;
const person = `(select id from end_users where project_id = '${A}')`;
const release = (number, state) => `insert into releases (project_id, number, state) values ('${A}', ${number}, '${state}');`;
const invite = `insert into invitations (project_id, email, role, token_hash, expires_at) values ('${A}', 'new@example.com', 'owner', 'again', now());`;
const language = (main) => `insert into project_languages (project_id, code, is_main) values ('${A}', 'is', ${main});`;
const key = (kind) => `insert into project_keys (project_id, kind, value) values ('${A}', '${kind}', 'another');`;
const response = `insert into survey_responses (project_id, flow_id, end_user_id) values ('${A}', ${guide}, ${person});`;
const version = (number) => `insert into content_versions (project_id, item_id, number, body, draft_revision) values ('${A}', ${guide}, ${number}, '{}', 1);`;

// `TWO_PROJECTS` holds the first of each, except the building release.
for (const [what, refused, constraint, allowed] of [
  ['one open invitation per address', invite, 'invitations_one_open_idx', `update invitations set accepted_at = now(); ${invite}`],
  ['one main language', language(true), 'project_languages_one_main_idx', language(false)],
  ['one current key per kind', key('public'), 'project_keys_one_current_idx', `${key('signing')} update project_keys set valid_until = now(); ${key('public').replace('another', 'third')}`],
  ['one building release', release(2, 'building') + release(3, 'building'), 'releases_one_building_idx', release(2, 'building') + release(3, 'queued')],
  ['one open survey response per person', response, 'survey_responses_one_open_idx', `update survey_responses set completed_at = now(); ${response}`],
  ['one version per number and item', version(1), 'content_versions_item_id_number_key', version(2)],
]) {
  test(what, () => {
    assert.throws(() => sqlRolledBack(TWO_PROJECTS + refused), new RegExp(`23505.*"${constraint}"`));
    sqlRolledBack(TWO_PROJECTS + allowed);
  });
}
