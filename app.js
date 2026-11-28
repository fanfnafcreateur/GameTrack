"use strict";

// ==========================================
// GAMETRACK — Application principale
// Avec comptes et synchronisation Supabase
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
// SUPABASE — ETAT DE CONNEXION
// ==========================================

let currentUser = null;
let cloudSyncEnabled = false;
let cloudSaveTimer = null;
let cloudSaveQueue = Promise.resolve();
let cloudSavePending = false;
let cloudStatusMessage = "Non connecté";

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
    showMessage(
      "Impossible d'enregistrer les données. Vérifie l'espace disponible dans ton navigateur."
    );
    return false;
  }
}

// ==========================================
// DONNEES LOCALES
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

  saveJSON(STORAGE_KEY, games);
}

function saveGames() {
  const saved = saveJSON(STORAGE_KEY, games);
  if (saved) scheduleCloudSave();
  return saved;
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
  const saved = saveJSON(WISHLIST_KEY, wishlist);
  if (saved) scheduleCloudSave();
  return saved;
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
  const saved = saveJSON(PROFILE_KEY, profile);
  if (saved) scheduleCloudSave();
  return saved;
}

// ==========================================
// SAUVEGARDE CLOUD
// ==========================================

function hasLocalData() {
  return (
    games.length > 0 ||
    wishlist.length > 0 ||
    profile.name !== "Mon profil" ||
    profile.bio !== ""
  );
}

function getLocalDataSnapshot() {
  return {
    games: JSON.parse(JSON.stringify(games)),
    wishlist: JSON.parse(JSON.stringify(wishlist)),
    profile: JSON.parse(JSON.stringify(profile))
  };
}

function updateCloudStatus(message) {
  cloudStatusMessage = message;

  const status = $("cloudStatus");

  if (status) {
    status.textContent = message;
  }

  const accountStatus = $("accountStatus");

  if (accountStatus) {
    accountStatus.textContent = currentUser
      ? `Connecté : ${currentUser.email || "Compte GameTrack"}`
      : "Tu n'es pas connecté.";
  }

  const syncButton = $("cloudSyncNow");

  if (syncButton) {
    syncButton.hidden = !currentUser;
  }
}

function setCloudButtonsVisible(show) {
  const cloudActions = $("cloudActions");

  if (cloudActions) {
    cloudActions.hidden = !show;
  }
}

function scheduleCloudSave() {
  if (!currentUser || !cloudSyncEnabled) {
    return;
  }

  clearTimeout(cloudSaveTimer);

  cloudSavePending = true;
  updateCloudStatus("Modifications en attente…");

  cloudSaveTimer = setTimeout(() => {
    saveDataToCloud();
  }, 900);
}

async function saveDataToCloud() {
  if (!currentUser || !cloudSyncEnabled) {
    return;
  }

  clearTimeout(cloudSaveTimer);

  const snapshot = getLocalDataSnapshot();
  const userId = currentUser.id;

  cloudSaveQueue = cloudSaveQueue.then(async () => {
    if (!currentUser || currentUser.id !== userId || !cloudSyncEnabled) {
      return;
    }

    try {
      updateCloudStatus("Synchronisation…");

      const { error } = await supabaseClient
        .from("user_data")
        .upsert(
          {
            user_id: userId,
            games: snapshot.games,
            wishlist: snapshot.wishlist,
            profile: snapshot.profile,
            updated_at: new Date().toISOString()
          },
          { onConflict: "user_id" }
        );

      if (error) {
        throw error;
      }

      cloudSavePending = false;
      updateCloudStatus("Synchronisé avec le cloud");
    } catch (error) {
      console.error("Erreur de synchronisation :", error);
      cloudSavePending = true;
      updateCloudStatus("Erreur de synchronisation");
      showMessage(
        "La sauvegarde en ligne a échoué. Tes données restent enregistrées sur cet appareil. Vérifie ta connexion internet."
      );
    }
  });

  await cloudSaveQueue;
}

