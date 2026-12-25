import { DEMO_EMAIL, DEMO_PASSWORD } from "../services/auth";
import { App } from "./(ui)/App";

// A server component, so the public demo login (PLAN 2.7) has one definition: services/auth.
export default function Page() {
  return <App demo={{ email: DEMO_EMAIL, password: DEMO_PASSWORD }} />;
}
