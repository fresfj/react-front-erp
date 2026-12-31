/**
 * Legacy placeholder home screen — replaced by (app) tab group in Task 9.
 * Redirects to the authenticated tab shell.
 */
import { Redirect } from 'expo-router';

export default function HomeRedirect() {
  return <Redirect href="/(app)" />;
}
