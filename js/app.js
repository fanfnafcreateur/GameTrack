"use strict";

// ==========================================
// GAMETRACK — Application principale
// ==========================================

const STORAGE_KEY = "gametrack_games_v1";
const WISHLIST_KEY = "gametrack_wishlist_v1";
const PROFILE_KEY = "gametrack_profile_v1";

const $ = (id) => document.getElementById(id);

let games = [];
let wishlist = [];
let profile = { name: "Mon profil", bio: "" };
let editingGameId = null;
let activeTrophyGameId = null;
let selectedGameImage = "";
let imageWasChanged = false;

// ==========================================
// OUTILS
// ==========================================

function createId() {
  return `${Date.now()}_${Math.random().toString(16).slice(2)}`;
}

function escapeHTML(value) {
  return String(value ?? "").replace(/[&<>"']/g, (character) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#039;"
  })[character]);
}

function safeNumber(value, min = 0, max = 100) {
  const number = Number(value);
  if (!Number.isFinite(number)) return min;
  return Math.min(max, Math.max(min, number));
}

function showMessage(message) {
  alert(message);
}

function saveJSON(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
    return true;
  } catch (error) {
    console.error("Erreur de sauvegarde :", error);
    showMessage("Impossible d'enregistrer les données. Vérifie l'espace disponible dans ton navigateur.");
    return false;
  }
}

// ==========================================
// CHARGEMENT ET SAUVEGARDE
// ==========================================

function loadGames() {
  try {
    const saved = localStorage.getItem(STORAGE_KEY);
    const parsed = saved ? JSON.parse(saved) : [];
    games = Array.isArray(parsed) ? parsed : [];
  } catch (error) {
    console.error("Erreur de lecture des jeux :", error);
    games = [];
  }

  games = games.map((game) => ({
    id: game.id || createId(),
    name: String(game.name || "Jeu sans nom"),
    platform: String(game.platform || "Non précisée"),
    status: ["À commencer", "En cours", "Terminé"].includes(game.status)
      ? game.status
      : "À commencer",
    progress: safeNumber(game.progress),
    image: typeof game.image === "string" ? game.image : "",
    trophies: Array.isArray(game.trophies)
      ? game.trophies.map((trophy) => ({
          id: trophy.id || createId(),
          name: String(trophy.name || "Trophée"),
          description: String(trophy.description || ""),
          type: ["Bronze", "Argent", "Or", "Platine"].includes(trophy.type)
            ? trophy.type
            : "Bronze",
          secret: Boolean(trophy.secret),
          obtained: Boolean(trophy.obtained)
        }))
      : [],
    createdAt: Number(game.createdAt) || Date.now()
  }));

  saveGames();
}

function saveGames() {
  return saveJSON(STORAGE_KEY, games);
}

function loadWishlist() {
  try {
    const saved = localStorage.getItem(WISHLIST_KEY);
    const parsed = saved ? JSON.parse(saved) : [];
    wishlist = Array.isArray(parsed) ? parsed : [];
  } catch (error) {
    console.error("Erreur wishlist :", error);
    wishlist = [];
  }
}

function saveWishlist() {
  return saveJSON(WISHLIST_KEY, wishlist);
}

function loadProfile() {
  try {
    const saved = localStorage.getItem(PROFILE_KEY);
    if (saved) {
      const parsed = JSON.parse(saved);
      profile = {
        name: String(parsed.name || "Mon profil"),
        bio: String(parsed.bio || "")
      };
    }
  } catch (error) {
    console.error("Erreur profil :", error);
  }
}

function saveProfile() {
  return saveJSON(PROFILE_KEY, profile);
}

// ==========================================
// ELEMENTS ET DIALOGUES
// ==========================================

function openDialog(id) {
  const dialog = $(id);
  if (dialog && typeof dialog.showModal === "function") {
    dialog.showModal();
  }
}

