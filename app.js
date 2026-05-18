const ADMIN_PASSWORD_KEY = "kamakura-mahjong-admin-password";
const ROOM_KEY = "kamakura-mahjong-room";
const ROOM_PASSPHRASE_KEY = "kamakura-mahjong-room-passphrase";

const defaultMembers = [
  "プレイヤー1",
  "プレイヤー2",
  "プレイヤー3",
  "プレイヤー4",
  "プレイヤー5",
];

const defaultSettings = {
  returnPoint: 30000,
  basePoint: 25000,
  uma: [20, 10, -10, -20],
};

const defaultBoard = {
  id: "default",
  name: "総合ランキング",
  members: [...defaultMembers],
  games: [],
  settings: { ...defaultSettings },
};

const state = {
  boards: [structuredClone(defaultBoard)],
  activeBoardId: "default",
};

let adminPassword = sessionStorage.getItem(ADMIN_PASSWORD_KEY) || "";
let roomName = localStorage.getItem(ROOM_KEY) || "default";
let roomPassphrase = sessionStorage.getItem(ROOM_PASSPHRASE_KEY) || "";
let hasRoomAccess = false;
let isAdmin = false;
let isSaving = false;

const els = {
  roomForm: document.querySelector("#roomForm"),
  roomNameInput: document.querySelector("#roomNameInput"),
  roomPassphraseInput: document.querySelector("#roomPassphraseInput"),
  roomStatus: document.querySelector("#roomStatus"),
  roomMessage: document.querySelector("#roomMessage"),
  adminForm: document.querySelector("#adminForm"),
  adminPasswordInput: document.querySelector("#adminPasswordInput"),
  adminStatus: document.querySelector("#adminStatus"),
  adminLoginButton: document.querySelector("#adminLoginButton"),
  adminLogoutButton: document.querySelector("#adminLogoutButton"),
  adminMessage: document.querySelector("#adminMessage"),
  boardSelect: document.querySelector("#boardSelect"),
  boardForm: document.querySelector("#boardForm"),
  boardNameInput: document.querySelector("#boardNameInput"),
  boardCountLabel: document.querySelector("#boardCountLabel"),
  deleteBoardButton: document.querySelector("#deleteBoardButton"),
  memberForm: document.querySelector("#memberForm"),
  memberNameInput: document.querySelector("#memberNameInput"),
  memberList: document.querySelector("#memberList"),
  memberCountLabel: document.querySelector("#memberCountLabel"),
  form: document.querySelector("#gameForm"),
  formMessage: document.querySelector("#formMessage"),
  standingsBody: document.querySelector("#standingsBody"),
  historyList: document.querySelector("#historyList"),
  gameCountLabel: document.querySelector("#gameCountLabel"),
  totalPointsLabel: document.querySelector("#totalPointsLabel"),
  exportButton: document.querySelector("#exportButton"),
  resetButton: document.querySelector("#resetButton"),
  returnPointInput: document.querySelector("#returnPointInput"),
  basePointInput: document.querySelector("#basePointInput"),
  umaInputs: [
    document.querySelector("#uma1Input"),
    document.querySelector("#uma2Input"),
    document.querySelector("#uma3Input"),
    document.querySelector("#uma4Input"),
  ],
};

function activeBoard() {
  return state.boards.find((board) => board.id === state.activeBoardId) || state.boards[0];
}

async function loadRemoteState() {
  setRoomMessage("読み込み中です。", "muted");
  try {
    const response = await fetch("/api/state", { headers: roomHeaders() });
    if (response.status === 401) {
      hasRoomAccess = false;
      setRoomMessage("ルーム名か合言葉が違います。", "danger");
      render();
      return;
    }
    if (!response.ok) {
      const body = await response.json().catch(() => ({}));
      throw new Error(body.error || "load failed");
    }
    hasRoomAccess = true;
    applyState(await response.json());
    setRoomMessage("", "danger");
  } catch (error) {
    setRoomMessage(formatLoadError(error), "danger");
  }
}