async function loadDataFromCloud() {
  if (!currentUser) return false;

  try {
    updateCloudStatus("Chargement des données…");

    const { data, error } = await supabaseClient
      .from("user_data")
      .select("games, wishlist, profile")
      .eq("user_id", currentUser.id)
      .maybeSingle();

    if (error) {
      throw error;
    }

    if (!data) {
      return false;
    }

    games = Array.isArray(data.games) ? data.games : [];
    wishlist = Array.isArray(data.wishlist) ? data.wishlist : [];

    profile = data.profile && typeof data.profile === "object"
      ? {
          name: String(data.profile.name || "Mon profil"),
          bio: String(data.profile.bio || "")
        }
      : { name: "Mon profil", bio: "" };

    saveJSON(STORAGE_KEY, games);
    saveJSON(WISHLIST_KEY, wishlist);
    saveJSON(PROFILE_KEY, profile);

    // Normalisation des jeux et trophées
    loadGames();

    cloudSyncEnabled = true;
    cloudSavePending = false;

    renderAll();
    updateCloudStatus("Données chargées depuis le cloud");

    return true;
  } catch (error) {
    console.error("Erreur de chargement cloud :", error);
    updateCloudStatus("Erreur de chargement");
    showMessage(
      "Impossible de charger les données en ligne. Tes données locales n'ont pas été remplacées."
    );
    return false;
  }
}

async function uploadLocalDataToCloud() {
  if (!currentUser) return;

  const confirmed = confirm(
    "Envoyer tes données actuelles vers ton compte GameTrack ? Cela remplacera la sauvegarde en ligne de ce compte."
  );

  if (!confirmed) return;

  cloudSyncEnabled = true;

  await saveDataToCloud();

  if (cloudSavePending) {
    cloudSyncEnabled = false;
    return;
  }

  updateCloudStatus("Données locales envoyées vers le cloud");
  setCloudButtonsVisible(false);

  showMessage("Tes données ont été envoyées vers ton compte GameTrack !");
}

async function chooseCloudData() {
  if (!currentUser) return;

  const confirmed = confirm(
    "Charger les données du cloud ? Les données actuellement présentes sur cet appareil seront remplacées. Vérifie que tu possèdes une sauvegarde si nécessaire."
  );

  if (!confirmed) return;

  const success = await loadDataFromCloud();

  if (success) {
    setCloudButtonsVisible(false);
    showMessage("Tes données en ligne ont été chargées !");
  }
}

async function checkCloudData() {
  if (!currentUser) return;

  try {
    updateCloudStatus("Vérification du compte…");

    const { data, error } = await supabaseClient
      .from("user_data")
      .select("games, wishlist, profile")
      .eq("user_id", currentUser.id)
      .maybeSingle();

    if (error) {
      throw error;
    }

    if (data) {
      if (hasLocalData()) {
        cloudSyncEnabled = false;

        updateCloudStatus("Choisis les données à conserver");
        setCloudButtonsVisible(true);

        showMessage(
          "Une sauvegarde existe déjà en ligne et des données sont présentes sur cet appareil. Choisis maintenant quelle sauvegarde utiliser."
        );
      } else {
        const success = await loadDataFromCloud();

        if (success) {
          setCloudButtonsVisible(false);
        }
      }
    } else {
      cloudSyncEnabled = false;

      updateCloudStatus("Aucune sauvegarde en ligne");
      setCloudButtonsVisible(true);

      showMessage(
        "Ton compte est prêt ! Tu peux maintenant envoyer tes données actuelles vers le cloud."
      );
    }
  } catch (error) {
    console.error("Erreur de vérification cloud :", error);
    updateCloudStatus("Impossible de vérifier le cloud");
    showMessage(
      "Impossible de vérifier tes données en ligne. Tes données locales restent intactes."
    );
  }
}

// ==========================================
// COMPTES — INTERFACE
// ==========================================