function closeDialog(id) {
  const dialog = $(id);
  if (dialog && dialog.open) {
    dialog.close();
  }
}

function resetGameForm() {
  $("gameForm").reset();
  $("gameProgress").value = "0";
  selectedGameImage = "";
  imageWasChanged = false;
  $("gameImagePreview").hidden = true;
  $("gameImagePreviewImg").src = "";
}

// ==========================================
// IMAGES DES JEUX
// ==========================================

function handleGameImageChange(event) {
  const file = event.target.files?.[0];

  if (!file) {
    return;
  }

  if (!file.type.startsWith("image/")) {
    showMessage("Choisis un fichier image valide.");
    event.target.value = "";
    return;
  }

  if (file.size > 8 * 1024 * 1024) {
    showMessage("L'image est trop lourde. Choisis une image de moins de 8 Mo.");
    event.target.value = "";
    return;
  }

  const reader = new FileReader();

  reader.onload = () => {
    const image = new Image();

    image.onload = () => {
      const maxDimension = 600;
      const ratio = Math.min(
        1,
        maxDimension / Math.max(image.width, image.height)
      );

      const canvas = document.createElement("canvas");
      canvas.width = Math.max(1, Math.round(image.width * ratio));
      canvas.height = Math.max(1, Math.round(image.height * ratio));

      const context = canvas.getContext("2d");

      if (!context) {
        showMessage("Impossible de traiter cette image.");
        return;
      }

      context.drawImage(image, 0, 0, canvas.width, canvas.height);

      try {
        selectedGameImage = canvas.toDataURL("image/jpeg", 0.75);
        imageWasChanged = true;
        $("gameImagePreviewImg").src = selectedGameImage;
        $("gameImagePreview").hidden = false;
      } catch (error) {
        console.error(error);
        showMessage("Impossible de préparer cette image.");
      }
    };

    image.onerror = () => {
      showMessage("Impossible de lire cette image.");
    };

    image.src = reader.result;
  };

  reader.onerror = () => {
    showMessage("Erreur pendant la lecture de l'image.");
  };

  reader.readAsDataURL(file);
}

// ==========================================
// AJOUT / MODIFICATION / SUPPRESSION DE JEUX
// ==========================================

function openAddGameDialog() {
  editingGameId = null;
  resetGameForm();
  $("gameDialogTitle").textContent = "Ajouter un jeu";
  openDialog("gameDialog");
}

function openEditGameDialog(gameId) {
  const game = games.find((item) => item.id === gameId);
  if (!game) return;

  editingGameId = gameId;
  resetGameForm();

  $("gameDialogTitle").textContent = "Modifier le jeu";
  $("gameName").value = game.name;
  $("gamePlatform").value = game.platform;
  $("gameStatus").value = game.status;
  $("gameProgress").value = String(game.progress);

  selectedGameImage = game.image || "";

  if (selectedGameImage) {
    $("gameImagePreviewImg").src = selectedGameImage;
    $("gameImagePreview").hidden = false;
  }

  openDialog("gameDialog");
}

function saveGameFromForm(event) {
  event.preventDefault();

  const name = $("gameName").value.trim();
  const platform = $("gamePlatform").value.trim();
  const status = $("gameStatus").value;
  const progress = safeNumber($("gameProgress").value);

  if (!name || !platform) {
    showMessage("Merci de remplir le nom du jeu et la plateforme.");
    return;
  }

  let finalStatus = status;
  let finalProgress = progress;

  if (finalStatus === "Terminé") {
    finalProgress = 100;
  } else if (finalProgress === 100) {
    finalStatus = "Terminé";
  } else if (finalProgress > 0 && finalStatus === "À commencer") {
    finalStatus = "En cours";
  }

  if (editingGameId) {
    const game = games.find((item) => item.id === editingGameId);
    if (!game) return;

    game.name = name;
    game.platform = platform;
    game.status = finalStatus;
    game.progress = finalProgress;

    if (imageWasChanged) {
      game.image = selectedGameImage;
    }
  } else {
    games.push({
      id: createId(),
      name,
      platform,
      status: finalStatus,
      progress: finalProgress,
      image: selectedGameImage,
      trophies: [],
      createdAt: Date.now()
    });
  }

  if (saveGames()) {
    closeDialog("gameDialog");
    resetGameForm();
    renderAll();
  }
}