function applyState(nextState) {
  const normalized = normalizeState(nextState);
  state.boards = normalized.boards;
  state.activeBoardId = normalized.activeBoardId;
  syncSettingsInputs();
  render();
}

function normalizeState(input) {
  if (Array.isArray(input?.boards)) {
    const boards = input.boards.map(normalizeBoard).filter(Boolean);
    const activeBoardId = boards.some((board) => board.id === input.activeBoardId) ? input.activeBoardId : boards[0]?.id || "default";
    return { boards: boards.length ? boards : [structuredClone(defaultBoard)], activeBoardId };
  }

  const migratedBoard = normalizeBoard({
    ...defaultBoard,
    members: input?.members,
    games: input?.games,
    settings: input?.settings,
  });
  return { boards: [migratedBoard], activeBoardId: migratedBoard.id };
}

function normalizeBoard(board) {
  if (!board || typeof board !== "object") return null;
  const games = Array.isArray(board.games) ? board.games : [];
  const names = new Set(Array.isArray(board.members) ? board.members : defaultMembers);
  games.forEach((game) => game.results?.forEach((result) => names.add(result.name)));

  return {
    id: String(board.id || crypto.randomUUID()),
    name: String(board.name || "ランキング"),
    members: [...names].filter(Boolean),
    games,
    settings: {
      ...defaultSettings,
      ...(board.settings || {}),
      uma: Array.isArray(board.settings?.uma) ? board.settings.uma : defaultSettings.uma,
    },
  };
}

async function saveRemoteState() {
  if (!isAdmin || isSaving) return false;
  isSaving = true;
  setMessage("保存中です。", "muted");
  renderAdmin();

  try {
    const response = await fetch("/api/state", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Admin-Password": adminPassword,
        ...roomHeaders(),
      },
      body: JSON.stringify(state),
    });

    if (response.status === 401) {
      logoutAdmin();
      setMessage("管理パスワードが違います。", "danger");
      return false;
    }

    if (!response.ok) throw new Error("save failed");
    applyState(await response.json());
    setMessage("保存しました。", "muted");
    return true;
  } catch {
    setMessage("保存に失敗しました。Cloudflareの設定を確認してください。", "danger");
    return false;
  } finally {
    isSaving = false;
    renderAdmin();
  }
}

function roomHeaders() {
  return {
    "X-Room-Name": roomName,
    "X-Room-Passphrase": roomPassphrase,
  };
}

function formatLoadError(error) {
  const message = String(error && error.message ? error.message : "");
  if (message === "D1 binding DB is not configured.") return "CloudflareにDBが接続されていません。";
  if (message === "ROOM_UNAUTHORIZED") return "ルーム名か合言葉が違います。";
  if (message.includes("no such table") || message.includes("SQLITE")) return "D1の初期化に失敗しました。もう一度開いてください。";
  if (message) return "読み込みエラー: " + message;
  return "共有データを読み込めません。";
}

function setMessage(message, tone = "danger") {
  els.formMessage.textContent = message;
  els.formMessage.style.color = tone === "muted" ? "var(--muted)" : "var(--danger)";
}

function setAdminMessage(message, tone = "danger") {
  els.adminMessage.textContent = message;
  els.adminMessage.style.color = tone === "muted" ? "var(--muted)" : "var(--danger)";
}

function setRoomMessage(message, tone = "danger") {
  els.roomMessage.textContent = message;
  els.roomMessage.style.color = tone === "muted" ? "var(--muted)" : "var(--danger)";
}

function syncSettingsInputs() {
  const board = activeBoard();
  els.returnPointInput.value = board.settings.returnPoint;
  els.basePointInput.value = board.settings.basePoint;
  els.umaInputs.forEach((input, index) => {
    input.value = board.settings.uma[index] ?? 0;
  });
}

function readSettings() {
  const board = activeBoard();
  board.settings.returnPoint = numberFromInput(els.returnPointInput, 30000);
  board.settings.basePoint = numberFromInput(els.basePointInput, 25000);
  board.settings.uma = els.umaInputs.map((input) => numberFromInput(input, 0));
}

