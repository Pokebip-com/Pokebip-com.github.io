/*
 * Réglages de la page « Mon Arène » (voir backend/README.md).
 * Ces valeurs sont publiques : ce sont les règles Firestore qui protègent les données.
 * Ne mettez jamais ici le secret Discord ni le compte de service Firebase.
 */
export const FIREBASE_CONFIG = {
    apiKey: "AIzaSyD8C28aflc7GCU3cjeYRfImbWbrz371-pU",
    authDomain: "gym-management-97439.firebaseapp.com",
    projectId: "gym-management-97439",
    appId: "1:1039348894674:web:eecc00c33c0d1ba7e7160b",
};

// Adresse du Worker Cloudflare, sans « / » à la fin
export const LOGIN_URL = "https://discord-login.brybry.ch";