function deleteGame(gameId) {
  const game = games.find((item) => item.id === gameId);
  if (!game) return;

  const confirmed = confirm(`Supprimer "${game.name}" et ses trophées ?`);
  if (!confirmed) return;

  games = games.filter((item) => item.id !== gameId);

  if (saveGames()) {
    renderAll();
  }
}

// ==========================================
// AFFICHAGE DE LA COLLECTION
// ==========================================

function getFilteredGames() {
  const search = $("gameSearch").value.trim().toLowerCase();
  const status = $("statusFilter").value;
  const platform = $("platformFilter").value;
  const sort = $("sortGames").value;

  let filtered = games.filter((game) => {
    const matchesSearch =
      game.name.toLowerCase().includes(search) ||
      game.platform.toLowerCase().includes(search);

    const matchesStatus = status === "all" || game.status === status;
    const matchesPlatform = platform === "all" || game.platform === platform;

    return matchesSearch && matchesStatus && matchesPlatform;
  });

  filtered = [...filtered];

  switch (sort) {
    case "name-asc":
      filtered.sort((a, b) => a.name.localeCompare(b.name, "fr"));
      break;
    case "name-desc":
      filtered.sort((a, b) => b.name.localeCompare(a.name, "fr"));
      break;
    case "progress-desc":
      filtered.sort((a, b) => b.progress - a.progress);
      break;
    case "progress-asc":
      filtered.sort((a, b) => a.progress - b.progress);
      break;
    default:
      filtered.sort((a, b) => b.createdAt - a.createdAt);
  }

  return filtered;
}

function renderGames() {
  const grid = $("gameGrid");
  const filtered = getFilteredGames();

  $("collectionCount").textContent =
    `${filtered.length} jeu${filtered.length > 1 ? "x" : ""}`;

  if (filtered.length === 0) {
    grid.innerHTML = games.length === 0
      ? '<p class="empty-message">Ta collection est vide. Ajoute ton premier jeu !</p>'
      : '<p class="empty-message">Aucun jeu ne correspond à ta recherche.</p>';
    return;
  }

  grid.innerHTML = filtered.map((game) => {
    const image = game.image
      ? `<img src="${game.image}" alt="Jaquette de ${escapeHTML(game.name)}">`
      : `<span class="cover-placeholder">${escapeHTML(game.name.charAt(0).toUpperCase())}</span>`;

    const statusClass = game.status === "Terminé"
      ? "finished"
      : game.status === "En cours"
        ? "started"
        : "";

    return `
      <article class="game-card">
        <div class="game-cover">${image}</div>
        <div class="game-content">
          <h3 class="game-title" title="${escapeHTML(game.name)}">${escapeHTML(game.name)}</h3>
          <div class="game-platform">${escapeHTML(game.platform)}</div>
          <div class="game-meta">
            <span class="status-badge ${statusClass}">${escapeHTML(game.status)}</span>
            <strong>${game.progress} %</strong>
          </div>
          <div class="game-progress">
            <div style="width:${game.progress}%"></div>
          </div>
          <div class="game-actions">
            <button class="small-button" data-action="trophies" data-id="${game.id}">🏆 Trophées (${game.trophies.length})</button>
            <button class="small-button" data-action="edit" data-id="${game.id}">Modifier</button>
            <button class="small-button danger" data-action="delete" data-id="${game.id}">Supprimer</button>
          </div>
        </div>
      </article>
    `;
  }).join("");
}

