/**
 * Template explore screen — no longer used by this app.
 * Redirects to the authenticated tab shell to prevent direct access.
 */
import { Redirect } from 'expo-router';

export default function ExploreRedirect() {
  return <Redirect href="/(app)" />;
}
