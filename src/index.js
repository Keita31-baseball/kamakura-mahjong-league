const DEFAULT_STATE = {
  boards: [{
    id: "default",
    name: "総合ランキング",
    members: ["プレイヤー1", "プレイヤー2", "プレイヤー3", "プレイヤー4", "プレイヤー5"],
    games: [],
    settings: {
      returnPoint: 30000,
      basePoint: 25000,
      uma: [20, 10, -10, -20],
    },
  }],
  activeBoardId: "default",
};

export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    if (url.pathname === "/api/state" && request.method === "GET") {
      try {
        return json(await readState(env, request));
      } catch (error) {
        if (error instanceof UnauthorizedRoomError) {
          return json({ error: "ROOM_UNAUTHORIZED" }, 401);
        }
        return json({ error: error.message }, 500);
      }
    }

    if (url.pathname === "/api/state" && request.method === "POST") {
      if (!env.ADMIN_PASSWORD) {
        return json({ error: "ADMIN_PASSWORD_NOT_SET" }, 500);
      }

      if (!isAdmin(request, env)) {
        return json({ error: "Unauthorized" }, 401);
      }

      try {
        const nextState = sanitizeState(await request.json());
        await writeState(env, request, nextState);
        return json(nextState);
      } catch (error) {
        if (error instanceof UnauthorizedRoomError) {
          return json({ error: "ROOM_UNAUTHORIZED" }, 401);
        }
        return json({ error: error.message }, 500);
      }
    }

    return env.ASSETS.fetch(request);
  },
};

async function readState(env, request) {
  assertDatabase(env);
  await ensureSchema(env);

  const room = await getRoom(env, request);
  if (!room.authorized) {
    throw new UnauthorizedRoomError();
  }

  const row = await env.DB.prepare("SELECT value FROM app_state WHERE key = ?")
    .bind(room.key)
    .first();

  if (!row?.value) {
    await writeStateForKey(env, room.key, DEFAULT_STATE);
    return DEFAULT_STATE;
  }

  return sanitizeState(JSON.parse(row.value));
}

async function writeState(env, request, state) {
  assertDatabase(env);
  await ensureSchema(env);

  const room = await getRoom(env, request);
  if (!room.authorized) {
    throw new UnauthorizedRoomError();
  }

  await writeStateForKey(env, room.key, state);
}

async function writeStateForKey(env, key, state) {
  await env.DB.prepare(`
    INSERT INTO app_state (key, value, updated_at)
    VALUES (?, ?, datetime('now'))
    ON CONFLICT(key) DO UPDATE SET
      value = excluded.value,
      updated_at = excluded.updated_at
  `)
    .bind(key, JSON.stringify(state))
    .run();
}

async function ensureSchema(env) {
  await env.DB.prepare(`
    CREATE TABLE IF NOT EXISTS app_state (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL,
      updated_at TEXT NOT NULL
    )
  `).run();

  await env.DB.prepare(`
    CREATE TABLE IF NOT EXISTS rooms (
      name TEXT PRIMARY KEY,
      passphrase TEXT NOT NULL,
      created_at TEXT NOT NULL
    )
  `).run();
}

class UnauthorizedRoomError extends Error {}

async function getRoom(env, request) {
  const name = normalizeRoomName(request.headers.get("X-Room-Name"));
  const passphrase = String(request.headers.get("X-Room-Passphrase") || "").trim();

  if (!name || !passphrase) {
    return { authorized: false };
  }

  const row = await env.DB.prepare("SELECT passphrase FROM rooms WHERE name = ?")
    .bind(name)
    .first();

  if (!row) {
    await env.DB.prepare("INSERT INTO rooms (name, passphrase, created_at) VALUES (?, ?, datetime('now'))")
      .bind(name, passphrase)
      .run();
    return { authorized: true, key: `room:${name}` };
  }

  return { authorized: row.passphrase === passphrase, key: `room:${name}` };
}

function normalizeRoomName(value) {
  const roomName = String(value || "").trim();
  if (!roomName) return "";
  return roomName.slice(0, 80);
}

function assertDatabase(env) {
  if (!env.DB) {
    throw new Error("D1 binding DB is not configured.");
  }
}

function isAdmin(request, env) {
  const password = String(request.headers.get("X-Admin-Password") || "").trim();
  const configuredPassword = String(env.ADMIN_PASSWORD || "").trim();
  return Boolean(configuredPassword) && password === configuredPassword;
}

function sanitizeState(input) {
  const source = input && typeof input === "object" ? input : DEFAULT_STATE;
  const boards = Array.isArray(source.boards)
    ? source.boards.map(sanitizeBoard).filter(Boolean)
    : [sanitizeBoard({
      ...DEFAULT_STATE.boards[0],
      members: source.members,
      games: source.games,
      settings: source.settings,
    })];

  const safeBoards = boards.length ? boards : DEFAULT_STATE.boards;
  const activeBoardId = safeBoards.some((board) => board.id === source.activeBoardId)
    ? String(source.activeBoardId)
    : safeBoards[0].id;

  return {
    boards: safeBoards,
    activeBoardId,
  };
}

function sanitizeBoard(board) {
  if (!board || typeof board !== "object") return null;

  const games = Array.isArray(board.games) ? board.games.map(sanitizeGame).filter(Boolean) : [];
  const settings = board.settings && typeof board.settings === "object" ? board.settings : DEFAULT_STATE.boards[0].settings;
  const members = Array.isArray(board.members) ? board.members.map(String).filter(Boolean) : DEFAULT_STATE.boards[0].members;

  return {
    id: String(board.id || crypto.randomUUID()),
    name: String(board.name || "ランキング"),
    members: [...new Set([...members, ...games.flatMap((game) => game.results.map((result) => result.name))])],
    games,
    settings: {
      returnPoint: finiteNumber(settings.returnPoint, 30000),
      basePoint: finiteNumber(settings.basePoint, 25000),
      uma: Array.isArray(settings.uma) ? settings.uma.slice(0, 4).map((value) => finiteNumber(value, 0)) : DEFAULT_STATE.boards[0].settings.uma,
    },
  };
}

function sanitizeGame(game, index) {
  if (!game || typeof game !== "object" || !Array.isArray(game.results)) return null;

  return {
    id: String(game.id || crypto.randomUUID()),
    title: String(game.title || `${index + 1}半荘目`),
    createdAt: String(game.createdAt || new Date().toISOString()),
    results: game.results.slice(0, 4).map((result) => ({
      name: String(result.name || ""),
      score: finiteNumber(result.score, 0),
      rank: finiteNumber(result.rank, 0),
      point: finiteNumber(result.point, 0),
    })).filter((result) => result.name),
  };
}

function finiteNumber(value, fallback) {
  const number = Number(value);
  return Number.isFinite(number) ? number : fallback;
}

function json(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
    },
  });
}