function renderPlatformFilter() {
  const select = $("platformFilter");
  const previous = select.value;

  const platforms = [...new Set(
    games.map((game) => game.platform).filter(Boolean)
  )].sort((a, b) => a.localeCompare(b, "fr"));

  select.innerHTML =
    '<option value="all">Toutes les plateformes</option>' +
    platforms.map((platform) =>
      `<option value="${escapeHTML(platform)}">${escapeHTML(platform)}</option>`
    ).join("");

  if (platforms.includes(previous)) {
    select.value = previous;
  }
}

// ==========================================
// TROPHÉES
// ==========================================

function getTrophySymbol(type) {
  return {
    Bronze: "🥉",
    Argent: "🥈",
    Or: "🥇",
    Platine: "🏆"
  }[type] || "🏆";
}

function openTrophyDialog(gameId) {
  const game = games.find((item) => item.id === gameId);
  if (!game) return;

  activeTrophyGameId = gameId;
  $("trophyDialogTitle").textContent = `Trophées — ${game.name}`;
  $("trophyForm").reset();

  renderTrophies();
  openDialog("trophyDialog");
}

function renderTrophies() {
  const game = games.find((item) => item.id === activeTrophyGameId);
  if (!game) return;

  const trophies = game.trophies;
  const obtained = trophies.filter((trophy) => trophy.obtained).length;
  const percent = trophies.length
    ? Math.round((obtained / trophies.length) * 100)
    : 0;

  $("trophyProgress").innerHTML = `
    <div class="trophy-progress-wrap">
      <div class="trophy-progress-top">
        <strong>${obtained} / ${trophies.length} trophées obtenus</strong>
        <strong>${percent} %</strong>
      </div>
      <div class="progress-track">
        <div class="progress-fill" style="width:${percent}%"></div>
      </div>
    </div>
  `;

  if (trophies.length === 0) {
    $("trophyList").innerHTML =
      '<p class="empty-message">Aucun trophée pour ce jeu. Tu peux en ajouter ci-dessous.</p>';
    return;
  }

  $("trophyList").innerHTML = trophies.map((trophy) => {
    const hidden = trophy.secret && !trophy.obtained;

    return `
      <article class="trophy-item ${trophy.obtained ? "obtained" : ""}">
        <span class="trophy-medal">${getTrophySymbol(trophy.type)}</span>
        <div class="trophy-details">
          <strong>${hidden ? "Trophée secret" : escapeHTML(trophy.name)}</strong>
          <p>${hidden ? "Description masquée jusqu'à l'obtention." : escapeHTML(trophy.description)}</p>
          <small>${escapeHTML(trophy.type)}${trophy.secret ? " • Secret" : ""}${trophy.obtained ? " • Obtenu" : ""}</small>
        </div>
        <div class="trophy-actions">
          <button class="small-button" data-trophy-action="toggle" data-id="${trophy.id}">
            ${trophy.obtained ? "Retirer" : "Obtenir"}
          </button>
          <button class="small-button danger" data-trophy-action="delete" data-id="${trophy.id}">Supprimer</button>
        </div>
      </article>
    `;
  }).join("");
}

function addTrophy(event) {
  event.preventDefault();

  const game = games.find((item) => item.id === activeTrophyGameId);
  if (!game) return;

  const name = $("trophyName").value.trim();
  const description = $("trophyDescription").value.trim();

  if (!name || !description) {
    showMessage("Remplis le nom et la description du trophée.");
    return;
  }

  game.trophies.push({
    id: createId(),
    name,
    description,
    type: $("trophyType").value,
    secret: $("trophySecret").checked,
    obtained: $("trophyObtained").checked
  });

  if (saveGames()) {
    $("trophyForm").reset();
    renderTrophies();
    renderStatistics();
    renderGames();
  }
}