function numberFromInput(input, fallback) {
  const value = Number(input.value);
  return Number.isFinite(value) ? value : fallback;
}

function formatPoint(value) {
  const fixed = Number(value).toFixed(1);
  return value > 0 ? `+${fixed}` : fixed;
}

function pointClass(value) {
  if (value > 0) return "point-plus";
  if (value < 0) return "point-minus";
  return "";
}

function calculateGame(players) {
  const settings = activeBoard().settings;
  const sorted = [...players].sort((a, b) => b.score - a.score);
  return sorted.map((player, index) => {
    const rank = index + 1;
    const scorePoint = (player.score - settings.returnPoint) / 1000;
    const oka = rank === 1 ? ((settings.returnPoint - settings.basePoint) * 4) / 1000 : 0;
    const point = scorePoint + oka + (settings.uma[index] ?? 0);
    return {
      ...player,
      rank,
      point: Math.round(point * 10) / 10,
    };
  });
}

function readPlayers() {
  const names = [...els.form.querySelectorAll('select[name="name"]')];
  const scores = [...els.form.querySelectorAll('input[name="score"]')];

  return names.map((nameInput, index) => ({
    name: nameInput.value.trim(),
    score: numberFromInput(scores[index], NaN),
  }));
}

function validatePlayers(players) {
  const board = activeBoard();
  if (!isAdmin) return "入力するには管理者ログインが必要です。";
  if (board.members.length < 4) return "メンバーを4人以上登録してください。";
  if (players.some((player) => !player.name)) return "半荘に出る4人を選んでください。";
  if (players.some((player) => !Number.isFinite(player.score))) return "点数を4人分入力してください。";

  const duplicatedName = players.find((player, index) => players.findIndex((p) => p.name === player.name) !== index);
  if (duplicatedName) return "同じ半荘内では同じ人を2回選べません。";

  const total = players.reduce((sum, player) => sum + player.score, 0);
  if (total !== 100000) return `4人の点数合計が ${total.toLocaleString()} 点です。100000 点にしてください。`;

  return "";
}

function buildStandings() {
  const board = activeBoard();
  const players = new Map();

  board.members.forEach((name) => {
    players.set(name, {
      name,
      totalPoint: 0,
      games: 0,
      wins: 0,
    });
  });

  board.games.forEach((game) => {
    game.results.forEach((result) => {
      const current = players.get(result.name) || {
        name: result.name,
        totalPoint: 0,
        games: 0,
        wins: 0,
      };
      current.totalPoint += result.point;
      current.games += 1;
      current.wins += result.rank === 1 ? 1 : 0;
      players.set(result.name, current);
    });
  });

  return [...players.values()]
    .map((player) => ({
      ...player,
      totalPoint: Math.round(player.totalPoint * 10) / 10,
      averagePoint: player.games ? Math.round((player.totalPoint / player.games) * 10) / 10 : 0,
    }))
    .sort((a, b) => b.totalPoint - a.totalPoint || b.averagePoint - a.averagePoint || b.wins - a.wins || b.games - a.games);
}

function render() {
  renderRoom();
  renderAdmin();
  renderBoards();
  renderMembers();
  renderPlayerSelects();
  renderTotalLabel();
  renderStandings();
  renderHistory();
  els.gameCountLabel.textContent = `${activeBoard().games.length} 半荘`;
}

function renderRoom() {
  els.roomNameInput.value = roomName === "default" ? "" : roomName;
  els.roomPassphraseInput.value = hasRoomAccess && roomPassphrase ? "********" : "";
  els.roomStatus.textContent = hasRoomAccess ? roomName + " を表示中" : "ルーム未接続";
}

