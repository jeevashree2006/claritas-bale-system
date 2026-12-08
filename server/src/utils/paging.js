import { query } from '../config/db.js';

/**
 * Reads ?page=&pageSize= (defaults 1 / 20, max 100).
 * LIMIT/OFFSET are inlined as validated integers (mysql2 prepared statements reject them as params).
 */
export function parsePaging(q = {}) {
  const page = Math.max(1, Number.parseInt(q.page, 10) || 1);
  const pageSize = Math.min(100, Math.max(1, Number.parseInt(q.pageSize, 10) || 20));
  return { page, pageSize, offset: (page - 1) * pageSize };
}

/** Picks a whitelisted ORDER BY from ?sort=field&order=asc|desc. */
export function parseSort(q = {}, allowed, fallback) {
  const column = allowed[q.sort];
  if (!column) return fallback;
  return `${column} ${String(q.order).toLowerCase() === 'asc' ? 'ASC' : 'DESC'}`;
}

/**
 * Runs a paginated SELECT.
 *   select – 'SELECT … FROM … JOIN …'   (no WHERE)
 *   where  – array of SQL conditions joined with AND
 *   params – values for the `?` placeholders in where
 * Returns { items, page, pageSize, total, totalPages }.
 */
export async function pagedQuery({ select, countFrom, where = [], params = [], orderBy, paging }) {
  const whereSql = where.length ? ` WHERE ${where.join(' AND ')}` : '';
  const [{ total }] = await query(`SELECT COUNT(*) AS total ${countFrom}${whereSql}`, params);
  const items = await query(`${select}${whereSql} ORDER BY ${orderBy} LIMIT ${paging.pageSize} OFFSET ${paging.offset}`, params);
  return {
    items,
    page: paging.page,
    pageSize: paging.pageSize,
    total,
    totalPages: Math.max(1, Math.ceil(total / paging.pageSize)),
  };
}

/** Adds a LIKE search across several columns. */
export function addSearch(where, params, search, columns) {
  const term = String(search || '').trim();
  if (!term) return;
  where.push(`(${columns.map((c) => `${c} LIKE ?`).join(' OR ')})`);
  columns.forEach(() => params.push(`%${term}%`));
}