function handleTrophyAction(action, trophyId) {
  const game = games.find((item) => item.id === activeTrophyGameId);
  if (!game) return;

  const trophy = game.trophies.find((item) => item.id === trophyId);
  if (!trophy) return;

  if (action === "toggle") {
    trophy.obtained = !trophy.obtained;
  } else if (action === "delete") {
    if (!confirm(`Supprimer le trophée "${trophy.name}" ?`)) return;
    game.trophies = game.trophies.filter((item) => item.id !== trophyId);
  }

  if (saveGames()) {
    renderTrophies();
    renderStatistics();
    renderGames();
  }
}

// ==========================================
// STATISTIQUES
// ==========================================

function renderChart(containerId, entries) {
  const container = $(containerId);
  const total = entries.reduce((sum, entry) => sum + entry.value, 0);

  if (total === 0) {
    container.innerHTML = '<p class="muted">Pas encore de données.</p>';
    return;
  }

  container.innerHTML = entries.map((entry) => {
    const width = Math.round((entry.value / total) * 100);

    return `
      <div class="chart-row">
        <span>${escapeHTML(entry.label)}</span>
        <div class="chart-track">
          <div class="chart-fill" style="width:${width}%"></div>
        </div>
        <strong class="chart-value">${entry.value}</strong>
      </div>
    `;
  }).join("");
}

function renderStatistics() {
  const totalGames = games.length;
  const finishedGames = games.filter((game) => game.status === "Terminé").length;

  const allTrophies = games.flatMap((game) => game.trophies);
  const obtainedTrophies = allTrophies.filter((trophy) => trophy.obtained);

  const trophyCounts = {
    Bronze: obtainedTrophies.filter((trophy) => trophy.type === "Bronze").length,
    Argent: obtainedTrophies.filter((trophy) => trophy.type === "Argent").length,
    Or: obtainedTrophies.filter((trophy) => trophy.type === "Or").length,
    Platine: obtainedTrophies.filter((trophy) => trophy.type === "Platine").length
  };

  const platinumGames = games.filter((game) =>
    game.trophies.some((trophy) => trophy.type === "Platine" && trophy.obtained)
  ).length;

  const averageProgress = totalGames
    ? Math.round(games.reduce((sum, game) => sum + game.progress, 0) / totalGames)
    : 0;

  const platforms = [...new Set(games.map((game) => game.platform))];

  $("totalGames").textContent = totalGames;
  $("finishedGames").textContent = finishedGames;
  $("totalTrophies").textContent = obtainedTrophies.length;
  $("platinumGames").textContent = platinumGames;

  $("averageProgress").textContent = `${averageProgress} %`;
  $("platformCount").textContent = platforms.length;

  $("bronzeTrophies").textContent = trophyCounts.Bronze;
  $("silverTrophies").textContent = trophyCounts.Argent;
  $("goldTrophies").textContent = trophyCounts.Or;
  $("platinumTrophies").textContent = trophyCounts.Platine;

  $("globalProgress").textContent = `${averageProgress} %`;
  $("globalProgressBar").style.width = `${averageProgress}%`;
  $("globalProgressText").textContent = totalGames
    ? `${finishedGames} jeu(x) terminé(s) sur ${totalGames}.`
    : "Ajoute des jeux pour commencer ton suivi.";

  renderChart("statusChart", [
    { label: "À commencer", value: games.filter((game) => game.status === "À commencer").length },
    { label: "En cours", value: games.filter((game) => game.status === "En cours").length },
    { label: "Terminés", value: finishedGames }
  ]);

  const platformEntries = platforms.map((platform) => ({
    label: platform,
    value: games.filter((game) => game.platform === platform).length
  }));

  renderChart("platformChart", platformEntries);

  renderChart("trophyChart", [
    { label: "Bronze", value: trophyCounts.Bronze },
    { label: "Argent", value: trophyCounts.Argent },
    { label: "Or", value: trophyCounts.Or },
    { label: "Platine", value: trophyCounts.Platine }
  ]);
}

// ==========================================
// WISHLIST
// ==========================================

function openWishlistDialog() {
  $("wishlistForm").reset();
  openDialog("wishlistDialog");
}