function renderAdmin() {
  els.adminStatus.textContent = isAdmin ? "管理者モード" : "閲覧モード";
  els.adminPasswordInput.value = isAdmin ? "********" : "";
  els.adminLoginButton.disabled = isAdmin;
  els.adminLogoutButton.disabled = !isAdmin;

  const roomLocked = !hasRoomAccess;
  const writeControls = [
    els.boardNameInput,
    ...els.boardForm.querySelectorAll("button"),
    els.deleteBoardButton,
    els.memberNameInput,
    ...els.memberForm.querySelectorAll("button"),
    ...els.form.querySelectorAll("select, input, button"),
    els.resetButton,
    els.returnPointInput,
    els.basePointInput,
    ...els.umaInputs,
  ];

  writeControls.forEach((control) => {
    control.disabled = roomLocked || !isAdmin || isSaving;
  });

  els.deleteBoardButton.disabled = roomLocked || !isAdmin || isSaving || state.boards.length <= 1;
}

function renderBoards() {
  els.boardCountLabel.textContent = `${state.boards.length} ページ`;
  els.boardSelect.innerHTML = state.boards.map((board) => `<option value="${escapeHtml(board.id)}">${escapeHtml(board.name)}</option>`).join("");
  els.boardSelect.value = activeBoard().id;
}

function renderMembers() {
  const board = activeBoard();
  els.memberCountLabel.textContent = `${board.members.length} 人`;
  els.memberList.innerHTML = board.members.map((name) => `
    <span class="member-chip">
      ${escapeHtml(name)}
      <button type="button" data-member-name="${escapeHtml(name)}" aria-label="${escapeHtml(name)}を削除" ${isAdmin ? "" : "disabled"}>x</button>
    </span>
  `).join("");
}

function renderPlayerSelects() {
  const board = activeBoard();
  const selects = [...els.form.querySelectorAll('select[name="name"]')];
  selects.forEach((select, index) => {
    const selected = select.value || board.members[index] || "";
    select.innerHTML = board.members.map((name) => `<option value="${escapeHtml(name)}">${escapeHtml(name)}</option>`).join("");
    select.value = board.members.includes(selected) ? selected : board.members[index] || "";
  });
}

function renderTotalLabel() {
  const total = readPlayers().reduce((sum, player) => sum + (Number.isFinite(player.score) ? player.score : 0), 0);
  els.totalPointsLabel.textContent = `合計 ${total.toLocaleString()} 点`;
  els.totalPointsLabel.style.color = total === 100000 ? "var(--muted)" : "var(--danger)";
}

function renderStandings() {
  const standings = buildStandings();
  if (standings.length === 0) {
    els.standingsBody.innerHTML = `<tr><td colspan="6" class="empty-state">メンバーを追加すると順位表が出ます。</td></tr>`;
    return;
  }

  els.standingsBody.innerHTML = standings.map((player, index) => `
    <tr>
      <td><span class="rank-badge">${index + 1}</span></td>
      <td>${escapeHtml(player.name)}</td>
      <td class="${pointClass(player.totalPoint)}">${formatPoint(player.totalPoint)}</td>
      <td class="${pointClass(player.averagePoint)}">${formatPoint(player.averagePoint)}</td>
      <td>${player.games}</td>
      <td>${player.wins}</td>
    </tr>
  `).join("");
}

function renderHistory() {
  const board = activeBoard();
  if (board.games.length === 0) {
    els.historyList.innerHTML = `<div class="empty-state">まだ履歴はありません。</div>`;
    return;
  }

  els.historyList.innerHTML = [...board.games].reverse().map((game, reverseIndex) => {
    const index = board.games.length - 1 - reverseIndex;
    const rows = game.results.map((result) => `
      <div class="history-row">
        <strong>${result.rank}位</strong>
        <span>${escapeHtml(result.name)}</span>
        <span>${result.score.toLocaleString()}</span>
        <span class="${pointClass(result.point)}">${formatPoint(result.point)}</span>
      </div>
    `).join("");

    return `
      <article class="history-item">
        <div class="history-head">
          <span>${game.title}</span>
          <button type="button" data-delete-index="${index}" aria-label="${game.title}を削除" ${isAdmin ? "" : "disabled"}>x</button>
        </div>
        ${rows}
      </article>
    `;
  }).join("");
}

