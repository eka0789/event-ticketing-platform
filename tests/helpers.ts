import { freshDb } from "../src/lib/db";
import { signIn, signUp } from "../src/lib/auth";

export const PASSWORD = "Passw0rd!x";

export function newCustomer(email: string, name = "Test Buyer") {
  return signUp({ email, name, password: PASSWORD }).user;
}

export function newOrganizer(email: string, name: string) {
  return signUp({ email, name, password: PASSWORD, organizer: true }).user;
}

export function seededUser(email: string, password: string) {
  freshDb();
  return signIn({ email, password }).user;
}