function addWishlistItem(event) {
  event.preventDefault();

  const name = $("wishlistName").value.trim();
  const platform = $("wishlistPlatform").value.trim();
  const note = $("wishlistNote").value.trim();

  if (!name) return;

  wishlist.push({
    id: createId(),
    name,
    platform,
    note,
    createdAt: Date.now()
  });

  if (saveWishlist()) {
    closeDialog("wishlistDialog");
    renderWishlist();
  }
}

function deleteWishlistItem(id) {
  const item = wishlist.find((entry) => entry.id === id);
  if (!item) return;

  if (!confirm(`Retirer "${item.name}" de ta wishlist ?`)) return;

  wishlist = wishlist.filter((entry) => entry.id !== id);

  if (saveWishlist()) {
    renderWishlist();
  }
}

function renderWishlist() {
  const grid = $("wishlistGrid");

  if (wishlist.length === 0) {
    grid.innerHTML =
      '<p class="empty-message">Ta wishlist est vide pour le moment. Ajoute les jeux qui te font envie !</p>';
    return;
  }

  grid.innerHTML = wishlist.map((item) => `
    <article class="wishlist-card">
      <div class="wishlist-content">
        <h3>${escapeHTML(item.name)}</h3>
        <p>${escapeHTML(item.platform || "Plateforme non précisée")}</p>
        ${item.note ? `<p>${escapeHTML(item.note)}</p>` : ""}
        <button class="small-button danger" data-wishlist-delete="${item.id}">Retirer</button>
      </div>
    </article>
  `).join("");
}

// ==========================================
// PROFIL
// ==========================================

function renderProfile() {
  $("headerProfileName").textContent = profile.name;
  $("headerAvatar").textContent = profile.name.trim().charAt(0).toUpperCase() || "G";
}

function openProfileDialog() {
  $("profileName").value = profile.name;
  $("profileBio").value = profile.bio;
  openDialog("profileDialog");
}

function saveProfileFromForm(event) {
  event.preventDefault();

  const name = $("profileName").value.trim();
  const bio = $("profileBio").value.trim();

  if (!name) {
    showMessage("Choisis un pseudo.");
    return;
  }

  profile = { name, bio };

  if (saveProfile()) {
    renderProfile();
    closeDialog("profileDialog");
  }
}

// ==========================================
// EXPORT / IMPORT DES DONNÉES
// ==========================================

function exportData() {
  const backup = {
    application: "GameTrack",
    version: 1,
    exportedAt: new Date().toISOString(),
    games,
    wishlist,
    profile
  };

  const blob = new Blob(
    [JSON.stringify(backup, null, 2)],
    { type: "application/json" }
  );

  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");

  link.href = url;
  link.download = `gametrack-sauvegarde-${new Date().toISOString().slice(0, 10)}.json`;

  document.body.appendChild(link);
  link.click();
  link.remove();

  URL.revokeObjectURL(url);
}

function importData(event) {
  const file = event.target.files?.[0];
  if (!file) return;

  const reader = new FileReader();

  reader.onload = () => {
    try {
      const backup = JSON.parse(reader.result);

      if (!backup || !Array.isArray(backup.games)) {
        throw new Error("Fichier de sauvegarde invalide.");
      }

      const confirmed = confirm(
        "Importer cette sauvegarde remplacera les données actuelles de GameTrack. Continuer ?"
      );

      if (!confirmed) {
        event.target.value = "";
        return;
      }

      games = backup.games;
      wishlist = Array.isArray(backup.wishlist) ? backup.wishlist : [];
      profile = backup.profile && typeof backup.profile === "object"
        ? {
            name: String(backup.profile.name || "Mon profil"),
            bio: String(backup.profile.bio || "")
          }
        : { name: "Mon profil", bio: "" };

      const gamesSaved = saveGames();
      const wishlistSaved = saveWishlist();
      const profileSaved = saveProfile();

      if (gamesSaved && wishlistSaved && profileSaved) {
        loadGames();
        renderAll();
        showMessage("Sauvegarde importée avec succès !");
      }
    } catch (error) {
      console.error(error);
      showMessage("Impossible d'importer ce fichier. Vérifie qu'il s'agit d'une sauvegarde GameTrack valide.");
    }

    event.target.value = "";
  };

  reader.onerror = () => {
    showMessage("Erreur lors de la lecture du fichier.");
    event.target.value = "";
  };

  reader.readAsText(file);
}

