// SPDX-License-Identifier: Apache-2.0
import { createServer } from 'node:http';
import { randomBytes, randomInt, randomUUID } from 'node:crypto';
import { WebSocket, WebSocketServer } from 'ws';

const PORT = Number(process.env.PORT ?? 8787);
const HOST = '0.0.0.0';
const MAX_SPEAKERS = 8;
const MAX_MESSAGE_BYTES = 32 * 1024;
const MAX_TRACK_BYTES = 40 * 1024 * 1024;
const MAX_ROOM_BYTES = 140 * 1024 * 1024;
const ROOM_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const PUBLIC_URL = (process.env.PUBLIC_URL ?? 'https://sync-in-it.onrender.com').replace(/\/+$/, '');
const ALLOWED_ORIGINS = new Set((process.env.ALLOWED_ORIGINS ?? '')
  .split(',').map((value) => value.trim()).filter(Boolean));
const rooms = new Map();
const clients = new Map();
const audioObjects = new Map();
const joinAttempts = new Map();
const chatAttempts = new Map();

function allowedOrigin(origin) {
  if (ALLOWED_ORIGINS.size > 0) return ALLOWED_ORIGINS.has(origin ?? '');
  if (process.env.NODE_ENV === 'production') return false;
  try {
    const host = new URL(origin ?? '').hostname;
    return host === 'localhost' || host === '127.0.0.1' ||
      /^10\./.test(host) || /^192\.168\./.test(host) ||
      /^172\.(1[6-9]|2\d|3[01])\./.test(host);
  } catch { return false; }
}

function corsHeaders(origin) {
  const permitted = allowedOrigin(origin);
  return {
