import assert from 'node:assert/strict';
import { test } from 'node:test';
import { A, rows, TWO_PROJECTS } from './helpers.mjs';

const perDay = `select day::text, reached, completed from daily_people where project_id = '${A}' and (reached, completed) <> (0, 0) order by day`;
const add = (days, completed = '{}') => `
  insert into person_days as d (project_id, end_user_id, active, reached, completed)
  select project_id, id, '${days}', '${days}', '${completed}' from end_users where project_id = '${A}'
  on conflict (project_id, end_user_id) do update set reached = d.reached + excluded.reached, completed = d.completed + excluded.completed;`;
const another = `insert into end_users (project_id, external_id) values ('${A}', 'another');`;

test('people per day follow every change of the days of a person', () => {
  const start = [
    { day: '2026-12-01', reached: 1, completed: 0 },
    { day: '2026-12-02', reached: 1, completed: 1 },
  ];
  assert.deepEqual(rows(perDay, TWO_PROJECTS), start);
  // One person is new, the other has some of these days already.
  assert.deepEqual(rows(perDay, `${TWO_PROJECTS} ${another} ${add('{[2026-12-02,2026-12-04)}', '{[2026-12-02,2026-12-03)}')}`), [
    { day: '2026-12-01', reached: 1, completed: 0 },
    { day: '2026-12-02', reached: 2, completed: 2 },
    { day: '2026-12-03', reached: 2, completed: 0 },
  ]);
  assert.deepEqual(rows(perDay, `${TWO_PROJECTS} ${another} ${add('{[2026-12-02,2026-12-04)}')} delete from end_users where external_id = 'person';`), [
    { day: '2026-12-02', reached: 1, completed: 0 },
    { day: '2026-12-03', reached: 1, completed: 0 },
  ]);
});

test('every project has its place in the summaries', () => {
  assert.deepEqual(rows('select id from projects p where not exists (select from summaries s where s.project_id = p.id)', TWO_PROJECTS), []);
});