// ==========================================
// NAVIGATION
// ==========================================

function setupNavigation() {
  const links = document.querySelectorAll(".navigation a");

  links.forEach((link) => {
    link.addEventListener("click", () => {
      links.forEach((item) => item.classList.remove("active"));
      link.classList.add("active");
    });
  });
}

// ==========================================
// EVENEMENTS
// ==========================================

function setupEvents() {
  $("addGameButton").addEventListener("click", openAddGameDialog);
  $("welcomeAddGame").addEventListener("click", openAddGameDialog);

  $("gameForm").addEventListener("submit", saveGameFromForm);
  $("gameImage").addEventListener("change", handleGameImageChange);

  $("closeGameX").addEventListener("click", () => closeDialog("gameDialog"));
  $("cancelGameButton").addEventListener("click", () => closeDialog("gameDialog"));

  $("gameSearch").addEventListener("input", renderGames);
  $("statusFilter").addEventListener("change", renderGames);
  $("platformFilter").addEventListener("change", renderGames);
  $("sortGames").addEventListener("change", renderGames);

  $("gameGrid").addEventListener("click", (event) => {
    const button = event.target.closest("button[data-action]");
    if (!button) return;

    const { action, id } = button.dataset;

    if (action === "edit") openEditGameDialog(id);
    if (action === "delete") deleteGame(id);
    if (action === "trophies") openTrophyDialog(id);
  });

  $("trophyForm").addEventListener("submit", addTrophy);
  $("closeTrophyX").addEventListener("click", () => closeDialog("trophyDialog"));
  $("closeTrophyButton").addEventListener("click", () => closeDialog("trophyDialog"));

  $("trophyList").addEventListener("click", (event) => {
    const button = event.target.closest("button[data-trophy-action]");
    if (!button) return;

    handleTrophyAction(button.dataset.trophyAction, button.dataset.id);
  });

  $("addWishlistButton").addEventListener("click", openWishlistDialog);
  $("wishlistForm").addEventListener("submit", addWishlistItem);
  $("closeWishlistX").addEventListener("click", () => closeDialog("wishlistDialog"));
  $("cancelWishlistButton").addEventListener("click", () => closeDialog("wishlistDialog"));

  $("wishlistGrid").addEventListener("click", (event) => {
    const button = event.target.closest("button[data-wishlist-delete]");
    if (!button) return;

    deleteWishlistItem(button.dataset.wishlistDelete);
  });

  $("openProfileButton").addEventListener("click", openProfileDialog);
  $("profileForm").addEventListener("submit", saveProfileFromForm);
  $("closeProfileX").addEventListener("click", () => closeDialog("profileDialog"));
  $("cancelProfileButton").addEventListener("click", () => closeDialog("profileDialog"));

  $("exportDataButton").addEventListener("click", exportData);
  $("importDataInput").addEventListener("change", importData);

  setupNavigation();
}

// ==========================================
// RAFRAICHISSEMENT GENERAL
// ==========================================

function renderAll() {
  renderPlatformFilter();
  renderGames();
  renderWishlist();
  renderStatistics();
  renderProfile();
}

// ==========================================
// DEMARRAGE
// ==========================================

function initGameTrack() {
  loadGames();
  loadWishlist();
  loadProfile();
  setupEvents();
  renderAll();

  console.log("GameTrack est prêt !");
}

document.addEventListener("DOMContentLoaded", initGameTrack);