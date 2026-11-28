"use strict";

// ==========================================
// GAMETRACK — Connexion Supabase
// ==========================================

const SUPABASE_URL = "https://vwfuedevmqivnshljiso.supabase.co/rest/v1/";
const SUPABASE_KEY = "sb_publishable_3IlpfH2Km2OGf4cmb1Oqig_-Vxuw9Li";

const supabaseClient = window.supabase.createClient(
    SUPABASE_URL,
    SUPABASE_KEY
);