function createAccountInterface() {
  if ($("gameTrackAccountPanel")) return;

  const panel = document.createElement("section");
  panel.id = "gameTrackAccountPanel";

  panel.innerHTML = `
    <div class="gt-account-header">
      <div>
        <h2>Mon compte GameTrack</h2>
        <p>Retrouve tes jeux sur tes différents appareils.</p>
      </div>
      <span class="gt-account-icon">☁️</span>
    </div>

    <div id="accountLoggedOut">
      <div class="gt-account-fields">
        <label for="accountEmail">Adresse e-mail</label>
        <input id="accountEmail" type="email" placeholder="exemple@email.com" autocomplete="email">

        <label for="accountPassword">Mot de passe</label>
        <input id="accountPassword" type="password" placeholder="Ton mot de passe" autocomplete="current-password">
      </div>

      <div class="gt-account-buttons">
        <button type="button" id="accountLogin">Se connecter</button>
        <button type="button" id="accountSignup">Créer un compte</button>
      </div>
    </div>

    <div id="accountLoggedIn" hidden>
      <p id="accountStatus">Connecté</p>
      <p id="cloudStatus">En attente</p>

      <div id="cloudActions" hidden>
        <p>Une sauvegarde est disponible. Que souhaites-tu conserver ?</p>
        <button type="button" id="cloudLoadButton">Charger la sauvegarde en ligne</button>
        <button type="button" id="cloudUploadButton">Envoyer mes données actuelles</button>
      </div>

      <div class="gt-account-buttons">
        <button type="button" id="cloudSyncNow" hidden>Synchroniser maintenant</button>
        <button type="button" id="accountLogout" class="gt-logout">Se déconnecter</button>
      </div>
    </div>

    <p class="gt-account-note">
      Tes données restent enregistrées sur cet appareil. La synchronisation en ligne nécessite une connexion internet.
    </p>
  `;

  const style = document.createElement("style");

  style.textContent = `
    #gameTrackAccountPanel {
      max-width: 1100px;
      margin: 20px auto;
      padding: 22px;
      border: 1px solid #303448;
      border-radius: 16px;
      background: #191c28;
      color: #fff;
      box-sizing: border-box;
    }

    #gameTrackAccountPanel * {
      box-sizing: border-box;
    }

    .gt-account-header {
      display: flex;
      justify-content: space-between;
      align-items: center;
      gap: 15px;
      margin-bottom: 18px;
    }

    .gt-account-header h2 {
      margin: 0 0 6px;
      font-size: 20px;
    }

    .gt-account-header p,
    .gt-account-note {
      color: #a9adbd;
      font-size: 13px;
      margin: 0;
    }

    .gt-account-icon {
      font-size: 30px;
    }

    .gt-account-fields {
      display: grid;
      gap: 8px;
      max-width: 450px;
      margin-bottom: 15px;
    }

    .gt-account-fields label {
      font-size: 13px;
      color: #c5c8d4;
    }

    .gt-account-fields input {
      width: 100%;
      padding: 12px;
      border-radius: 8px;
      border: 1px solid #303448;
      background: #10121a;
      color: white;
      font: inherit;
      margin-bottom: 5px;
    }

    .gt-account-buttons {
      display: flex;
      flex-wrap: wrap;
      gap: 10px;
      margin: 15px 0;
    }

    #gameTrackAccountPanel button {
      padding: 11px 15px;
      border: 0;
      border-radius: 8px;
      background: #795cff;
      color: white;
      font-weight: 600;
      cursor: pointer;
    }

    #gameTrackAccountPanel button:hover {
      filter: brightness(1.12);
    }

    #gameTrackAccountPanel .gt-logout {
      background: #34394b;
    }

    #cloudActions {
      padding: 15px;
      margin: 15px 0;
      border-radius: 10px;
      background: #10121a;
      border: 1px solid #303448;
    }

    #cloudActions p {
      color: #c5c8d4;
      font-size: 14px;
    }

    #cloudActions button {
      margin: 5px 5px 5px 0;
    }

    #accountStatus {
      color: #35b8ff;
      overflow-wrap: anywhere;
    }

    #cloudStatus {
      color: #38c98b;
      font-size: 14px;
    }

    .gt-account-note {
      margin-top: 15px;
      line-height: 1.5;
    }

    @media (max-width: 600px) {
      #gameTrackAccountPanel {
        margin: 12px;
        padding: 16px;
      }

      .gt-account-buttons {
        flex-direction: column;
      }

      #gameTrackAccountPanel button {
        width: 100%;
      }
    }
  `;

  document.head.appendChild(style);

  const header = document.querySelector("header");

  if (header) {
    header.insertAdjacentElement("afterend", panel);
  } else {
    document.body.prepend(panel);
  }

  $("accountLogin").addEventListener("click", loginAccount);
  $("accountSignup").addEventListener("click", signupAccount);
  $("accountLogout").addEventListener("click", logoutAccount);

  $("cloudLoadButton").addEventListener("click", chooseCloudData);
  $("cloudUploadButton").addEventListener("click", uploadLocalDataToCloud);
  $("cloudSyncNow").addEventListener("click", saveDataToCloud);
}