function escapeHtml(value) {
  return String(value)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#039;");
}

async function openRoom(event) {
  event.preventDefault();
  const nextRoomName = els.roomNameInput.value.trim();
  const nextPassphrase = els.roomPassphraseInput.value.trim();

  if (!nextRoomName || !nextPassphrase || nextPassphrase === "********") {
    setRoomMessage("ルーム名と合言葉を入力してください。", "danger");
    return;
  }

  roomName = nextRoomName;
  roomPassphrase = nextPassphrase;
  localStorage.setItem(ROOM_KEY, roomName);
  sessionStorage.setItem(ROOM_PASSPHRASE_KEY, roomPassphrase);
  await loadRemoteState();
}

async function loginAdmin(event) {
  event.preventDefault();
  const password = els.adminPasswordInput.value.trim();
  if (!password || password === "********") return;

  adminPassword = password;
  const response = await fetch("/api/state", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "X-Admin-Password": adminPassword,
      ...roomHeaders(),
    },
    body: JSON.stringify(state),
  });

  if (response.status === 401) {
    adminPassword = "";
    let errorMessage = "管理パスワードが違います。";
    try {
      const body = await response.json();
      if (body.error === "ROOM_UNAUTHORIZED") {
        errorMessage = "ルーム名か合言葉が違います。先にルームを開いてください。";
      }
    } catch {}
    setAdminMessage(errorMessage, "danger");
    render();
    return;
  }

  if (!response.ok) {
    let errorMessage = "管理者ログインに失敗しました。";
    try {
      const body = await response.json();
      if (body.error === "ADMIN_PASSWORD_NOT_SET") {
        errorMessage = "CloudflareにADMIN_PASSWORDが設定されていません。";
      }
      if (body.error === "D1 binding DB is not configured.") {
        errorMessage = "CloudflareにDBが接続されていません。";
      }
    } catch {}
    setAdminMessage(errorMessage, "danger");
    return;
  }

  isAdmin = true;
  sessionStorage.setItem(ADMIN_PASSWORD_KEY, adminPassword);
  hasRoomAccess = true;
  applyState(await response.json());
  setAdminMessage("管理者モードになりました。", "muted");
  setMessage("", "danger");
}

function logoutAdmin() {
  isAdmin = false;
  adminPassword = "";
  sessionStorage.removeItem(ADMIN_PASSWORD_KEY);
  render();
}

function switchBoard() {
  state.activeBoardId = els.boardSelect.value;
  syncSettingsInputs();
  render();
}

async function addBoard(event) {
  event.preventDefault();
  if (!isAdmin) return setMessage("ページ追加には管理者ログインが必要です。", "danger");

  const name = els.boardNameInput.value.trim();
  if (!name) return;

  const current = activeBoard();
  const board = {
    id: crypto.randomUUID(),
    name,
    members: [...current.members],
    games: [],
    settings: structuredClone(current.settings),
  };

  state.boards.push(board);
  state.activeBoardId = board.id;
  els.boardNameInput.value = "";
  await saveRemoteState();
}

async function deleteBoard() {
  if (!isAdmin) return setMessage("ページ削除には管理者ログインが必要です。", "danger");
  if (state.boards.length <= 1) return;

  const board = activeBoard();
  if (!confirm(`${board.name} を削除しますか？`)) return;

  state.boards = state.boards.filter((item) => item.id !== board.id);
  state.activeBoardId = state.boards[0].id;
  syncSettingsInputs();
  await saveRemoteState();
}

async function addMember(event) {
  event.preventDefault();
  if (!isAdmin) return setMessage("メンバー追加には管理者ログインが必要です。", "danger");

  const board = activeBoard();
  const name = els.memberNameInput.value.trim();
  if (!name) return;

  if (board.members.includes(name)) {
    setMessage("そのメンバーは登録済みです。", "danger");
    return;
  }

  board.members.push(name);
  els.memberNameInput.value = "";
  await saveRemoteState();
}

