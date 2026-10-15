export { userIdFromEmail, userIdToEmail } from "@shared/identity";
export { getFirebaseClients } from "./firebase/clients";
export { observePublicUser, signInWithLoginId, signOutCurrentUser } from "./firebase/auth";
export {
  hasPublicControlAccess,
  loadAllPlayersForAdmin,
  loadLinkedPlayers,
  loadPersonalAccount,
  loadPrivateDataKeys,
} from "./firebase/personalData";