function setAccountInterfaceLoggedIn(isLoggedIn) {
  const loggedOut = $("accountLoggedOut");
  const loggedIn = $("accountLoggedIn");

  if (!loggedOut || !loggedIn) return;

  loggedOut.hidden = isLoggedIn;
  loggedIn.hidden = !isLoggedIn;

  if (isLoggedIn) {
    updateCloudStatus(cloudStatusMessage);
  } else {
    updateCloudStatus("Non connecté");
    setCloudButtonsVisible(false);
  }
}

// ==========================================
// COMPTES — CONNEXION
// ==========================================

function getSupabaseClient() {
  if (typeof supabaseClient === "undefined" || !supabaseClient) {
    showMessage(
      "Supabase n'est pas chargé. Vérifie les fichiers index.html et js/supabase.js."
    );
    return null;
  }

  return supabaseClient;
}

async function loginAccount() {
  const client = getSupabaseClient();
  if (!client) return;

  const email = $("accountEmail").value.trim();
  const password = $("accountPassword").value;

  if (!email || !password) {
    showMessage("Entre ton adresse e-mail et ton mot de passe.");
    return;
  }

  const button = $("accountLogin");
  button.disabled = true;
  button.textContent = "Connexion…";

  try {
    const { data, error } = await client.auth.signInWithPassword({
      email,
      password
    });

    if (error) throw error;

    currentUser = data.user;
    setAccountInterfaceLoggedIn(true);

    await checkCloudData();

  } catch (error) {
    console.error("Erreur de connexion :", error);
    showMessage(
      "Connexion impossible. Vérifie ton adresse e-mail, ton mot de passe et la confirmation de ton compte."
    );
  } finally {
    button.disabled = false;
    button.textContent = "Se connecter";
  }
}

async function signupAccount() {
  const client = getSupabaseClient();
  if (!client) return;

  const email = $("accountEmail").value.trim();
  const password = $("accountPassword").value;

  if (!email || !password) {
    showMessage("Entre ton adresse e-mail et choisis un mot de passe.");
    return;
  }

  if (password.length < 6) {
    showMessage("Le mot de passe doit contenir au moins 6 caractères.");
    return;
  }

  const button = $("accountSignup");
  button.disabled = true;
  button.textContent = "Création…";

  try {
    const { data, error } = await client.auth.signUp({
      email,
      password
    });

    if (error) throw error;

    if (data.session && data.user) {
      currentUser = data.user;
      setAccountInterfaceLoggedIn(true);
      await checkCloudData();
    } else {
      showMessage(
        "Ton inscription a été prise en compte. Consulte ta boîte e-mail pour confirmer ton compte, puis connecte-toi."
      );
    }

  } catch (error) {
    console.error("Erreur d'inscription :", error);
    showMessage(
      "Impossible de créer le compte. Vérifie l'adresse e-mail et réessaie."
    );
  } finally {
    button.disabled = false;
    button.textContent = "Créer un compte";
  }
}

async function logoutAccount() {
  const client = getSupabaseClient();
  if (!client) return;

  const confirmed = confirm("Veux-tu vraiment te déconnecter ?");
  if (!confirmed) return;

  try {
    clearTimeout(cloudSaveTimer);

    if (cloudSavePending && cloudSyncEnabled) {
      await saveDataToCloud();
    }

    const { error } = await client.auth.signOut();

    if (error) throw error;

    currentUser = null;
    cloudSyncEnabled = false;
    cloudSavePending = false;

    setAccountInterfaceLoggedIn(false);
    updateCloudStatus("Non connecté");

    showMessage("Tu es déconnecté de ton compte GameTrack.");

  } catch (error) {
    console.error("Erreur de déconnexion :", error);
    showMessage("Impossible de se déconnecter pour le moment.");
  }
}

// ==========================================
// COMPTES — DEMARRAGE ET SESSION
// ==========================================