async function deleteMember(name) {
  if (!isAdmin) return setMessage("メンバー削除には管理者ログインが必要です。", "danger");

  const board = activeBoard();
  const appeared = board.games.some((game) => game.results.some((result) => result.name === name));
  if (appeared && !confirm(`${name} は履歴に残っています。参加メンバーから外しますか？`)) return;

  board.members = board.members.filter((member) => member !== name);
  await saveRemoteState();
}

async function addGame(event) {
  event.preventDefault();
  if (!isAdmin) return setMessage("半荘追加には管理者ログインが必要です。", "danger");

  const board = activeBoard();
  readSettings();

  const players = readPlayers();
  const message = validatePlayers(players);
  if (message) {
    setMessage(message, "danger");
    renderTotalLabel();
    return;
  }

  const results = calculateGame(players);
  board.games.push({
    id: crypto.randomUUID(),
    title: `${board.games.length + 1}半荘目`,
    createdAt: new Date().toISOString(),
    results,
  });

  await saveRemoteState();
}

async function deleteGame(index) {
  if (!isAdmin) return setMessage("履歴削除には管理者ログインが必要です。", "danger");

  const board = activeBoard();
  board.games.splice(index, 1);
  board.games.forEach((game, gameIndex) => {
    game.title = `${gameIndex + 1}半荘目`;
  });
  await saveRemoteState();
}

function exportCsv() {
  const rows = [["順位", "名前", "合計P", "平均P", "対局", "1位"]];
  buildStandings().forEach((player, index) => {
    rows.push([
      index + 1,
      player.name,
      player.totalPoint.toFixed(1),
      player.averagePoint.toFixed(1),
      player.games,
      player.wins,
    ]);
  });

  const boardName = activeBoard().name.replace(/[\\/:*?"<>|]/g, "_");
  const csv = rows.map((row) => row.map((cell) => `"${String(cell).replaceAll('"', '""')}"`).join(",")).join("\n");
  const blob = new Blob([`\uFEFF${csv}`], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = `${boardName}-standings.csv`;
  link.click();
  URL.revokeObjectURL(url);
}

async function resetAll() {
  if (!isAdmin) return setMessage("リセットには管理者ログインが必要です。", "danger");
  if (!confirm("このページの半荘履歴を削除しますか？")) return;
  activeBoard().games = [];
  await saveRemoteState();
}

async function updateSettings() {
  if (!isAdmin) return;
  readSettings();
  await saveRemoteState();
}

els.roomForm.addEventListener("submit", openRoom);
els.adminForm.addEventListener("submit", loginAdmin);
els.adminLogoutButton.addEventListener("click", logoutAdmin);
els.boardSelect.addEventListener("change", switchBoard);
els.boardForm.addEventListener("submit", addBoard);
els.deleteBoardButton.addEventListener("click", deleteBoard);
els.memberForm.addEventListener("submit", addMember);
els.memberList.addEventListener("click", (event) => {
  const button = event.target.closest("[data-member-name]");
  if (!button) return;
  deleteMember(button.dataset.memberName);
});
els.form.addEventListener("submit", addGame);
els.form.addEventListener("input", renderTotalLabel);
els.form.addEventListener("change", renderTotalLabel);
els.historyList.addEventListener("click", (event) => {
  const button = event.target.closest("[data-delete-index]");
  if (!button) return;
  deleteGame(Number(button.dataset.deleteIndex));
});

[els.returnPointInput, els.basePointInput, ...els.umaInputs].forEach((input) => {
  input.addEventListener("change", updateSettings);
});

els.exportButton.addEventListener("click", exportCsv);
els.resetButton.addEventListener("click", resetAll);

if (adminPassword) {
  isAdmin = true;
}

syncSettingsInputs();
render();
if (roomName && roomPassphrase) {
  loadRemoteState();
} else {
  setRoomMessage("ルーム名と合言葉を入力してください。", "muted");
}
