import { getFirestore } from "firebase/firestore";
import { getPublicFirebaseCore } from "./coreClients";

type FirebaseClients = ReturnType<typeof getPublicFirebaseCore> & {
  database: ReturnType<typeof getFirestore>;
};

let clients: FirebaseClients | undefined;

export function getFirebaseClients(): FirebaseClients {
  if (!clients) {
    const core = getPublicFirebaseCore();
    clients = { ...core, database: getFirestore(core.app) };
  }
  return clients;
}