async function processSession(session) {
  if (!session || !session.user) {
    currentUser = null;
    cloudSyncEnabled = false;
    setAccountInterfaceLoggedIn(false);
    return;
  }

  if (currentUser && currentUser.id === session.user.id && cloudSyncEnabled) {
    return;
  }

  currentUser = session.user;
  cloudSyncEnabled = false;

  setAccountInterfaceLoggedIn(true);
  updateCloudStatus("Compte connecté");

  await checkCloudData();
}

async function initializeCloudAuth() {
  createAccountInterface();

  const client = getSupabaseClient();

  if (!client) {
    updateCloudStatus("Supabase indisponible");
    return;
  }

  try {
    const { data, error } = await client.auth.getSession();

    if (error) throw error;

    if (data.session) {
      await processSession(data.session);
    } else {
      setAccountInterfaceLoggedIn(false);
    }

    client.auth.onAuthStateChange((_event, session) => {
      // On laisse le temps à Supabase de terminer son événement
      setTimeout(() => {
        processSession(session);
      }, 0);
    });

  } catch (error) {
    console.error("Erreur d'initialisation Supabase :", error);
    updateCloudStatus("Erreur de connexion à Supabase");
  }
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

  if (!file) return;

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

  const confirmed = confirm(
    `Supprimer "${game.name}" et ses trophées ?`
  );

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

    const matchesStatus =
      status === "all" || game.status === status;

    const matchesPlatform =
      platform === "all" || game.platform === platform;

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
          <h3 class="game-title" title="${escapeHTML(game.name)}">
            ${escapeHTML(game.name)}
          </h3>

          <div class="game-platform">
            ${escapeHTML(game.platform)}
          </div>

          <div class="game-meta">
            <span class="status-badge ${statusClass}">
              ${escapeHTML(game.status)}
            </span>
            <strong>${game.progress} %</strong>
          </div>

          <div class="game-progress">
            <div style="width:${game.progress}%"></div>
          </div>

          <div class="game-actions">
            <button class="small-button" data-action="trophies" data-id="${game.id}">
              🏆 Trophées (${game.trophies.length})
            </button>

            <button class="small-button" data-action="edit" data-id="${game.id}">
              Modifier
            </button>

            <button class="small-button danger" data-action="delete" data-id="${game.id}">
              Supprimer
            </button>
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

  const obtained = trophies.filter(
    (trophy) => trophy.obtained
  ).length;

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
        <span class="trophy-medal">
          ${getTrophySymbol(trophy.type)}
        </span>

        <div class="trophy-details">
          <strong>
            ${hidden ? "Trophée secret" : escapeHTML(trophy.name)}
          </strong>

          <p>
            ${hidden
              ? "Description masquée jusqu'à l'obtention."
              : escapeHTML(trophy.description)}
          </p>

          <small>
            ${escapeHTML(trophy.type)}
            ${trophy.secret ? " • Secret" : ""}
            ${trophy.obtained ? " • Obtenu" : ""}
          </small>
        </div>

        <div class="trophy-actions">
          <button class="small-button" data-trophy-action="toggle" data-id="${trophy.id}">
            ${trophy.obtained ? "Retirer" : "Obtenir"}
          </button>

          <button class="small-button danger" data-trophy-action="delete" data-id="${trophy.id}">
            Supprimer
          </button>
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

  const trophy = game.trophies.find(
    (item) => item.id === trophyId
  );

  if (!trophy) return;

  if (action === "toggle") {
    trophy.obtained = !trophy.obtained;

  } else if (action === "delete") {
    if (!confirm(`Supprimer le trophée "${trophy.name}" ?`)) {
      return;
    }

    game.trophies = game.trophies.filter(
      (item) => item.id !== trophyId
    );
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
  const total = entries.reduce(
    (sum, entry) => sum + entry.value,
    0
  );

  if (total === 0) {
    container.innerHTML =
      '<p class="muted">Pas encore de données.</p>';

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

  const finishedGames = games.filter(
    (game) => game.status === "Terminé"
  ).length;

  const allTrophies = games.flatMap(
    (game) => game.trophies
  );

  const obtainedTrophies = allTrophies.filter(
    (trophy) => trophy.obtained
  );

  const trophyCounts = {
    Bronze: obtainedTrophies.filter(
      (trophy) => trophy.type === "Bronze"
    ).length,

    Argent: obtainedTrophies.filter(
      (trophy) => trophy.type === "Argent"
    ).length,

    Or: obtainedTrophies.filter(
      (trophy) => trophy.type === "Or"
    ).length,

    Platine: obtainedTrophies.filter(
      (trophy) => trophy.type === "Platine"
    ).length
  };

  const platinumGames = games.filter((game) =>
    game.trophies.some(
      (trophy) => trophy.type === "Platine" && trophy.obtained
    )
  ).length;

  const averageProgress = totalGames
    ? Math.round(
        games.reduce((sum, game) => sum + game.progress, 0) / totalGames
      )
    : 0;

  const platforms = [
    ...new Set(games.map((game) => game.platform))
  ];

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
    {
      label: "À commencer",
      value: games.filter(
        (game) => game.status === "À commencer"
      ).length
    },
    {
      label: "En cours",
      value: games.filter(
        (game) => game.status === "En cours"
      ).length
    },
    {
      label: "Terminés",
      value: finishedGames
    }
  ]);

  const platformEntries = platforms.map((platform) => ({
    label: platform,
    value: games.filter(
      (game) => game.platform === platform
    ).length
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
  const item = wishlist.find(
    (entry) => entry.id === id
  );

  if (!item) return;

  if (!confirm(`Retirer "${item.name}" de ta wishlist ?`)) {
    return;
  }

  wishlist = wishlist.filter(
    (entry) => entry.id !== id
  );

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

        <p>
          ${escapeHTML(item.platform || "Plateforme non précisée")}
        </p>

        ${item.note ? `<p>${escapeHTML(item.note)}</p>` : ""}

        <button class="small-button danger" data-wishlist-delete="${item.id}">
          Retirer
        </button>
      </div>
    </article>
  `).join("");
}

// ==========================================
// PROFIL
// ==========================================

function renderProfile() {
  $("headerProfileName").textContent = profile.name;

  $("headerAvatar").textContent =
    profile.name.trim().charAt(0).toUpperCase() || "G";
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
// EXPORT / IMPORT DES DONNEES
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

  link.download =
    `gametrack-sauvegarde-${new Date().toISOString().slice(0, 10)}.json`;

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

      wishlist = Array.isArray(backup.wishlist)
        ? backup.wishlist
        : [];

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

      showMessage(
        "Impossible d'importer ce fichier. Vérifie qu'il s'agit d'une sauvegarde GameTrack valide."
      );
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

  $("closeGameX").addEventListener(
    "click",
    () => closeDialog("gameDialog")
  );

  $("cancelGameButton").addEventListener(
    "click",
    () => closeDialog("gameDialog")
  );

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

  $("closeTrophyX").addEventListener(
    "click",
    () => closeDialog("trophyDialog")
  );

  $("closeTrophyButton").addEventListener(
    "click",
    () => closeDialog("trophyDialog")
  );

  $("trophyList").addEventListener("click", (event) => {
    const button = event.target.closest("button[data-trophy-action]");
    if (!button) return;

    handleTrophyAction(
      button.dataset.trophyAction,
      button.dataset.id
    );
  });

  $("addWishlistButton").addEventListener(
    "click",
    openWishlistDialog
  );

  $("wishlistForm").addEventListener(
    "submit",
    addWishlistItem
  );

  $("closeWishlistX").addEventListener(
    "click",
    () => closeDialog("wishlistDialog")
  );

  $("cancelWishlistButton").addEventListener(
    "click",
    () => closeDialog("wishlistDialog")
  );

  $("wishlistGrid").addEventListener("click", (event) => {
    const button = event.target.closest("button[data-wishlist-delete]");
    if (!button) return;

    deleteWishlistItem(button.dataset.wishlistDelete);
  });

  $("openProfileButton").addEventListener(
    "click",
    openProfileDialog
  );

  $("profileForm").addEventListener(
    "submit",
    saveProfileFromForm
  );

  $("closeProfileX").addEventListener(
    "click",
    () => closeDialog("profileDialog")
  );

  $("cancelProfileButton").addEventListener(
    "click",
    () => closeDialog("profileDialog")
  );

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

  initializeCloudAuth();

  console.log("GameTrack est prêt !");
}

document.addEventListener("DOMContentLoaded", initGameTrack);