import type { RequestHandler } from './$types';
import { database } from '#lib/server/db.ts';
import { response } from '#lib/server/http.ts';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
const version: string = JSON.parse(readFileSync(join(process.cwd(),'package.json'),'utf8')).version;
export const GET: RequestHandler = () => {
  database().prepare('SELECT 1').get();
  return response({ ok:true, version });
};
