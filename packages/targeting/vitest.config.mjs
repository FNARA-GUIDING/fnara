import { defineConfig } from 'vitest/config';

// Far from UTC, so a date read in local time fails the tests: the browser and the API must agree.
process.env.TZ = 'Asia/Tokyo';

export default defineConfig({});
