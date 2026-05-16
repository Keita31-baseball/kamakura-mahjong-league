const STORAGE_KEY = "kamakura-mahjong-scoreboard";

const defaultMembers = [
  "プレイヤー1",
  "プレイヤー2",
  "プレイヤー3",
  "プレイヤー4",
  "プレイヤー5",
];

const state = {
  members: [...defaultMembers],
  games: [],
  settings: {
    returnPoint: 30000,
    basePoint: 25000,
    uma: [20, 10, -10, -20],
  },
};

const els = {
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

function loadState() {
  const saved = localStorage.getItem(STORAGE_KEY);
  if (!saved) return;

  try {
    const parsed = JSON.parse(saved);
    state.games = Array.isArray(parsed.games) ? parsed.games : [];
    state.members = normalizeMembers(parsed.members);
    state.settings = {
      ...state.settings,
      ...(parsed.settings || {}),
      uma: Array.isArray(parsed.settings?.uma) ? parsed.settings.uma : state.settings.uma,
    };
  } catch {
    localStorage.removeItem(STORAGE_KEY);
  }
}

function normalizeMembers(savedMembers) {
  const names = new Set(Array.isArray(savedMembers) ? savedMembers : defaultMembers);
  state.games.forEach((game) => {
    game.results?.forEach((result) => names.add(result.name));
  });
  return [...names].filter(Boolean);
}

function saveState() {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
}

function syncSettingsInputs() {
  els.returnPointInput.value = state.settings.returnPoint;
  els.basePointInput.value = state.settings.basePoint;
  els.umaInputs.forEach((input, index) => {
    input.value = state.settings.uma[index] ?? 0;
  });
}

function readSettings() {
  state.settings.returnPoint = numberFromInput(els.returnPointInput, 30000);
  state.settings.basePoint = numberFromInput(els.basePointInput, 25000);
  state.settings.uma = els.umaInputs.map((input) => numberFromInput(input, 0));
  saveState();
  render();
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
  const sorted = [...players].sort((a, b) => b.score - a.score);
  return sorted.map((player, index) => {
    const rank = index + 1;
    const scorePoint = (player.score - state.settings.returnPoint) / 1000;
    const oka = rank === 1 ? ((state.settings.returnPoint - state.settings.basePoint) * 4) / 1000 : 0;
    const point = scorePoint + oka + (state.settings.uma[index] ?? 0);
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
  if (state.members.length < 4) return "メンバーを4人以上登録してください。";
  if (players.some((player) => !player.name)) return "半荘に出る4人を選んでください。";
  if (players.some((player) => !Number.isFinite(player.score))) return "点数を4人分入力してください。";

  const duplicatedName = players.find((player, index) => players.findIndex((p) => p.name === player.name) !== index);
  if (duplicatedName) return "同じ半荘内では同じ人を2回選べません。";

  const total = players.reduce((sum, player) => sum + player.score, 0);
  if (total !== 100000) return `4人の点数合計が ${total.toLocaleString()} 点です。100000 点にしてください。`;

  return "";
}

function buildStandings() {
  const players = new Map();

  state.members.forEach((name) => {
    players.set(name, {
      name,
      totalPoint: 0,
      games: 0,
      wins: 0,
    });
  });

  state.games.forEach((game) => {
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
  renderMembers();
  renderPlayerSelects();
  renderTotalLabel();
  renderStandings();
  renderHistory();
  els.gameCountLabel.textContent = `${state.games.length} 半荘`;
}

function renderMembers() {
  els.memberCountLabel.textContent = `${state.members.length} 人`;
  els.memberList.innerHTML = state.members.map((name) => `
    <span class="member-chip">
      ${escapeHtml(name)}
      <button type="button" data-member-name="${escapeHtml(name)}" aria-label="${escapeHtml(name)}を削除">×</button>
    </span>
  `).join("");
}

function renderPlayerSelects() {
  const selects = [...els.form.querySelectorAll('select[name="name"]')];
  selects.forEach((select, index) => {
    const selected = select.value || state.members[index] || "";
    select.innerHTML = state.members.map((name) => `<option value="${escapeHtml(name)}">${escapeHtml(name)}</option>`).join("");
    select.value = state.members.includes(selected) ? selected : state.members[index] || "";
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
  if (state.games.length === 0) {
    els.historyList.innerHTML = `<div class="empty-state">まだ履歴はありません。</div>`;
    return;
  }

  els.historyList.innerHTML = [...state.games].reverse().map((game, reverseIndex) => {
    const index = state.games.length - 1 - reverseIndex;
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
          <button type="button" data-delete-index="${index}" aria-label="${game.title}を削除">×</button>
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

function addMember(event) {
  event.preventDefault();
  const name = els.memberNameInput.value.trim();
  if (!name) return;

  if (state.members.includes(name)) {
    els.formMessage.textContent = "そのメンバーは登録済みです。";
    return;
  }

  state.members.push(name);
  els.memberNameInput.value = "";
  els.formMessage.textContent = "";
  saveState();
  render();
}

function deleteMember(name) {
  const appeared = state.games.some((game) => game.results.some((result) => result.name === name));
  if (appeared && !confirm(`${name} は履歴に残っています。参加メンバーから外しますか？`)) return;

  state.members = state.members.filter((member) => member !== name);
  saveState();
  render();
}

function addGame(event) {
  event.preventDefault();
  readSettings();

  const players = readPlayers();
  const message = validatePlayers(players);
  if (message) {
    els.formMessage.textContent = message;
    renderTotalLabel();
    return;
  }

  const results = calculateGame(players);
  state.games.push({
    id: crypto.randomUUID(),
    title: `${state.games.length + 1}半荘目`,
    createdAt: new Date().toISOString(),
    results,
  });

  els.formMessage.textContent = "";
  saveState();
  render();
}

function deleteGame(index) {
  state.games.splice(index, 1);
  state.games.forEach((game, gameIndex) => {
    game.title = `${gameIndex + 1}半荘目`;
  });
  saveState();
  render();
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

  const csv = rows.map((row) => row.map((cell) => `"${String(cell).replaceAll('"', '""')}"`).join(",")).join("\n");
  const blob = new Blob([`\uFEFF${csv}`], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = "mahjong-standings.csv";
  link.click();
  URL.revokeObjectURL(url);
}

function resetAll() {
  if (!confirm("すべての半荘履歴を削除しますか？")) return;
  state.games = [];
  saveState();
  render();
}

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
  input.addEventListener("change", readSettings);
});

els.exportButton.addEventListener("click", exportCsv);
els.resetButton.addEventListener("click", resetAll);

loadState();
syncSettingsInputs();
render();
